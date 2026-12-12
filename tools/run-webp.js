// Ruleaza tools/webp.py daca exista Python; pe serverul de build (fara Python/PIL) trece mai departe,
// pozele WebP fiind deja in git.
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const script = path.join(__dirname, "webp.py");
for (const py of ["python", "python3"]) {
  const r = spawnSync(py, [script], { stdio: "inherit", shell: process.platform === "win32" });
  if (r.status === 0) process.exit(0);
}
console.log("Fara Python: sar peste WebP (fisierele existente raman).");
