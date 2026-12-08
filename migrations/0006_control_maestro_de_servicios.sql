-- Fase 1: Control maestro de servicios.
-- Cada renglón de `samples` es un servicio en seguimiento (una partida o prueba de una cotización).
-- Se agregan los datos que hoy viven en el Excel de pendientes. Solo se agregan columnas y tablas:
-- no se borra ni se cambia nada de lo existente.

ALTER TABLE samples ADD COLUMN item_no TEXT NOT NULL DEFAULT '';             -- número de partida
ALTER TABLE samples ADD COLUMN quantity REAL;                                -- cantidad contratada
ALTER TABLE samples ADD COLUMN description TEXT NOT NULL DEFAULT '';         -- descripción completa del servicio
ALTER TABLE samples ADD COLUMN standard_version TEXT NOT NULL DEFAULT '';    -- versión o año de la norma
ALTER TABLE samples ADD COLUMN client_spec TEXT NOT NULL DEFAULT '';         -- especificación del cliente
ALTER TABLE samples ADD COLUMN acceptance TEXT NOT NULL DEFAULT '';          -- criterio de aceptación
ALTER TABLE samples ADD COLUMN part_number TEXT NOT NULL DEFAULT '';         -- número de parte del cliente (texto)
ALTER TABLE samples ADD COLUMN material TEXT NOT NULL DEFAULT '';            -- identificación del material
ALTER TABLE samples ADD COLUMN pieces TEXT NOT NULL DEFAULT '';              -- piezas recibidas / probetas
ALTER TABLE samples ADD COLUMN specimen_size TEXT NOT NULL DEFAULT '';       -- dimensiones de las probetas
ALTER TABLE samples ADD COLUMN machining TEXT NOT NULL DEFAULT '';           -- '', 'si', 'no'
ALTER TABLE samples ADD COLUMN work_order TEXT NOT NULL DEFAULT '';          -- orden de trabajo
ALTER TABLE samples ADD COLUMN equipment TEXT NOT NULL DEFAULT '';           -- equipo asignado (texto hasta la Fase 4)
ALTER TABLE samples ADD COLUMN test_start TEXT;                              -- ISO 8601
ALTER TABLE samples ADD COLUMN test_end TEXT;                                -- ISO 8601
ALTER TABLE samples ADD COLUMN report_no TEXT NOT NULL DEFAULT '';           -- número(s) de informe
ALTER TABLE samples ADD COLUMN report_status TEXT NOT NULL DEFAULT '';
ALTER TABLE samples ADD COLUMN report_sent_at TEXT;                          -- ISO 8601
ALTER TABLE samples ADD COLUMN finished_at TEXT;                             -- fecha real de finalización
ALTER TABLE samples ADD COLUMN material_status TEXT NOT NULL DEFAULT '';
ALTER TABLE samples ADD COLUMN receipt_status TEXT NOT NULL DEFAULT '';
ALTER TABLE samples ADD COLUMN receipt_approved_at TEXT;
ALTER TABLE samples ADD COLUMN po_status TEXT NOT NULL DEFAULT '';
ALTER TABLE samples ADD COLUMN payment_status TEXT NOT NULL DEFAULT '';
ALTER TABLE samples ADD COLUMN notes TEXT NOT NULL DEFAULT '';
ALTER TABLE samples ADD COLUMN next_action TEXT NOT NULL DEFAULT '';
ALTER TABLE samples ADD COLUMN needs_review INTEGER NOT NULL DEFAULT 0;      -- 1: importado con datos por revisar
ALTER TABLE samples ADD COLUMN source TEXT NOT NULL DEFAULT '';              -- origen (archivo, hoja y fila del Excel)
ALTER TABLE samples ADD COLUMN source_key TEXT NOT NULL DEFAULT '';          -- llave para no duplicar al reimportar
CREATE INDEX samples_source_key ON samples (source_key);

-- Historial de modificaciones: quién cambió qué campo, cuándo y desde dónde.
CREATE TABLE change_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  entity     TEXT NOT NULL,          -- 'sample' | 'quote'
  entity_id  TEXT NOT NULL,
  field      TEXT NOT NULL,
  old_value  TEXT,
  new_value  TEXT,
  by_role    TEXT NOT NULL,          -- 'editor' (hoy solo hay un usuario con permiso de escritura)
  source     TEXT NOT NULL DEFAULT '',-- 'edición', 'actualización masiva', 'importación: …'
  at         TEXT NOT NULL
);
CREATE INDEX change_log_entity ON change_log (entity, entity_id, id);

-- Cada importación de Excel, para conservar la referencia al origen de los datos.
CREATE TABLE imports (
  id         TEXT PRIMARY KEY,
  file_name  TEXT NOT NULL,
  sheet      TEXT NOT NULL,
  created    INTEGER NOT NULL,
  updated    INTEGER NOT NULL,
  skipped    INTEGER NOT NULL,
  review     INTEGER NOT NULL,
  at         TEXT NOT NULL
);

UPDATE meta SET value = value + 1 WHERE key = 'board_version';
