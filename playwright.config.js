const { defineConfig, devices } = require("@playwright/test");

/**
 * Configuración unificada de Playwright para Reserva360:
 * - integration: pruebas de integración entre Booking API e Inventory API (APIRequestContext).
 * - contract: pruebas de contrato consumidor-proveedor con Pact JS.
 * - ui: pruebas end-to-end en navegador Chromium sobre Frontend + Gateway.
 *
 * Cada caso utiliza aislamiento estricto por proceso/puerto efímero y taxonomía de tags en 3 dimensiones.
 */
module.exports = defineConfig({
  testDir: "./tests",
  testIgnore: ["**/perf/**"],
  timeout: 45_000,
  expect: {
    timeout: 10_000
  },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report", open: "never" }],
    ["json", { outputFile: "test-results/results.json" }],
    ["junit", { outputFile: "test-results/junit.xml" }]
  ],
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure"
  },
  projects: [
    {
      name: "integration",
      testDir: "./tests/integration",
      testMatch: /.*\.spec\.js/
    },
    {
      name: "contract",
      testDir: "./tests/contract",
      testMatch: /.*\.spec\.js/
    },
    {
      name: "ui",
      testDir: "./tests/ui",
      testMatch: /.*\.spec\.js/,
      use: {
        ...devices["Desktop Chrome"],
        headless: true
      }
    }
  ]
});
