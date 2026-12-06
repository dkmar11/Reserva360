const { test, expect } = require("@playwright/test");
const {
  getFreePort,
  startBooking,
  startBookingAndInventory,
  startSpyServer
} = require("../helpers/cluster");

test.describe("Integración Booking API <-> Inventory API", () => {
  test(
    "TC-INT-C1-Reserva exitosa en habitación disponible y actualización de inventario",
    {
      tag: ["@TC-INT-C1", "@booking", "@inventory", "@smoke", "@critical", "@integration"]
    },
    async ({ playwright }) => {
      const stack = await startBookingAndInventory();
      const bookingApi = await playwright.request.newContext({ baseURL: stack.bookingUrl });
      const inventoryApi = await playwright.request.newContext({ baseURL: stack.inventoryUrl });

      try {
        const createRes = await bookingApi.post("/bookings", {
          data: {
            customerName: "Ana Pérez",
            roomId: "R101",
            nights: 2
          }
        });

        expect(createRes.status()).toBe(201);
        const createBody = await createRes.json();
        expect(createBody.data).toMatchObject({
          id: "B0001",
          customerName: "Ana Pérez",
          roomId: "R101",
          nights: 2,
          status: "CONFIRMED"
        });
        expect(Date.parse(createBody.data.createdAt)).not.toBeNaN();

        const availabilityRes = await inventoryApi.get("/rooms/R101/availability");
        expect(availabilityRes.status()).toBe(200);
        const availabilityBody = await availabilityRes.json();
        expect(availabilityBody).toMatchObject({
          roomId: "R101",
          available: false
        });

        const listRes = await bookingApi.get("/bookings");
        expect(listRes.status()).toBe(200);
        const listBody = await listRes.json();
        expect(listBody.data).toHaveLength(1);
        expect(listBody.data[0].id).toBe("B0001");
      } finally {
        await bookingApi.dispose();
        await inventoryApi.dispose();
        await stack.stop();
      }
    }
  );

  test(
    "TC-INT-C2-Rechazo de reserva por habitación no disponible conservando error 409",
    {
      tag: ["@TC-INT-C2", "@booking", "@inventory", "@regression", "@negative", "@integration"]
    },
    async ({ playwright }) => {
      const stack = await startBookingAndInventory();
      const bookingApi = await playwright.request.newContext({ baseURL: stack.bookingUrl });

      try {
        const res = await bookingApi.post("/bookings", {
          data: {
            customerName: "Carlos Gómez",
            roomId: "R103",
            nights: 3
          }
        });

        expect(res.status()).toBe(409);
        const body = await res.json();
        expect(body).toEqual({
          error: {
            code: "ROOM_UNAVAILABLE",
            message: expect.any(String)
          }
        });
        expect(body.error.message.length).toBeGreaterThan(0);

        const listRes = await bookingApi.get("/bookings");
        const listBody = await listRes.json();
        expect(listBody.data).toEqual([]);
      } finally {
        await bookingApi.dispose();
        await stack.stop();
      }
    }
  );

  test(
    "TC-INT-C3-Propagación controlada de error 404 para habitación inexistente",
    {
      tag: ["@TC-INT-C3", "@booking", "@inventory", "@regression", "@negative", "@integration"]
    },
    async ({ playwright }) => {
      const stack = await startBookingAndInventory();
      const bookingApi = await playwright.request.newContext({ baseURL: stack.bookingUrl });

      try {
        const res = await bookingApi.post("/bookings", {
          data: {
            customerName: "Lucía Fernández",
            roomId: "R999",
            nights: 1
          }
        });

        expect(res.status()).toBe(404);
        const body = await res.json();
        expect(body).toEqual({
          error: {
            code: "ROOM_NOT_FOUND",
            message: "Habitación no encontrada"
          }
        });

        const listRes = await bookingApi.get("/bookings");
        const listBody = await listRes.json();
        expect(listBody.data).toEqual([]);
      } finally {
        await bookingApi.dispose();
        await stack.stop();
      }
    }
  );

  test(
    "TC-INT-C4-Rechazo 400 por datos inválidos sin invocar a Inventory API",
    {
      tag: ["@TC-INT-C4", "@booking", "@regression", "@negative", "@integration"]
    },
    async ({ playwright }) => {
      const inventorySpy = await startSpyServer();
      const booking = await startBooking({ inventoryUrl: inventorySpy.url });
      const bookingApi = await playwright.request.newContext({ baseURL: booking.url });

      try {
        const invalidPayloads = [
          { customerName: "   ", roomId: "R101", nights: 2 },
          { customerName: "Ana Pérez", roomId: "R101", nights: 0 },
          { customerName: "Ana Pérez", roomId: "R101", nights: 31 },
          { customerName: "Ana Pérez", roomId: "R101", nights: 2.5 },
          { customerName: "Ana Pérez", nights: 2 }
        ];

        for (const payload of invalidPayloads) {
          const res = await bookingApi.post("/bookings", { data: payload });
          expect(res.status()).toBe(400);
          const body = await res.json();
          expect(body).toEqual({
            error: {
              code: "VALIDATION_ERROR",
              message: expect.any(String)
            }
          });
        }

        expect(inventorySpy.requests).toHaveLength(0);

        const listRes = await bookingApi.get("/bookings");
        const listBody = await listRes.json();
        expect(listBody.data).toEqual([]);
      } finally {
        await bookingApi.dispose();
        await booking.stop();
        await inventorySpy.stop();
      }
    }
  );

  test(
    "TC-INT-C5-Respuesta 503 controlada ante fallo de Inventory API sin confirmar reserva",
    {
      tag: ["@TC-INT-C5", "@booking", "@inventory", "@critical", "@negative", "@integration"]
    },
    async ({ playwright }) => {
      const unreachablePort = await getFreePort();
      const booking = await startBooking({
        inventoryUrl: `http://127.0.0.1:${unreachablePort}`
      });
      const bookingApi = await playwright.request.newContext({ baseURL: booking.url });

      try {
        const res = await bookingApi.post("/bookings", {
          data: {
            customerName: "Diego Morales",
            roomId: "R101",
            nights: 4
          }
        });

        expect(res.status()).toBe(503);
        const body = await res.json();
        expect(body).toEqual({
          error: {
            code: "INVENTORY_SERVICE_UNAVAILABLE",
            message: expect.any(String)
          }
        });

        const listRes = await bookingApi.get("/bookings");
        expect(listRes.status()).toBe(200);
        const listBody = await listRes.json();
        expect(listBody.data).toEqual([]);
      } finally {
        await bookingApi.dispose();
        await booking.stop();
      }
    }
  );

  test(
    "TC-INT-C6-Control de doble intento concurrente sobre la misma habitación",
    {
      tag: ["@TC-INT-C6", "@booking", "@inventory", "@critical", "@regression", "@integration"]
    },
    async ({ playwright }) => {
      const stack = await startBookingAndInventory();
      const bookingApiA = await playwright.request.newContext({ baseURL: stack.bookingUrl });
      const bookingApiB = await playwright.request.newContext({ baseURL: stack.bookingUrl });
      const inventoryApi = await playwright.request.newContext({ baseURL: stack.inventoryUrl });

      try {
        const [resA, resB] = await Promise.all([
          bookingApiA.post("/bookings", {
            data: { customerName: "Huésped Uno", roomId: "R102", nights: 2 }
          }),
          bookingApiB.post("/bookings", {
            data: { customerName: "Huésped Dos", roomId: "R102", nights: 3 }
          })
        ]);

        const statuses = [resA.status(), resB.status()].sort((a, b) => a - b);
        expect(statuses).toEqual([201, 409]);

        const listRes = await bookingApiA.get("/bookings");
        const listBody = await listRes.json();
        expect(listBody.data).toHaveLength(1);
        expect(listBody.data[0]).toMatchObject({
          roomId: "R102",
          status: "CONFIRMED"
        });

        const availabilityRes = await inventoryApi.get("/rooms/R102/availability");
        const availabilityBody = await availabilityRes.json();
        expect(availabilityBody.available).toBe(false);
      } finally {
        await bookingApiA.dispose();
        await bookingApiB.dispose();
        await inventoryApi.dispose();
        await stack.stop();
      }
    }
  );
});
