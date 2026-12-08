-- Fase 5: productividad y análisis. El registro de tiempo se liga también al cliente y a la muestra
-- física, guarda el consultor responsable y distingue los bloques que terminaron en pausa.
-- Solo se agregan columnas; no se borra ni se cambia nada de lo existente.
ALTER TABLE activities ADD COLUMN client_id     TEXT;
ALTER TABLE activities ADD COLUMN lab_sample_id TEXT;
ALTER TABLE activities ADD COLUMN consultant    TEXT NOT NULL DEFAULT '';
ALTER TABLE activities ADD COLUMN paused        INTEGER NOT NULL DEFAULT 0; -- 1 = se pausó (se puede reanudar)

-- Los bloques que ya estaban ligados a una cotización o a un servicio toman su cliente.
UPDATE activities SET client_id = (SELECT client_id FROM quotes WHERE quotes.id = activities.quote_id)
  WHERE client_id IS NULL AND quote_id IS NOT NULL;
UPDATE activities SET client_id = (SELECT client_id FROM samples WHERE samples.id = activities.sample_id)
  WHERE client_id IS NULL AND sample_id IS NOT NULL;

CREATE INDEX activities_client ON activities (client_id);

UPDATE meta SET value = value + 1 WHERE key = 'board_version';
