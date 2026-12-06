const { test: base, expect } = require("@playwright/test");
const { startFullStack } = require("../helpers/cluster");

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
      await page.goto(appUrl);

      await expect(page.locator("#system-status")).toHaveText("Servicios operativos");

      const roomCards = page.locator("#room-list article.room");
      await expect(roomCards).toHaveCount(3);

      const roomR101 = roomCards.filter({ hasText: "R101" });
      await expect(roomR101.getByRole("heading", { name: "Suite Andina" })).toBeVisible();
      await expect(roomR101.locator(".pill")).toHaveText("Disponible");

      const roomR102 = roomCards.filter({ hasText: "R102" });
      await expect(roomR102.getByRole("heading", { name: "Habitación Ejecutiva" })).toBeVisible();
      await expect(roomR102.locator(".pill")).toHaveText("Disponible");

      const roomR103 = roomCards.filter({ hasText: "R103" });
      await expect(roomR103.getByRole("heading", { name: "Habitación Familiar" })).toBeVisible();
      await expect(roomR103.locator(".pill.off")).toHaveText("No disponible");
    }
  );

  test(
    "TC-E2E-C2-Bloqueo de selección para habitación no disponible R103",
    {
      tag: ["@TC-E2E-C2", "@inventory", "@gateway", "@regression", "@negative", "@ui"]
    },
    async ({ page, appUrl }) => {
      await page.goto(appUrl);
      await expect(page.locator("#system-status")).toHaveText("Servicios operativos");

      const roomSelect = page.getByLabel("Habitación");
      const optionValues = await roomSelect.locator("option").evaluateAll(options =>
        options.map(opt => opt.value)
      );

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
      await page.goto(appUrl);
      await expect(page.locator("#system-status")).toHaveText("Servicios operativos");

      await page.getByLabel("Nombre del huésped").fill("Ana Pérez");
      await page.getByLabel("Habitación").selectOption("R101");
      await page.getByLabel("Noches").fill("3");
      await page.getByRole("button", { name: "Confirmar reserva" }).click();

      await expect(page.locator("#message")).toHaveText(
        "Reserva B0001 confirmada correctamente."
      );
    }
  );

  test(
    "TC-E2E-C4-Validación comprensible ante solicitud inválida o incompleta",
    {
      tag: ["@TC-E2E-C4", "@booking", "@gateway", "@regression", "@negative", "@ui"]
    },
    async ({ page, appUrl }) => {
      await page.goto(appUrl);
      await expect(page.locator("#system-status")).toHaveText("Servicios operativos");

      // 1. Intento incompleto (sin nombre ni habitación): validación nativa HTML5 bloquea el envío
      const customerInput = page.getByLabel("Nombre del huésped");
      await page.getByRole("button", { name: "Confirmar reserva" }).click();

      const validationMsg = await customerInput.evaluate(el => el.validationMessage);
      expect(validationMsg.length).toBeGreaterThan(0);
      await expect(page.locator("#booking-list")).toHaveText("Todavía no hay reservas.");

      // 2. Intento con espacios en blanco ("   "): supera longitud mínima en HTML pero muestra validación clara del backend
      await customerInput.fill("   ");
      await page.getByLabel("Habitación").selectOption("R101");
      await page.getByLabel("Noches").fill("2");
      await page.getByRole("button", { name: "Confirmar reserva" }).click();

      await expect(page.locator("#message")).toHaveText(
        "customerName, roomId y nights (1-30) son obligatorios"
      );
      await expect(page.locator("#booking-list")).toHaveText("Todavía no hay reservas.");
    }
  );

  test(
    "TC-E2E-C5-Actualización de disponibilidad y listado tras confirmar reserva",
    {
      tag: ["@TC-E2E-C5", "@booking", "@inventory", "@gateway", "@critical", "@regression", "@ui"]
    },
    async ({ page, appUrl }) => {
      await page.goto(appUrl);
      await expect(page.locator("#system-status")).toHaveText("Servicios operativos");

      await page.getByLabel("Nombre del huésped").fill("Elena Ríos");
      await page.getByLabel("Habitación").selectOption("R101");
      await page.getByLabel("Noches").fill("2");
      await page.getByRole("button", { name: "Confirmar reserva" }).click();

      await expect(page.locator("#message")).toHaveText(
        "Reserva B0001 confirmada correctamente."
      );

      // La tarjeta de R101 pasa a "No disponible"
      const roomR101 = page.locator("#room-list article.room").filter({ hasText: "R101" });
      await expect(roomR101.locator(".pill.off")).toHaveText("No disponible");

      // R101 desaparece del selector de nuevas reservas
      const remainingOptions = await page
        .getByLabel("Habitación")
        .locator("option")
        .evaluateAll(options => options.map(opt => opt.value));
      expect(remainingOptions).toEqual(["", "R102"]);

      // La reserva confirmada se muestra en el listado inferior
      const bookingRow = page.locator("#booking-list .booking-row");
      await expect(bookingRow).toHaveCount(1);
      await expect(bookingRow).toContainText("B0001");
      await expect(bookingRow).toContainText("Elena Ríos");
      await expect(bookingRow).toContainText("R101");
      await expect(bookingRow).toContainText("2 noches");
      await expect(bookingRow).toContainText("CONFIRMED");
    }
  );
});
