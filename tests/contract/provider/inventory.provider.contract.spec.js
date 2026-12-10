process.env.PACT_DO_NOT_TRACK = "true";

const { test, expect } = require("@playwright/test");
const { PactV3, MatchersV3 } = require("@pact-foundation/pact");
const {
  CONTRACT_STATES,
  preparePactDir,
  verifyAgainstRealInventory
} = require("../pact-helpers");

const { like } = MatchersV3;

/**
 * Fase 2 – Verificación del Proveedor (InventoryAPI real contra contratos Pact):
 * Ejecuta el Verifier de Pact sobre los archivos JSON generados por el consumidor
 * sin levantar Booking API, restableciendo el estado en memoria mediante stateHandlers.
 */
test.describe("Verificación de Contratos Proveedor (Inventory API real)", () => {
  test(
    "TC-CTR-C1-Verificación proveedor de consulta de disponibilidad exitosa 200",
    {
      tag: ["@TC-CTR-C1", "@inventory", "@smoke", "@contract", "@provider"]
    },
    async () => {
      await verifyAgainstRealInventory("tc-ctr-c1-availability-200", [
        CONTRACT_STATES.C1_AVAILABLE
      ]);
    }
  );

  test(
    "TC-CTR-C2-Verificación proveedor de habitación inexistente 404 y estructura de error",
    {
      tag: ["@TC-CTR-C2", "@inventory", "@regression", "@negative", "@contract", "@provider"]
    },
    async () => {
      await verifyAgainstRealInventory("tc-ctr-c2-room-not-found-404", [
        CONTRACT_STATES.C2_NOT_FOUND
      ]);
    }
  );

  test(
    "TC-CTR-C3-Verificación proveedor de habitación no disponible o conflicto al reservar 409",
    {
      tag: ["@TC-CTR-C3", "@inventory", "@regression", "@negative", "@contract", "@provider"]
    },
    async () => {
      await verifyAgainstRealInventory("tc-ctr-c3-reserve-conflict-409", [
        CONTRACT_STATES.C3_UNAVAILABLE
      ]);
    }
  );

  test(
    "TC-CTR-C4-Verificación proveedor de solicitud de reserva de inventario exitosa 200",
    {
      tag: ["@TC-CTR-C4", "@inventory", "@smoke", "@critical", "@contract", "@provider"]
    },
    async () => {
      await verifyAgainstRealInventory("tc-ctr-c4-reserve-success-200", [
        CONTRACT_STATES.C4_CHECK_AVAILABLE,
        CONTRACT_STATES.C4_RESERVE_AVAILABLE
      ]);
    }
  );

  test(
    "TC-CTR-C5-Verificación proveedor de respuesta de error y estructura estable",
    {
      tag: ["@TC-CTR-C5", "@inventory", "@regression", "@negative", "@contract", "@provider"]
    },
    async () => {
      await verifyAgainstRealInventory("tc-ctr-c5-provider-error-schema", [
        CONTRACT_STATES.C5_RESERVE_NOT_FOUND
      ]);
    }
  );

  test(
    "TC-CTR-C6-Detección de ruptura de contrato incompatible por el verificador Pact",
    {
      tag: ["@TC-CTR-C6", "@booking", "@inventory", "@negative", "@regression", "@contract", "@provider"]
    },
    async () => {
      const pactDir = preparePactDir("tc-ctr-c6-breaking-change-detection");

      const incompatiblePact = new PactV3({
        consumer: "BookingAPI",
        provider: "InventoryAPI",
        dir: pactDir,
        logLevel: "error"
      });

      incompatiblePact
        .given(CONTRACT_STATES.C1_AVAILABLE)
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

      await expect(
        verifyAgainstRealInventory(pactDir, [CONTRACT_STATES.C1_AVAILABLE])
      ).rejects.toThrow();
    }
  );
});
