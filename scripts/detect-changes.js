const { execSync } = require("child_process");
const fs = require("fs");

/**
 * Determina qué suites/servicios ejecutar en el pipeline de despliegue (Path-based testing),
 * invocando por separado los workflows reutilizables de Integración/API, Contratos y UI:
 * - En push a main o scope "all-services": ejecuta validación completa de todos los servicios y niveles.
 * - En pull_request o "auto-by-changes": inspecciona archivos modificados y activa los jobs afectados,
 *   conservando contratos y @smoke como red de seguridad.
 */
function getChangedFiles(baseRef) {
  try {
    if (baseRef) {
      const diff = execSync(`git diff --name-only origin/${baseRef}...HEAD`, {
        encoding: "utf8"
      }).trim();
      return diff ? diff.split(/\r?\n/) : [];
    }
    const diff = execSync("git diff --name-only HEAD~1 HEAD", {
      encoding: "utf8"
    }).trim();
    return diff ? diff.split(/\r?\n/) : [];
  } catch (_err) {
    return [];
  }
}

function writeOutput(key, value) {
  console.log(`${key}=${value}`);
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`, "utf8");
  }
}

function main() {
  const eventName = process.env.GITHUB_EVENT_NAME || "local";
  const refName = process.env.GITHUB_REF_NAME || "";
  const baseRef = process.env.GITHUB_BASE_REF || "";
  const targetScope = process.env.INPUT_TARGET_SCOPE || "auto-by-changes";
  const customGrep = (process.env.INPUT_GREP_FILTER || "").trim();
  const inputK6Scenario = (process.env.INPUT_K6_SCENARIO || "").trim();

  let runInventory = false;
  let runBooking = false;
  let runContracts = false;
  let runGatewayUi = false;
  let inventoryGrep = "@inventory";
  let bookingGrep = "@booking";
  let contractGrep = "@contract";
  let uiGrep = "@ui";
  let reason = "";

  const isPrOrMain =
    eventName === "pull_request" || (eventName === "push" && refName === "main");
  const k6Scenario = isPrOrMain ? "smoke" : inputK6Scenario || "none";

  if (targetScope === "all-services" || (eventName === "push" && refName === "main")) {
    runInventory = true;
    runBooking = true;
    runContracts = true;
    runGatewayUi = true;
    reason =
      eventName === "push" && refName === "main"
        ? "Integración en rama main: validación completa de Integración, Contratos y UI"
        : "Selección manual: validación completa de todos los servicios y niveles";
  } else if (targetScope === "inventory") {
    runInventory = true;
    runContracts = true;
    contractGrep = "@inventory";
    reason = "Selección manual enfocada en Inventory API (Integración @inventory + Contratos)";
  } else if (targetScope === "booking") {
    runBooking = true;
    runContracts = true;
    contractGrep = "@booking";
    reason = "Selección manual enfocada en Booking API (Integración @booking + Contratos)";
  } else if (targetScope === "gateway-ui") {
    runGatewayUi = true;
    reason = "Selección manual enfocada en Frontend & Gateway (UI @ui)";
  } else {
    const changed = getChangedFiles(baseRef);
    const touchesShared =
      changed.length === 0 ||
      changed.some(
        f =>
          f === "package.json" ||
          f === "package-lock.json" ||
          f === "playwright.config.js" ||
          f === "src/dev.js" ||
          f.startsWith("scripts/") ||
          f.startsWith(".github/") ||
          f.startsWith("tests/helpers/")
      );

    const touchesInventory = changed.some(
      f => f === "src/inventory.js" || f.startsWith("tests/integration/")
    );
    const touchesBooking = changed.some(
      f => f === "src/booking.js" || f.startsWith("tests/integration/")
    );
    const touchesContracts = changed.some(f => f.startsWith("tests/contract/"));
    const touchesGatewayUi = changed.some(
      f => f === "src/gateway.js" || f.startsWith("public/") || f.startsWith("tests/ui/")
    );

    if (touchesShared) {
      runInventory = true;
      runBooking = true;
      runContracts = true;
      runGatewayUi = true;
      reason = "Cambios en configuración compartida o sin historial previo: ejecución completa";
    } else {
      runInventory = touchesInventory;
      runBooking = touchesBooking;
      runContracts = touchesContracts || touchesInventory || touchesBooking;
      runGatewayUi = touchesGatewayUi;

      // Red de seguridad (@smoke + contratos) si solo cambiaron documentos u otros archivos menores
      if (!runInventory && !runBooking && !runContracts && !runGatewayUi) {
        runInventory = true;
        runContracts = true;
        runGatewayUi = true;
        inventoryGrep = "@smoke";
        contractGrep = "@smoke";
        uiGrep = "@smoke";
        reason =
          "Sin cambios directos en servicios: ejecución de red de seguridad (@smoke en Integración, Contratos y UI)";
      } else {
        if (!runGatewayUi) {
          runGatewayUi = true;
          uiGrep = "@smoke";
        }
        if (!runInventory && !runBooking) {
          runBooking = true;
          bookingGrep = "@smoke";
        }
        if (runContracts && !touchesContracts) {
          if (touchesInventory && !touchesBooking) {
            contractGrep = "@inventory";
          } else if (touchesBooking && !touchesInventory) {
            contractGrep = "@booking";
          }
        }
        const affected = [
          runInventory ? "inventory-integration" : null,
          runBooking ? "booking-integration" : null,
          runContracts ? "contracts" : null,
          runGatewayUi ? "gateway-ui" : null
        ]
          .filter(Boolean)
          .join(", ");
        reason = `Path-based testing activo por cambios detectados en: ${affected}`;
      }
    }
  }

  // Si el usuario indicó un filtro adicional de tags en ejecución manual, priorizarlo
  if (customGrep) {
    inventoryGrep = customGrep;
    bookingGrep = customGrep;
    contractGrep = customGrep;
    uiGrep = customGrep;
  }

  writeOutput("run_inventory", String(runInventory));
  writeOutput("run_booking", String(runBooking));
  writeOutput("run_contracts", String(runContracts));
  writeOutput("run_gateway_ui", String(runGatewayUi));
  writeOutput("inventory_grep", inventoryGrep);
  writeOutput("booking_grep", bookingGrep);
  writeOutput("contract_grep", contractGrep);
  writeOutput("ui_grep", uiGrep);
  writeOutput("k6_scenario", k6Scenario);
  writeOutput("scope_reason", reason);
}

main();
