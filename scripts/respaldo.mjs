// Respaldo de la base de datos en línea antes de actualizarla: npm run respaldo
// Guarda todo (tablas y datos) en respaldos/elite-AAAA-MM-DD-HHMM.sql. Para restaurar, ver docs/fase-1.md.
import { mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";

const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
mkdirSync("respaldos", { recursive: true });
const file = `respaldos/elite-${stamp}.sql`;
console.log(`Respaldando la base de datos en ${file} ...`);
const r = spawnSync("npx", ["wrangler", "d1", "export", "elite", "--remote", `--output=${file}`], {
  stdio: "inherit",
  shell: process.platform === "win32",
});
if (r.status !== 0) {
  console.error("No se pudo hacer el respaldo. No actualices la base de datos hasta resolverlo.");
  process.exit(r.status ?? 1);
}
console.log(`Respaldo listo: ${file}`);
