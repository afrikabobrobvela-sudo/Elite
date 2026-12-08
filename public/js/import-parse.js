// Interpretación del Excel de pendientes: qué columna es qué, y cómo separar celdas combinadas
// ("Pagado, Con PO, Sin material") en sus campos. Regla: solo se llena un campo cuando el texto lo
// dice sin ambigüedad. Lo que no se entiende se conserva en Notas y el renglón queda "por revisar".

export const norm = (s) =>
  String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Destinos posibles de una columna del Excel. Los que empiezan con "@" no son un campo directo:
 * se interpretan (separan estados, fechas, órdenes de trabajo…).
 */
export const TARGETS = [
  { key: "", name: "No importar" },
  { key: "quote", name: "Cotización" },
  { key: "client", name: "Cliente" },
  { key: "itemNo", name: "Partida" },
  { key: "quantity", name: "Cantidad" },
  { key: "description", name: "Descripción del servicio" },
  { key: "test", name: "Tipo de ensayo" },
  { key: "standard", name: "Norma" },
  { key: "@receipt", name: "Recibo (con estado y fecha)" },
  { key: "code", name: "ID de muestra" },
  { key: "partNumber", name: "Número de parte" },
  { key: "material", name: "Material" },
  { key: "pieces", name: "Piezas / probetas" },
  { key: "specimenSize", name: "Tamaño de probetas" },
  { key: "@responsible", name: "Responsable (con OT)" },
  { key: "workOrder", name: "Orden de trabajo" },
  { key: "equipment", name: "Equipo" },
  { key: "reportNo", name: "Informe" },
  { key: "@status", name: "Estatus (separar estados)" },
  { key: "dueOn", name: "Fecha compromiso" },
  { key: "@notes", name: "Notas (y estados que mencione)" },
];

const HEADERS = [
  [/^cotizacion|^cot\b|^no cotizacion/, "quote"],
  [/^cliente|^empresa|^razon social/, "client"],
  [/^partida/, "itemNo"],
  [/^cantidad|^cant\b/, "quantity"],
  [/^descripcion|^servicio/, "description"],
  [/^tipo de ensayo|^ensayo|^prueba/, "test"],
  [/^norma/, "standard"],
  [/^recibo/, "@receipt"],
  [/^id\b|^id de muestra|^muestra/, "code"],
  [/^numero de parte|^no de parte|^n p\b|^part/, "partNumber"],
  [/^material/, "material"],
  [/^piezas|^probetas/, "pieces"],
  [/^tamano|^dimensiones/, "specimenSize"],
  [/^responsable|^consultor/, "@responsible"],
  [/^orden de trabajo|^ot\b/, "workOrder"],
  [/^equipo/, "equipment"],
  [/^informe|^reporte/, "reportNo"],
  [/^estatus|^status|^estado/, "@status"],
  [/^fecha compromiso|^compromiso/, "dueOn"],
  [/^notas|^observaciones|^comentarios/, "@notes"],
];

/** Destino sugerido para un encabezado del Excel ("" si no se reconoce). */
export function guessTarget(header) {
  const h = norm(header);
  return HEADERS.find(([re]) => re.test(h))?.[1] ?? "";
}

/** Renglón de encabezados: el que más columnas reconocidas tiene entre los primeros 15. */
export function findHeaderRow(rows) {
  let best = 0, score = -1;
  rows.slice(0, 15).forEach((r, i) => {
    const n = r.filter((c) => guessTarget(c)).length;
    if (n > score) [best, score] = [i, n];
  });
  return best;
}

// --- Fechas -------------------------------------------------------------------

const DATE_RE = /(\d{4})[./-](\d{1,2})[./-](\d{1,2})|(\d{1,2})[./-](\d{1,2})[./-](\d{4})/;

/** Primera fecha del texto → "AAAA-MM-DD". Acepta 2026.10.30, 2026-10-30, 2026/10/30 y 30/10/2026 (día/mes/año). */
export function parseDate(text) {
  const m = DATE_RE.exec(String(text ?? ""));
  if (!m) return null;
  const [y, mo, d] = m[1] ? [m[1], m[2], m[3]] : [m[6], m[5], m[4]];
  const iso = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const t = new Date(iso + "T12:00:00Z");
  return Number.isNaN(t.getTime()) || !t.toISOString().startsWith(iso) ? null : iso;
}

/** "AAAA-MM-DD" → ISO con hora (mediodía local, para que no cambie de día por la zona horaria). */
export const dayToIso = (day) => (day ? new Date(day + "T12:00:00").toISOString() : null);

// --- Celdas combinadas ---------------------------------------------------------

const D = String.raw`(\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{4})`;
// Cada regla: patrón (puede traer una fecha) → campos. La fecha capturada va en el campo con valor "$date".
const STATUS_RULES = [
  [/\bpagad[oa]\b/, { paymentStatus: "pagado" }],
  [/\bpago parcial\b|\bparcialmente pagad[oa]\b/, { paymentStatus: "parcial" }],
  [/\bpendiente de pago\b|\bsin pago\b|\bno pagad[oa]\b/, { paymentStatus: "pendiente" }],
  [/\bcredito\b/, { paymentStatus: "credito" }],
  [/\bcon (po|oc)\b|\bpo recibida\b/, { poStatus: "recibida" }],
  [/\bsin (po|oc)\b|\bpendiente de (po|oc)\b/, { poStatus: "pendiente" }],
  [/\bsin material\b/, { materialStatus: "sin_material" }],
  [/\bmaterial (completo|recibido)\b|\bcon material\b/, { materialStatus: "completo" }],
  [/\bmaterial parcial\b|\bparcialmente recibido\b/, { materialStatus: "parcial" }],
  [new RegExp(String.raw`\benviad[oa]\b\s*${D}?`), { reportStatus: "enviado", reportSentAt: "$date" }],
  [new RegExp(String.raw`\bcompro\s?metid[oa]\b\s*(?:para\s*)?${D}?`), { dueOn: "$date" }],
];

/** Palabras que sí son de estado pero no se pueden asignar sin ambigüedad: se dejan para revisión. */
const AMBIGUOUS = /\bliberad[oa]\b|\bterminad[oa]\b|\bpendiente\b|\ben proceso\b/;

/**
 * Separa una celda de estatus en campos. Devuelve { fields, review: [motivos] }.
 * `strict`: en la columna Estatus, cualquier texto que sobre pide revisión; en Notas no.
 */
export function splitStatus(text, strict = true) {
  const src = norm(String(text ?? "").replace(/(\d)\.(\d)/g, "$1-$2")).replace(/(\d) (\d)/g, "$1-$2");
  /** @type {Record<string, any>} */
  const fields = {};
  const review = [];
  let rest = src;
  for (const [re, out] of STATUS_RULES) {
    const g = new RegExp(re.source, "g");
    for (const m of src.matchAll(g)) {
      rest = rest.replace(m[0], " ");
      const date = parseDate(m[1] ?? "");
      for (const [k, v] of Object.entries(out)) {
        const val = v === "$date" ? (k === "dueOn" ? date : dayToIso(date)) : v;
        if (!val) continue;
        if (fields[k] !== undefined && fields[k] !== val) review.push(`Dos valores distintos para ${k}`);
        fields[k] = val;
      }
    }
  }
  for (const k of Object.keys(fields)) if (review.some((r) => r.endsWith(k))) delete fields[k];
  if (AMBIGUOUS.test(rest)) review.push(`Estado ambiguo: "${rest.match(AMBIGUOUS)[0]}"`);
  else if (strict && /[a-z]{3,}/.test(rest.replace(/\b(y|con|de|el|la|por)\b/g, ""))) review.push("Texto de estatus sin interpretar");
  return { fields, review };
}

/** Varios códigos en una celda (uno por renglón, o separados por coma) → "A, B". */
export const joinMany = (text) =>
  String(text ?? "").split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean).join(", ");

/** Celda "Recibo": número(s) R26.316, "Confirmado"/"Aprobado" y su fecha. */
export function splitReceipt(text) {
  const raw = String(text ?? "");
  const codes = raw.match(/\bR\s?\d{2}[.-]\d+\b/gi) ?? [];
  /** @type {Record<string, any>} */
  const fields = { receipt: codes.length ? codes.map((c) => c.replace(/\s/g, "")).join(", ") : raw.split("\n")[0].trim() };
  const n = norm(raw);
  const date = parseDate(raw);
  if (/\b(confirmad|aprobad|autorizad)[oa]\b/.test(n)) {
    fields.receiptStatus = "aprobado";
    if (date) fields.receiptApprovedAt = dayToIso(date);
  } else if (/\bvobo\b|\bpendiente\b/.test(n)) fields.receiptStatus = "vobo";
  const extra = n.replace(/\br\s?\d{2}\s\d+\b/g, "").replace(/\b(confirmad|aprobad|autorizad)[oa]\b/, "").replace(/\d+/g, "").trim();
  return { fields, extra: extra.length > 2 };
}

/** Celda "Responsable": orden de trabajo (OT26-157) y el nombre que quede. */
export function splitResponsible(text) {
  const raw = String(text ?? "");
  const ot = raw.match(/\bOT\s?\d{2}[-.]\d+\b/gi);
  const name = raw.replace(/\bOT\s?\d{2}[-.]\d+\b/gi, "").replace(new RegExp(D, "g"), "").replace(/\s+/g, " ").trim();
  /** @type {Record<string, any>} */
  const fields = {};
  if (ot) fields.workOrder = ot.map((o) => o.replace(/\s/g, "").toUpperCase()).join(", ");
  if (name) fields.consultant = name;
  return { fields, extra: Boolean(parseDate(raw)) };
}

// --- Renglón completo ------------------------------------------------------------

/**
 * Etapa a partir de lo que dice el Excel. Solo usa hechos: informe enviado → Entregado;
 * con número de informe → Elaborando reporte; con ID de muestra → Recibido por consultor.
 * Sin nada de eso devuelve null (la plataforma usa la primera etapa).
 */
export function deriveStage(f) {
  if (f.reportStatus === "enviado" || f.reportSentAt) return "entregado";
  if (f.reportNo) return "reporte";
  if (f.code) return "recibido";
  return null;
}

/**
 * Convierte un renglón del Excel con el mapeo de columnas en un servicio.
 * headers: nombres de columna; mapping: destino por columna; cells: valores.
 * Devuelve { quoteNumber, client, stage, fields, review: [motivos], empty }.
 */
export function buildRow(headers, mapping, cells) {
  /** @type {Record<string, any>} */
  const fields = {};
  const notes = [];
  const review = [];
  const set = (obj) => {
    for (const [k, v] of Object.entries(obj)) {
      if (v === undefined || v === null || v === "") continue;
      if (fields[k] !== undefined && fields[k] !== v) {
        review.push(`"${headers[mapping.indexOf(k)] ?? k}" y otra columna no coinciden`);
        continue;
      }
      fields[k] = v;
    }
  };
  let any = false;
  mapping.forEach((target, i) => {
    const raw = String(cells[i] ?? "").trim();
    if (!target || !raw) return;
    any = true;
    const label = headers[i] || `Columna ${i + 1}`;
    switch (target) {
      case "@status": {
        const s = splitStatus(raw, true);
        set(s.fields);
        review.push(...s.review);
        notes.push(`${label} (Excel): ${raw.replace(/\s*\n\s*/g, " ")}`);
        break;
      }
      case "@notes": {
        const s = splitStatus(raw, false);
        set(s.fields);
        review.push(...s.review.filter((r) => !r.startsWith("Estado ambiguo")));
        notes.push(raw);
        break;
      }
      case "@receipt": {
        const s = splitReceipt(raw);
        set(s.fields);
        if (s.extra) notes.push(`${label} (Excel): ${raw.replace(/\s*\n\s*/g, " ")}`);
        break;
      }
      case "@responsible": {
        const s = splitResponsible(raw);
        set(s.fields);
        if (s.extra) notes.push(`${label} (Excel): ${raw.replace(/\s*\n\s*/g, " ")}`);
        break;
      }
      case "quantity": {
        const n = Number(raw.replace(",", "."));
        if (Number.isFinite(n) && n >= 0) set({ quantity: n });
        else {
          review.push(`Cantidad no numérica: "${raw}"`);
          notes.push(`${label} (Excel): ${raw}`);
        }
        break;
      }
      case "dueOn": {
        const d = parseDate(raw);
        if (d) set({ dueOn: d });
        else {
          review.push(`Fecha no reconocida: "${raw}"`);
          notes.push(`${label} (Excel): ${raw}`);
        }
        break;
      }
      case "code":
      case "reportNo":
      case "workOrder":
        set({ [target]: joinMany(raw) });
        break;
      case "description":
        set({ description: raw.replace(/[ \t]+/g, " ") });
        break;
      default:
        set({ [target]: raw.replace(/\s*\n\s*/g, " ") });
    }
  });
  if (notes.length) fields.notes = notes.join("\n");
  const quoteNumber = String(fields.quote ?? "").trim();
  const client = String(fields.client ?? "").trim();
  delete fields.quote;
  delete fields.client;
  if (any && !quoteNumber) review.push("Sin número de cotización");
  return { quoteNumber, client, stage: deriveStage(fields), fields, review: [...new Set(review)], empty: !any };
}

/** Llave para detectar duplicados; la misma que usa el servidor (cotización | partida | ID o descripción). */
export function serviceKey(quote, itemNo, code, description) {
  const n = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, "");
  return [n(quote), n(itemNo), n(code) || n(description).slice(0, 60)].join("|");
}
