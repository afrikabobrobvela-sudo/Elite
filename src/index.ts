import { Hono, type Context, type Next } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { z } from "zod";
import { COOKIE_NAME, SESSION_TTL_SECONDS, roleForPassword, signSession, verifySession, type Role } from "./auth";
import * as db from "./db";
import * as schemas from "./schemas";
import * as catalog from "./catalog";
import * as records from "./records";
import * as planning from "./planning";
import * as commercial from "./commercial";
import * as reset from "./reset";

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  EDITOR_PASSWORD: string;
  VIEWER_PASSWORD: string;
  SESSION_SECRET: string;
}

const MIN_PASSWORD_LENGTH = 12;

/** Clave para limitar intentos: la IPv4 completa o el prefijo /64 de una IPv6 (una sola casa u oficina). */
export function clientKey(ip: string | undefined): string {
  if (!ip) return "desconocida";
  if (!ip.includes(":")) return ip;
  const [head = "", tail = ""] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right] : left;
  return groups.slice(0, 4).map((g) => g.toLowerCase().replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

type App = { Bindings: Env; Variables: { role: Role } };

const app = new Hono<App>().basePath("/api/v1");

const fail = (c: Context, status: 400 | 401 | 403 | 404 | 413 | 415 | 422 | 429 | 500, code: string, message: string, details?: unknown) =>
  c.json({ error: { code, message, ...(details ? { details } : {}) } }, status);

async function parseBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T> | Response> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 400, "invalid_json", "El cuerpo de la petición no es JSON válido");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return fail(
      c,
      422,
      "validation_error",
      "Datos inválidos",
      parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
    );
  }
  return parsed.data;
}

app.onError((err, c) => {
  console.error(err);
  return fail(c, 500, "internal_error", "Error interno");
});

app.use("*", async (c, next) => {
  const { SESSION_SECRET, EDITOR_PASSWORD, VIEWER_PASSWORD } = c.env;
  if (
    (SESSION_SECRET?.length ?? 0) < 32 ||
    (EDITOR_PASSWORD?.length ?? 0) < MIN_PASSWORD_LENGTH ||
    (VIEWER_PASSWORD?.length ?? 0) < MIN_PASSWORD_LENGTH ||
    EDITOR_PASSWORD === VIEWER_PASSWORD
  ) {
    return fail(
      c,
      500,
      "not_configured",
      "Configura EDITOR_PASSWORD y VIEWER_PASSWORD (distintas, de 12+ caracteres) y SESSION_SECRET (32+ caracteres)",
    );
  }
  // Defensa CSRF extra a la cookie SameSite=Strict: las escrituras deben venir de esta misma página.
  if (c.req.method !== "GET" && c.req.method !== "HEAD") {
    const origin = c.req.header("Origin");
    if (origin && origin !== new URL(c.req.url).origin) return fail(c, 403, "bad_origin", "Origen no permitido");
  }
  await next();
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
});

// --- Sesión -----------------------------------------------------------------

app.post("/session", async (c) => {
  const ip = clientKey(c.req.header("CF-Connecting-IP"));
  const now = Date.now();
  if ((await db.recentLoginFailures(c.env.DB, ip, now)) >= db.MAX_LOGIN_FAILURES) {
    c.header("Retry-After", "900");
    return fail(c, 429, "too_many_attempts", "Demasiados intentos. Espera 15 minutos.");
  }
  const body = await parseBody(c, schemas.login);
  if (body instanceof Response) return body;
  const role = await roleForPassword(body.password, c.env);
  if (!role) {
    await db.recordLoginFailure(c.env.DB, ip, now);
    return fail(c, 401, "bad_password", "Contraseña incorrecta");
  }
  setCookie(c, COOKIE_NAME, await signSession(role, c.env.SESSION_SECRET, now), {
    httpOnly: true,
    secure: true,
    sameSite: "Strict",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return c.json({ data: { role } });
});

app.delete("/session", (c) => {
  deleteCookie(c, COOKIE_NAME, { path: "/", secure: true });
  return c.body(null, 204);
});

// El catálogo no tiene datos del laboratorio; el modo demo lo usa sin sesión.
app.get("/catalog", (c) => c.json({ data: catalog.CATALOG }));

// Todo lo de abajo requiere sesión.
app.use("*", async (c, next) => {
  const role = await verifySession(getCookie(c, COOKIE_NAME), c.env.SESSION_SECRET);
  if (!role) return fail(c, 401, "unauthenticated", "Inicia sesión");
  c.set("role", role);
  await next();
});

const editorOnly = async (c: Context<App>, next: Next) => {
  if (c.get("role") !== "editor") return fail(c, 403, "read_only", "Tu acceso es de solo lectura");
  await next();
};

app.get("/session", (c) => c.json({ data: { role: c.get("role") } }));


/** Responde 304 si el tablero no cambió desde la versión que trae la página. */
async function notModified(c: Context<App>): Promise<Response | string> {
  const etag = `W/"${await db.boardVersion(c.env.DB)}"`;
  c.header("ETag", etag);
  return c.req.header("If-None-Match") === etag ? c.body(null, 304) : etag;
}

const ACTIVITY_WINDOW_DAYS = 400;

// Una sola consulta con todo: la página la repite cada pocos segundos.
app.get("/board", async (c) => {
  // La primera vez después de actualizar, vincula las muestras e informes que ya estaban escritos como texto.
  await records.ensureBackfill(c.env.DB, now()).catch((e) => console.error("vinculación inicial", e));
  await commercial.ensureClientBackfill(c.env.DB, now()).catch((e) => console.error("fichas de clientes", e));
  const nm = await notModified(c);
  if (nm instanceof Response) return nm;
  const since = new Date(Date.now() - ACTIVITY_WINDOW_DAYS * 864e5).toISOString();
  const [board, extras] = await Promise.all([db.loadBoard(c.env.DB, since), records.loadExtras(c.env.DB)]);
  return c.json({ data: { ...board, ...extras }, meta: { serverTime: new Date().toISOString() } });
});

const idParam = (c: Context) => c.req.param("id") ?? "";
const now = () => new Date().toISOString();

/** Verifica que un fin no quede antes de su inicio. */
function endBeforeStart(start: string | null | undefined, end: string | null | undefined): boolean {
  return Boolean(start && end && Date.parse(end) < Date.parse(start));
}

const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

/**
 * Valida la fecha de un cambio de etapa o estado: no puede ser futura ni quedar fuera
 * de orden respecto a los renglones vecinos del historial. Devuelve el mensaje de error o null.
 */
function badEventDate(at: string, prev?: string | null, next?: string | null): string | null {
  const t = Date.parse(at);
  if (t > Date.now() + FUTURE_TOLERANCE_MS) return "La fecha no puede ser futura";
  if (prev && t < Date.parse(prev)) return "La fecha es anterior al cambio previo del historial";
  if (next && t > Date.parse(next)) return "La fecha es posterior al cambio siguiente del historial";
  return null;
}

const lastAt = (history: { at: string | null }[]) =>
  history.reduce<string | null>((m, e) => (e.at && (!m || e.at > m) ? e.at : m), null);

/** Renglones vecinos (con fecha) del renglón `eventId`, en el orden en que se capturaron. */
function neighbours<E extends { id: number; at: string | null }>(history: E[], eventId: number) {
  const i = history.findIndex((e) => e.id === eventId);
  if (i < 0) return null;
  const before = history.slice(0, i).reverse().find((e) => e.at)?.at ?? null;
  const after = history.slice(i + 1).find((e) => e.at)?.at ?? null;
  return { before, after, isLast: i === history.length - 1 };
}

const eventIdParam = (c: Context) => Number(c.req.param("eventId"));

// --- Muestras ---------------------------------------------------------------

app.get("/samples", async (c) => {
  const nm = await notModified(c);
  if (nm instanceof Response) return nm;
  return c.json({ data: await db.listSamples(c.env.DB) });
});

app.get("/samples/:id", async (c) => {
  const sample = await db.getSample(c.env.DB, idParam(c));
  return sample ? c.json({ data: sample }) : fail(c, 404, "not_found", "Muestra no encontrada");
});

app.post("/samples", editorOnly, async (c) => {
  const body = await parseBody(c, schemas.createSample);
  if (body instanceof Response) return body;
  const { stage: requested, note, at, ...fields } = body;
  // Si la parte administrativa (recibo, VoBo, maquinado) no es tuya, la muestra llega ya recibida.
  const stage = requested ?? (fields.adminByMe === false ? "recibido" : "recibo_muestra");
  if (endBeforeStart(fields.conditioningStart, fields.conditioningEnd)) {
    return fail(c, 422, "validation_error", "El fin del acondicionamiento es anterior a su inicio");
  }
  const t = now();
  const bad = at && badEventDate(at);
  if (bad) return fail(c, 422, "validation_error", bad);
  if (fields.conditioning === undefined) {
    const cond = await records.conditioningDefault(c.env.DB, fields.test);
    if (cond) fields.conditioning = cond;
  }
  const id = await db.createSample(c.env.DB, fields, stage, note ?? "", at ?? t, t);
  if (fields.code || fields.reportNo) await records.linkFromText(c.env.DB, [id], t, { role: c.get("role"), source: "alta" });
  if (fields.client) await commercial.syncClients(c.env.DB, t, { role: c.get("role"), source: "alta" });
  c.header("Location", `/api/v1/samples/${id}`);
  return c.json({ data: await db.getSample(c.env.DB, id) }, 201);
});

app.patch("/samples/:id", editorOnly, async (c) => {
  const body = await parseBody(c, schemas.updateSample);
  if (body instanceof Response) return body;
  const current = await db.getSample(c.env.DB, idParam(c));
  if (!current) return fail(c, 404, "not_found", "Muestra no encontrada");
  const start = body.conditioningStart !== undefined ? body.conditioningStart : current.conditioningStart;
  const end = body.conditioningEnd !== undefined ? body.conditioningEnd : current.conditioningEnd;
  if (endBeforeStart(start, end)) {
    return fail(c, 422, "validation_error", "El fin del acondicionamiento es anterior a su inicio");
  }
  const t = now();
  // Al cambiar el ensayo, si no se ha dicho si lleva acondicionamiento, se toma de lo ya registrado.
  if (body.test !== undefined && body.test !== current.test && body.conditioning === undefined && !current.conditioning) {
    const cond = await records.conditioningDefault(c.env.DB, body.test);
    if (cond) body.conditioning = cond;
  }
  await records.updateService(c.env.DB, current, body, t, { role: c.get("role"), source: "edición" });
  await syncConditioningEvents(c.env.DB, current, body.conditioningStart ?? null, body.conditioningEnd ?? null, t);
  if (body.client !== undefined && body.client !== current.client) {
    // Otro nombre de cliente: se suelta la ficha y se liga a la que corresponde a ese nombre.
    await c.env.DB.prepare("UPDATE samples SET client_id = NULL WHERE id = ?").bind(current.id).run();
    await commercial.syncClients(c.env.DB, t, { role: c.get("role"), source: "edición" });
  }
  return c.json({ data: await db.getSample(c.env.DB, current.id) });
});

/**
 * Al corregir el inicio o el fin del acondicionamiento, mueve también en el historial la entrada a
 * "Acondicionando" y el cambio que le sigue, para que ambos digan lo mismo. Si las fechas nuevas
 * no caben en el orden del historial, solo se guardan los campos.
 */
async function syncConditioningEvents(DB: D1Database, s: db.Sample, start: string | null, end: string | null, t: string) {
  const i = s.history.map((e) => e.stage).lastIndexOf("acondicionando");
  if (i < 0 || (!start && !end)) return;
  const ev = s.history[i]!;
  const next = s.history[i + 1];
  const newStart = start ?? ev.at;
  if (!newStart) return;
  const newEnd = next ? (end ?? next.at) : null;
  const before = s.history[i - 1]?.at ?? null;
  const after = s.history[i + 2]?.at ?? null;
  if (badEventDate(newStart, before, newEnd ?? after) || (newEnd && badEventDate(newEnd, newStart, after))) return;
  if (start && start !== ev.at) await db.editStageEvent(DB, s.id, ev.id, { at: start }, !next, s.stage, t);
  if (next && end && end !== next.at) {
    await db.editStageEvent(DB, s.id, next.id, { at: end }, i + 1 === s.history.length - 1, s.stage, t);
  }
}

/** Los mismos cambios a varios servicios (selección múltiple en el Control maestro). */
app.post("/samples/bulk", editorOnly, async (c) => {
  const body = await parseBody(c, schemas.bulkUpdate);
  if (body instanceof Response) return body;
  const t = now();
  const origin = { role: c.get("role"), source: `actualización masiva (${body.ids.length})` };
  let updated = 0;
  const blocked: { id: string; reason: string }[] = [];
  for (const id of new Set(body.ids)) {
    let current = await db.getSample(c.env.DB, id);
    if (!current) continue;
    if (Object.keys(body.fields).length) {
      await records.updateService(c.env.DB, current, body.fields, t, origin);
      current = (await db.getSample(c.env.DB, id))!;
    }
    if (body.stage && body.stage !== current.stage) {
      if (badEventDate(t, lastAt(current.history))) continue;
      try {
        await records.moveService(c.env.DB, current, body.stage, "Actualización masiva", t, t, origin);
      } catch (e) {
        if (!(e instanceof records.RuleError)) throw e;
        blocked.push({ id, reason: e.message });
        continue;
      }
    }
    updated++;
  }
  if (body.fields.client !== undefined) {
    for (const id of new Set(body.ids)) await c.env.DB.prepare("UPDATE samples SET client_id = NULL WHERE id = ?").bind(id).run();
    await commercial.syncClients(c.env.DB, t, origin);
  }
  return c.json({ data: { updated, blocked } });
});

app.post("/imports", editorOnly, async (c) => {
  const body = await parseBody(c, schemas.importRows);
  if (body instanceof Response) return body;
  const t = now();
  const result = await db.importServices(c.env.DB, body, c.get("role"), t);
  const touched = result.rows.filter((r) => r.action === "creado" || r.action === "actualizado").map((r) => r.sampleId);
  if (touched.length) await records.linkFromText(c.env.DB, touched, t, { role: c.get("role"), source: `importación: ${body.fileName}` });
  if (touched.length) await commercial.syncClients(c.env.DB, t, { role: c.get("role"), source: `importación: ${body.fileName}` });
  return c.json({ data: result }, 201);
});

app.get("/samples/:id/changes", async (c) => c.json({ data: await db.listChanges(c.env.DB, idParam(c)) }));

app.delete("/samples/:id", editorOnly, async (c) => {
  if (!(await db.deleteSample(c.env.DB, idParam(c)))) return fail(c, 404, "not_found", "Muestra no encontrada");
  return c.body(null, 204);
});

app.post("/samples/:id/stage-changes", editorOnly, async (c) => {
  const body = await parseBody(c, schemas.stageChange);
  if (body instanceof Response) return body;
  const current = await db.getSample(c.env.DB, idParam(c));
  if (!current) return fail(c, 404, "not_found", "Muestra no encontrada");
  const t = now();
  const at = body.at ?? t;
  const bad = badEventDate(at, lastAt(current.history));
  if (bad) return fail(c, 422, "validation_error", bad);
  try {
    await records.moveService(c.env.DB, current, body.stage, body.note ?? "", at, t, { role: c.get("role"), source: "cambio de etapa" });
  } catch (e) {
    if (e instanceof records.RuleError) return fail(c, 422, "rule_blocked", "Regla de negocio: " + e.message);
    throw e;
  }
  return c.json({ data: await db.getSample(c.env.DB, current.id) }, 201);
});

app.patch("/samples/:id/events/:eventId", editorOnly, async (c) => {
  const body = await parseBody(c, schemas.eventEdit);
  if (body instanceof Response) return body;
  const current = await db.getSample(c.env.DB, idParam(c));
  const near = current && neighbours(current.history, eventIdParam(c));
  if (!current || !near) return fail(c, 404, "not_found", "Cambio de etapa no encontrado");
  const bad = body.at && badEventDate(body.at, near.before, near.after);
  if (bad) return fail(c, 422, "validation_error", bad);
  const i = current.history.findIndex((e) => e.id === eventIdParam(c));
  const conditioning =
    current.history[i]?.stage === "acondicionando" ? "start" : current.history[i - 1]?.stage === "acondicionando" ? "end" : null;
  await db.editStageEvent(c.env.DB, current.id, eventIdParam(c), body, near.isLast, current.stage, now(), conditioning);
  return c.json({ data: await db.getSample(c.env.DB, current.id) });
});

// --- Cotizaciones -----------------------------------------------------------

app.get("/quotes/:id", async (c) => {
  const quote = await db.getQuote(c.env.DB, idParam(c));
  return quote ? c.json({ data: quote }) : fail(c, 404, "not_found", "Cotización no encontrada");
});

app.post("/quotes", editorOnly, async (c) => {
  const body = await parseBody(c, schemas.createQuote);
  if (body instanceof Response) return body;
  const { status, stage, note, at, ...rest } = body;
  const t = now();
  const bad = at && badEventDate(at);
  if (bad) return fail(c, 422, "validation_error", bad);
  const origin = { role: c.get("role"), source: "alta" };
  return recordCall(c, "clients", async () => {
    const fields = await commercial.resolveQuoteClient(c.env.DB, rest);
    const id = await db.createQuote(c.env.DB, fields, stage ?? catalog.STAGE_FOR_STATUS[status ?? "elaboracion"], note ?? "", at ?? t, t);
    await records.linkServicesByNumber(c.env.DB, (await db.getQuote(c.env.DB, id))!, t, origin);
    await commercial.syncClients(c.env.DB, t, origin);
    c.header("Location", `/api/v1/quotes/${id}`);
    return c.json({ data: await db.getQuote(c.env.DB, id) }, 201);
  });
});

app.patch("/quotes/:id", editorOnly, async (c) => {
  const body = await parseBody(c, schemas.updateQuote);
  if (body instanceof Response) return body;
  const current = await db.getQuote(c.env.DB, idParam(c));
  if (!current) return fail(c, 404, "not_found", "Cotización no encontrada");
  const t = now();
  const origin = { role: c.get("role"), source: "edición" };
  return recordCall(c, "clients", async () => {
    const fields = await commercial.resolveQuoteClient(c.env.DB, body, current);
    await db.updateQuote(c.env.DB, current.id, fields, t, current, origin);
    let updated = (await db.getQuote(c.env.DB, current.id))!;
    if (body.number !== undefined && body.number !== current.number) await records.linkServicesByNumber(c.env.DB, updated, t, origin);
    if (fields.client !== undefined || fields.clientId !== undefined) {
      await commercial.syncClients(c.env.DB, t, origin);
      updated = (await db.getQuote(c.env.DB, current.id))!;
    }
    return c.json({ data: updated });
  });
});

/** Crea los servicios de las partidas de la cotización que todavía no tienen uno. */
app.post("/quotes/:id/services", editorOnly, async (c) => {
  const body = await parseBody(c, schemas.servicesFromItems);
  if (body instanceof Response) return body;
  const quote = await db.getQuote(c.env.DB, idParam(c));
  if (!quote) return fail(c, 404, "not_found", "Cotización no encontrada");
  const ids = await records.servicesFromItems(c.env.DB, quote, body.items, body.stage, now(), { role: c.get("role"), source: "creado desde la cotización" });
  if (ids.length) await commercial.syncClients(c.env.DB, now(), { role: c.get("role"), source: "creado desde la cotización" });
  return c.json({ data: { created: ids } }, 201);
});

/** Historial de modificaciones de la cotización y de todo lo que cuelga de ella. */
app.get("/quotes/:id/changes", async (c) => {
  if (!(await db.getQuote(c.env.DB, idParam(c)))) return fail(c, 404, "not_found", "Cotización no encontrada");
  return c.json({ data: await records.quoteChanges(c.env.DB, idParam(c)) });
});

app.delete("/quotes/:id", editorOnly, async (c) => {
  if (!(await db.deleteQuote(c.env.DB, idParam(c)))) return fail(c, 404, "not_found", "Cotización no encontrada");
  return c.body(null, 204);
});

/** Cambio de etapa comercial. Al aceptarse, crea los servicios de las partidas que no los tienen. */
app.post("/quotes/:id/status-changes", editorOnly, async (c) => {
  const body = await parseBody(c, schemas.quoteStatusChange);
  if (body instanceof Response) return body;
  const current = await db.getQuote(c.env.DB, idParam(c));
  if (!current) return fail(c, 404, "not_found", "Cotización no encontrada");
  const t = now();
  const at = body.at ?? t;
  const bad = badEventDate(at, lastAt(current.history));
  if (bad) return fail(c, 422, "validation_error", bad);
  const stage = body.stage ?? catalog.STAGE_FOR_STATUS[body.status!];
  const created = await commercial.moveQuote(c.env.DB, current, stage, body.note ?? "", at, t, { role: c.get("role"), source: "etapa comercial" });
  return c.json({ data: await db.getQuote(c.env.DB, current.id), meta: { servicesCreated: created.length } }, 201);
});

app.patch("/quotes/:id/events/:eventId", editorOnly, async (c) => {
  const body = await parseBody(c, schemas.eventEdit);
  if (body instanceof Response) return body;
  const current = await db.getQuote(c.env.DB, idParam(c));
  const near = current && neighbours(current.history, eventIdParam(c));
  if (!current || !near) return fail(c, 404, "not_found", "Cambio de estado no encontrado");
  const bad = body.at && badEventDate(body.at, near.before, near.after);
  if (bad) return fail(c, 422, "validation_error", bad);
  await db.editQuoteEvent(c.env.DB, current.id, eventIdParam(c), body, near.isLast, now());
  return c.json({ data: await db.getQuote(c.env.DB, current.id) });
});

// --- Expediente: muestras, probetas, evaluaciones, informes y comentarios ----------------------

const NAMES: Record<schemas.RecordKind, string> = {
  "lab-samples": "Muestra", specimens: "Lote de probetas", evaluations: "Evaluación", reports: "Informe", comments: "Comentario",
  clients: "Cliente", contacts: "Contacto", "purchase-orders": "Orden de compra", billing: "Factura o pago",
  equipment: "Equipo", schedule: "Actividad programada", tasks: "Tarea", standards: "Norma", "service-catalog": "Servicio del catálogo",
};

/** Traduce los errores del módulo de registros a respuestas de la API. */
async function recordCall(c: Context<App>, kind: schemas.RecordKind, fn: () => Promise<Response>) {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof records.NotFound) return fail(c, 404, "not_found", `${NAMES[kind]}: no se encontró`);
    if (e instanceof records.Invalid) return fail(c, 422, "validation_error", e.message);
    throw e;
  }
}

for (const kind of Object.keys(schemas.records) as schemas.RecordKind[]) {
  const sch = schemas.records[kind];
  app.post(`/${kind}`, editorOnly, async (c) => {
    const body = await parseBody(c, sch.create);
    if (body instanceof Response) return body;
    return recordCall(c, kind, async () => {
      const id = await records.createRecord(c.env.DB, kind, body as Record<string, unknown>, now(), { role: c.get("role"), source: "expediente" });
      return c.json({ data: await records.getRecord(c.env.DB, kind, id) }, 201);
    });
  });
  app.patch(`/${kind}/:id`, editorOnly, async (c) => {
    const body = await parseBody(c, sch.update);
    if (body instanceof Response) return body;
    return recordCall(c, kind, async () => {
      await records.updateRecord(c.env.DB, kind, idParam(c), body as Record<string, unknown>, now(), { role: c.get("role"), source: "expediente" });
      return c.json({ data: await records.getRecord(c.env.DB, kind, idParam(c)) });
    });
  });
  app.delete(`/${kind}/:id`, editorOnly, async (c) =>
    recordCall(c, kind, async () => {
      await records.deleteRecord(c.env.DB, kind, idParam(c), now(), { role: c.get("role"), source: "expediente" });
      return c.body(null, 204);
    }),
  );
}

// --- Documentos ---------------------------------------------------------------

/**
 * Adjuntar un documento. Con JSON se registra un enlace externo; con el archivo en el cuerpo
 * (Content-Type del archivo) se guarda en la base, y sus datos van en la URL (?name=&category=&quoteId=…).
 */
app.post("/documents", editorOnly, async (c) => {
  const origin = { role: c.get("role"), source: "expediente" };
  const type = c.req.header("Content-Type") ?? "";
  if (type.startsWith("application/json")) {
    const body = await parseBody(c, schemas.documentLink);
    if (body instanceof Response) return body;
    return recordCall(c, "comments", async () => {
      const id = await records.addDocument(c.env.DB, body, null, now(), origin);
      return c.json({ data: await records.getDocument(c.env.DB, id) }, 201);
    });
  }
  const meta = schemas.documentTarget.safeParse(Object.fromEntries(new URL(c.req.url).searchParams));
  if (!meta.success) {
    return fail(c, 422, "validation_error", "Datos inválidos", meta.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })));
  }
  const length = Number(c.req.header("Content-Length") ?? 0);
  if (length > catalog.MAX_DOCUMENT_BYTES) return fail(c, 413, "too_large", "El archivo pasa de 10 MB");
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (!bytes.byteLength) return fail(c, 422, "validation_error", "El archivo está vacío");
  if (bytes.byteLength > catalog.MAX_DOCUMENT_BYTES) return fail(c, 413, "too_large", "El archivo pasa de 10 MB");
  return recordCall(c, "comments", async () => {
    const id = await records.addDocument(c.env.DB, meta.data, { bytes, mime: type.slice(0, 100) || "application/octet-stream" }, now(), origin);
    return c.json({ data: await records.getDocument(c.env.DB, id) }, 201);
  });
});

app.get("/documents/:id/file", async (c) => {
  const doc = await records.getDocument(c.env.DB, idParam(c));
  if (!doc || doc.url) return fail(c, 404, "not_found", "Documento no encontrado");
  const bytes = await records.documentBytes(c.env.DB, doc.id as string);
  const name = String(doc.name).replace(/[^\w.\- ()áéíóúñÁÉÍÓÚÑ]/g, "_");
  return c.body(bytes.buffer as ArrayBuffer, 200, {
    "Content-Type": String(doc.mime) || "application/octet-stream",
    "Content-Disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    "Cache-Control": "private, no-store",
  });
});

app.delete("/documents/:id", editorOnly, async (c) =>
  recordCall(c, "comments", async () => {
    await records.removeDocument(c.env.DB, idParam(c), now(), { role: c.get("role"), source: "expediente" });
    return c.body(null, 204);
  }),
);

// --- Configuración --------------------------------------------------------------

app.put("/settings/:key", editorOnly, async (c) => {
  const key = c.req.param("key") as keyof typeof schemas.settingsSchemas;
  const schema = schemas.settingsSchemas[key];
  if (!schema) return fail(c, 404, "not_found", "Configuración no encontrada");
  const body = await parseBody(c, schema);
  if (body instanceof Response) return body;
  await records.putSetting(c.env.DB, key, body, now(), { role: c.get("role"), source: "configuración" });
  return c.json({ data: (await records.getSettings(c.env.DB))[key as "rules" | "weights"] });
});

// --- Borrar todos los registros (empezar desde cero) -------------------------------

app.get("/records-count", editorOnly, async (c) => c.json({ data: await reset.countRecords(c.env.DB) }));

app.post("/records-wipe", editorOnly, async (c) => {
  const body = (await c.req.json().catch(() => null)) as { confirm?: unknown } | null;
  if (body?.confirm !== "BORRAR") return fail(c, 422, "validation_error", "Escribe BORRAR para confirmar");
  return c.json({ data: await reset.wipeRecords(c.env.DB, now(), c.get("role")) });
});

// --- Alertas: posponer, descartar o volver a mostrar --------------------------------

app.put("/alert-states/:key", editorOnly, async (c) => {
  const key = c.req.param("key") ?? "";
  if (!key || key.length > 200) return fail(c, 422, "validation_error", "Alerta inválida");
  const body = await parseBody(c, schemas.alertState);
  if (body instanceof Response) return body;
  await planning.setAlertState(c.env.DB, key, body, now(), { role: c.get("role"), source: "notificaciones" });
  return c.json({ data: { key, ...body } });
});

app.delete("/alert-states/:key", editorOnly, async (c) => {
  await planning.setAlertState(c.env.DB, c.req.param("key") ?? "", null, now(), { role: c.get("role"), source: "notificaciones" });
  return c.body(null, 204);
});

// --- Actividades (registro de tiempo) ---------------------------------------

/**
 * Un bloque de tiempo ligado a un servicio, a una muestra o a una cotización toma de ahí lo que falte
 * (cotización y cliente), para poder sumar el tiempo por cliente sin capturarlo dos veces.
 */
async function activityLinks(DB: D1Database, f: schemas.ActivityFields): Promise<string | null> {
  const one = (sql: string, id: string) => DB.prepare(sql).bind(id).first<Record<string, string | null>>();
  if (f.sampleId) {
    const s = await one("SELECT quote_id, client_id FROM samples WHERE id = ?", f.sampleId);
    if (!s) return "El servicio no existe";
    if (f.quoteId == null && s.quote_id) f.quoteId = s.quote_id;
    if (f.clientId == null && s.client_id) f.clientId = s.client_id;
  }
  if (f.labSampleId) {
    const m = await one("SELECT quote_id, client_id FROM lab_samples WHERE id = ?", f.labSampleId);
    if (!m) return "La muestra no existe";
    if (f.quoteId == null && m.quote_id) f.quoteId = m.quote_id;
    if (f.clientId == null && m.client_id) f.clientId = m.client_id;
  }
  if (f.quoteId) {
    const q = await one("SELECT client_id FROM quotes WHERE id = ?", f.quoteId);
    if (!q) return "La cotización no existe";
    if (f.clientId == null && q.client_id) f.clientId = q.client_id;
  }
  if (f.clientId && !(await one("SELECT id FROM clients WHERE id = ?", f.clientId))) return "El cliente no existe";
  return null;
}

app.post("/activities", editorOnly, async (c) => {
  const body = await parseBody(c, schemas.createActivity);
  if (body instanceof Response) return body;
  const bad = await activityLinks(c.env.DB, body);
  if (bad) return fail(c, 422, "validation_error", bad);
  if (endBeforeStart(body.startedAt ?? now(), body.endedAt)) {
    return fail(c, 422, "validation_error", "La hora de fin es anterior a la de inicio");
  }
  const id = await db.createActivity(c.env.DB, body, now());
  c.header("Location", `/api/v1/activities/${id}`);
  return c.json({ data: await db.getActivity(c.env.DB, id) }, 201);
});

app.patch("/activities/:id", editorOnly, async (c) => {
  const body = await parseBody(c, schemas.updateActivity);
  if (body instanceof Response) return body;
  const current = await db.getActivity(c.env.DB, idParam(c));
  if (!current) return fail(c, 404, "not_found", "Actividad no encontrada");
  const start = body.startedAt ?? current.startedAt;
  const end = body.endedAt !== undefined ? body.endedAt : current.endedAt;
  if (endBeforeStart(start, end)) return fail(c, 422, "validation_error", "La hora de fin es anterior a la de inicio");
  const bad = await activityLinks(c.env.DB, body);
  if (bad) return fail(c, 422, "validation_error", bad);
  await db.updateActivity(c.env.DB, current.id, body, now());
  return c.json({ data: await db.getActivity(c.env.DB, current.id) });
});

app.delete("/activities/:id", editorOnly, async (c) => {
  if (!(await db.deleteActivity(c.env.DB, idParam(c)))) return fail(c, 404, "not_found", "Actividad no encontrada");
  return c.body(null, 204);
});

app.notFound((c) => fail(c, 404, "not_found", "Ruta no encontrada"));

export default app;
