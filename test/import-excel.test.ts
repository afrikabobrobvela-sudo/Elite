import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "../public/vendor/fflate/fflate.mjs";
import { buildRow, findHeaderRow, guessTarget, parseDate, splitReceipt, splitResponsible, splitStatus } from "../public/js/import-parse.js";
import { readWorkbook, writeXlsx } from "../public/js/xlsx.js";

// Datos ficticios con la forma del Excel de pendientes (sin clientes reales).
const HEADERS = ["Cotización", "Cliente", "Partida", "Cantidad", "Descripción", "Recibo", "ID", "Piezas o Probetas", "Tamaño", "Responsable", "Informe", "Estatus", "Notas"];

describe("leer y escribir Excel", () => {
  it("lo que se exporta se vuelve a leer igual, con los ceros a la izquierda", () => {
    const bytes = writeXlsx([{ name: "Servicios", rows: [["ID", "Cantidad"], ["007", 3], ["A & B <x>", null]] }]);
    const [sheet] = readWorkbook(bytes);
    expect(sheet!.name).toBe("Servicios");
    expect(sheet!.rows).toEqual([["ID", "Cantidad"], ["007", "3"], ["A & B <x>", ""]]);
  });

  it("rellena celdas combinadas, lee textos compartidos y convierte fechas", () => {
    const xml = (s: string) => strToU8(`<?xml version="1.0"?>${s}`);
    const files = {
      "xl/workbook.xml": xml(`<workbook xmlns:r="r"><sheets><sheet name="Ensayos" sheetId="1" r:id="rId1"/><sheet name="Otra" sheetId="2" r:id="rId2"/></sheets></workbook>`),
      "xl/_rels/workbook.xml.rels": xml(`<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>`),
      "xl/sharedStrings.xml": xml(`<sst><si><t>Cotización</t></si><si><t>C99.001</t></si><si><r><t>Pagado</t></r><r><t xml:space="preserve">, Con PO</t></r></si></sst>`),
      "xl/styles.xml": xml(`<styleSheet><numFmts><numFmt numFmtId="164" formatCode="yyyy.mm.dd"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>`),
      "xl/worksheets/sheet1.xml": xml(`<worksheet><sheetData>
        <row r="1"><c r="A1" t="s"><v>0</v></c></row>
        <row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" t="s"><v>2</v></c><c r="C2" s="1"><v>46325</v></c></row>
        <row r="3"><c r="B3" t="inlineStr"><is><t>otra</t></is></c></row>
        </sheetData><mergeCells><mergeCell ref="A2:A4"/></mergeCells></worksheet>`),
      "xl/worksheets/sheet2.xml": xml(`<worksheet><sheetData/></worksheet>`),
    };
    const sheets = readWorkbook(zipSync(files));
    expect(sheets.map((s) => s.name)).toEqual(["Ensayos", "Otra"]);
    expect(sheets[0]!.rows).toEqual([
      ["Cotización", "", ""],
      ["C99.001", "Pagado, Con PO", "2026-10-30"],
      ["C99.001", "otra", ""],
      ["C99.001", "", ""],
    ]);
  });
});

describe("interpretar el Excel de pendientes", () => {
  it("reconoce los encabezados del Excel", () => {
    expect(HEADERS.map(guessTarget)).toEqual([
      "quote", "client", "itemNo", "quantity", "description", "@receipt", "code", "pieces", "specimenSize", "@responsible", "reportNo", "@status", "@notes",
    ]);
    expect(findHeaderRow([["Pendientes"], [], HEADERS, ["C1"]])).toBe(2);
  });

  it("lee fechas en varios formatos", () => {
    expect(parseDate("Enviado 2026.10.30")).toBe("2026-10-30");
    expect(parseDate("30/10/2026")).toBe("2026-10-30");
    expect(parseDate("2026-02-30")).toBeNull();
  });

  it("separa estados combinados sin inventar", () => {
    expect(splitStatus("Pagado, Con PO, Sin material")).toEqual({
      fields: { paymentStatus: "pagado", poStatus: "recibida", materialStatus: "sin_material" },
      review: [],
    });
    const sent = splitStatus("Enviado\n2026.10.30\nComprometido\n2026.10.29");
    expect(sent.fields).toMatchObject({ reportStatus: "enviado", dueOn: "2026-10-29" });
    expect(sent.fields.reportSentAt).toMatch(/^2026-10-30T/);
    expect(sent.review).toEqual([]);
    // "Liberado" no dice si es el informe o la parte administrativa: se marca para revisión.
    expect(splitStatus("Liberado 2026.10.16").review[0]).toMatch(/ambiguo/);
    // Dos valores que se contradicen no se asignan.
    const both = splitStatus("Pagado, pendiente de pago");
    expect(both.fields.paymentStatus).toBeUndefined();
    expect(both.review.length).toBeGreaterThan(0);
  });

  it("separa recibo confirmado y orden de trabajo", () => {
    const r = splitReceipt("R99.309\nConfirmado por Persona Ficticia\n2026.10.14 11:16 am");
    expect(r.fields).toMatchObject({ receipt: "R99.309", receiptStatus: "aprobado" });
    expect(r.fields.receiptApprovedAt).toMatch(/^2026-10-14T/);
    expect(r.extra).toBe(true);
    expect(splitResponsible("OT99-157\n2026.10.16").fields).toEqual({ workOrder: "OT99-157" });
    expect(splitResponsible("Persona").fields).toEqual({ consultant: "Persona" });
  });

  it("arma el servicio de un renglón y conserva el texto original", () => {
    const mapping = HEADERS.map(guessTarget);
    const row = buildRow(HEADERS, mapping, [
      "C99.002", "Cliente Ficticio", "1", "2", "Análisis FTIR de acuerdo con\nASTM E 1252", "R99.1", "M99.735\nM99.736", "", "",
      "", "RS99.985\nRS99.986", "Enviado 2026.10.23\nComprometido 2026.10.26", "Pagado\nCon PO",
    ]);
    expect(row).toMatchObject({
      quoteNumber: "C99.002",
      client: "Cliente Ficticio",
      stage: "entregado",
      review: [],
      fields: {
        itemNo: "1", quantity: 2, receipt: "R99.1", code: "M99.735, M99.736", reportNo: "RS99.985, RS99.986",
        reportStatus: "enviado", dueOn: "2026-10-26", paymentStatus: "pagado", poStatus: "recibida",
      },
    });
    expect(row.fields.notes).toContain("Estatus (Excel): Enviado 2026.10.23 Comprometido 2026.10.26");
    expect(row.fields.notes).toContain("Pagado\nCon PO");
  });

  it("marca para revisión lo que no puede interpretar", () => {
    const mapping = HEADERS.map(guessTarget);
    const row = buildRow(HEADERS, mapping, ["", "", "1", "dos", "Algo", "", "", "", "", "", "", "Sin material, algo raro", ""]);
    expect(row.review).toEqual(expect.arrayContaining(["Sin número de cotización", 'Cantidad no numérica: "dos"', "Texto de estatus sin interpretar"]));
    expect(row.fields.materialStatus).toBe("sin_material");
  });
});
