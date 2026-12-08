// Leer y escribir archivos de Excel (.xlsx) en el navegador, sin subirlos a ningún lado.
// Un .xlsx es un zip con XML adentro: fflate (en /vendor/fflate) abre y arma el zip.
// El XML lo genera Excel de forma muy regular, así que basta con leerlo con expresiones regulares
// (así también funciona en las pruebas, fuera del navegador).
import { strFromU8, strToU8, unzipSync, zipSync } from "../vendor/fflate/fflate.mjs";

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e.toLowerCase()],
  );
const encode = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");

/** Atributos de una etiqueta: 'r="A1" t="s"' → { r: "A1", t: "s" } (sin prefijos de espacio de nombres). */
function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) out[m[1].replace(/^.*:/, "")] = decode(m[2]);
  return out;
}

/** Elementos <name ...>...</name> o <name .../>, con o sin prefijo (x:c, c). */
function elements(xml, name) {
  const re = new RegExp(`<(?:\\w+:)?${name}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`, "g");
  return [...xml.matchAll(re)].map((m) => ({ attrs: attrs(m[1] ?? ""), body: m[2] ?? "" }));
}

/** Texto de un <si> o <is>: todas sus <t>, incluido el texto enriquecido (<r><t>…</t></r>), sin la fonética (<rPh>). */
const richText = (body) =>
  elements(body.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, ""), "t")
    .map((t) => decode(t.body))
    .join("");

/** "B12" → { col: 1, row: 11 } (base 0). */
export function cellRef(ref) {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!m) return null;
  let col = 0;
  for (const ch of m[1]) col = col * 26 + ch.charCodeAt(0) - 64;
  return { col: col - 1, row: Number(m[2]) - 1 };
}

export function colName(i) {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

// Formatos de número que son fechas: los integrados de Excel y los personalizados con d, m o y fuera de comillas.
const BUILTIN_DATES = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);
const isDateFormat = (code) => /[dmyhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "")) && !/^general$/i.test(code);

/** Serial de Excel (días desde 1899-12-30) → "AAAA-MM-DD" o "AAAA-MM-DDTHH:MM". */
export function excelDate(serial) {
  const ms = Math.round((serial - 25569) * 864e5);
  const iso = new Date(ms).toISOString();
  return serial % 1 === 0 ? iso.slice(0, 10) : iso.slice(0, 16);
}

function path(base, target) {
  if (target.startsWith("/")) return target.slice(1);
  const parts = base.split("/").slice(0, -1);
  for (const p of target.split("/")) p === ".." ? parts.pop() : parts.push(p);
  return parts.join("/");
}

/**
 * Lee un .xlsx (ArrayBuffer o Uint8Array). Devuelve las hojas en orden:
 * [{ name, rows: string[][], merges: [{r0,c0,r1,c1}], mergedFrom: Map("r,c" → "r,c" de la celda de origen) }].
 * Las celdas combinadas se rellenan con el valor de su celda de origen; las fechas se devuelven como texto ISO.
 */
export function readWorkbook(data) {
  const files = unzipSync(data instanceof Uint8Array ? data : new Uint8Array(data));
  const text = (p) => (files[p] ? strFromU8(files[p]) : "");
  const wb = text("xl/workbook.xml");
  if (!wb) throw new Error("El archivo no parece ser un Excel (.xlsx).");
  const rels = Object.fromEntries(elements(text("xl/_rels/workbook.xml.rels"), "Relationship").map((r) => [r.attrs.Id, r.attrs.Target]));
  const shared = elements(text("xl/sharedStrings.xml"), "si").map((si) => richText(si.body));
  const styles = text("xl/styles.xml");
  const custom = Object.fromEntries(elements(styles, "numFmt").map((f) => [Number(f.attrs.numFmtId), f.attrs.formatCode ?? ""]));
  const cellXfs = elements(styles, "cellXfs")[0]?.body ?? "";
  const dateStyle = elements(cellXfs, "xf").map((xf) => {
    const id = Number(xf.attrs.numFmtId ?? 0);
    return BUILTIN_DATES.has(id) || (custom[id] !== undefined && isDateFormat(custom[id]));
  });

  return elements(wb, "sheet").map((s) => {
    const p = path("xl/workbook.xml", rels[s.attrs.id] ?? "");
    const xml = text(p);
    const rows = [];
    for (const c of elements(xml, "c")) {
      const ref = cellRef(c.attrs.r ?? "");
      if (!ref) continue;
      const v = elements(c.body, "v")[0];
      let val = "";
      if (c.attrs.t === "s") val = shared[Number(v?.body)] ?? "";
      else if (c.attrs.t === "inlineStr") val = richText(elements(c.body, "is")[0]?.body ?? "");
      else if (c.attrs.t === "b") val = v?.body === "1" ? "VERDADERO" : "FALSO";
      else if (v) {
        val = decode(v.body);
        const num = Number(val);
        if ((c.attrs.t === undefined || c.attrs.t === "n") && dateStyle[Number(c.attrs.s ?? 0)] && Number.isFinite(num) && num > 0) val = excelDate(num);
      }
      (rows[ref.row] ??= [])[ref.col] = val;
    }
    const merges = elements(xml, "mergeCell").map((m) => {
      const [a, b] = (m.attrs.ref ?? "").split(":").map(cellRef);
      return a && b ? { r0: a.row, c0: a.col, r1: b.row, c1: b.col } : null;
    }).filter(Boolean);
    const mergedFrom = new Map();
    for (const m of merges) {
      const origin = rows[m.r0]?.[m.c0] ?? "";
      for (let r = m.r0; r <= m.r1; r++) {
        for (let c = m.c0; c <= m.c1; c++) {
          if (r === m.r0 && c === m.c0) continue;
          (rows[r] ??= [])[c] = origin;
          mergedFrom.set(`${r},${c}`, `${m.r0},${m.c0}`);
        }
      }
    }
    const width = Math.max(0, ...rows.filter(Boolean).map((r) => r.length));
    const dense = Array.from({ length: rows.length }, (_, i) => Array.from({ length: width }, (_, j) => rows[i]?.[j] ?? ""));
    return { name: s.attrs.name ?? "Hoja", rows: dense, merges, mergedFrom };
  });
}

/**
 * Arma un .xlsx con una o varias hojas: [{ name, rows: (string|number|null)[][], widths?: number[] }].
 * El primer renglón va en negritas y queda fijo. Todo el texto va como texto (los ID conservan sus ceros).
 */
export function writeXlsx(sheets) {
  const sheetXml = (s) => {
    const cols = s.widths?.length
      ? `<cols>${s.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`
      : "";
    const body = s.rows
      .map((row, r) => `<row r="${r + 1}">${row
        .map((v, c) => {
          if (v === null || v === undefined || v === "") return "";
          const ref = colName(c) + (r + 1);
          const st = r === 0 ? ' s="1"' : "";
          return typeof v === "number" && Number.isFinite(v)
            ? `<c r="${ref}"${st}><v>${v}</v></c>`
            : `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${encode(v)}</t></is></c>`;
        })
        .join("")}</row>`)
      .join("");
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${cols}<sheetData>${body}</sheetData></worksheet>`;
  };
  const safeName = (n, i) => (String(n).replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim() || `Hoja${i + 1}`);
  const files = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets
      .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
      .join("")}</Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets
      .map((s, i) => `<sheet name="${encode(safeName(s.name, i))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
      .join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
      .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
      .join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`,
  };
  sheets.forEach((s, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(s)));
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
}

/** Descarga los bytes como archivo. */
export function download(bytes, fileName, type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: fileName });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
