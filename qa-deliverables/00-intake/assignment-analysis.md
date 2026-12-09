# Análisis del Enunciado y Descubrimiento del Repositorio – Reserva360

## 1. Resumen del enunciado
El enunciado (`doc/enunciado_proyecto_final_reserva360.md`) solicita diseñar, automatizar y ejecutar una estrategia integral de aseguramiento de calidad para **Reserva360** (Node.js `>= 20`, Express, almacenamiento en memoria), cubriendo estrategia basada en riesgos, pruebas de integración (mín. 5), pruebas de contrato (mín. 5), pruebas UI end-to-end (mín. 5), pruebas de rendimiento con k6 (4 escenarios), pipelines CI/CD en GitHub Actions con Quality Gates y documentación reproducible. No se debe desarrollar funcionalidad de negocio ni alterar el propósito de laboratorio de la aplicación base.

---

## 2. Requisitos y criterios de aceptación

| ID | Requisito del enunciado | Mínimo / Criterio de aceptación |
| :--- | :--- | :--- |
| **REQ-01** | Test Strategy (`§5.1`) | Descripción de sistema/arquitectura/alcance/fuera de alcance, ≥5 riesgos priorizados, enfoque por nivel justificado, herramientas, ambientes/datos/aislamiento, entrada/salida/suspensión/reanudación, Quality Gates y métricas. |
| **REQ-02** | Pruebas de integración (`§5.2`) | ≥5 pruebas diferenciadas entre `Booking API` e `Inventory API` (éxito `201`, no disponible `409`, inexistente `404`, datos inválidos `400` sin invocar inventario, fallo de inventario `503`); se valora concurrencia (`TC-INT-C6`) y resiliencia (`TC-INT-C7`, `TC-INT-C8`). |
| **REQ-03** | Pruebas de contrato (`§5.3`) | ≥5 verificaciones consumidor-proveedor (`Booking API` → `Inventory API`) con Pact/OpenAPI/JSON Schema cubriendo disponibilidad `200`, `404`, conflicto `409`, reserva `200`, estructura de error estable + validación de *breaking change* (`TC-CTR-C6`). |
| **REQ-04** | Pruebas UI E2E (`§5.4`) | ≥5 flujos en navegador con selectores mantenibles y sin esperas fijas: carga de habitaciones, bloqueo de `R103`, reserva válida + confirmación, validación inválida, actualización de disponibilidad y listado. |
| **REQ-05** | Rendimiento con k6 (`§5.5`) | 4 escenarios (`Smoke`, `Load`, `Stress`, `Spike`), separación `GET` vs `POST`, modelado de `201`/`409`, thresholds explícitos como objetivos de laboratorio, análisis técnico y recomendaciones. |
| **REQ-06** | Pipeline CI/CD (`§5.6`) | GitHub Actions en `pull_request` y `push` a `main` + ejecución bajo demanda, instalación reproducible, build/validación, integración, contratos, UI, k6 `smoke` como Quality Gate, artifacts y despliegue opcional tras controles. |
| **REQ-07** | Documentación y trazabilidad (`§6`, `§7`) | `README.md` claro, trazabilidad riesgo ↔ caso ↔ resultado ↔ gate y reporte honesto de ejecución. |

---

## 3. Mapa real de servicios, endpoints y contratos observados

| Servicio | Archivo / Puerto | Endpoints reales observados | Reglas / Respuestas clave |
| :--- | :--- | :--- | :--- |
| **Inventory API** | `src/inventory.js` (`4001` o `INVENTORY_PORT`) | `GET /health`<br>`GET /rooms`<br>`GET /rooms/:id`<br>`GET /rooms/:id/availability`<br>`POST /rooms/:id/reserve` | Datos iniciales: `R101` (`available: true`), `R102` (`available: true`), `R103` (`available: false`).<br>`/availability` → `200 { roomId, available, checkedAt }` o `404 { error: { code: "ROOM_NOT_FOUND", message } }`.<br>`/reserve` → `200 { roomId, reserved: true, status: "HELD" }`, `409 ROOM_UNAVAILABLE`, `404 ROOM_NOT_FOUND`. |
| **Booking API** | `src/booking.js` (`4002` o `BOOKING_PORT`) | `GET /health`<br>`GET /bookings`<br>`POST /bookings` | Valida `customerName` (string no vacío), `roomId` (string), `nights` (entero `1..30`) → `400 VALIDATION_ERROR`.<br>Consulta `/availability` → `POST /reserve` → `201 { data: { id: "B0001", customerName, roomId, nights, status: "CONFIRMED", createdAt } }`.<br>Ante excepción de red/parseo → `503 INVENTORY_SERVICE_UNAVAILABLE`. |
| **Frontend + Gateway** | `src/gateway.js`, `public/` (`3000` o `PORT`) | `GET /api/health`<br>`/api/inventory/*` → `Inventory API`<br>`/api/bookings/*` → `Booking API` | Sirve `public/index.html` y `public/app.js`. Proxy HTTP vía `fetch`; ante caída upstream devuelve `503 { error: { code: "UPSTREAM_UNAVAILABLE", message } }`. |

---

## 4. Hallazgos y discrepancias en el código base (sin modificar `src/`)
1. **Validación de `roomId` vacío (`src/booking.js:14`):** `typeof roomId !== "string"` permite `roomId: ""` (cadena vacía). Al pasar la validación, `Booking API` llama `GET /rooms//availability` en `Inventory API`, que devuelve HTML `404` de Express y falla `response.json()`, devolviendo `503 INVENTORY_SERVICE_UNAVAILABLE` en lugar de `400 VALIDATION_ERROR`.
2. **Ausencia de timeouts/reintentos/circuit breaker (`src/booking.js:21,28` y `src/gateway.js:15`):** las llamadas `fetch` no incluyen `AbortSignal.timeout(...)`, reintentos ni *idempotency keys*.
3. **Doble salto HTTP al reservar (`src/booking.js:21,28`):** `POST /bookings` ejecuta `GET /availability` seguido de `POST /reserve`; en Node single-threaded funciona secuencialmente para `TC-INT-C6`, pero duplica latencia bajo carga.

---

## 5. Línea base del repositorio y comandos verificados
* **Runtime local observado:** Node.js `v22.19.0`, `k6 v2.4.0`, `@playwright/test ^1.49.1`, `@pact-foundation/pact ^13.2.0`.
* **Comandos reales (`package.json`):** `npm run validate`, `npm test`, `npm run test:integration`, `npm run test:contract`, `npm run test:ui`, `npm run test:resilience`, `npm run test:smoke`, `npm run perf:smoke`, `npm run perf:load`, `npm run perf:stress`, `npm run perf:spike`.
