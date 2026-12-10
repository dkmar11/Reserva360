# Reserva360 – Estrategia Integral de Aseguramiento de Calidad

Aplicación web distribuida para consulta de disponibilidad hotelera y registro de reservas, acompañada de una estrategia integral de QA Automation (Integración y Resiliencia, Contratos Pact, UI E2E con Page Object Model, Rendimiento con k6 y 2 pipelines CI/CD en GitHub Actions).

---

## 1. Arquitectura de la aplicación

| Componente | Código fuente | Puerto por defecto | Responsabilidad |
| :--- | :--- | :---: | :--- |
| **Frontend + Gateway** | `src/gateway.js`, `public/` | `3000` | Interfaz web y proxy inverso (`/api/inventory/*`, `/api/bookings/*`, `/api/health`) |
| **Inventory API** | `src/inventory.js` | `4001` | Catálogo de habitaciones, disponibilidad y bloqueo (`HELD`) |
| **Booking API** | `src/booking.js` | `4002` | Validación y confirmación de reservas (`CONFIRMED`) consumiendo Inventory API |

* **Datos iniciales en memoria:** `R101` (Suite Andina – disponible), `R102` (Habitación Ejecutiva – disponible) y `R103` (Habitación Familiar – no disponible).

---

## 2. Estructura del proyecto de QA

```text
├── .github/
│   ├── actions/setup-reserva360/action.yml   # Composite Action (Node, caché npm, validate, Chromium, /health)
│   └── workflows/
│       ├── reusable-integration.yml          # Reusable Workflow para Integración / API
│       ├── reusable-contract.yml             # Reusable Workflow para Contratos (Pact JS)
│       ├── reusable-ui.yml                   # Reusable Workflow para UI End-to-End
│       ├── reusable-k6.yml                   # Reusable Workflow para Rendimiento k6
│       ├── qa-tests.yml                      # Pipeline 1: Ejecución granular de QA bajo demanda
│       └── deploy.yml                        # Pipeline 2: Validación por servicio (Path-based) + Quality Gates
├── doc/
│   ├── enunciado_proyecto_final_reserva360.md
│   ├── test-strategy.md                      # Estrategia de pruebas canónica
│   └── performance-report.md                 # Diseño, métricas k6 y análisis técnico
├── qa-deliverables/                          # Entregables trazables por especialidad y auditoría final
│   ├── 00-intake/                            # Análisis del enunciado y matriz de trazabilidad
│   ├── 01-strategy/                          # Resumen de estrategia enlazado a doc/test-strategy.md
│   ├── 02-integration/                       # Plan y resultados de integración
│   ├── 03-contract/                          # Mapa de contratos Pact y breaking-change check
│   ├── 04-ui-e2e/                            # Matriz de flujos UI E2E y locators
│   ├── 05-performance/                       # Modelo de carga, observabilidad y resultados k6
│   ├── 06-cicd/                              # Diagrama de pipelines, gates y permisos
│   ├── 07-resilience/                        # Matriz de experimentos de resiliencia y brechas
│   ├── FINAL-REVIEW.md                       # Auditoría independiente de entregables
│   └── FINAL-REPORT.md                       # Reporte ejecutivo final y checklist humano
├── scripts/
│   ├── validate-syntax.js                    # Verificación sintáctica node --check de src/, public/ y scripts/
│   ├── detect-changes.js                     # Selección Path-based por servicio y k6_scenario para deploy.yml
│   ├── render-deploy-summary.js              # Reporte consolidado en $GITHUB_STEP_SUMMARY + Quality Gate
│   ├── run-k6.js                             # Runner multiplataforma k6 con stack aislado y guarda local
│   └── summarize-results.js                  # Resumen Markdown/JSON de casos ejecutados en Playwright
├── tests/
│   ├── helpers/cluster.js                    # Aislamiento en puertos efímeros, spy, proxy Pact y proxy de fallos
│   ├── integration/booking-inventory.integration.spec.js
│   ├── contract/
│   │   ├── pact-helpers.js                   # Estados Pact, resolución de archivos y Verifier reiniciable
│   │   ├── consumer/booking.consumer.contract.spec.js  # Fase 1 (@consumer): genera pacts contra mock
│   │   └── provider/inventory.provider.contract.spec.js # Fase 2 (@provider): verifica Inventory API real
│   ├── ui/
│   │   ├── pages/reserva360.page.js          # Page Object Model con locators accesibles
│   │   └── reserva360.ui.spec.js
│   └── perf/k6/
│       ├── common.js                         # Flujo compartido, métricas GET vs POST y resumen con estado
│       ├── smoke.js                          # 1 VU / 1 min
│       ├── load.js                           # Ramp-up 20 VUs / 6 min
│       ├── stress.js                         # Escalones hasta 50 VUs / 9 min
│       └── spike.js                          # Pico a 40 VUs / 4 min
└── playwright.config.js
```

---

## 3. Requisitos e instalación

* **Node.js** `>= 20` y **npm**
* **Grafana k6** instalado en el sistema (únicamente cuando se deseen ejecutar pruebas locales de rendimiento)

```bash
# 1. Instalar dependencias del proyecto y herramientas de pruebas
npm install

# 2. Instalar navegador Chromium para pruebas UI E2E
npx playwright install chromium

# (Opcional) Iniciar manualmente la aplicación en http://localhost:3000
npm start
```

> **Nota sobre aislamiento (*Test Isolation*):** no necesitas ejecutar `npm start` antes de correr las pruebas automatizadas ni los scripts k6 locales; cada prueba levanta automáticamente instancias limpias en puertos efímeros dedicados y las detiene al finalizar.

---

## 4. Nomenclatura de casos y taxonomía de tags en 3 dimensiones

* **Formato de nombres de casos:** `TC-<TIPO>-C<N>-<Escenario>`
  * `TC`: *Test Case*
  * `<TIPO>`: `INT` (Integración), `CTR` (Contrato), `E2E` (UI End-to-End)
  * `C<N>`: número de caso (`C1`, `C2`, …)
* **Tags en un único lugar (`{ tag: [...] }`):**
  1. **ID único:** `@TC-INT-C1`..`@TC-INT-C8`, `@TC-CTR-C1`..`@TC-CTR-C6`, `@TC-E2E-C1`..`@TC-E2E-C5`
  2. **Servicio / dominio:** `@inventory`, `@booking`, `@gateway`
  3. **Tipo / prioridad:** `@smoke`, `@regression`, `@critical`, `@negative`, `@resilience`, `@integration`, `@contract`, `@consumer`, `@provider`, `@ui`

| Caso de prueba | Suite | Tag ID | Servicios | Tipo / Prioridad |
| :--- | :---: | :---: | :--- | :--- |
| `TC-INT-C1-Reserva exitosa en habitación disponible y actualización de inventario` | Integración | `@TC-INT-C1` | `@booking`, `@inventory` | `@smoke`, `@critical` |
| `TC-INT-C2-Rechazo de reserva por habitación no disponible conservando error 409` | Integración | `@TC-INT-C2` | `@booking`, `@inventory` | `@regression`, `@negative` |
| `TC-INT-C3-Propagación controlada de error 404 para habitación inexistente` | Integración | `@TC-INT-C3` | `@booking`, `@inventory` | `@regression`, `@negative` |
| `TC-INT-C4-Rechazo 400 por datos inválidos sin invocar a Inventory API` | Integración | `@TC-INT-C4` | `@booking` | `@regression`, `@negative` |
| `TC-INT-C5-Respuesta 503 controlada ante fallo de Inventory API sin confirmar reserva` | Integración | `@TC-INT-C5` | `@booking`, `@inventory` | `@critical`, `@negative` |
| `TC-INT-C6-Control de doble intento concurrente sobre la misma habitación` | Integración | `@TC-INT-C6` | `@booking`, `@inventory` | `@critical`, `@regression` |
| `TC-INT-C7-Recuperación controlada de Booking API tras fallo transitorio 5xx de Inventory API` | Integración | `@TC-INT-C7` | `@booking`, `@inventory` | `@resilience`, `@regression` |
| `TC-INT-C8-Degradación 503 y recuperación del Gateway ante caída de Booking API` | Integración | `@TC-INT-C8` | `@gateway`, `@booking` | `@resilience`, `@regression` |
| `TC-CTR-C1-Contrato de consulta de disponibilidad exitosa 200` | Contrato | `@TC-CTR-C1` | `@booking`, `@inventory` | `@smoke` |
| `TC-CTR-C2-Contrato de habitación inexistente 404 y estructura de error` | Contrato | `@TC-CTR-C2` | `@booking`, `@inventory` | `@regression`, `@negative` |
| `TC-CTR-C3-Contrato de habitación no disponible o conflicto al reservar 409` | Contrato | `@TC-CTR-C3` | `@booking`, `@inventory` | `@regression`, `@negative` |
| `TC-CTR-C4-Contrato de solicitud de reserva de inventario exitosa 200` | Contrato | `@TC-CTR-C4` | `@booking`, `@inventory` | `@smoke`, `@critical` |
| `TC-CTR-C5-Contrato de respuesta de error del proveedor y estructura estable` | Contrato | `@TC-CTR-C5` | `@booking`, `@inventory` | `@regression`, `@negative` |
| `TC-CTR-C6-Detección de ruptura de contrato incompatible por el verificador Pact` | Contrato | `@TC-CTR-C6` | `@booking`, `@inventory` | `@negative`, `@regression` |
| `TC-E2E-C1-Carga de pantalla y presentación de habitaciones disponibles` | UI E2E | `@TC-E2E-C1` | `@inventory`, `@gateway` | `@smoke` |
| `TC-E2E-C2-Bloqueo de selección para habitación no disponible R103` | UI E2E | `@TC-E2E-C2` | `@inventory`, `@gateway` | `@regression`, `@negative` |
| `TC-E2E-C3-Registro de reserva válida y mensaje de confirmación` | UI E2E | `@TC-E2E-C3` | `@booking`, `@gateway` | `@smoke`, `@critical` |
| `TC-E2E-C4-Validación comprensible ante solicitud inválida o incompleta` | UI E2E | `@TC-E2E-C4` | `@booking`, `@gateway` | `@regression`, `@negative` |
| `TC-E2E-C5-Actualización de disponibilidad y listado tras confirmar reserva` | UI E2E | `@TC-E2E-C5` | `@booking`, `@inventory`, `@gateway` | `@critical`, `@regression` |

---

## 5. Ejecución de pruebas automatizadas

```bash
# Validar sintaxis JS de la aplicación y scripts
npm run validate

# Ejecutar todas las suites funcionales (24 ejecuciones: 8 Integración + 5 Consumer + 6 Provider + 5 UI)
npm test

# Ejecutar por nivel o enfoque
npm run test:integration
npm run test:contract
npm run test:contract:consumer
npm run test:contract:provider
npm run test:ui
npm run test:resilience

# Ejecutar por servicio o prioridad usando tags
npm run test:smoke
npm run test:inventory
npm run test:booking
npm run test:gateway

# Ejecutar un único caso de prueba de forma independiente por su Tag ID
npx playwright test --grep "@TC-INT-C7"
npx playwright test --grep "@TC-CTR-C6"
npx playwright test --grep "@TC-E2E-C5"

# Abrir el último reporte HTML de Playwright
npx playwright show-report
```

---

## 6. Ejecución de pruebas de rendimiento (k6)

```bash
npm run perf:smoke
npm run perf:load
npm run perf:stress
npm run perf:spike
```

Los resultados JSON y tablas Markdown se generan automáticamente en `artifacts/k6/`. El detalle metodológico y los resultados observados se documentan en `doc/performance-report.md`.

---

## 7. Pipelines CI/CD en GitHub Actions

1. **Pipeline de QA (`.github/workflows/qa-tests.yml`):**
   * Ejecución manual (`workflow_dispatch`) para seleccionar suite (`all`, `integration`, `contract`, `ui`, `none`), filtrar por tag/ID puntual (`@TC-E2E-C3`, `@TC-INT-C7`, `@resilience`, `@smoke`) y lanzar escenarios k6 opcionales bajo demanda (`smoke`, `load`, `stress`, `spike`).
2. **Pipeline de Despliegue (`.github/workflows/deploy.yml`):**
   * Se ejecuta en `pull_request` y `push` hacia `main` (además de manual, con `deploy_demo: false` por defecto).
   * Aplica **Path-based testing** (`scripts/detect-changes.js`) separando jobs por servicio (`inventory-integration`, `booking-integration`, `service-contracts`, `gateway-ui`), ejecuta automáticamente `k6 smoke` en PR/`main`, consolida en `$GITHUB_STEP_SUMMARY` los casos ejecutados, aplica los **Quality Gates** (fallando si algún job falla o si se ejecutan 0 casos funcionales) y habilita `deploy-demo` únicamente cuando todos los controles requeridos aprueban.
