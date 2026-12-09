const { test: base, expect } = require("@playwright/test");
const { startFullStack } = require("../helpers/cluster");
const { Reserva360Page } = require("./pages/reserva360.page");

/**
 * Fixture de aislamiento estricto: levanta una instancia limpia de Inventory + Booking + Gateway
 * por cada prueba UI, garantizando que cualquier caso (@TC-E2E-C1 .. @TC-E2E-C5) pueda ejecutarse
 * de forma independiente sin depender del orden ni contaminar datos en memoria.
 */
const test = base.extend({
  appUrl: async ({}, use) => {
    if (process.env.EXTERNAL_BASE_URL) {
      await use(process.env.EXTERNAL_BASE_URL);
      return;
    }
    const stack = await startFullStack();
    try {
      await use(stack.gatewayUrl);
    } finally {
      await stack.stop();
    }
  }
});

test.describe("Flujos críticos End-to-End en UI – Reserva360", () => {
  test(
    "TC-E2E-C1-Carga de pantalla y presentación de habitaciones disponibles",
    {
      tag: ["@TC-E2E-C1", "@inventory", "@gateway", "@smoke", "@ui"]
    },
    async ({ page, appUrl }) => {
      const ui = new Reserva360Page(page);
      await ui.goto(appUrl);
      await ui.expectOperational();

      await expect(ui.roomCards).toHaveCount(3);

      const roomR101 = ui.roomCard("R101");
      await expect(roomR101.getByRole("heading", { name: "Suite Andina" })).toBeVisible();
      await expect(roomR101.getByText("$120 / noche")).toBeVisible();
      await expect(roomR101.getByText("Disponible", { exact: true })).toBeVisible();

      const roomR102 = ui.roomCard("R102");
      await expect(roomR102.getByRole("heading", { name: "Habitación Ejecutiva" })).toBeVisible();
      await expect(roomR102.getByText("$85 / noche")).toBeVisible();
      await expect(roomR102.getByText("Disponible", { exact: true })).toBeVisible();

      const roomR103 = ui.roomCard("R103");
      await expect(roomR103.getByRole("heading", { name: "Habitación Familiar" })).toBeVisible();
      await expect(roomR103.getByText("$150 / noche")).toBeVisible();
      await expect(roomR103.getByText("No disponible", { exact: true })).toBeVisible();

      await expect(ui.bookingList).toHaveText("Todavía no hay reservas.");
    }
  );

  test(
    "TC-E2E-C2-Bloqueo de selección para habitación no disponible R103",
    {
      tag: ["@TC-E2E-C2", "@inventory", "@gateway", "@regression", "@negative", "@ui"]
    },
    async ({ page, appUrl }) => {
      const ui = new Reserva360Page(page);
      await ui.goto(appUrl);
      await ui.expectOperational();

      await expect(ui.roomCard("R103").getByText("No disponible", { exact: true })).toBeVisible();

      const optionValues = await ui.getSelectableRoomValues();
      expect(optionValues).toEqual(["", "R101", "R102"]);
      expect(optionValues).not.toContain("R103");
    }
  );

  test(
    "TC-E2E-C3-Registro de reserva válida y mensaje de confirmación",
    {
      tag: ["@TC-E2E-C3", "@booking", "@gateway", "@smoke", "@critical", "@ui"]
    },
    async ({ page, appUrl }) => {
      const ui = new Reserva360Page(page);
      await ui.goto(appUrl);
      await ui.expectOperational();

      await ui.createBooking({
        customerName: "Ana Pérez",
        roomId: "R101",
        nights: 3
      });

      await expect(ui.feedbackMessage).toHaveText("Reserva B0001 confirmada correctamente.");
      await expect(ui.customerNameInput).toHaveValue("");
      await expect(ui.nightsInput).toHaveValue("2");
    }
  );

  test(
    "TC-E2E-C4-Validación comprensible ante solicitud inválida o incompleta",
    {
      tag: ["@TC-E2E-C4", "@booking", "@gateway", "@regression", "@negative", "@ui"]
    },
    async ({ page, appUrl }) => {
      const ui = new Reserva360Page(page);
      await ui.goto(appUrl);
      await ui.expectOperational();

      // 1. Intento incompleto (sin nombre ni habitación): validación nativa HTML5 bloquea el envío
      await ui.submitButton.click();

      const validationMsg = await ui.customerNameInput.evaluate(el => el.validationMessage);
      expect(validationMsg.length).toBeGreaterThan(0);
      await expect(ui.bookingList).toHaveText("Todavía no hay reservas.");

      // 2. Intento con espacios en blanco ("   "): supera longitud mínima en HTML pero muestra validación clara del backend
      await ui.createBooking({
        customerName: "   ",
        roomId: "R101",
        nights: 2
      });

      await expect(ui.feedbackMessage).toHaveText(
        "customerName, roomId y nights (1-30) son obligatorios"
      );
      await expect(ui.bookingList).toHaveText("Todavía no hay reservas.");
    }
  );

  test(
    "TC-E2E-C5-Actualización de disponibilidad y listado tras confirmar reserva",
    {
      tag: ["@TC-E2E-C5", "@booking", "@inventory", "@gateway", "@critical", "@regression", "@ui"]
    },
    async ({ page, appUrl }) => {
      const ui = new Reserva360Page(page);
      await ui.goto(appUrl);
      await ui.expectOperational();

      await ui.createBooking({
        customerName: "Elena Ríos",
        roomId: "R101",
        nights: 2
      });

      await expect(ui.feedbackMessage).toHaveText("Reserva B0001 confirmada correctamente.");

      // La tarjeta de R101 pasa a "No disponible"
      const roomR101 = ui.roomCard("R101");
      await expect(roomR101.getByText("No disponible", { exact: true })).toBeVisible();

      // R101 desaparece del selector de nuevas reservas
      const remainingOptions = await ui.getSelectableRoomValues();
      expect(remainingOptions).toEqual(["", "R102"]);

      // La reserva confirmada se muestra en el listado inferior
      await expect(ui.bookingRows).toHaveCount(1);
      await expect(ui.bookingRows).toContainText("B0001");
      await expect(ui.bookingRows).toContainText("Elena Ríos");
      await expect(ui.bookingRows).toContainText("R101");
      await expect(ui.bookingRows).toContainText("2 noches");
      await expect(ui.bookingRows).toContainText("CONFIRMED");
    }
  );
});
