import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { nextStage } from "../public/js/model.js";
import { CATALOG } from "../src/catalog";

const BASE = "https://elite.test/api/v1";
const worker = (exports as unknown as { default: Fetcher }).default;
async function login(password: string): Promise<string> {
  const res = await worker.fetch(`${BASE}/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
  return (res.headers.get("Set-Cookie") ?? "").split(";")[0]!;
}
const call = (cookie: string, path: string, body?: unknown, method = body ? "POST" : "GET") =>
  worker.fetch(`${BASE}${path}`, { method, headers: { "Content-Type": "application/json", Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const data = async (res: Response) => ((await res.json()) as { data: any }).data;

describe("ensayos sin acondicionamiento", () => {
  it("con 'no lleva' se saltan las tres etapas de acondicionamiento", () => {
    const s = { stage: "recibido", adminByMe: false, conditioning: "no" };
    expect(nextStage(CATALOG, s)?.key).toBe("pendiente_ensayo");
    expect(nextStage(CATALOG, { ...s, conditioning: "" })?.key).toBe("pendiente_acond");
  });

  it("un servicio nuevo del mismo ensayo toma lo último que se indicó", async () => {
    const ed = await login("clave-editor");
    const a = await data(await call(ed, "/samples", { code: "M26.701", test: "Ensayo Sin Acond", adminByMe: false, conditioning: "no" }));
    expect(a.conditioning).toBe("no");
    const b = await data(await call(ed, "/samples", { code: "M26.702", test: "ensayo sin acond", adminByMe: false }));
    expect(b.conditioning).toBe("no");
    // Lo que se indica explícitamente manda.
    const c = await data(await call(ed, "/samples", { code: "M26.703", test: "Ensayo Sin Acond", adminByMe: false, conditioning: "si" }));
    expect(c.conditioning).toBe("si");
    // Un ensayo sin antecedentes queda sin indicar (lleva).
    const d = await data(await call(ed, "/samples", { code: "M26.704", test: "Otro ensayo nuevo", adminByMe: false }));
    expect(d.conditioning).toBe("");
    // Cambiar el ensayo de uno sin indicar también lo toma.
    const e = await data(await call(ed, `/samples/${d.id}`, { test: "Ensayo Sin Acond" }, "PATCH"));
    expect(e.conditioning).toBe("si");
  });
});
