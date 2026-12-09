const { expect } = require("@playwright/test");

/**
 * Page Object Model para la vista principal de Reserva360.
 * Prioriza selectores accesibles por rol, etiqueta y texto visible.
 */
class Reserva360Page {
  constructor(page) {
    this.page = page;
    this.statusBanner = page.locator("#system-status");
    this.heading = page.getByRole("heading", { level: 1, name: "Habitaciones disponibles" });
    this.roomCards = page.getByRole("article");
    this.customerNameInput = page.getByLabel("Nombre del huésped");
    this.roomSelect = page.getByLabel("Habitación");
    this.nightsInput = page.getByLabel("Noches");
    this.submitButton = page.getByRole("button", { name: "Confirmar reserva" });
    this.feedbackMessage = page.getByRole("status");
    this.bookingList = page.locator("#booking-list");
    this.bookingRows = page.locator("#booking-list .booking-row");
  }

  async goto(url) {
    await this.page.goto(url);
  }

  async expectOperational() {
    await expect(this.heading).toBeVisible();
    await expect(this.statusBanner).toHaveText("Servicios operativos");
  }

  roomCard(roomId) {
    return this.roomCards.filter({ hasText: roomId });
  }

  async getSelectableRoomValues() {
    return this.roomSelect
      .locator("option")
      .evaluateAll(options => options.map(opt => opt.value));
  }

  async createBooking({ customerName, roomId, nights }) {
    if (customerName !== undefined) {
      await this.customerNameInput.fill(customerName);
    }
    if (roomId !== undefined) {
      await this.roomSelect.selectOption(roomId);
    }
    if (nights !== undefined) {
      await this.nightsInput.fill(String(nights));
    }
    await this.submitButton.click();
  }
}

module.exports = { Reserva360Page };
