const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

function main() {
  const rootDir = path.resolve(__dirname, "..");
  const targets = [
    path.join(rootDir, "src", "inventory.js"),
    path.join(rootDir, "src", "booking.js"),
    path.join(rootDir, "src", "gateway.js"),
    path.join(rootDir, "src", "dev.js"),
    path.join(rootDir, "public", "app.js")
  ];

  const scriptsDir = path.join(rootDir, "scripts");
  if (fs.existsSync(scriptsDir)) {
    for (const entry of fs.readdirSync(scriptsDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".js")) {
        targets.push(path.join(scriptsDir, entry.name));
      }
    }
  }

  for (const filePath of targets) {
    execFileSync(process.execPath, ["--check", filePath], { stdio: "inherit" });
  }

  console.log(`Sintaxis validada correctamente (${targets.length} archivos).`);
}

main();
