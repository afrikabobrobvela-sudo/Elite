-- Fase 3: clientes, seguimiento comercial, órdenes de compra y facturación.
-- Solo se agregan columnas y tablas; no se borra ni se cambia nada de lo existente.
-- El estado de la cotización (status, con su lista fija) se conserva como grupo de la etapa comercial.

-- Etapa comercial (Solicitud recibida … Vencida) y datos del seguimiento.
ALTER TABLE quotes ADD COLUMN stage TEXT;                                  -- etapa comercial
ALTER TABLE quotes ADD COLUMN client_id TEXT;                              -- ficha del cliente
ALTER TABLE quotes ADD COLUMN contact_id TEXT;                             -- contacto del cliente
ALTER TABLE quotes ADD COLUMN contact_email TEXT NOT NULL DEFAULT '';
ALTER TABLE quotes ADD COLUMN requested_at TEXT;                           -- ISO 8601, solicitud del cliente
ALTER TABLE quotes ADD COLUMN sent_at TEXT;                                -- ISO 8601, envío al cliente
ALTER TABLE quotes ADD COLUMN valid_until TEXT;                            -- AAAA-MM-DD, vigencia
ALTER TABLE quotes ADD COLUMN subtotal REAL;                               -- importe antes de impuestos
ALTER TABLE quotes ADD COLUMN discount REAL;                               -- descuentos
ALTER TABLE quotes ADD COLUMN probability INTEGER;                         -- 0 a 100
ALTER TABLE quotes ADD COLUMN next_follow_up_on TEXT;                      -- AAAA-MM-DD
ALTER TABLE quotes ADD COLUMN client_response TEXT NOT NULL DEFAULT '';
ALTER TABLE quotes ADD COLUMN reject_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE quote_events ADD COLUMN stage TEXT;

-- Las cotizaciones de antes toman la etapa que corresponde a su estado. "Comprada" con orden de
-- compra registrada pasa a "Orden de compra recibida"; sin ella, a "Aceptada". "No se concretó"
-- pasa a "Rechazada" (se puede corregir a Cancelada o Vencida en el expediente).
UPDATE quotes SET stage = CASE status
  WHEN 'comprada' THEN CASE WHEN po_received_at IS NOT NULL OR po_number <> '' THEN 'oc_recibida' ELSE 'aceptada' END
  WHEN 'perdida' THEN 'rechazada'
  ELSE status END
WHERE stage IS NULL;
UPDATE quote_events SET stage = CASE status
  WHEN 'comprada' THEN (SELECT CASE WHEN q.po_received_at IS NOT NULL OR q.po_number <> '' THEN 'oc_recibida' ELSE 'aceptada' END FROM quotes q WHERE q.id = quote_events.quote_id)
  WHEN 'perdida' THEN 'rechazada'
  ELSE status END
WHERE stage IS NULL;
UPDATE quote_events SET stage = 'oc_recibida' WHERE stage IS NULL;  -- evento de una cotización ya borrada
UPDATE quotes SET sent_at = (SELECT MIN(e.at) FROM quote_events e WHERE e.quote_id = quotes.id AND e.status IN ('enviada', 'seguimiento'))
WHERE sent_at IS NULL;

-- El cliente de cada servicio, muestra, comentario y documento (el nombre en texto se conserva).
ALTER TABLE samples ADD COLUMN client_id TEXT;
ALTER TABLE lab_samples ADD COLUMN client_id TEXT;
ALTER TABLE comments ADD COLUMN client_id TEXT;
ALTER TABLE documents ADD COLUMN client_id TEXT;
CREATE INDEX quotes_client ON quotes (client_id);
CREATE INDEX samples_client ON samples (client_id);

-- Ficha del cliente. Se llena sola la primera vez con los nombres ya capturados (ver src/commercial.ts).
CREATE TABLE clients (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL,                -- razón social
  trade_name       TEXT NOT NULL DEFAULT '',     -- nombre comercial
  tax_id           TEXT NOT NULL DEFAULT '',     -- RFC
  phone            TEXT NOT NULL DEFAULT '',
  email            TEXT NOT NULL DEFAULT '',
  address          TEXT NOT NULL DEFAULT '',
  industry         TEXT NOT NULL DEFAULT '',     -- giro
  next_activity    TEXT NOT NULL DEFAULT '',     -- próxima actividad comercial
  next_activity_on TEXT,                         -- AAAA-MM-DD
  notes            TEXT NOT NULL DEFAULT '',
  source           TEXT NOT NULL DEFAULT '',
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

CREATE TABLE contacts (
  id         TEXT PRIMARY KEY,
  client_id  TEXT NOT NULL,
  name       TEXT NOT NULL,
  role       TEXT NOT NULL DEFAULT '',           -- puesto
  email      TEXT NOT NULL DEFAULT '',
  phone      TEXT NOT NULL DEFAULT '',
  notes      TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX contacts_client ON contacts (client_id);

-- Órdenes de compra. Una cotización puede tener varias (compras parciales).
CREATE TABLE purchase_orders (
  id          TEXT PRIMARY KEY,
  number      TEXT NOT NULL DEFAULT '',
  quote_id    TEXT,
  client_id   TEXT,
  received_at TEXT,                              -- ISO 8601
  amount      REAL,
  currency    TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'recibida',
  notes       TEXT NOT NULL DEFAULT '',
  source      TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX purchase_orders_quote ON purchase_orders (quote_id);

-- Facturas y pagos.
CREATE TABLE billing (
  id                TEXT PRIMARY KEY,
  kind              TEXT NOT NULL,               -- factura, pago
  quote_id          TEXT,
  purchase_order_id TEXT,
  client_id         TEXT,
  number            TEXT NOT NULL DEFAULT '',    -- folio de factura o referencia del pago
  amount            REAL,
  currency          TEXT NOT NULL DEFAULT '',
  at                TEXT,                        -- ISO 8601
  notes             TEXT NOT NULL DEFAULT '',
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX billing_quote ON billing (quote_id);

-- La orden de compra que ya estaba capturada en la cotización queda registrada como orden de compra.
-- El importe no se inventa: queda vacío hasta que se capture.
INSERT INTO purchase_orders (id, number, quote_id, received_at, currency, status, source, created_at, updated_at)
SELECT lower(hex(randomblob(16))), po_number, id, po_received_at, currency, 'recibida', 'capturada en la cotización', COALESCE(po_received_at, updated_at), updated_at
FROM quotes WHERE po_number <> '' OR po_received_at IS NOT NULL;

UPDATE meta SET value = value + 1 WHERE key = 'board_version';
