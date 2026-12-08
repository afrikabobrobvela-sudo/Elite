import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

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

const api = (cookie: string, path: string, body?: unknown, method = body ? "POST" : "GET") =>
  worker.fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: body ? JSON.stringify(body) : undefined,
  });

const row = (n: number, item: string, code: string, extra: Record<string, unknown> = {}) => ({
  row: n,
  quoteNumber: "C99.001",
  client: "Cliente de prueba",
  fields: { itemNo: item, code, description: `Servicio ${item}`, quantity: 2, ...extra },
});

describe("control maestro de servicios", () => {
  it("el catálogo trae las columnas y los estados", async () => {
    const res = await worker.fetch(`${BASE}/catalog`);
    const { data } = (await res.json()) as { data: Record<string, { key: string }[]> };
    expect(data.serviceFields!.map((f) => f.key)).toContain("reportNo");
    expect(data.paymentStatuses!.map((f) => f.key)).toContain("pagado");
  });

  it("guarda los campos nuevos y registra cada cambio en el historial", async () => {
    const ed = await login("clave-editor");
    const created = (await (await api(ed, "/samples", { code: "M99.1", quote: "C99.000", adminByMe: false })).json()) as { data: { id: string } };
    const id = created.data.id;
    const res = await api(ed, `/samples/${id}`, { reportNo: "RS99.1", paymentStatus: "pagado", notes: "ok" }, "PATCH");
    expect(res.status).toBe(200);
    const s = ((await res.json()) as { data: Record<string, unknown> }).data;
    expect(s).toMatchObject({ reportNo: "RS99.1", paymentStatus: "pagado", notes: "ok", stage: "recibido" });
    const log = ((await (await api(ed, `/samples/${id}/changes`)).json()) as { data: { field: string; newValue: string }[] }).data;
    expect(log.map((l) => l.field).sort()).toEqual(["notes", "paymentStatus", "reportNo"]);
    // Un valor igual al actual no se registra.
    await api(ed, `/samples/${id}`, { notes: "ok" }, "PATCH");
    expect(((await (await api(ed, `/samples/${id}/changes`)).json()) as { data: unknown[] }).data).toHaveLength(3);
  });

  it("rechaza un estado que no está en la lista", async () => {
    const ed = await login("clave-editor");
    const res = await api(ed, "/samples", { code: "M99.2", paymentStatus: "regalado" });
    expect(res.status).toBe(422);
  });

  it("actualiza varios servicios a la vez", async () => {
    const ed = await login("clave-editor");
    const ids: string[] = [];
    for (const code of ["M99.3", "M99.4"]) {
      ids.push(((await (await api(ed, "/samples", { code, adminByMe: false })).json()) as { data: { id: string } }).data.id);
    }
    const res = await api(ed, "/samples/bulk", { ids, fields: { poStatus: "recibida" }, stage: "acondicionando" });
    expect(((await res.json()) as { data: { updated: number } }).data.updated).toBe(2);
    for (const id of ids) {
      const s = ((await (await api(ed, `/samples/${id}`)).json()) as { data: Record<string, unknown> }).data;
      expect(s).toMatchObject({ poStatus: "recibida", stage: "acondicionando" });
    }
  });

  it("el jefe no puede importar ni editar en masa", async () => {
    const viewer = await login("clave-del-jefe");
    expect((await api(viewer, "/samples/bulk", { ids: ["x"], fields: { notes: "a" } })).status).toBe(403);
    expect((await api(viewer, "/imports", { fileName: "a.xlsx", sheet: "Hoja", rows: [row(2, "1", "M1")] })).status).toBe(403);
  });

  it("importa sin duplicar y al reimportar solo llena campos vacíos", async () => {
    const ed = await login("clave-editor");
    const first = { fileName: "Pendientes.xlsx", sheet: "Ensayos", rows: [row(2, "1", "M99.10"), row(3, "2", "M99.11", { needsReview: true })] };
    const r1 = ((await (await api(ed, "/imports", first)).json()) as { data: { created: number; review: number } }).data;
    expect(r1).toMatchObject({ created: 2, review: 1 });

    // Mismo archivo otra vez: nada nuevo.
    const r2 = ((await (await api(ed, "/imports", first)).json()) as { data: { created: number; skipped: number } }).data;
    expect(r2).toMatchObject({ created: 0, skipped: 2 });

    // Reimportar con un dato nuevo y uno distinto: se llena el vacío, el existente no se toca.
    const again = { ...first, updateExisting: true, rows: [row(2, "1", "M99.10", { reportNo: "RS99.10", description: "Otra cosa" })] };
    const r3 = ((await (await api(ed, "/imports", again)).json()) as { data: { updated: number; rows: { sampleId: string }[] } }).data;
    expect(r3.updated).toBe(1);
    const s = ((await (await api(ed, `/samples/${r3.rows[0]!.sampleId}`)).json()) as { data: Record<string, unknown> }).data;
    expect(s).toMatchObject({ reportNo: "RS99.10", description: "Servicio 1", quote: "C99.001", source: "Pendientes.xlsx · Ensayos · fila 2" });
  });
});
