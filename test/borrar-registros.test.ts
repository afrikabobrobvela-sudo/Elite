import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { KEPT_TABLES, RECORD_TABLES } from "../src/reset";

const BASE = "https://elite.test/api/v1";
const worker = (exports as unknown as { default: Fetcher }).default;
const DB = (env as unknown as { DB: D1Database }).DB;

async function login(password: string): Promise<string> {
  const res = await worker.fetch(`${BASE}/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
  return (res.headers.get("Set-Cookie") ?? "").split(";")[0]!;
}
const call = (cookie: string, path: string, body?: unknown, method = body ? "POST" : "GET") =>
  worker.fetch(`${BASE}${path}`, { method, headers: { "Content-Type": "application/json", Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const data = async (res: Response) => ((await res.json()) as { data: any }).data;

describe("borrar todos los registros", () => {
  it("cubre todas las tablas de la base: cada una es registro o se conserva", async () => {
    const all = (await DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'").all<{ name: string }>()).results.map((r) => r.name);
    expect([...all].sort()).toEqual([...RECORD_TABLES, ...KEPT_TABLES].sort());
  });

  it("solo el editor, con BORRAR escrito; deja catálogos y configuración", async () => {
    const ed = await login("clave-editor");
    const viewer = await login("clave-del-jefe");
    const q = await data(await call(ed, "/quotes", { number: "C99.1", client: "Cliente 99" }));
    await call(ed, "/samples", { quote: "C99.1", quoteId: q.id, client: "Cliente 99", test: "Densidad" });
    await call(ed, "/activities", { type: "cotizacion", startedAt: "2026-11-02T15:00:00.000Z", endedAt: "2026-11-02T16:00:00.000Z" });
    await call(ed, "/equipment", { name: "Cámara 99", code: "EQ-99", capacity: 1 });
    await call(ed, "/settings/rules", { vobo_antes_de_maquinar: "off" }, "PUT");
    const catalogBefore = (await DB.prepare("SELECT COUNT(*) AS n FROM service_catalog").first<{ n: number }>())!.n;

    expect((await call(viewer, "/records-wipe", { confirm: "BORRAR" })).status).toBe(403);
    expect((await call(ed, "/records-wipe", { confirm: "borrar" })).status).toBe(422);
    const counts = await data(await call(ed, "/records-count"));
    expect(counts.quotes).toBeGreaterThan(0);

    const res = await data(await call(ed, "/records-wipe", { confirm: "BORRAR" }));
    expect(res.total).toBeGreaterThan(0);
    expect(res.restoreAt).toMatch(/^\d{4}-\d\d-\d\dT/);

    const after = await data(await call(ed, "/records-count"));
    for (const t of RECORD_TABLES) expect(after[t], t).toBe(t === "change_log" ? 1 : 0);
    const b = await data(await call(ed, "/board"));
    expect(b.samples).toHaveLength(0);
    expect(b.quotes).toHaveLength(0);
    expect(b.settings.rules.vobo_antes_de_maquinar).toBe("off");
    expect(b.settings.last_wipe.at).toBe(res.restoreAt);
    expect((await DB.prepare("SELECT COUNT(*) AS n FROM equipment WHERE code = 'EQ-99'").first<{ n: number }>())!.n).toBe(1);
    expect((await DB.prepare("SELECT COUNT(*) AS n FROM service_catalog").first<{ n: number }>())!.n).toBe(catalogBefore);
    // Se puede volver a capturar enseguida.
    expect((await call(ed, "/quotes", { number: "C99.2", client: "Cliente 99" })).status).toBe(201);
  });
});
