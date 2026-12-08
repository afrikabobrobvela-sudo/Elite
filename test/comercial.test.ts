import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { commercialIndicators, clientSegments } from "../public/js/commercial-model.js";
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
const quote = async (ed: string, fields: Any) => data(await call(ed, "/quotes", fields));

describe("etapas comerciales", () => {
  it("el estado de antes sigue funcionando y toma su etapa", async () => {
    const ed = await login("clave-editor");
    const q = await quote(ed, { number: "C80.1", client: "Cliente Prueba 80" });
    expect(q.status).toBe("elaboracion");
    expect(q.stage).toBe("elaboracion");
    const moved = await data(await call(ed, `/quotes/${q.id}/status-changes`, { status: "comprada" }));
    expect(moved.stage).toBe("oc_recibida");
    expect(moved.status).toBe("comprada");
    expect(moved.poReceivedAt).toBeTruthy();
  });

  it("una etapa nueva guarda su grupo y llena el envío y la aceptación", async () => {
    const ed = await login("clave-editor");
    const q = await quote(ed, { number: "C81.1", client: "Cliente Prueba 81", stage: "solicitud" });
    expect(q.requestedAt).toBeTruthy();
    let m = await data(await call(ed, `/quotes/${q.id}/status-changes`, { stage: "enviada" }));
    expect(m.sentAt).toBeTruthy();
    m = await data(await call(ed, `/quotes/${q.id}/status-changes`, { stage: "negociacion" }));
    expect(m.status).toBe("seguimiento");
    m = await data(await call(ed, `/quotes/${q.id}/status-changes`, { stage: "pendiente_oc" }));
    expect(m.status).toBe("comprada");
    expect(m.acceptedAt).toBeTruthy();
    expect(m.poReceivedAt).toBeNull();
    expect(m.history.map((h: Any) => h.stage)).toEqual(["solicitud", "enviada", "negociacion", "pendiente_oc"]);
  });

  it("al aceptarse crea los servicios de sus partidas una sola vez", async () => {
    const ed = await login("clave-editor");
    const q = await quote(ed, { number: "C82.1", client: "Cliente Prueba 82", items: [{ test: "FTIR", quantity: 2 }, { test: "Olor", quantity: 1 }] });
    const res = await call(ed, `/quotes/${q.id}/status-changes`, { stage: "aceptada" });
    expect(((await res.json()) as Any).meta.servicesCreated).toBe(2);
    await call(ed, `/quotes/${q.id}/status-changes`, { stage: "negociacion" });
    await call(ed, `/quotes/${q.id}/status-changes`, { stage: "aceptada" });
    const services = (await board(ed)).samples.filter((s: Any) => s.quoteId === q.id);
    expect(services).toHaveLength(2);
    expect(services.every((s: Any) => s.stage === "pendiente_oc" && s.poStatus === "pendiente")).toBe(true);
  });
});

describe("clientes", () => {
  it("crea la ficha del cliente con el nombre capturado y la reutiliza sin distinguir acentos", async () => {
    const ed = await login("clave-editor");
    const a = await quote(ed, { number: "C83.1", client: "Polímeros Ejemplo" });
    const b = await quote(ed, { number: "C83.2", client: "  POLIMEROS ejemplo " });
    expect(a.clientId).toBeTruthy();
    expect(b.clientId).toBe(a.clientId);
    const all = await board(ed);
    expect(all.clients.filter((c: Any) => c.id === a.clientId)).toHaveLength(1);
  });

  it("al renombrar el cliente cambia el nombre en sus cotizaciones y servicios, con historial", async () => {
    const ed = await login("clave-editor");
    const q = await quote(ed, { number: "C84.1", client: "Cliente Viejo 84" });
    const s = await data(await call(ed, "/samples", { quote: "C84.1", client: "Cliente Viejo 84" }));
    const res = await call(ed, `/clients/${q.clientId}`, { name: "Cliente Nuevo 84", tradeName: "CN84" }, "PATCH");
    expect(res.status).toBe(200);
    const all = await board(ed);
    expect(all.quotes.find((x: Any) => x.id === q.id).client).toBe("Cliente Nuevo 84");
    expect(all.samples.find((x: Any) => x.id === s.id).client).toBe("Cliente Nuevo 84");
    const log = await data(await call(ed, `/samples/${s.id}/changes`));
    expect(log.some((c: Any) => c.field === "client" && c.newValue === "Cliente Nuevo 84")).toBe(true);
  });

  it("no deja dos clientes con el mismo nombre ni quitar uno con cotizaciones", async () => {
    const ed = await login("clave-editor");
    const q = await quote(ed, { number: "C85.1", client: "Cliente 85" });
    expect((await call(ed, "/clients", { name: "cliente 85" })).status).toBe(422);
    expect((await call(ed, `/clients/${q.clientId}`, undefined, "DELETE")).status).toBe(422);
    const free = await data(await call(ed, "/clients", { name: "Cliente 85 sin uso" }));
    expect((await call(ed, `/clients/${free.id}`, undefined, "DELETE")).status).toBe(204);
  });

  it("al elegir la ficha en la cotización toma su nombre; el contacto debe ser de ese cliente", async () => {
    const ed = await login("clave-editor");
    const c1 = await data(await call(ed, "/clients", { name: "Cliente 86 A" }));
    const c2 = await data(await call(ed, "/clients", { name: "Cliente 86 B" }));
    const k = await data(await call(ed, "/contacts", { clientId: c2.id, name: "Contacto B", email: "b@example.com" }));
    const q = await quote(ed, { number: "C86.1", clientId: c1.id });
    expect(q.client).toBe("Cliente 86 A");
    expect((await call(ed, `/quotes/${q.id}`, { contactId: k.id }, "PATCH")).status).toBe(422);
    const ok = await data(await call(ed, `/quotes/${q.id}`, { clientId: c2.id, contactId: k.id }, "PATCH"));
    expect(ok.client).toBe("Cliente 86 B");
    expect(ok.contactId).toBe(k.id);
  });
});

describe("órdenes de compra y facturación", () => {
  it("registrar la OC mueve la cotización y libera los servicios que la esperaban", async () => {
    const ed = await login("clave-editor");
    const q = await quote(ed, { number: "C87.1", client: "Cliente 87", items: [{ test: "FTIR", quantity: 1 }], currency: "MXN" });
    await call(ed, `/quotes/${q.id}/status-changes`, { stage: "pendiente_oc" });
    const po = await data(await call(ed, "/purchase-orders", { quoteId: q.id, number: "OC-87", amount: 1000 }));
    expect(po.clientId).toBe(q.clientId);
    expect(po.currency).toBe("MXN");
    const all = await board(ed);
    const after = all.quotes.find((x: Any) => x.id === q.id);
    expect(after.stage).toBe("oc_recibida");
    expect(after.poNumber).toBe("OC-87");
    const svc = all.samples.find((x: Any) => x.quoteId === q.id);
    expect(svc.poStatus).toBe("recibida");
    expect(svc.stage).toBe("pendiente_material");
  });

  it("una cotización cerrada no se reabre al registrar una OC; facturas y pagos toman la cotización de la OC", async () => {
    const ed = await login("clave-editor");
    const q = await quote(ed, { number: "C88.1", client: "Cliente 88" });
    await call(ed, `/quotes/${q.id}/status-changes`, { stage: "cancelada" });
    const po = await data(await call(ed, "/purchase-orders", { quoteId: q.id, number: "OC-88" }));
    expect((await board(ed)).quotes.find((x: Any) => x.id === q.id).stage).toBe("cancelada");
    const f = await data(await call(ed, "/billing", { kind: "factura", purchaseOrderId: po.id, number: "F-1", amount: 500 }));
    expect(f.quoteId).toBe(q.id);
    expect(f.clientId).toBe(q.clientId);
    expect((await call(ed, "/billing", { number: "sin tipo" })).status).toBe(422);
  });
});

describe("indicadores comerciales", () => {
  const ev = (stage: string, at: string) => ({ stage, at });
  const q = (id: string, history: Any[], extra: Any = {}) => ({
    id, number: id, client: "X", clientId: "c1", currency: "MXN", amount: 100, amountAccepted: null, items: [], consultant: "", salesRep: "",
    stage: history.at(-1)!.stage, statusSince: history.at(-1)!.at, history, sentAt: null, acceptedAt: null, requestedAt: null, createdAt: history[0]!.at, ...extra,
  });
  const quotes = [
    q("A", [ev("elaboracion", "2026-01-05T10:00:00Z"), ev("enviada", "2026-01-07T10:00:00Z"), ev("aceptada", "2026-01-12T10:00:00Z")], { amountAccepted: 90 }),
    q("B", [ev("elaboracion", "2026-01-06T10:00:00Z"), ev("enviada", "2026-01-08T10:00:00Z"), ev("rechazada", "2026-01-10T10:00:00Z")]),
    q("C", [ev("elaboracion", "2026-01-09T10:00:00Z"), ev("enviada", "2026-01-10T10:00:00Z")]),
    q("D", [ev("solicitud", "2026-01-20T10:00:00Z")]),
  ];
  const range = { from: "2026-01-01", to: "2026-02-01" };

  it("cuenta elaboradas, enviadas, aceptadas, rechazadas y pendientes con su criterio", () => {
    const k = commercialIndicators(CATALOG, { quotes, purchaseOrders: [], billing: [] }, range, "MXN", new Date("2026-01-25T00:00:00Z"));
    expect(k.counts).toMatchObject({ elaboradas: 3, enviadas: 3, aceptadas: 1, rechazadas: 1, pendientes: 1 });
    expect(k.acceptanceRate).toBeCloseTo(0.5);
    expect(k.amounts.quoted).toBe(300);
    expect(k.amounts.accepted).toBe(90);
    expect(k.amounts.pending).toBe(100);
    expect(k.avgElaborationDays).toBeCloseTo(5 / 3);
    expect(k.avgResponseDays).toBeCloseTo(3.5);
  });

  it("clasifica clientes nuevos, recurrentes, inactivos y con oportunidad", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const qs = [
      q("N", [ev("enviada", "2026-11-20T10:00:00Z")], { clientId: "nuevo" }),
      q("R1", [ev("aceptada", "2026-03-01T10:00:00Z")], { clientId: "rec" }),
      q("R2", [ev("aceptada", "2026-10-01T10:00:00Z")], { clientId: "rec" }),
      q("I", [ev("aceptada", "2025-01-01T10:00:00Z")], { clientId: "inactivo" }),
    ];
    const seg = clientSegments(CATALOG, { quotes: qs, samples: [], comments: [] }, now);
    expect(seg.get("nuevo")).toMatchObject({ isNew: true, opportunity: true, inactive: false });
    expect(seg.get("rec")).toMatchObject({ recurring: true, isNew: false });
    expect(seg.get("inactivo")).toMatchObject({ inactive: true });
  });
});
