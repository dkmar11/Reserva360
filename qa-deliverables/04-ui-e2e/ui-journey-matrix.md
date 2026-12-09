# Matriz de Flujos UI / E2E – Reserva360

* **Page Object Model:** `tests/ui/pages/reserva360.page.js` (`Reserva360Page`)
* **Archivo de pruebas:** `tests/ui/reserva360.ui.spec.js`
* **Configuración:** `playwright.config.js` (proyecto `ui`, Chromium headless, `trace: "retain-on-failure"`, `screenshot: "only-on-failure"`, `video: "retain-on-failure"`)
* **Aislamiento:** cada test levanta un stack completo limpio (`startFullStack()`) en puertos efímeros. Sin XPath ni `waitForTimeout`.

## Estrategia de selectores en `Reserva360Page`
* `heading`: `page.getByRole("heading", { level: 1, name: "Habitaciones disponibles" })`
* `roomCards`: `page.getByRole("article")` + filtros por texto visible (`R101`, `Disponible`, `No disponible`, precio)
* Formulario: `page.getByLabel("Nombre del huésped")`, `page.getByLabel("Habitación")`, `page.getByLabel("Noches")`, `page.getByRole("button", { name: "Confirmar reserva" })`
* Mensajes: `page.getByRole("status")` (`#message` con `role="status"`), `#system-status` y `#booking-list` encapsulados en el POM

## Matriz de escenarios

| ID / Caso | Req | Flujo cubierto | Aserciones de negocio | Resultado observado |
| :--- | :--- | :--- | :--- | :--- |
| `TC-E2E-C1-Carga de pantalla y presentación de habitaciones disponibles` | REQ-04 | Carga inicial de `/` | Banner `"Servicios operativos"`, 3 tarjetas (`R101` y `R102` `"Disponible"`, `R103` `"No disponible"` con precios) y listado `"Todavía no hay reservas."` | **PASS** (1.1 s) |
| `TC-E2E-C2-Bloqueo de selección para habitación no disponible R103` | REQ-04 | Inspección de `<select>` de habitaciones | `R103` visible como `"No disponible"` y opciones del selector limitadas a `["", "R101", "R102"]` | **PASS** (1.0 s) |
| `TC-E2E-C3-Registro de reserva válida y mensaje de confirmación` | REQ-04 | Reserva de `Ana Pérez` en `R101` por 3 noches | Mensaje `role="status"` `"Reserva B0001 confirmada correctamente."` y reinicio automático del formulario (`customerName: ""`, `nights: "2"`) | **PASS** (1.2 s) |
| `TC-E2E-C4-Validación comprensible ante solicitud inválida o incompleta` | REQ-04 | Envío vacío + envío con espacios en blanco `"   "` | Validación HTML5 activa en envío vacío; mensaje backend `"customerName, roomId y nights (1-30) son obligatorios"` con espacios y 0 reservas creadas | **PASS** (1.1 s) |
| `TC-E2E-C5-Actualización de disponibilidad y listado tras confirmar reserva` | REQ-04 | Reserva de `Elena Ríos` en `R101` por 2 noches | `R101` pasa a `"No disponible"`, desaparece del `<select>` (`["", "R102"]`) y la fila en `#booking-list` muestra `B0001`, `Elena Ríos`, `R101`, `2 noches`, `CONFIRMED` | **PASS** (1.2 s / aislado 1.2 s) |

## Resumen de ejecución
* **Suite completa (`npm test`):** `5/5` escenarios UI **PASS**.
* **Aislamiento por ID (`npx playwright test --grep "@TC-E2E-C5"`):** `1/1` **PASS** (2.7 s).
