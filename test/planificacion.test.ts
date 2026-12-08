import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { buildAlerts, dailyOccupancy, overloads, sortAlerts, timeBreakdown, workHoursBetween } from "../public/js/planning-model.js";
import { configureCalendar, isBusinessDay } from "../public/business-days.js";
import { norm } from "../public/js/model.js";
import { CATALOG } from "../src/catalog";

const BASE = "https://elite.test/api/v1";
const worker = (exports as unknown as { default: Fetcher }).default;

async function login(password: string): Promise<string> {
  const res = await worker.fetch(`${BASE}/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  return (res.headers.get("Set-Cookie") ?? "").split(";")[0]!;
}

const call = (cookie: string, path: string, body?: unknown, method = body ? "POST" : "GET") =>
  worker.fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: body ? JSON.stringify(body) : undefined,
  });

type Any = Record<string, any>;
const data = async (res: Response) => ((await res.json()) as { data: Any }).data;
const board = async (cookie: string) => data(await call(cookie, "/board"));
const errorOf = async (res: Response) => ((await res.json()) as { error: { message: string } }).error.message;

describe("equipos y programación", () => {
  it("un ensayo no puede empezar antes de que termine su acondicionamiento", async () => {
    const ed = await login("clave-editor");
    const svc = await data(await call(ed, "/samples", { quote: "C90.1", client: "Cliente 90", consultant: "Consultor A", test: "Flamabilidad Horizontal" }));
    const eq = await data(await call(ed, "/equipment", { name: "Cámara 90", code: "EQ-90", capacity: 2 }));
    const cond = await data(await call(ed, "/schedule", {
      kind: "acondicionamiento", serviceId: svc.id, equipmentId: eq.id, startsAt: "2026-11-02T15:00:00.000Z", endsAt: "2026-11-04T15:00:00.000Z",
    }));
    expect(cond.continuous).toBe(true);
    expect(cond.responsible).toBe("Consultor A");
    const early = await call(ed, "/schedule", { kind: "ensayo", serviceId: svc.id, dependsOn: cond.id, startsAt: "2026-11-04T10:00:00.000Z", endsAt: "2026-11-04T18:00:00.000Z" });
    expect(early.status).toBe(422);
    expect(await errorOf(early)).toMatch(/No puede empezar antes de que termine/);
    const ok = await data(await call(ed, "/schedule", { kind: "ensayo", serviceId: svc.id, dependsOn: cond.id, startsAt: "2026-11-04T16:00:00.000Z", endsAt: "2026-11-04T18:00:00.000Z", effortMinutes: 90 }));
    expect(ok.continuous).toBe(false);
    // Mover el acondicionamiento después del ensayo no se bloquea, pero queda como alerta.
    await call(ed, `/schedule/${cond.id}`, { endsAt: "2026-11-05T15:00:00.000Z" }, "PATCH");
    const b = await board(ed);
    const alerts = buildAlerts(CATALOG, b, b.settings, Date.parse("2026-11-01T00:00:00Z"));
    expect(alerts.some((a) => a.key === `dependencia_rota:${ok.id}`)).toBe(true);
    // Ciclos no.
    expect((await call(ed, `/schedule/${cond.id}`, { dependsOn: ok.id }, "PATCH")).status).toBe(422);
  });

  it("termina antes de empezar no se guarda; quitar una actividad suelta a las que dependían de ella", async () => {
    const ed = await login("clave-editor");
    expect((await call(ed, "/schedule", { kind: "otra", startsAt: "2026-11-02T15:00:00.000Z", endsAt: "2026-11-02T14:00:00.000Z" })).status).toBe(422);
    const a = await data(await call(ed, "/schedule", { kind: "exposicion", title: "Horno A", startsAt: "2026-11-02T15:00:00.000Z", endsAt: "2026-11-03T15:00:00.000Z" }));
    const b2 = await data(await call(ed, "/schedule", { kind: "retiro", dependsOn: a.id, startsAt: "2026-11-03T16:00:00.000Z", endsAt: "2026-11-03T17:00:00.000Z" }));
    expect((await call(ed, `/schedule/${a.id}`, undefined, "DELETE")).status).toBe(204);
    expect((await board(ed)).schedule.find((x: Any) => x.id === b2.id).dependsOn).toBeNull();
  });

  it("un equipo con actividades no se quita; no se repite su identificación", async () => {
    const ed = await login("clave-editor");
    const eq = await data(await call(ed, "/equipment", { name: "Horno 91", code: "EQ-91" }));
    expect((await call(ed, "/equipment", { name: "Otro", code: "eq-91" })).status).toBe(422);
    await call(ed, "/schedule", { kind: "exposicion", equipmentId: eq.id, startsAt: "2026-11-02T15:00:00.000Z", endsAt: "2026-11-03T15:00:00.000Z" });
    expect((await call(ed, `/equipment/${eq.id}`, undefined, "DELETE")).status).toBe(422);
    expect((await call(ed, `/equipment/${eq.id}`, { status: "baja" }, "PATCH")).status).toBe(200);
  });

  it("solo lectura no puede programar", async () => {
    const jefe = await login("clave-del-jefe");
    expect((await call(jefe, "/equipment", { name: "X" })).status).toBe(403);
  });
});

describe("tareas y alertas", () => {
  it("una sola tarea por alerta; al marcarla hecha guarda la fecha", async () => {
    const ed = await login("clave-editor");
    const t = await data(await call(ed, "/tasks", { title: "Llamar al cliente", alertKey: "cot_sin_respuesta:x1", priority: "alta", dueOn: "2026-11-10" }));
    expect((await call(ed, "/tasks", { title: "Otra", alertKey: "cot_sin_respuesta:x1" })).status).toBe(422);
    const done = await data(await call(ed, `/tasks/${t.id}`, { status: "hecha" }, "PATCH"));
    expect(done.doneAt).toBeTruthy();
    const again = await data(await call(ed, `/tasks/${t.id}`, { status: "abierta" }, "PATCH"));
    expect(again.doneAt).toBeNull();
  });

  it("posponer y descartar alertas queda guardado y se puede deshacer", async () => {
    const ed = await login("clave-editor");
    expect((await call(ed, "/alert-states/servicio_vencido:abc", { status: "pospuesta" }, "PUT")).status).toBe(422);
    expect((await call(ed, "/alert-states/servicio_vencido:abc", { status: "pospuesta", until: "2026-11-20" }, "PUT")).status).toBe(200);
    expect((await board(ed)).alertStates.find((a: Any) => a.key === "servicio_vencido:abc")).toMatchObject({ status: "pospuesta", until: "2026-11-20" });
    expect((await call(ed, "/alert-states/servicio_vencido:abc", undefined, "DELETE")).status).toBe(204);
    expect((await board(ed)).alertStates.find((a: Any) => a.key === "servicio_vencido:abc")).toBeUndefined();
  });

  it("el calendario del laboratorio se guarda y valida", async () => {
    const ed = await login("clave-editor");
    const bad = await call(ed, "/settings/calendar", { workdays: [1, 2, 3, 4, 5], start: "18:00", end: "09:00", closures: [] }, "PUT");
    expect(bad.status).toBe(422);
    const ok = await call(ed, "/settings/calendar", { workdays: [1, 2, 3, 4, 5, 6], start: "08:00", end: "17:00", closures: [{ from: "2026-12-21", to: "2026-12-31", name: "Vacaciones" }] }, "PUT");
    expect(ok.status).toBe(200);
    expect((await board(ed)).settings.calendar.closures[0].name).toBe("Vacaciones");
  });
});

describe("catálogos", () => {
  it("el catálogo de servicios arranca con las pruebas de la plataforma y da la norma a los servicios nuevos", async () => {
    const ed = await login("clave-editor");
    const b = await board(ed);
    const flame = b.serviceCatalog.find((c: Any) => c.name === "Flamabilidad Horizontal");
    expect(flame).toMatchObject({ conditioningHours: 24, conditioningMaxHours: 168, active: true, price: null });
    const std = await data(await call(ed, "/standards", { code: "NORMA-92", version: "2020", title: "Norma de prueba" }));
    expect((await call(ed, "/standards", { code: "norma-92", version: "2020" })).status).toBe(422);
    const ftir = b.serviceCatalog.find((c: Any) => c.name === "FTIR");
    await call(ed, `/service-catalog/${ftir.id}`, { standardId: std.id, businessDays: 6 }, "PATCH");
    expect((await call(ed, `/standards/${std.id}`, undefined, "DELETE")).status).toBe(422);
    const q = await data(await call(ed, "/quotes", { number: "C92.1", client: "Cliente 92", items: [{ test: "FTIR", quantity: 1 }] }));
    await call(ed, `/quotes/${q.id}/status-changes`, { stage: "aceptada" });
    const svc = (await board(ed)).samples.find((s: Any) => s.quoteId === q.id);
    expect(svc).toMatchObject({ standard: "NORMA-92", standardVersion: "2020", businessDays: 6 });
    expect((await call(ed, "/service-catalog", { name: "ftir" })).status).toBe(422);
  });
});

describe("reglas de planificación (sin servidor)", () => {
  const eq = { id: "e1", name: "Cámara", capacity: 2, status: "operativo" };
  const it2 = (id: string, a: string, b: string, extra: Any = {}) => ({ id, kind: "acondicionamiento", equipmentId: "e1", startsAt: a, endsAt: b, status: "programada", slots: null, continuous: true, effortMinutes: null, ...extra });

  it("sobrecupo: tres muestras en una cámara de dos lugares; las que se tocan en el borde no cuentan", () => {
    const schedule = [
      it2("a", "2026-11-02T10:00:00Z", "2026-11-03T10:00:00Z"),
      it2("b", "2026-11-02T12:00:00Z", "2026-11-03T12:00:00Z"),
      it2("c", "2026-11-03T10:00:00Z", "2026-11-04T10:00:00Z"),
    ];
    expect(overloads({ equipment: [eq], schedule })).toHaveLength(0);
    const more = [...schedule, it2("d", "2026-11-02T20:00:00Z", "2026-11-02T22:00:00Z")];
    const o = overloads({ equipment: [eq], schedule: more });
    expect(o).toHaveLength(1);
    expect(o[0]).toMatchObject({ used: 3, capacity: 2 });
    expect([...o[0]!.itemIds].sort()).toEqual(["a", "b", "d"]);
    const occ = dailyOccupancy(eq, more, ["2026-11-02"]);
    expect(occ[0]!.maxUsed).toBe(3);
  });

  it("tiempo continuo, efectivo del consultor, de equipo y espera administrativa", () => {
    configureCalendar({ workdays: [1, 2, 3, 4, 5], closures: [] });
    const cal = { start: "09:00", end: "18:00" };
    const s = {
      id: "s1", stage: "prueba",
      history: [
        { stage: "pendiente_material", at: "2026-11-02T10:00:00Z" },
        { stage: "material_recibido", at: "2026-11-03T10:00:00Z" },
        { stage: "prueba", at: "2026-11-04T10:00:00Z" },
      ],
    };
    const schedule = [
      it2("a", "2026-11-04T10:00:00Z", "2026-11-06T10:00:00Z", { serviceId: "s1" }),
      { ...it2("b", "2026-11-06T10:00:00Z", "2026-11-06T12:00:00Z", { serviceId: "s1", kind: "ensayo", continuous: false, effortMinutes: 45 }) },
    ];
    const t = timeBreakdown(CATALOG, { schedule }, s, cal, Date.parse("2026-11-06T12:00:00Z"));
    expect(t.continuous).toBe(48);
    expect(t.effort).toBe(0.75);
    expect(t.equipment).toBe(50);
    expect(t.wait).toBe(24);
    expect(workHoursBetween("2026-11-07T00:00:00", "2026-11-09T00:00:00", cal)).toBe(0); // fin de semana
  });

  it("los cierres del laboratorio son días inhábiles", () => {
    configureCalendar({ workdays: [1, 2, 3, 4, 5], closures: [{ from: "2026-12-21", to: "2026-12-31", name: "Vacaciones" }] });
    expect(isBusinessDay(new Date(2026, 11, 22))).toBe(false);
    expect(isBusinessDay(new Date(2027, 0, 4))).toBe(true);
    configureCalendar(null);
    expect(isBusinessDay(new Date(2026, 11, 22))).toBe(true);
  });

  it("alertas: una por condición, con su clave; pospuestas, descartadas y con tarea se apartan", () => {
    const now = Date.parse("2026-11-10T12:00:00Z");
    const data = {
      quotes: [{ id: "q1", number: "C1", client: "X", stage: "enviada", statusSince: "2026-10-01T10:00:00Z", history: [{ stage: "enviada", at: "2026-10-01T10:00:00Z" }] }],
      samples: [
        { id: "s1", quote: "C1", itemNo: "1", test: "FTIR", stage: "revision", stageSince: "2026-11-05T10:00:00Z", dueOn: "2026-11-05", adminByMe: true, testByMe: true, history: [] },
        { id: "s2", quote: "C1", itemNo: "2", test: "FTIR", stage: "probetas", stageSince: "2026-11-01T10:00:00Z", dueOn: null, history: [] },
      ],
      schedule: [], equipment: [{ id: "e1", name: "Horno", status: "operativo", nextCalibrationOn: "2026-11-01" }], tasks: [], labSamples: [], comments: [], activities: [], purchaseOrders: [], serviceCatalog: [],
    };
    const alerts: Any[] = buildAlerts(CATALOG, data, {}, now, { norm });
    const keys = alerts.map((a) => a.key);
    expect(keys).toEqual(expect.arrayContaining(["cot_sin_respuesta:q1", "servicio_vencido:s1", "informe_por_revisar:s1", "probetas_listas:s2", "calibracion:e1"]));
    expect(new Set(keys).size).toBe(keys.length);
    expect(alerts.find((a) => a.key === "informe_por_revisar:s1")!.waitingOn).toBe("otro_consultor");
    expect(alerts.find((a) => a.key === "calibracion:e1")!.priority).toBe("alta");
    // Apagar una regla o cambiar su umbral desde Configuración.
    const off: Any[] = buildAlerts(CATALOG, data, { alerts: { probetas_listas: { on: false }, cot_sin_respuesta: { days: 60 } } }, now, { norm });
    expect(off.some((a) => a.rule === "probetas_listas" || a.rule === "cot_sin_respuesta")).toBe(false);
    const sorted = sortAlerts(alerts, [
      { key: "probetas_listas:s2", status: "pospuesta", until: "2026-11-12" },
      { key: "calibracion:e1", status: "descartada", until: null },
    ], [{ id: "t", alertKey: "servicio_vencido:s1", status: "abierta" }], now) as { active: Any[]; snoozed: Any[]; dismissed: Any[]; tasked: Any[] };
    expect(sorted.snoozed.map((a) => a.key)).toEqual(["probetas_listas:s2"]);
    expect(sorted.dismissed.map((a) => a.key)).toEqual(["calibracion:e1"]);
    expect(sorted.tasked.map((a) => a.key)).toEqual(["servicio_vencido:s1"]);
    expect(sorted.active.some((a) => a.key === "cot_sin_respuesta:q1")).toBe(true);
    // Pasada la fecha de posponer, vuelve.
    expect((sortAlerts(alerts, [{ key: "probetas_listas:s2", status: "pospuesta", until: "2026-11-10" }], [], now) as Record<string, Any[]>).active!.some((a) => a.key === "probetas_listas:s2")).toBe(true);
  });
});
