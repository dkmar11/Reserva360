process.env.PACT_DO_NOT_TRACK = "true";

const fs = require("fs");
const path = require("path");
const { test, expect } = require("@playwright/test");
const { PactV3, MatchersV3, Verifier } = require("@pact-foundation/pact");
const { startBooking, startResettableInventoryProxy } = require("../helpers/cluster");

const { like, boolean, regex } = MatchersV3;
const PACTS_BASE_DIR = path.resolve(__dirname, "..", "..", "pacts");

/**
 * Prepara un directorio limpio para generar el archivo Pact de un contrato específico,
 * garantizando independencia estricta (Test Isolation) al ejecutar contratos aislados o completos.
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
function resolvePactFile(pactDir) {
  const file = fs.readdirSync(pactDir).find(name => name.endsWith(".json"));
  if (!file) {
    throw new Error(`No se encontró archivo de contrato Pact en ${pactDir}`);
  }
  return path.join(pactDir, file);
}

/**
 * Verifica el contrato generado contra el proveedor real (Inventory API)
 * restableciendo su estado en memoria antes de cada interacción.
 */
async function verifyAgainstRealInventory(pactDir, states = []) {
  const pactFile = resolvePactFile(pactDir);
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

test.describe("Contratos Consumidor-Proveedor: Booking API -> Inventory API", () => {
  test(
    "TC-CTR-C1-Contrato de consulta de disponibilidad exitosa 200",
    {
      tag: ["@TC-CTR-C1", "@booking", "@inventory", "@smoke", "@contract"]
    },
    async () => {
      const pactDir = preparePactDir("tc-ctr-c1-availability-200");
      const stateName = "la habitación R101 existe y está disponible";

      const pact = new PactV3({
        consumer: "BookingAPI",
        provider: "InventoryAPI",
        dir: pactDir,
        logLevel: "warn"
      });

      pact
        .given(stateName)
        .uponReceiving("una consulta GET de disponibilidad para la habitación R101")
        .withRequest({
          method: "GET",
          path: "/rooms/R101/availability"
        })
        .willRespondWith({
          status: 200,
          headers: { "Content-Type": "application/json" },
          body: {
            roomId: like("R101"),
            available: boolean(true),
            checkedAt: regex(
              "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
              "2026-01-15T10:00:00.000Z"
            )
          }
        });

      await pact.executeTest(async mockServer => {
        const res = await fetch(`${mockServer.url}/rooms/R101/availability`);
        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toContain("application/json");
        const body = await res.json();
        expect(body).toEqual({
          roomId: "R101",
          available: true,
          checkedAt: expect.any(String)
        });
      });

      await verifyAgainstRealInventory(pactDir, [stateName]);
    }
  );

  test(
    "TC-CTR-C2-Contrato de habitación inexistente 404 y estructura de error",
    {
      tag: ["@TC-CTR-C2", "@booking", "@inventory", "@regression", "@negative", "@contract"]
    },
    async () => {
      const pactDir = preparePactDir("tc-ctr-c2-room-not-found-404");
      const stateName = "la habitación R999 no existe en inventario";

      const pact = new PactV3({
        consumer: "BookingAPI",
        provider: "InventoryAPI",
        dir: pactDir,
        logLevel: "warn"
      });

      pact
        .given(stateName)
        .uponReceiving("una consulta GET de disponibilidad para habitación inexistente R999")
        .withRequest({
          method: "GET",
          path: "/rooms/R999/availability"
        })
        .willRespondWith({
          status: 404,
          headers: { "Content-Type": "application/json" },
          body: {
            error: {
              code: "ROOM_NOT_FOUND",
              message: like("Habitación no encontrada")
            }
          }
        });

      await pact.executeTest(async mockServer => {
        const booking = await startBooking({ inventoryUrl: mockServer.url });
        try {
          const res = await fetch(`${booking.url}/bookings`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ customerName: "Ana Pérez", roomId: "R999", nights: 2 })
          });
          expect(res.status).toBe(404);
          const body = await res.json();
          expect(body).toEqual({
            error: {
              code: "ROOM_NOT_FOUND",
              message: expect.any(String)
            }
          });
        } finally {
          await booking.stop();
        }
      });

      await verifyAgainstRealInventory(pactDir, [stateName]);
    }
  );

  test(
    "TC-CTR-C3-Contrato de habitación no disponible o conflicto al reservar 409",
    {
      tag: ["@TC-CTR-C3", "@booking", "@inventory", "@regression", "@negative", "@contract"]
    },
    async () => {
      const pactDir = preparePactDir("tc-ctr-c3-reserve-conflict-409");
      const stateName = "la habitación R103 no está disponible para reserva";

      const pact = new PactV3({
        consumer: "BookingAPI",
        provider: "InventoryAPI",
        dir: pactDir,
        logLevel: "warn"
      });

      pact
        .given(stateName)
        .uponReceiving("una solicitud POST para reservar la habitación no disponible R103")
        .withRequest({
          method: "POST",
          path: "/rooms/R103/reserve"
        })
        .willRespondWith({
          status: 409,
          headers: { "Content-Type": "application/json" },
          body: {
            error: {
              code: "ROOM_UNAVAILABLE",
              message: like("La habitación no está disponible")
            }
          }
        });

      await pact.executeTest(async mockServer => {
        const res = await fetch(`${mockServer.url}/rooms/R103/reserve`, {
          method: "POST"
        });
        expect(res.status).toBe(409);
        expect(res.headers.get("content-type")).toContain("application/json");
        const body = await res.json();
        expect(body).toEqual({
          error: {
            code: "ROOM_UNAVAILABLE",
            message: expect.any(String)
          }
        });
      });

      await verifyAgainstRealInventory(pactDir, [stateName]);
    }
  );

  test(
    "TC-CTR-C4-Contrato de solicitud de reserva de inventario exitosa 200",
    {
      tag: ["@TC-CTR-C4", "@booking", "@inventory", "@smoke", "@critical", "@contract"]
    },
    async () => {
      const pactDir = preparePactDir("tc-ctr-c4-reserve-success-200");
      const stateCheck = "la habitación R101 está disponible para consulta previa";
      const stateReserve = "la habitación R101 está disponible para ser reservada";

      const pact = new PactV3({
        consumer: "BookingAPI",
        provider: "InventoryAPI",
        dir: pactDir,
        logLevel: "warn"
      });

      pact
        .given(stateCheck)
        .uponReceiving("la verificación previa de disponibilidad de R101 desde Booking API")
        .withRequest({
          method: "GET",
          path: "/rooms/R101/availability"
        })
        .willRespondWith({
          status: 200,
          headers: { "Content-Type": "application/json" },
          body: {
            roomId: "R101",
            available: boolean(true),
            checkedAt: regex(
              "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$",
              "2026-01-15T10:00:00.000Z"
            )
          }
        });

      pact
        .given(stateReserve)
        .uponReceiving("una solicitud POST exitosa para reservar R101 en inventario")
        .withRequest({
          method: "POST",
          path: "/rooms/R101/reserve"
        })
        .willRespondWith({
          status: 200,
          headers: { "Content-Type": "application/json" },
          body: {
            roomId: "R101",
            reserved: boolean(true),
            status: "HELD"
          }
        });

      await pact.executeTest(async mockServer => {
        const booking = await startBooking({ inventoryUrl: mockServer.url });
        try {
          const res = await fetch(`${booking.url}/bookings`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ customerName: "Ana Pérez", roomId: "R101", nights: 2 })
          });
          expect(res.status).toBe(201);
          const body = await res.json();
          expect(body.data).toMatchObject({
            roomId: "R101",
            customerName: "Ana Pérez",
            nights: 2,
            status: "CONFIRMED"
          });
        } finally {
          await booking.stop();
        }
      });

      await verifyAgainstRealInventory(pactDir, [stateCheck, stateReserve]);
    }
  );

  test(
    "TC-CTR-C5-Contrato de respuesta de error del proveedor y estructura estable",
    {
      tag: ["@TC-CTR-C5", "@booking", "@inventory", "@regression", "@negative", "@contract"]
    },
    async () => {
      // 1. Verificación Consumidor + Proveedor real sobre el esquema estándar de error en POST /reserve
      const pactDirProvider = preparePactDir("tc-ctr-c5-provider-error-schema");
      const stateError = "recurso R999 inexistente al solicitar reserva en inventario";

      const providerErrorPact = new PactV3({
        consumer: "BookingAPI",
        provider: "InventoryAPI",
        dir: pactDirProvider,
        logLevel: "warn"
      });

      providerErrorPact
        .given(stateError)
        .uponReceiving("una solicitud POST de reserva sobre recurso inexistente para validar esquema de error")
        .withRequest({
          method: "POST",
          path: "/rooms/R999/reserve"
        })
        .willRespondWith({
          status: 404,
          headers: { "Content-Type": "application/json" },
          body: {
            error: {
              code: regex("^[A-Z_]+$", "ROOM_NOT_FOUND"),
              message: like("Habitación no encontrada")
            }
          }
        });

      await providerErrorPact.executeTest(async mockServer => {
        const res = await fetch(`${mockServer.url}/rooms/R999/reserve`, { method: "POST" });
        expect(res.status).toBe(404);
        const body = await res.json();
        expect(body).toEqual({
          error: {
            code: expect.stringMatching(/^[A-Z_]+$/),
            message: expect.any(String)
          }
        });
      });

      await verifyAgainstRealInventory(pactDirProvider, [stateError]);

      // 2. Verificación del Consumidor (Booking API) ante un error interno 500 JSON del proveedor
      const pactDirConsumer500 = preparePactDir("tc-ctr-c5-consumer-provider-500");
      const consumerResiliencePact = new PactV3({
        consumer: "BookingAPI",
        provider: "InventoryAPI",
        dir: pactDirConsumer500,
        logLevel: "warn"
      });

      consumerResiliencePact
        .given("el proveedor experimenta un error interno controlado")
        .uponReceiving("una consulta de disponibilidad cuando el proveedor responde HTTP 500 con esquema estable")
        .withRequest({
          method: "GET",
          path: "/rooms/R101/availability"
        })
        .willRespondWith({
          status: 500,
          headers: { "Content-Type": "application/json" },
          body: {
            error: {
              code: regex("^[A-Z_]+$", "INVENTORY_INTERNAL_ERROR"),
              message: like("Error interno en el servicio de inventario")
            }
          }
        });

      await consumerResiliencePact.executeTest(async mockServer => {
        const booking = await startBooking({ inventoryUrl: mockServer.url });
        try {
          const res = await fetch(`${booking.url}/bookings`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ customerName: "Ana Pérez", roomId: "R101", nights: 2 })
          });
          expect(res.status).toBe(500);
          const body = await res.json();
          expect(body).toEqual({
            error: {
              code: "INVENTORY_INTERNAL_ERROR",
              message: "Error interno en el servicio de inventario"
            }
          });
        } finally {
          await booking.stop();
        }
      });
    }
  );

  test(
    "TC-CTR-C6-Detección de ruptura de contrato incompatible por el verificador Pact",
    {
      tag: ["@TC-CTR-C6", "@booking", "@inventory", "@negative", "@regression", "@contract"]
    },
    async () => {
      const pactDir = preparePactDir("tc-ctr-c6-breaking-change-detection");
      const stateName = "la habitación R101 existe y está disponible";

      const incompatiblePact = new PactV3({
        consumer: "BookingAPI",
        provider: "InventoryAPI",
        dir: pactDir,
        logLevel: "error"
      });

      incompatiblePact
        .given(stateName)
        .uponReceiving("una expectativa incompatible que exige campos renombrados no provistos por Inventory API")
        .withRequest({
          method: "GET",
          path: "/rooms/R101/availability"
        })
        .willRespondWith({
          status: 200,
          headers: { "Content-Type": "application/json" },
          body: {
            habitacionId: like("R101"),
            status: "AVAILABLE"
          }
        });

      await incompatiblePact.executeTest(async mockServer => {
        const res = await fetch(`${mockServer.url}/rooms/R101/availability`);
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body).toEqual({
          habitacionId: "R101",
          status: "AVAILABLE"
        });
      });

      await expect(verifyAgainstRealInventory(pactDir, [stateName])).rejects.toThrow();
    }
  );
});
