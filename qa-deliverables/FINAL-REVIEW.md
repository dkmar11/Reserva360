# Auditoría Independiente de Entregables – Reserva360

* **Estado global:** **READY WITH GAPS**
* **Motivo del estado:** Todas las suites funcionales automatizadas (`24/24` ejecuciones: `8` integración, `5` contrato consumidor, `6` verificación de proveedor y `5` UI E2E), la validación de sintaxis (`npm run validate`), `k6 inspect` (4 escenarios) y la validación YAML (7 archivos CI/CD) aprobaron localmente. Quedan como brechas explícitas: (1) `load`, `stress` y `spike` de k6 están `NOT RUN`, (2) el re-run de `npm run perf:smoke` posterior al refactor de `scenarios` fue omitido por decisión del usuario (`NOT RE-RUN`), (3) los workflows de GitHub Actions no se han ejecutado en runners remotos de GitHub, y (4) existen brechas menores en el código fuente base (`src/`) documentadas sin modificar.

---

## 1. Cobertura de requisitos del enunciado

| Req ID | Descripción | Artefactos clave | Estado |
| :--- | :--- | :--- | :--- |
| **REQ-01** | Test Strategy (`doc/test-strategy.md`) | `doc/test-strategy.md`, `qa-deliverables/01-strategy/test-strategy.md` | **PASS** |
| **REQ-02** | Pruebas de integración (≥5) | `tests/integration/booking-inventory.integration.spec.js` (`8` casos: `TC-INT-C1..C8`) | **PASS** |
| **REQ-03** | Pruebas de contrato (≥5) | `tests/contract/consumer/booking.consumer.contract.spec.js`, `tests/contract/provider/inventory.provider.contract.spec.js`, `pacts/` (`6` contratos: `5` `@consumer` + `6` `@provider`) | **PASS** |
| **REQ-04** | Pruebas UI E2E (≥5) | `tests/ui/reserva360.ui.spec.js` (`5` casos: `TC-E2E-C1..C5`), `tests/ui/pages/reserva360.page.js` | **PASS** |
| **REQ-05** | Rendimiento k6 (4 escenarios) | `tests/perf/k6/*.js`, `doc/performance-report.md`, `qa-deliverables/05-performance/performance-plan.md` | **PARTIAL** (`smoke` pre-refactor `PASS`; post-refactor `k6 inspect` `PASS`; `load`/`stress`/`spike` `NOT RUN`) |
| **REQ-06** | Pipeline CI/CD | `.github/workflows/*.yml`, `.github/actions/setup-reserva360/action.yml`, `scripts/*.js` | **PARTIAL** (validación YAML y scripts locales `PASS`; run remoto en GitHub `NOT RUN`) |
| **REQ-07** | Documentación y trazabilidad | `README.md`, `qa-deliverables/00-intake/*`, `qa-deliverables/FINAL-REPORT.md` | **PASS** |

---

## 2. Hallazgos clasificados por severidad

| Severidad | Hallazgo y evidencia | Impacto / Recomendación |
| :---: | :--- | :--- |
| **Medium** | **Validación incompleta de `roomId` vacío en la app base** (`src/booking.js:14`): `typeof roomId !== "string"` acepta `""`. Al consultar `GET /rooms//availability`, `Inventory API` devuelve HTML `404` y `Booking API` lanza error al hacer `response.json()`, respondiendo `503 INVENTORY_SERVICE_UNAVAILABLE` en lugar de `400 VALIDATION_ERROR`. | Documentado sin modificar `src/`. En una fase futura de mantenimiento corregir a `typeof roomId !== "string" || !roomId.trim()`. |
| **Medium** | **Ausencia de timeouts, reintentos y clave de idempotencia en `src/`** (`src/booking.js:21,28`, `src/gateway.js:15`): las llamadas `fetch` upstream no tienen `AbortSignal.timeout(...)` y `POST /bookings` no soporta idempotency key. | Riesgo de acumulación de sockets bajo carga extrema (`Stress`). Documentado en `doc/performance-report.md` y `resilience-test-matrix.md`. |
| **Low** | **Health check superficial en Gateway** (`src/gateway.js:31`): `GET /api/health` responde `200 UP` independientemente del estado de `Booking API` o `Inventory API` (comprobado en `TC-INT-C8`). | Adecuado para liveness local; para readiness real conviene verificar dependencias upstream en el futuro. |
| **Low** | **Alcance consumer-only de la segunda interacción en `TC-CTR-C5`** (`tests/contract/consumer/booking.consumer.contract.spec.js:295-336`): la simulación `500` valida el consumidor `Booking API` contra el mock Pact sin verificación del proveedor real (porque `Inventory API` no expone fallo `500` nativo), mientras la primera interacción (`404` en `POST /reserve`) sí se verifica en `inventory.provider.contract.spec.js` contra `Inventory API` real. | Transparencia documental mantenida en `contract-map.md`. |
| **Low** | **Cobertura pendiente de cargas largas y ejecución remota:** `load` (6m), `stress` (9m), `spike` (4m), el re-run completo de `perf:smoke` tras el ajuste a `scenarios`, y la ejecución real en GitHub Actions están pendientes. | Ejecutar localmente o disparar `qa-tests.yml` / `deploy.yml` al subir al repositorio remoto. |

---

## 3. Verificación de lista de auditoría (12 puntos)
* **Consistencia API (`endpoints`/`métodos`/`payloads`):** verificada entre `src/inventory.js`, `src/booking.js`, `src/gateway.js`, `public/app.js`, pruebas de integración, contratos Pact y UI.
* **Límites reales en integración y contratos:** los 8 tests de integración usan procesos Express reales sobre TCP (con spy en `TC-INT-C4` y proxy de fallos en `TC-INT-C7`); los 6 contratos usan `PactV3` + `Verifier` sobre `Inventory API` real (incluyendo ruptura negativa en `TC-CTR-C6`).
* **Calidad UI Playwright:** POM `Reserva360Page`, selectores accesibles (`getByRole`, `getByLabel`, `getByText`), 0 XPath y 0 `waitForTimeout`.
* **Seguridad y datos:** 0 secretos, 0 datos personales reales (solo datos sintéticos), 0 TODOs sin resolver, `permissions: contents: read` en todos los workflows y guarda `localhost` en `scripts/run-k6.js`.

## 4. Comandos ejecutados y resultados observados

| Comando | Resultado | Observación |
| :--- | :---: | :--- |
| `npm run validate` | **PASS** | `Sintaxis validada correctamente (10 archivos).` |
| `npm test` | **PASS** | `24 passed (18.4s)`: 8 integración + 5 contratos `@consumer` + 6 verificación `@provider` + 5 UI |
| `npm run test:contract:consumer` | **PASS** | `5 passed (6.1s)` sin levantar `Inventory API` |
| `npm run test:contract:provider` | **PASS** | `6 passed` contra `Inventory API` real sin levantar `Booking API` |
| `npx playwright test --grep "@TC-CTR-C2"` | **PASS** | `2 passed` (consumidor `C2` + proveedor `C2`) |
| `npx playwright test --grep "@TC-INT-C7"` | **PASS** | `1 passed (1.9s)` |
| `npx playwright test --grep "@TC-CTR-C6"` | **PASS** | `1 passed (2.6s)` |
| `npx playwright test --grep "@TC-E2E-C5"` | **PASS** | `1 passed (2.7s)` |
| `node scripts/detect-changes.js` | **PASS** | Salida esperada (`run_inventory=true`, `run_booking=true`, `run_contracts=true`, `run_gateway_ui=true`, `k6_scenario=none`) |
| Validación YAML (`python yaml.safe_load`) | **PASS** | `YAML OK: 7 files` |
| `npm run perf:smoke` *(pre-refactor `scenarios`)* | **PASS** | `240` reqs, `0.00%` error, `p95 GET 2.95 ms`, `p95 POST 7.87 ms`, `checks 100.00%` |
| `k6 inspect tests/perf/k6/{smoke,load,stress,spike}.js` | **PASS** | `inspect OK` en los 4 scripts actualizados sin advertencias |
| `npm run perf:smoke` *(post-refactor `scenarios`)* | **NOT RUN** | Permiso denegado por el usuario para re-ejecutar |
| `npm run perf:load` / `perf:stress` / `perf:spike` | **NOT RUN** | Pendientes de ejecución bajo demanda |
