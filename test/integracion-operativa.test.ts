import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import * as model from "../public/js/model.js";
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
const service = async (ed: string, fields: Any) => data(await call(ed, "/samples", fields));

describe("muestras físicas vinculadas a servicios", () => {
  it("el ID de muestra de un servicio crea la muestra y otra partida la reutiliza sin duplicarla", async () => {
    const ed = await login("clave-editor");
    const a = await service(ed, { quote: "C70.1", itemNo: "1", code: "M70.1" });
    const b = await service(ed, { quote: "C70.1", itemNo: "2" });
    const res = await call(ed, `/samples/${b.id}`, { code: "M70.1, M70.2" }, "PATCH");
    expect(res.status).toBe(200);
    expect((await data(res)).code).toBe("M70.1, M70.2");
    const all = await board(ed);
    const m1 = all.labSamples.filter((x: Any) => x.code === "M70.1");
    expect(m1).toHaveLength(1);
    expect(m1[0].serviceIds.sort()).toEqual([a.id, b.id].sort());
    expect(all.labSamples.find((x: Any) => x.code === "M70.2").serviceIds).toEqual([b.id]);
  });

  it("al renombrar la muestra cambia el ID en todos sus servicios, con historial", async () => {
    const ed = await login("clave-editor");
    const s = await service(ed, { quote: "C71.1", code: "M71.1" });
    const sample = (await board(ed)).labSamples.find((x: Any) => x.code === "M71.1");
    const res = await call(ed, `/lab-samples/${sample.id}`, { code: "M71.9", location: "Anaquel 3" }, "PATCH");
    expect(res.status).toBe(200);
    const after = (await board(ed)).samples.find((x: Any) => x.id === s.id);
    expect(after.code).toBe("M71.9");
    const log = await data(await call(ed, `/samples/${s.id}/changes`));
    expect(log.some((c: Any) => c.field === "code" && c.newValue === "M71.9" && c.source === "muestras vinculadas")).toBe(true);
  });

  it("vincula y desvincula servicios desde la muestra", async () => {
    const ed = await login("clave-editor");
    const s1 = await service(ed, { quote: "C72.1", itemNo: "1" });
    const s2 = await service(ed, { quote: "C72.1", itemNo: "2" });
    const m = await data(await call(ed, "/lab-samples", { code: "M72.1", serviceIds: [s1.id, s2.id] }));
    expect(m.serviceIds.sort()).toEqual([s1.id, s2.id].sort());
    let all = await board(ed);
    expect(all.samples.find((x: Any) => x.id === s2.id).code).toBe("M72.1");
    await call(ed, `/lab-samples/${m.id}`, { serviceIds: [s1.id] }, "PATCH");
    all = await board(ed);
    expect(all.samples.find((x: Any) => x.id === s2.id).code).toBe("");
    expect(all.samples.find((x: Any) => x.id === s1.id).code).toBe("M72.1");
  });

  it("no deja dos muestras con el mismo ID ni vincular servicios que no existen", async () => {
    const ed = await login("clave-editor");
    await call(ed, "/lab-samples", { code: "M73.1" });
    expect((await call(ed, "/lab-samples", { code: "m73.1" })).status).toBe(422);
    expect((await call(ed, "/lab-samples", { code: "M73.2", serviceIds: ["no-existe"] })).status).toBe(422);
  });

  it("un texto que no es un ID se queda como texto, sin inventar muestras", async () => {
    const ed = await login("clave-editor");
    const s = await service(ed, { quote: "C74.1" });
    await call(ed, `/samples/${s.id}`, { code: "pendiente de asignar" }, "PATCH");
    const all = await board(ed);
    expect(all.samples.find((x: Any) => x.id === s.id).code).toBe("pendiente de asignar");
    expect(all.labSamples.some((x: Any) => x.code.toLowerCase().includes("pendiente"))).toBe(false);
  });
});

describe("texto libre en un servicio", () => {
  it("vincular un informe no borra un ID de muestra escrito como texto libre", async () => {
    const ed = await login("clave-editor");
    const s = await service(ed, { quote: "C79.1", code: "ver notas del cliente" });
    const res = await call(ed, `/samples/${s.id}`, { reportNo: "IR-79.1" }, "PATCH");
    expect(res.status).toBe(200);
    const after = (await board(ed)).samples.find((x: Any) => x.id === s.id);
    expect(after.code).toBe("ver notas del cliente");
    expect(after.reportNo).toBe("IR-79.1");
  });

  it("una evaluación con muestra vincula la muestra y actualiza el ID del servicio", async () => {
    const ed = await login("clave-editor");
    const s = await service(ed, { quote: "C79.2" });
    const m = await data(await call(ed, "/lab-samples", { code: "M79.2" }));
    const res = await call(ed, "/evaluations", { serviceId: s.id, labSampleId: m.id });
    expect(res.status).toBe(201);
    const all = await board(ed);
    expect(all.samples.find((x: Any) => x.id === s.id).code).toBe("M79.2");
    expect(all.labSamples.find((x: Any) => x.id === m.id).serviceIds).toEqual([s.id]);
  });
});

describe("informes", () => {
  it("el número de informe crea el informe; su estado y envío se ven en los servicios", async () => {
    const ed = await login("clave-editor");
    const s1 = await service(ed, { quote: "C75.1", itemNo: "1", reportNo: "IR-75", reportStatus: "elaborando" });
    const s2 = await service(ed, { quote: "C75.1", itemNo: "2" });
    await call(ed, `/samples/${s2.id}`, { reportNo: "IR-75" }, "PATCH");
    const rep = (await board(ed)).reports.find((r: Any) => r.number === "IR-75");
    expect(rep.serviceIds.sort()).toEqual([s1.id, s2.id].sort());
    expect(rep.status).toBe("elaborando");
    const res = await call(ed, `/reports/${rep.id}`, { status: "enviado", revisionNote: "Enviado por correo" }, "PATCH");
    const updated = await data(res);
    expect(updated.sentAt).toBeTruthy();
    expect(updated.revisions.map((r: Any) => r.status)).toEqual(["elaborando", "enviado"]);
    const all = await board(ed);
    for (const id of [s1.id, s2.id]) {
      const s = all.samples.find((x: Any) => x.id === id);
      expect(s.reportStatus).toBe("enviado");
      expect(s.reportSentAt).toBe(updated.sentAt);
    }
  });

  it("cambiar el estado del informe desde el servicio lo cambia en el informe", async () => {
    const ed = await login("clave-editor");
    const s = await service(ed, { quote: "C76.1", reportNo: "IR-76" });
    await call(ed, `/samples/${s.id}`, { reportStatus: "revision" }, "PATCH");
    const rep = (await board(ed)).reports.find((r: Any) => r.number === "IR-76");
    expect(rep.status).toBe("revision");
    expect(rep.revisions.at(-1)).toMatchObject({ status: "revision" });
  });
});

describe("etapas, reglas y efectos", () => {
  it("al salir del VoBo se aprueba el recibo y al enviar se anota el envío", async () => {
    const ed = await login("clave-editor");
    const s = await service(ed, { quote: "C77.1", stage: "vobo" });
    let res = await call(ed, `/samples/${s.id}/stage-changes`, { stage: "pendiente_maquinado" });
    expect(res.status).toBe(201);
    let after = await data(res);
    expect(after.receiptStatus).toBe("aprobado");
    expect(after.receiptApprovedAt).toBeTruthy();
    res = await call(ed, `/samples/${s.id}/stage-changes`, { stage: "entregado" });
    after = await data(res);
    expect(after).toMatchObject({ reportStatus: "enviado", stage: "entregado" });
    expect(after.reportSentAt).toBeTruthy();
    expect(after.deliveredAt).toBeTruthy();
    res = await call(ed, `/samples/${s.id}/stage-changes`, { stage: "cerrado" });
    expect((await data(res)).deliveredAt).toBe(after.deliveredAt);
  });

  it("una regla en 'bloquear' detiene el cambio de etapa; en 'avisar' lo deja pasar", async () => {
    const ed = await login("clave-editor");
    const s = await service(ed, { quote: "C78.1", stage: "informe_terminado", paymentStatus: "pendiente" });
    expect((await call(ed, "/settings/rules", { pago_antes_de_enviar: "block" }, "PUT")).status).toBe(200);
    const res = await call(ed, `/samples/${s.id}/stage-changes`, { stage: "listo_envio" });
    expect(res.status).toBe(422);
    expect(((await res.json()) as Any).error.code).toBe("rule_blocked");
    // A una etapa anterior a la regla sí se puede.
    expect((await call(ed, `/samples/${s.id}/stage-changes`, { stage: "pendiente_pago" })).status).toBe(201);
    await call(ed, "/settings/rules", { pago_antes_de_enviar: "warn" }, "PUT");
    expect((await call(ed, `/samples/${s.id}/stage-changes`, { stage: "listo_envio" })).status).toBe(201);
    expect((await call(ed, "/settings/rules", { regla_inventada: "block" }, "PUT")).status).toBe(422);
  });

  it("la actualización masiva reporta los servicios que una regla detuvo", async () => {
    const ed = await login("clave-editor");
    await call(ed, "/settings/rules", { oc_antes_de_enviar: "block" }, "PUT");
    const a = await service(ed, { quote: "C79.1", stage: "informe_terminado", poStatus: "pendiente" });
    const b = await service(ed, { quote: "C79.1", stage: "informe_terminado", poStatus: "recibida" });
    const res = await data(await call(ed, "/samples/bulk", { ids: [a.id, b.id], fields: {}, stage: "listo_envio" }));
    expect(res.updated).toBe(1);
    expect(res.blocked.map((x: Any) => x.id)).toEqual([a.id]);
    await call(ed, "/settings/rules", { oc_antes_de_enviar: "warn" }, "PUT");
  });
});

describe("expediente de cotización", () => {
  it("crea un servicio por partida, una sola vez, y vincula los servicios que ya tenían su número", async () => {
    const ed = await login("clave-editor");
    const old = await service(ed, { quote: "C80.1", itemNo: "9", test: "FTIR" });
    const q = await data(await call(ed, "/quotes", { number: "C80.1", client: "Cliente X", consultant: "Rodrigo", items: [{ test: "FTIR", quantity: 2 }, { test: "Olor", quantity: 1 }] }));
    let all = await board(ed);
    expect(all.samples.find((x: Any) => x.id === old.id).quoteId).toBe(q.id);
    const res = await call(ed, `/quotes/${q.id}/services`, {});
    expect(res.status).toBe(201);
    expect((await data(res)).created).toHaveLength(2);
    expect((await data(await call(ed, `/quotes/${q.id}/services`, {}))).created).toHaveLength(0);
    all = await board(ed);
    const mine = all.samples.filter((x: Any) => x.quoteId === q.id && x.id !== old.id);
    expect(mine.map((x: Any) => [x.itemNo, x.test, x.quantity, x.stage, x.poStatus, x.consultant]).sort()).toEqual([
      ["1", "FTIR", 2, "pendiente_oc", "pendiente", "Rodrigo"],
      ["2", "Olor", 1, "pendiente_oc", "pendiente", "Rodrigo"],
    ]);
  });

  it("guarda los datos del expediente y su historial reúne cotización, servicios y muestras", async () => {
    const ed = await login("clave-editor");
    const q = await data(await call(ed, "/quotes", { number: "C81.1", client: "Cliente Y" }));
    await call(ed, `/quotes/${q.id}`, { contact: "Ing. Pérez", amount: 12500, currency: "MXN", poNumber: "OC-1" }, "PATCH");
    const s = await service(ed, { quoteId: q.id, quote: "C81.1", code: "M81.1" });
    await call(ed, `/samples/${s.id}`, { notes: "urgente" }, "PATCH");
    const log = await data(await call(ed, `/quotes/${q.id}/changes`));
    const fields = log.map((c: Any) => `${c.entity}:${c.field}`);
    expect(fields).toEqual(expect.arrayContaining(["quote:contact", "quote:amount", "sample:notes", "lab_sample:code"]));
  });

  it("evaluaciones, probetas y comentarios se guardan y validan sus referencias", async () => {
    const ed = await login("clave-editor");
    const s = await service(ed, { quote: "C82.1", code: "M82.1" });
    const m = (await board(ed)).labSamples.find((x: Any) => x.code === "M82.1");
    const ev = await call(ed, "/evaluations", { serviceId: s.id, labSampleId: m.id, status: "en_prueba", equipment: "Cámara 1" });
    expect(ev.status).toBe(201);
    expect((await call(ed, "/evaluations", { serviceId: "no-existe" })).status).toBe(422);
    expect((await call(ed, "/specimens", { labSampleId: m.id, quantity: 5, dimensions: "100 x 10 mm", status: "listas" })).status).toBe(201);
    expect((await call(ed, "/comments", { serviceId: s.id, kind: "comunicacion", text: "El cliente pidió adelantar" })).status).toBe(201);
    expect((await call(ed, "/comments", { serviceId: s.id, text: "" })).status).toBe(422);
    const all = await board(ed);
    expect(all.evaluations.find((e: Any) => e.serviceId === s.id)).toMatchObject({ status: "en_prueba", equipment: "Cámara 1" });
    expect(all.specimens.find((x: Any) => x.labSampleId === m.id)).toMatchObject({ quantity: 5 });
    expect(all.comments.find((x: Any) => x.serviceId === s.id)).toMatchObject({ kind: "comunicacion", byRole: "editor" });
  });

  it("sube un archivo, lo devuelve igual y al quitarlo se oculta sin borrarse del historial", async () => {
    const ed = await login("clave-editor");
    const q = await data(await call(ed, "/quotes", { number: "C83.1" }));
    const bytes = new Uint8Array(1500).map((_, i) => i % 251);
    const up = await worker.fetch(`${BASE}/documents?quoteId=${q.id}&category=orden_compra&name=OC%201.pdf`, {
      method: "POST",
      headers: { "Content-Type": "application/pdf", Cookie: ed },
      body: bytes,
    });
    expect(up.status).toBe(201);
    const doc = await data(up);
    expect(doc).toMatchObject({ name: "OC 1.pdf", size: 1500, category: "orden_compra" });
    const file = await worker.fetch(`${BASE}/documents/${doc.id}/file`, { headers: { Cookie: ed } });
    expect(file.headers.get("Content-Type")).toBe("application/pdf");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
    const link = await call(ed, "/documents", { quoteId: q.id, category: "informe", name: "Informe en Drive", url: "https://drive.example.com/x" });
    expect(link.status).toBe(201);
    expect((await call(ed, "/documents", { quoteId: q.id, name: "malo", url: "javascript:alert(1)" })).status).toBe(422);
    expect((await call(ed, `/documents/${doc.id}`, undefined, "DELETE")).status).toBe(204);
    const all = await board(ed);
    expect(all.documents.some((d: Any) => d.id === doc.id)).toBe(false);
    const log = await data(await call(ed, `/quotes/${q.id}/changes`));
    expect(log.some((c: Any) => c.entity === "document" && c.oldValue === "OC 1.pdf")).toBe(true);
  });

  it("el acceso de solo lectura no puede agregar registros", async () => {
    const viewer = await login("clave-del-jefe");
    expect((await call(viewer, "/lab-samples", { code: "M84.1" })).status).toBe(403);
    expect((await call(viewer, "/settings/rules", { pago_antes_de_enviar: "block" }, "PUT")).status).toBe(403);
  });
});

describe("importación con muestras e informes", () => {
  it("las celdas con varios ID crean y vinculan cada muestra", async () => {
    const ed = await login("clave-editor");
    const res = await call(ed, "/imports", {
      fileName: "pendientes.xlsx",
      sheet: "Hoja1",
      rows: [
        { row: 2, quoteNumber: "C85.1", client: "Cliente Z", fields: { itemNo: "1", code: "M85.1, M85.2", reportNo: "IR-85" } },
        { row: 3, quoteNumber: "C85.1", client: "Cliente Z", fields: { itemNo: "2", code: "M85.2" } },
      ],
    });
    expect(res.status).toBe(201);
    const all = await board(ed);
    expect(all.labSamples.find((x: Any) => x.code === "M85.2").serviceIds).toHaveLength(2);
    expect(all.reports.find((r: Any) => r.number === "IR-85").serviceIds).toHaveLength(1);
  });
});

describe("cálculos compartidos (model.js)", () => {
  const cat = CATALOG as unknown as Any;
  it("la siguiente etapa salta las que no aplican", () => {
    expect(model.nextStage(cat, { stage: "informe_terminado", poStatus: "recibida", paymentStatus: "pagado" })?.key).toBe("listo_envio");
    expect(model.nextStage(cat, { stage: "informe_terminado", poStatus: "recibida", paymentStatus: "pendiente" })?.key).toBe("pendiente_pago");
    expect(model.nextStage(cat, { stage: "vobo", machining: "no" })?.key).toBe("probetas");
    expect(model.nextStage(cat, { stage: "cerrado" })).toBeNull();
  });

  it("el avance técnico usa la ponderación del tipo de ensayo y las evaluaciones", () => {
    const settings = { weights: { default: { prep: 25, cond: 25, test: 50 }, byTest: { FTIR: { prep: 20, cond: 0, test: 80 } } } };
    expect(model.techProgress(cat, settings, { stage: "vobo", test: "Olor" })).toBe(0);
    expect(model.techProgress(cat, settings, { stage: "probetas", test: "Olor" })).toBe(25);
    expect(model.techProgress(cat, settings, { stage: "probetas", test: "FTIR" })).toBe(20);
    expect(model.techProgress(cat, settings, { stage: "prueba", test: "Olor" }, [{ status: "terminada" }, { status: "en_prueba" }, { status: "terminada" }, { status: "pendiente" }])).toBe(75);
    expect(model.techProgress(cat, settings, { stage: "revision", test: "Olor" })).toBe(100);
  });

  it("el avance administrativo no inventa: sin datos es null", () => {
    expect(model.adminProgress({})).toBeNull();
    expect(model.adminProgress({ poStatus: "recibida", paymentStatus: "pendiente" })).toBe(50);
  });

  it("el resumen de la cotización junta estados independientes", () => {
    const services = [
      { id: "a", stage: "evaluacion_terminada", materialStatus: "completo", paymentStatus: "pendiente", poStatus: "recibida", dueOn: "2026-12-20" },
      { id: "b", stage: "revision", materialStatus: "completo", paymentStatus: "pagado", poStatus: "recibida", dueOn: "2026-12-15" },
      { id: "c", stage: "entregado", materialStatus: "completo", paymentStatus: "pagado", poStatus: "recibida", dueOn: "2026-12-01" },
    ];
    const r = model.quoteRollup(cat, {}, { poReceivedAt: null }, services);
    expect(r).toMatchObject({ techStatus: "evaluacion_terminada", docStatus: "pendiente", materialStatus: "completo", paymentStatus: "pendiente", poStatus: "recibida", itemsDone: 3, itemsProgress: 100, dueOn: "2026-12-15" });
  });

  it("separa varios ID y rechaza texto libre", () => {
    expect(model.splitCodes("M26.735, M26.736 / M26.740")).toEqual(["M26.735", "M26.736", "M26.740"]);
    expect(model.splitCodes("pendiente")).toBeNull();
    expect(model.splitCodes("se manda el lunes 3")).toBeNull();
  });
});
