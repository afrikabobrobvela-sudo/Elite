import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { dashboardCards, equipmentUse, operationalIndicators, productivity, serviceFacts } from "../public/js/analytics-model.js";
import { CATALOG } from "../src/catalog";

const BASE = "https://elite.test/api/v1";
const worker = (exports as unknown as { default: Fetcher }).default;

async function login(password: string): Promise<string> {
  const res = await worker.fetch(`${BASE}/session`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
  return (res.headers.get("Set-Cookie") ?? "").split(";")[0]!;
}
const call = (cookie: string, path: string, body?: unknown, method = body ? "POST" : "GET") =>
  worker.fetch(`${BASE}${path}`, { method, headers: { "Content-Type": "application/json", Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
type Any = Record<string, any>;
const data = async (res: Response) => ((await res.json()) as { data: Any }).data;
const cat = CATALOG as unknown as Any;

const h = (stage: string, at: string) => ({ stage, at });

describe("registro de tiempo", () => {
  it("el bloque ligado a un servicio toma su cotización y su cliente; pausar y reanudar", async () => {
    const ed = await login("clave-editor");
    const q = await data(await call(ed, "/quotes", { number: "C95.1", client: "Cliente Noventa y Cinco", items: [{ test: "FTIR", quantity: 1 }] }));
    const svc = await data(await call(ed, "/samples", { quote: "C95.1", quoteId: q.id, client: "Cliente Noventa y Cinco", test: "FTIR" }));
    const a = await data(await call(ed, "/activities", { type: "prueba", sampleId: svc.id, consultant: "Consultor A" }));
    expect(a.quoteId).toBe(q.id);
    expect(a.consultant).toBe("Consultor A");
    const quote = await data(await call(ed, `/quotes/${q.id}`));
    expect(a.clientId).toBe(quote.clientId ?? null);
    const p = await data(await call(ed, `/activities/${a.id}`, { endedAt: new Date().toISOString(), paused: true }, "PATCH"));
    expect(p.paused).toBe(true);
    const bad = await call(ed, "/activities", { type: "prueba", labSampleId: "no-existe" });
    expect(bad.status).toBe(422);
    const cats = await call(ed, "/activities", { type: "plataformas", startedAt: "2026-11-02T15:00:00.000Z", endedAt: "2026-11-02T16:00:00.000Z" });
    expect(cats.status).toBe(201);
  });
});

describe("indicadores", () => {
  const services: Any[] = [
    { id: "s1", stage: "entregado", client: "A", consultant: "Ana", test: "FTIR", standard: "ASTM E1252", dueOn: "2026-11-10", finishedAt: "2026-11-09T18:00:00Z",
      history: [h("recibido", "2026-11-02T15:00:00Z"), h("pendiente_informe", "2026-11-04T15:00:00Z"), h("revision", "2026-11-05T15:00:00Z"), h("informe_terminado", "2026-11-06T15:00:00Z"), h("entregado", "2026-11-09T18:00:00Z")] },
    { id: "s2", stage: "entregado", client: "B", consultant: "Ana", test: "FTIR", dueOn: "2026-11-05",
      history: [h("pendiente_material", "2026-10-20T15:00:00Z"), h("recibido", "2026-11-03T15:00:00Z"), h("informe_terminado", "2026-11-10T15:00:00Z"), h("entregado", "2026-11-12T15:00:00Z")] },
    { id: "s3", stage: "pendiente_material", client: "A", consultant: "Luis", test: "Olor", dueOn: "2026-11-01", history: [h("pendiente_material", "2026-10-25T15:00:00Z")] },
    { id: "s4", stage: "revision", client: "B", consultant: "Ana", test: "Olor", dueOn: "2026-11-17", history: [h("revision", "2026-11-14T15:00:00Z")] },
  ];
  const now = Date.parse("2026-11-16T12:00:00Z");

  it("fechas reales, cumplimiento, tiempos y causa de retraso", () => {
    const f1 = serviceFacts(cat, services[0], now);
    expect(f1.finished).toBe("2026-11-09");
    expect(f1.compliance).toBe("anticipado");
    expect(f1.executionDays).toBe(4); // 2 → 6 de noviembre, días hábiles
    const f2 = serviceFacts(cat, services[1], now);
    expect(f2.compliance).toBe("fuera");
    expect(f2.cause).toBe("pendiente_material");
    expect(serviceFacts(cat, services[2], now).compliance).toBe("vencido");
  });

  it("indicadores operativos con los registros que los originan", () => {
    const r = operationalIndicators(cat, { samples: services }, { from: "2026-11-01", to: "2026-11-30", status: "finalizados" }, now);
    expect(r.total).toBe(2);
    expect(r.compliance.rate).toBe(0.5);
    expect(r.compliance.late).toEqual(["s2"]);
    expect(r.byTest[0]).toMatchObject({ label: "FTIR", value: 2, ids: ["s1", "s2"] });
    expect(r.stopped.material).toEqual(["s3"]);
    expect(r.delayCauses[0]?.label).toBe("Pendiente de material");
    const open = operationalIndicators(cat, { samples: services }, { status: "en_proceso", consultant: "ana" }, now);
    expect(open.total).toBe(1);
  });

  it("productividad solo con el tiempo registrado, por grupo, cliente y periodo", () => {
    const d = {
      samples: services, clients: [{ id: "c1", name: "Cliente A" }], quotes: [{ id: "q1", clientId: "c1", number: "C1" }], reports: [], schedule: [
        { id: "x", kind: "acondicionamiento", continuous: true, startsAt: "2026-11-16T13:00:00Z", endsAt: "2026-11-20T13:00:00Z", responsible: "Ana", status: "programada" },
        { id: "y", kind: "ensayo", continuous: false, effortMinutes: 90, startsAt: "2026-11-17T13:00:00Z", endsAt: "2026-11-17T16:00:00Z", responsible: "Ana", status: "programada" },
      ],
      activities: [
        { id: "a1", type: "cotizacion", startedAt: "2026-11-10T15:00:00Z", endedAt: "2026-11-10T17:00:00Z", quoteId: "q1", consultant: "Ana" },
        { id: "a2", type: "prueba", startedAt: "2026-11-11T15:00:00Z", endedAt: "2026-11-11T16:00:00Z", consultant: "Ana" },
        { id: "a3", type: "recibo", startedAt: "2026-11-11T17:00:00Z", endedAt: "2026-11-11T17:30:00Z", consultant: "Luis" },
      ],
    };
    const p = productivity(cat, d, { from: "2026-11-09", to: "2026-11-15", consultant: "Ana" }, now);
    expect(p.totalMs).toBe(3 * 36e5);
    expect(p.byGroup.map((g) => g.key)).toEqual(["comercial", "tecnico"]);
    expect(p.byClient[0]).toMatchObject({ label: "Cliente A", ms: 2 * 36e5 });
    expect(p.counts.finished).toEqual(["s1", "s2"]);
    expect(p.compliance.rate).toBe(0.5);
    // Lo que corre solo no es carga del consultor; el ensayo programado sí (90 min).
    expect(p.workload.find((w) => w.label === "Ana")?.plannedHours).toBe(1.5);
  });

  it("tarjetas del tablero y ocupación de equipos", () => {
    const c = dashboardCards(cat, { samples: services, quotes: [{ id: "q1", stage: "enviada" }, { id: "q2", stage: "oc_recibida" }] },
      { mine: () => true, followUpDue: () => false, attention: [] }, now);
    expect(c.cot_abiertas).toEqual(["q1"]);
    expect(c.cot_con_oc).toEqual(["q2"]);
    expect(c.svc_sin_material).toEqual(["s3"]);
    expect(c.svc_vencidos).toEqual(["s3"]);
    expect(c.inf_revision).toEqual(["s4"]);
    expect(c.svc_por_vencer).toEqual(["s4"]);
    expect(c.svc_finalizados_mes).toEqual(["s1", "s2"]);
    const use = equipmentUse({ equipment: [{ id: "e", name: "Horno", capacity: 2, status: "operativo" }], schedule: [{ equipmentId: "e", startsAt: "2026-11-01T00:00:00Z", endsAt: "2026-11-02T00:00:00Z", status: "programada" }] }, "2026-11-01", "2026-11-01");
    expect(use[0]?.value).toBeCloseTo(0.5, 1);
  });
});
