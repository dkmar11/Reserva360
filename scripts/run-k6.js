const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const { startFullStack } = require("../tests/helpers/cluster");

const VALID_SCENARIOS = new Set(["smoke", "load", "stress", "spike"]);

async function main() {
  const scenario = (process.argv[2] || "smoke").toLowerCase();
  if (!VALID_SCENARIOS.has(scenario)) {
    console.error(
      `Escenario k6 inválido: "${scenario}". Opciones válidas: ${[...VALID_SCENARIOS].join(", ")}`
    );
    process.exit(1);
  }

  const rootDir = path.resolve(__dirname, "..");
  const artifactsDir = path.join(rootDir, "artifacts", "k6");
  fs.mkdirSync(artifactsDir, { recursive: true });

  const scriptPath = path.join(rootDir, "tests", "perf", "k6", `${scenario}.js`);
  const useExisting = process.env.USE_EXISTING_SERVICES === "true";

  let stack = null;
  let baseUrl = process.env.BASE_URL || "http://localhost:3000";

  try {
    if (!useExisting) {
      console.log(`[run-k6] Levantando stack aislado en memoria para escenario "${scenario}"...`);
      stack = await startFullStack();
      baseUrl = stack.gatewayUrl;
      console.log(`[run-k6] Servicios listos en ${baseUrl}`);
    } else {
      const parsedUrl = new URL(baseUrl);
      const isLocalTarget =
        parsedUrl.hostname === "localhost" ||
        parsedUrl.hostname === "127.0.0.1" ||
        parsedUrl.hostname === "::1";
      if (!isLocalTarget && process.env.ALLOW_REMOTE_TARGET !== "true") {
        throw new Error(
          `Target no autorizado para pruebas de carga (${baseUrl}). Usa localhost/127.0.0.1 o define ALLOW_REMOTE_TARGET=true explícitamente.`
        );
      }
      console.log(`[run-k6] Usando servicios pre-iniciados en ${baseUrl}`);
    }

    const exitCode = await new Promise((resolve, reject) => {
      const child = spawn("k6", ["run", "-e", `BASE_URL=${baseUrl}`, scriptPath], {
        cwd: rootDir,
        stdio: "inherit"
      });
      child.on("error", err => {
        reject(
          new Error(
            `No se pudo ejecutar el binario "k6" (${err.message}). Asegúrate de tener Grafana k6 instalado en el PATH.`
          )
        );
      });
      child.on("close", code => resolve(code ?? 1));
    });

    const summaryMdPath = path.join(artifactsDir, `${scenario}-summary.md`);
    if (process.env.GITHUB_STEP_SUMMARY && fs.existsSync(summaryMdPath)) {
      const md = fs.readFileSync(summaryMdPath, "utf8");
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`, "utf8");
    }

    process.exitCode = exitCode;
  } finally {
    if (stack) {
      await stack.stop();
    }
  }
}

main().catch(err => {
  console.error(`[run-k6] Error: ${err.message}`);
  process.exit(1);
});
