-- Fase 5 (ajuste): hay ensayos que no llevan acondicionamiento (p. ej. FTIR). Columna nueva, aditiva:
-- '' = sin indicar (lleva), 'si' = lleva, 'no' = no lleva (se saltan sus tres etapas).
ALTER TABLE samples ADD COLUMN conditioning TEXT NOT NULL DEFAULT '';

UPDATE meta SET value = value + 1 WHERE key = 'board_version';
