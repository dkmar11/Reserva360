process.env.PACT_DO_NOT_TRACK = "true";

const fs = require("fs");
const path = require("path");
const { Verifier } = require("@pact-foundation/pact");
const { startResettableInventoryProxy } = require("../helpers/cluster");

const PACTS_BASE_DIR = path.resolve(__dirname, "..", "..", "pacts");

const CONTRACT_STATES = {
  C1_AVAILABLE: "la habitación R101 existe y está disponible",
  C2_NOT_FOUND: "la habitación R999 no existe en inventario",
  C3_UNAVAILABLE: "la habitación R103 no está disponible para reserva",
  C4_CHECK_AVAILABLE: "la habitación R101 está disponible para consulta previa",
  C4_RESERVE_AVAILABLE: "la habitación R101 está disponible para ser reservada",
  C5_RESERVE_NOT_FOUND: "recurso R999 inexistente al solicitar reserva en inventario",
  C5_INTERNAL_ERROR: "el proveedor experimenta un error interno controlado"
};

/**
 * Prepara un directorio limpio para generar el archivo Pact de un contrato específico,
 * garantizando independencia estricta (Test Isolation).
 */
function preparePactDir(contractFolder) {
  const dir = path.join(PACTS_BASE_DIR, contractFolder);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Resuelve la ruta exacta del archivo JSON generado por PactV3 en el directorio dado.
 */
function resolvePactFile(contractFolder) {
  const pactDir = path.isAbsolute(contractFolder)
    ? contractFolder
    : path.join(PACTS_BASE_DIR, contractFolder);

  if (!fs.existsSync(pactDir)) {
    throw new Error(
      `No existe el directorio Pact ${pactDir}. Ejecuta primero 'npm run test:contract:consumer'.`
    );
  }

  const file = fs.readdirSync(pactDir).find(name => name.endsWith(".json"));
  if (!file) {
    throw new Error(
      `No se encontró archivo de contrato Pact en ${pactDir}. Ejecuta primero 'npm run test:contract:consumer'.`
    );
  }
  return path.join(pactDir, file);
}

/**
 * Verifica el contrato generado contra el proveedor real (Inventory API)
 * restableciendo su estado en memoria antes de cada interacción.
 */
async function verifyAgainstRealInventory(contractFolder, states = []) {
  const pactFile = resolvePactFile(contractFolder);
  const inventoryProxy = await startResettableInventoryProxy();

  const stateHandlers = {};
  for (const stateName of states) {
    stateHandlers[stateName] = async () => {
      await inventoryProxy.reset();
    };
  }

  try {
    await new Verifier({
      provider: "InventoryAPI",
      providerBaseUrl: inventoryProxy.url,
      pactUrls: [pactFile],
      logLevel: "warn",
      stateHandlers
    }).verifyProvider();
  } finally {
    await inventoryProxy.stop();
  }
}

module.exports = {
  PACTS_BASE_DIR,
  CONTRACT_STATES,
  preparePactDir,
  resolvePactFile,
  verifyAgainstRealInventory
};
