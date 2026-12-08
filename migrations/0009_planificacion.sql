-- Fase 4: planificación. Equipos, programación de actividades (calendario y Gantt), tareas, alertas
-- pospuestas o descartadas, catálogo de servicios y catálogo de normas.
-- Solo se agregan tablas; no se borra ni se cambia nada de lo existente.

-- Equipos del laboratorio.
CREATE TABLE equipment (
  id                  TEXT PRIMARY KEY,
  code                TEXT NOT NULL DEFAULT '',     -- identificación interna
  name                TEXT NOT NULL,
  kind                TEXT NOT NULL DEFAULT '',     -- tipo de equipo (cámara climática, horno, máquina universal…)
  capacity            INTEGER,                      -- lugares (muestras o lotes) que caben a la vez; vacío = 1
  location            TEXT NOT NULL DEFAULT '',
  responsible         TEXT NOT NULL DEFAULT '',
  status              TEXT NOT NULL DEFAULT 'operativo', -- operativo, mantenimiento, fuera_servicio, baja
  calibrated_on       TEXT,                         -- AAAA-MM-DD
  next_calibration_on TEXT,
  maintained_on       TEXT,
  next_maintenance_on TEXT,
  notes               TEXT NOT NULL DEFAULT '',
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);

-- Actividades programadas: recepción, maquinado, acondicionamiento, ensayo, exposición, ciclo,
-- retiro, elaboración y revisión de informes. "continuous" = corre sola (no es tiempo del consultor)
-- y no se detiene en días inhábiles. "effort_minutes" = tiempo efectivo del consultor.
CREATE TABLE schedule (
  id             TEXT PRIMARY KEY,
  kind           TEXT NOT NULL,
  title          TEXT NOT NULL DEFAULT '',
  service_id     TEXT,
  quote_id       TEXT,
  lab_sample_id  TEXT,
  equipment_id   TEXT,
  responsible    TEXT NOT NULL DEFAULT '',
  starts_at      TEXT NOT NULL,                     -- ISO 8601
  ends_at        TEXT NOT NULL,
  continuous     INTEGER NOT NULL DEFAULT 0,
  effort_minutes INTEGER,
  slots          INTEGER,                           -- lugares del equipo que ocupa; vacío = 1
  conditions     TEXT NOT NULL DEFAULT '',          -- condiciones de ensayo (p. ej. 23 °C / 50 % HR)
  depends_on     TEXT,                              -- actividad que debe terminar antes
  status         TEXT NOT NULL DEFAULT 'programada', -- programada, en_curso, terminada, cancelada
  notes          TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE INDEX schedule_service ON schedule (service_id);
CREATE INDEX schedule_equipment ON schedule (equipment_id);
CREATE INDEX schedule_starts ON schedule (starts_at);

-- Tareas: las que se capturan a mano y las que se crean desde una alerta (una sola por alerta).
CREATE TABLE tasks (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  priority    TEXT NOT NULL DEFAULT 'media',        -- alta, media, baja
  responsible TEXT NOT NULL DEFAULT '',
  waiting_on  TEXT NOT NULL DEFAULT 'yo',           -- yo, cliente, taller, administracion, otro_consultor, otro
  due_on      TEXT,                                 -- AAAA-MM-DD
  remind_on   TEXT,                                 -- AAAA-MM-DD
  status      TEXT NOT NULL DEFAULT 'abierta',      -- abierta, hecha, descartada
  quote_id    TEXT,
  service_id  TEXT,
  alert_key   TEXT UNIQUE,                          -- alerta de la que salió (evita tareas duplicadas)
  notes       TEXT NOT NULL DEFAULT '',
  done_at     TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

-- Alertas pospuestas o descartadas. Las alertas no se guardan: se calculan de los datos; aquí solo
-- queda lo que el usuario decidió sobre cada una.
CREATE TABLE alert_states (
  key        TEXT PRIMARY KEY,
  status     TEXT NOT NULL,                         -- pospuesta, descartada
  until      TEXT,                                  -- AAAA-MM-DD (pospuesta hasta)
  by_role    TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

-- Catálogo de normas.
CREATE TABLE standards (
  id         TEXT PRIMARY KEY,
  code       TEXT NOT NULL,                         -- p. ej. ASTM D638
  version    TEXT NOT NULL DEFAULT '',              -- versión o año
  title      TEXT NOT NULL DEFAULT '',
  scope      TEXT NOT NULL DEFAULT '',
  active     INTEGER NOT NULL DEFAULT 1,
  notes      TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Catálogo de servicios (tipos de ensayo) con sus tiempos típicos.
CREATE TABLE service_catalog (
  id                 TEXT PRIMARY KEY,
  name               TEXT NOT NULL,
  standard_id        TEXT,
  equipment_kind     TEXT NOT NULL DEFAULT '',
  conditioning_hours REAL,                          -- acondicionamiento típico
  conditioning_max_hours REAL,                      -- máximo permitido (vacío = sin límite)
  test_hours         REAL,                          -- duración típica del ensayo
  effort_hours       REAL,                          -- tiempo efectivo del consultor
  business_days      INTEGER,                       -- días hábiles que se suelen comprometer
  price              REAL,
  currency           TEXT NOT NULL DEFAULT '',
  active             INTEGER NOT NULL DEFAULT 1,
  notes              TEXT NOT NULL DEFAULT '',
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);

-- El catálogo de servicios arranca con las pruebas que ya tenía la plataforma (sin tiempos ni precios:
-- no se inventan). Flamabilidad conserva su límite de acondicionamiento de 1 a 7 días.
INSERT INTO service_catalog (id, name, conditioning_hours, conditioning_max_hours, created_at, updated_at) VALUES
  (lower(hex(randomblob(16))), 'Flamabilidad Horizontal', 24, 168, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (lower(hex(randomblob(16))), 'FTIR', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (lower(hex(randomblob(16))), 'Color y Brillo', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (lower(hex(randomblob(16))), 'VICAT', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (lower(hex(randomblob(16))), 'Prueba de Flexión', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (lower(hex(randomblob(16))), 'Prueba de Tensión', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (lower(hex(randomblob(16))), 'Prueba de Impacto', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (lower(hex(randomblob(16))), 'Caída de Bola', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (lower(hex(randomblob(16))), 'Comportamiento a Alta Temperatura', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (lower(hex(randomblob(16))), 'Comportamiento a Baja Temperatura', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (lower(hex(randomblob(16))), 'PV1200', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (lower(hex(randomblob(16))), 'Densidad', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (lower(hex(randomblob(16))), 'Cenizas', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (lower(hex(randomblob(16))), 'Formaldehídos', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (lower(hex(randomblob(16))), 'Olor', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (lower(hex(randomblob(16))), 'Fogging', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (lower(hex(randomblob(16))), 'Índice de Fluidez', NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

UPDATE meta SET value = value + 1 WHERE key = 'board_version';
