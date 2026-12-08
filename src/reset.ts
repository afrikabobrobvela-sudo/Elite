// Borrar todos los registros para empezar a capturar desde cero (solo el editor, con confirmación).
// Se quedan los catálogos (ensayos y servicios, normas, equipos), la configuración y las
// contraseñas. Antes de borrar se guarda la hora exacta: D1 Time Travel puede regresar la base
// completa a ese momento durante 30 días con
//   npx wrangler d1 time-travel restore elite --timestamp=<hora>
import { bumpVersion } from "./db";

/** Tablas de registros, de las que dependen a las que las sostienen. */
export const RECORD_TABLES = [
  "document_chunks", "documents", "comments", "report_revisions", "report_samples", "report_services",
  "service_samples", "specimens", "evaluations", "stage_events", "quote_events", "alert_states", "tasks",
  "schedule", "activities", "billing", "purchase_orders", "reports", "lab_samples", "samples", "quotes",
  "contacts", "clients", "imports", "change_log",
] as const;

/** Lo que no se toca. */
export const KEPT_TABLES = ["equipment", "service_catalog", "standards", "settings", "meta", "login_failures"] as const;

export async function countRecords(DB: D1Database): Promise<Record<string, number>> {
  const rows = await DB.batch(RECORD_TABLES.map((t) => DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`)));
  return Object.fromEntries(RECORD_TABLES.map((t, i) => [t, Number((rows[i]?.results[0] as { n: number } | undefined)?.n ?? 0)]));
}

export async function wipeRecords(DB: D1Database, at: string, role: string) {
  const before = await countRecords(DB);
  const total = Object.values(before).reduce((a, b) => a + b, 0);
  await DB.batch([
    ...RECORD_TABLES.map((t) => DB.prepare(`DELETE FROM ${t}`)),
    // Queda una sola nota en el historial: cuándo se borró y desde qué hora se puede restaurar.
    DB.prepare("INSERT INTO change_log (entity, entity_id, field, old_value, new_value, by_role, source, at) VALUES ('sistema', 'registros', 'borrado', ?, ?, ?, 'configuración', ?)")
      .bind(String(total), at, role, at),
    DB.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('last_wipe', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
      .bind(JSON.stringify({ at, deleted: total }), at),
    bumpVersion(DB),
  ]);
  return { restoreAt: at, deleted: before, total };
}
