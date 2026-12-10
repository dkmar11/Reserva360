process.env.PACT_DO_NOT_TRACK = "true";

const { test, expect } = require("@playwright/test");
const { PactV3, MatchersV3 } = require("@pact-foundation/pact");
const { startBooking } = require("../../helpers/cluster");
const { CONTRACT_STATES, preparePactDir } = require("../pact-helpers");

const { like, boolean, regex } = MatchersV3;

/**
 * Fase 1 – Contratos del Consumidor (BookingAPI -> InventoryAPI):
 * Define las expectativas del consumidor contra el mock de Pact sin levantar Inventory API
 * y genera los archivos JSON de contrato en pacts/ para su verificación posterior por el proveedor.
 */
test.describe("Contratos Consumidor (Booking API -> Pact Mock)", () => {
  test(
    "TC-CTR-C1-Contrato de consulta de disponibilidad exitosa 200",
    {
      tag: ["@TC-CTR-C1", "@booking", "@inventory", "@smoke", "@contract", "@consumer"]
    },
    async () => {
      const pactDir = preparePactDir("tc-ctr-c1-availability-200");

      const pact = new PactV3({
        consumer: "BookingAPI",
        provider: "InventoryAPI",
        dir: pactDir,
        logLevel: "warn"
      });

      pact
        .given(CONTRACT_STATES.C1_AVAILABLE)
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
    }
  );

  test(
    "TC-CTR-C2-Contrato de habitación inexistente 404 y estructura de error",
    {
      tag: ["@TC-CTR-C2", "@booking", "@inventory", "@regression", "@negative", "@contract", "@consumer"]
    },
    async () => {
      const pactDir = preparePactDir("tc-ctr-c2-room-not-found-404");

      const pact = new PactV3({
        consumer: "BookingAPI",
        provider: "InventoryAPI",
        dir: pactDir,
        logLevel: "warn"
      });

      pact
        .given(CONTRACT_STATES.C2_NOT_FOUND)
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
    }
  );

  test(
    "TC-CTR-C3-Contrato de habitación no disponible o conflicto al reservar 409",
    {
      tag: ["@TC-CTR-C3", "@booking", "@inventory", "@regression", "@negative", "@contract", "@consumer"]
    },
    async () => {
      const pactDir = preparePactDir("tc-ctr-c3-reserve-conflict-409");

      const pact = new PactV3({
        consumer: "BookingAPI",
        provider: "InventoryAPI",
        dir: pactDir,
        logLevel: "warn"
      });

      pact
        .given(CONTRACT_STATES.C3_UNAVAILABLE)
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
    }
  );

  test(
    "TC-CTR-C4-Contrato de solicitud de reserva de inventario exitosa 200",
    {
      tag: ["@TC-CTR-C4", "@booking", "@inventory", "@smoke", "@critical", "@contract", "@consumer"]
    },
    async () => {
      const pactDir = preparePactDir("tc-ctr-c4-reserve-success-200");

      const pact = new PactV3({
        consumer: "BookingAPI",
        provider: "InventoryAPI",
        dir: pactDir,
        logLevel: "warn"
      });

      pact
        .given(CONTRACT_STATES.C4_CHECK_AVAILABLE)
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
        .given(CONTRACT_STATES.C4_RESERVE_AVAILABLE)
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
    }
  );

  test(
    "TC-CTR-C5-Contrato de respuesta de error del proveedor y estructura estable",
    {
      tag: ["@TC-CTR-C5", "@booking", "@inventory", "@regression", "@negative", "@contract", "@consumer"]
    },
    async () => {
      // 1. Contrato de esquema estándar de error en POST /rooms/:id/reserve (verificado luego por el proveedor real)
      const pactDirProvider = preparePactDir("tc-ctr-c5-provider-error-schema");

      const providerErrorPact = new PactV3({
        consumer: "BookingAPI",
        provider: "InventoryAPI",
        dir: pactDirProvider,
        logLevel: "warn"
      });

      providerErrorPact
        .given(CONTRACT_STATES.C5_RESERVE_NOT_FOUND)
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

      // 2. Validación consumer-only de Booking API ante un error interno 500 JSON estable del proveedor
      const pactDirConsumer500 = preparePactDir("tc-ctr-c5-consumer-provider-500");
      const consumerResiliencePact = new PactV3({
        consumer: "BookingAPI",
        provider: "InventoryAPI",
        dir: pactDirConsumer500,
        logLevel: "warn"
      });

      consumerResiliencePact
        .given(CONTRACT_STATES.C5_INTERNAL_ERROR)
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
});
