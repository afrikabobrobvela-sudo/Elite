-- Fase 2: integración operativa.
-- Expediente de cotización, muestras físicas, probetas, evaluaciones, informes, documentos,
-- comentarios y reglas configurables. Solo se agregan columnas y tablas: no se borra ni se cambia
-- nada de lo existente. Las etapas nuevas del tablero no necesitan cambios aquí (la API las valida).

-- Datos del expediente de la cotización.
ALTER TABLE quotes ADD COLUMN contact TEXT NOT NULL DEFAULT '';        -- contacto del cliente
ALTER TABLE quotes ADD COLUMN consultant TEXT NOT NULL DEFAULT '';     -- consultor responsable
ALTER TABLE quotes ADD COLUMN amount REAL;                             -- importe cotizado
ALTER TABLE quotes ADD COLUMN amount_accepted REAL;                    -- importe aceptado
ALTER TABLE quotes ADD COLUMN currency TEXT NOT NULL DEFAULT '';       -- MXN, USD…
ALTER TABLE quotes ADD COLUMN po_number TEXT NOT NULL DEFAULT '';      -- número de orden de compra
ALTER TABLE quotes ADD COLUMN accepted_at TEXT;                        -- ISO 8601, aceptación del cliente
ALTER TABLE quotes ADD COLUMN next_action TEXT NOT NULL DEFAULT '';

-- Muestras físicas. Una muestra puede estar en varias partidas (servicios) sin duplicarse.
CREATE TABLE lab_samples (
  id              TEXT PRIMARY KEY,
  code            TEXT NOT NULL DEFAULT '',     -- identificación interna (M26.735)
  receipt         TEXT NOT NULL DEFAULT '',     -- recibo de muestra
  quote_id        TEXT,
  quote           TEXT NOT NULL DEFAULT '',
  client          TEXT NOT NULL DEFAULT '',
  part_number     TEXT NOT NULL DEFAULT '',     -- texto: no pierde ceros a la izquierda
  material        TEXT NOT NULL DEFAULT '',
  description     TEXT NOT NULL DEFAULT '',
  pieces          TEXT NOT NULL DEFAULT '',     -- cantidad recibida
  specimen_size   TEXT NOT NULL DEFAULT '',
  machining       TEXT NOT NULL DEFAULT '',     -- '', 'si', 'no'
  prep_status     TEXT NOT NULL DEFAULT '',
  location        TEXT NOT NULL DEFAULT '',     -- ubicación física
  disposition     TEXT NOT NULL DEFAULT '',     -- resguardo, devolucion, scrap
  retention_until TEXT,                         -- AAAA-MM-DD, fecha límite de resguardo
  disposed_at     TEXT,                         -- ISO 8601, devolución o scrap
  notes           TEXT NOT NULL DEFAULT '',
  source          TEXT NOT NULL DEFAULT '',     -- de dónde salió (ID capturado en un servicio, alta manual)
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX lab_samples_quote ON lab_samples (quote_id);

CREATE TABLE service_samples (
  service_id TEXT NOT NULL,                     -- samples.id (un servicio / partida)
  sample_id  TEXT NOT NULL,                     -- lab_samples.id
  PRIMARY KEY (service_id, sample_id)
);
CREATE INDEX service_samples_sample ON service_samples (sample_id);

-- Probetas: lotes por muestra (y opcionalmente por servicio).
CREATE TABLE specimens (
  id            TEXT PRIMARY KEY,
  lab_sample_id TEXT NOT NULL,
  service_id    TEXT,
  label         TEXT NOT NULL DEFAULT '',
  quantity      INTEGER,
  dimensions    TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT '',
  notes         TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX specimens_sample ON specimens (lab_sample_id);

-- Evaluaciones: el ensayo de un servicio, en general o sobre una muestra.
CREATE TABLE evaluations (
  id                 TEXT PRIMARY KEY,
  service_id         TEXT NOT NULL,
  lab_sample_id      TEXT,
  test               TEXT NOT NULL DEFAULT '',
  responsible        TEXT NOT NULL DEFAULT '',
  equipment          TEXT NOT NULL DEFAULT '',
  conditioning_start TEXT,
  conditioning_end   TEXT,
  test_start         TEXT,
  test_end           TEXT,
  status             TEXT NOT NULL DEFAULT 'pendiente',
  observations       TEXT NOT NULL DEFAULT '',
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);
CREATE INDEX evaluations_service ON evaluations (service_id);

-- Informes de resultados. Un informe puede cubrir varios servicios y muestras.
CREATE TABLE reports (
  id         TEXT PRIMARY KEY,
  number     TEXT NOT NULL DEFAULT '',
  quote_id   TEXT,
  kind       TEXT NOT NULL DEFAULT 'resultados',
  status     TEXT NOT NULL DEFAULT '',
  author     TEXT NOT NULL DEFAULT '',          -- elaboró
  reviewer   TEXT NOT NULL DEFAULT '',          -- revisó
  authorizer TEXT NOT NULL DEFAULT '',          -- autorizó
  issued_at  TEXT,
  sent_at    TEXT,
  notes      TEXT NOT NULL DEFAULT '',
  source     TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX reports_quote ON reports (quote_id);

CREATE TABLE report_services (
  report_id  TEXT NOT NULL,
  service_id TEXT NOT NULL,
  PRIMARY KEY (report_id, service_id)
);
CREATE INDEX report_services_service ON report_services (service_id);

CREATE TABLE report_samples (
  report_id TEXT NOT NULL,
  sample_id TEXT NOT NULL,
  PRIMARY KEY (report_id, sample_id)
);

-- Historial de revisiones de cada informe (cada cambio de estado con su nota).
CREATE TABLE report_revisions (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id TEXT NOT NULL,
  status    TEXT NOT NULL,
  note      TEXT NOT NULL DEFAULT '',
  by_role   TEXT NOT NULL,
  at        TEXT NOT NULL
);
CREATE INDEX report_revisions_report ON report_revisions (report_id, id);

-- Comentarios y comunicaciones con el cliente.
CREATE TABLE comments (
  id         TEXT PRIMARY KEY,
  quote_id   TEXT,
  service_id TEXT,
  kind       TEXT NOT NULL DEFAULT 'comentario',
  text       TEXT NOT NULL,
  at         TEXT NOT NULL,                     -- cuándo ocurrió (puede ser pasado)
  by_role    TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX comments_quote ON comments (quote_id);

-- Documentos adjuntos (archivo guardado en partes de 1 MB, o un enlace externo).
-- Al quitarlos solo se marcan con deleted_at: no se pierde el registro.
CREATE TABLE documents (
  id            TEXT PRIMARY KEY,
  quote_id      TEXT,
  service_id    TEXT,
  lab_sample_id TEXT,
  report_id     TEXT,
  category      TEXT NOT NULL DEFAULT 'otro',
  name          TEXT NOT NULL,
  mime          TEXT NOT NULL DEFAULT '',
  size          INTEGER NOT NULL DEFAULT 0,
  url           TEXT NOT NULL DEFAULT '',       -- enlace externo (Drive…) si no se subió archivo
  note          TEXT NOT NULL DEFAULT '',
  by_role       TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  deleted_at    TEXT
);
CREATE INDEX documents_quote ON documents (quote_id);

CREATE TABLE document_chunks (
  document_id TEXT NOT NULL,
  n           INTEGER NOT NULL,
  data        BLOB NOT NULL,
  PRIMARY KEY (document_id, n)
);

-- Configuración (reglas de negocio, ponderaciones del avance). value es JSON.
CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

UPDATE meta SET value = value + 1 WHERE key = 'board_version';
