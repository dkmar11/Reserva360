# Test Strategy – Reserva360

## 1. Propósito, arquitectura y alcance

**Reserva360** es una aplicación web distribuida (Node.js `>=20`, Express) para consultar disponibilidad de habitaciones y registrar reservas hoteleras con almacenamiento en memoria. Este documento define la estrategia integral de aseguramiento de calidad basada en riesgos, alineada al enunciado del proyecto final (`doc/enunciado_proyecto_final_reserva360.md`) y al comportamiento real observado en el código fuente.

### Arquitectura real verificada

| Componente | Responsabilidad | Puerto por defecto | Código fuente |
| :--- | :--- | :---: | :--- |
| **Frontend + Gateway** | Interfaz web estática y proxy inverso hacia las APIs (`/api/inventory/*`, `/api/bookings/*`, `/api/health`) | `3000` | `src/gateway.js`, `public/` |
| **Inventory API** | Catálogo de habitaciones (`GET /rooms`, `GET /rooms/:id`), disponibilidad (`GET /rooms/:id/availability`) y bloqueo (`POST /rooms/:id/reserve` → `HELD`) | `4001` | `src/inventory.js` |
| **Booking API** | Validación y registro de reservas (`GET /bookings`, `POST /bookings` → `CONFIRMED`); consume Inventory API | `4002` | `src/booking.js` |

**Flujo principal:** el usuario consulta habitaciones en el frontend; al confirmar una reserva, el frontend envía `POST /api/bookings/bookings` al Gateway, que reenvía la petición a `Booking API`. `Booking API` valida los datos (`400` si son inválidos), consulta disponibilidad (`GET /rooms/:id/availability`), solicita el bloqueo en `Inventory API` (`POST /rooms/:id/reserve`) y, si se confirma (`200 HELD`), registra la reserva en memoria (`201 CONFIRMED`).

### Alcance (In-Scope)
* Pruebas de integración entre `Booking API`, `Inventory API` y `Gateway` (**8 escenarios** automatizados: 5 obligatorios + 1 concurrencia + 2 resiliencia/recuperación).
* Pruebas de contrato consumidor-proveedor con Pact JS entre `Booking API` e `Inventory API` (**6 contratos**: 5 base + 1 detección de *breaking change*).
* Pruebas UI end-to-end sobre los flujos críticos de la interfaz web con Playwright + Page Object Model (**5 escenarios**).
* Pruebas de rendimiento con k6 (**4 escenarios**: Smoke, Load, Stress y Spike), con `smoke` como Quality Gate automático en PR/`main` en `deploy.yml` y ejecución bajo demanda para `load`/`stress`/`spike`.
* Validación sintáctica (`npm run validate`) y dos pipelines en GitHub Actions (`qa-tests.yml` y `deploy.yml`) con Quality Gates, resumen consolidado (`$GITHUB_STEP_SUMMARY`) y publicación de artifacts.

### Fuera de alcance (Out-of-Scope)
* Modificación o desarrollo de funcionalidades de negocio sobre la aplicación base (`src/*.js`, `public/*`), incluyendo autenticación, pagos o persistencia en base de datos.
* Pruebas de penetración, auditorías formales de seguridad o compatibilidad con navegadores obsoletos.
* Pruebas de carga destructivas contra entornos productivos o servicios externos/compartidos.
* Declaración de conformidad formal con normas ISO (las prácticas aquí descritas se inspiran en buenas prácticas de calidad pero no constituyen certificación normativa).

---

## 2. Análisis de riesgos priorizados

> Este registro prioriza los riesgos reales observados en la arquitectura en memoria de Reserva360 junto con sus controles de mitigación y verificación automatizada.

| ID | Riesgo | Probabilidad | Impacto | Prioridad | Mitigación | Verificación |
| :---: | :--- | :---: | :---: | :---: | :--- | :--- |
| **R1** | Reserva duplicada o estado inconsistente al intentar reservar una habitación ya ocupada, inexistente o en concurrencia | Alta | Alto | **Crítica** | Validar rechazo `409`/`404` sin crear reserva y comprobar atomicidad ante solicitudes concurrentes | `@TC-INT-C1`, `@TC-INT-C2`, `@TC-INT-C3`, `@TC-INT-C6` |
| **R2** | Ruptura de contrato HTTP/esquema entre `Booking API` (consumidor) e `Inventory API` (proveedor) | Media | Alto | **Alta** | Contratos Pact verificando rutas, códigos HTTP, cabeceras y campos obligatorios + prueba negativa de *breaking change* | `@TC-CTR-C1`..`@TC-CTR-C6` |
| **R3** | Fallo no controlado o creación de reservas inválidas ante indisponibilidad o error 5xx de `Inventory API` | Media | Alto | **Alta** | Simular caída (`503`) y error transitorio (`500`) verificando ausencia de reservas confirmadas y recuperación posterior | `@TC-INT-C5`, `@TC-INT-C7` |
| **R4** | Accesos no autorizados a las APIs por ausencia de autenticación/autorización en la app base | Media | Media | **Media** | Riesgo aceptado para entorno de laboratorio académico; documentado como requisito previo antes de exposición productiva | Revisión documental (`OPEN QUESTION`) |
| **R5** | Degradación de latencia, agotamiento de sockets o fallos técnicos bajo carga concurrente | Media | Alto | **Alta** | Suite k6 de 4 escenarios separando `GET` (`type:read`) y `POST` (`type:booking`), y diferenciando `409` funcional de errores técnicos | `tests/perf/k6/*.js` (`smoke` en CI + `load`/`stress`/`spike` bajo demanda) |
| **R6** | Desincronización visual en UI o fallo silencioso en Gateway cuando cambia disponibilidad o cae `Booking API` | Media | Alto | **Alta** | Validar recarga automática de catálogo/listado tras reserva, bloqueo de `R103` y degradación `503` + recuperación en Gateway | `@TC-E2E-C1`..`@TC-E2E-C5`, `@TC-INT-C8` |
| **R7** | Brechas de validación/resiliencia en app base: `roomId: ""` en `src/booking.js:14` no falla como `400` sino `503`, y `fetch` upstream carece de timeouts (`AbortSignal.timeout`) | Alta | Medio | **Media** | Documentar ambos hallazgos en `FINAL-REVIEW.md` y `resilience-test-matrix.md` sin alterar `src/`; cubrir validación estándar en `@TC-INT-C4` | `@TC-INT-C4`, `qa-deliverables/07-resilience/resilience-test-matrix.md` |

---

## 3. Enfoque por nivel de prueba y taxonomía de casos

> **Distinción explícita entre niveles:** las pruebas de **Contrato** (`tests/contract/`) verifican compatibilidad de esquema, método, ruta, cabeceras y estados HTTP entre consumidor (`BookingAPI`) y proveedor (`InventoryAPI`) de forma independiente mediante Pact; las pruebas de **Integración** (`tests/integration/`) validan comportamiento funcional, reglas de negocio, concurrencia y manejo de fallos sobre los procesos reales conectados.

| Nivel | Cantidad | Qué se prueba | Justificación |
| :--- | :---: | :--- | :--- |
| **Validación estática** | 10 archivos | Sintaxis JS (`node --check`) de `src/*.js`, `public/app.js` y `scripts/*.js` mediante `npm run validate`. | Detecta errores de sintaxis tempranamente antes de levantar servicios o ejecutar suites. |
| **Integración** | 8 (mín. 5) | `TC-INT-C1`..`C6` (reserva `201`, conflicto `409`, inexistente `404`, validación `400` con spy de 0 llamadas a inventario, caída `503`, concurrencia) + `TC-INT-C7` (recuperación tras `500`) y `TC-INT-C8` (degradación `503` y recuperación de Gateway). | Valida la colaboración real entre procesos y manejo controlado de fallos sin depender de la UI. |
| **Contrato (Pact)** | 6 contratos (5 `@consumer` + 6 `@provider`) | Separados en `tests/contract/consumer/` (`TC-CTR-C1..C5` contra mock Pact sin `Inventory API`) y `tests/contract/provider/` (verificación `Verifier` contra `Inventory API` real sin `Booking API` + `TC-CTR-C6` de detección de *breaking change*). | Desacopla expectativas del consumidor y verificación del proveedor antes de integrar o desplegar servicios por separado. |
| **UI / E2E** | 5 (mín. 5) | `TC-E2E-C1`..`C5` usando Page Object (`Reserva360Page`) y selectores accesibles: carga inicial, bloqueo de `R103`, confirmación de reserva + reset de formulario, validación HTML5 + backend, actualización visual de disponibilidad y listado. | Verifica la experiencia real en navegador Chromium, el proxy Gateway y la sincronización del DOM. |
| **Rendimiento (k6)** | 4 escenarios | **Smoke** (1 VU, 1 min), **Load** (ramp-up a 20 VUs, 6 min), **Stress** (escalones hasta 50 VUs, 9 min) y **Spike** (pico a 40 VUs, 4 min). | Mide latencia (`p90`/`p95`), tasa de error técnico y throughput distinguiendo `201` de `409` funcional. |

### Enfoque de Resiliencia y Seguridad
* **Resiliencia (`@resilience`):** se ejecutan experimentos acotados localmente (`TC-INT-C5`, `TC-INT-C7`, `TC-INT-C8`) verificando aislamiento de fallos, ausencia de reservas corruptas y recuperación al restablecer el upstream. Se reporta por separado que la app base no implementa *retries* con *backoff*, *circuit breaker*, *timeouts* explícitos ni *idempotency keys*.
* **Seguridad:** no se ejecutan pruebas destructivas ni de penetración; se garantiza el uso exclusivo de datos sintéticos, permisos mínimos en GitHub Actions (`contents: read`) y guarda de seguridad en `scripts/run-k6.js` para bloquear ejecuciones de carga contra URLs no locales salvo autorización explícita (`ALLOW_REMOTE_TARGET=true`).

### Taxonomía de nombres de casos y tags en 3 dimensiones

1. **Nomenclatura estándar de nombres de casos (`TC-<TIPO>-C<N>-<Escenario>`):**
   * `TC`: *Test Case*.
   * `<TIPO>`: nivel de prueba (`INT` = Integración, `CTR` = Contrato, `E2E` = UI End-to-End).
   * `C<N>`: número correlativo del caso (`C1`, `C2`, …).
   * `<Escenario>`: descripción breve del comportamiento validado (p. ej. `TC-E2E-C3-Registro de reserva válida y mensaje de confirmación`).

2. **Taxonomía de tags en 3 dimensiones (definidos en un único lugar: `{ tag: [...] }`):**
   Los `@tags` se declaran **únicamente** en la propiedad `tag` de Playwright (evitando duplicarlos en el título del test):

| Dimensión | Formato / Ejemplos | Propósito |
| :--- | :--- | :--- |
| **1. ID único** | `@TC-INT-C1`..`@TC-INT-C8`, `@TC-CTR-C1`..`@TC-CTR-C6`, `@TC-E2E-C1`..`@TC-E2E-C5` | Ejecutar un caso específico de forma aislada desde el pipeline de QA o en local. |
| **2. Servicio / dominio** | `@inventory`, `@booking`, `@gateway` | Agrupar, filtrar y reportar pruebas por servicio en el pipeline de despliegue. |
| **3. Tipo / prioridad** | `@smoke`, `@regression`, `@critical`, `@negative`, `@resilience`, `@integration`, `@contract`, `@consumer`, `@provider`, `@ui` | Seleccionar profundidad, rol de contrato (`@consumer` vs `@provider`) o enfoque de ejecución. |

* **Ejemplo de definición y ejecución selectiva:**
  `test('TC-E2E-C3-Registro de reserva válida y mensaje de confirmación', { tag: ['@TC-E2E-C3', '@booking', '@gateway', '@smoke', '@critical', '@ui'] }, ...)`
  Ejecución independiente mediante `npx playwright test --grep "@TC-E2E-C3"`, por servicio (`npm run test:booking`) o por resiliencia (`npm run test:resilience`).

---

## 4. Matriz de cobertura (Trazabilidad)

| Requisito | Riesgo(s) | Nivel | Casos / Scripts | Artefacto principal | Evidencia esperada |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **REQ-01** Test Strategy | R1–R7 | Estrategia | Estrategia, riesgos, matriz y gates | `doc/test-strategy.md`, `qa-deliverables/01-strategy/test-strategy.md` | Documento aprobado con trazabilidad completa |
| **REQ-02** Integración (≥5) | R1, R3, R6, R7 | Integración + Resiliencia | `@TC-INT-C1`..`@TC-INT-C8` | `tests/integration/booking-inventory.integration.spec.js` | 8/8 `PASS` en `npm run test:integration` y por ID |
| **REQ-03** Contratos (≥5) | R2 | Contrato (Pact) | `@TC-CTR-C1`..`@TC-CTR-C6` (`@consumer` / `@provider`) | `tests/contract/consumer/`, `tests/contract/provider/`, `pacts/` | 11/11 `PASS` en `npm run test:contract` (`5` consumer + `6` provider) |
| **REQ-04** UI / E2E (≥5) | R1, R6 | UI / E2E | `@TC-E2E-C1`..`@TC-E2E-C5` | `tests/ui/reserva360.ui.spec.js`, `tests/ui/pages/reserva360.page.js` | 5/5 `PASS` en `npm run test:ui` + trazas si falla |
| **REQ-05** Rendimiento (4 escenarios) | R5 | Rendimiento | `smoke`, `load`, `stress`, `spike` | `tests/perf/k6/*.js`, `doc/performance-report.md` | Resúmenes `artifacts/k6/*-summary.{json,md}` y análisis |
| **REQ-06** Pipeline CI/CD | R1–R5 | CI/CD | `qa-tests.yml`, `deploy.yml`, `reusable-*.yml` | `.github/workflows/*.yml`, `scripts/*.js` | Validación YAML/sintaxis + Quality Gates y summary |
| **REQ-07** Documentación | R4, R7 | Documentación | README + entregables de auditoría | `README.md`, `qa-deliverables/FINAL-*.md` | Comandos reproducibles y hallazgos verídicos |

---

## 5. Herramientas seleccionadas y justificación técnica

| Área | Herramienta | Justificación |
| :--- | :--- | :--- |
| **Integración** | **Playwright** (`APIRequestContext`) | Unifica el runner, el sistema nativo de tags (`--grep`) y los reportes (`list`, `html`, `json`, `junit`) con pruebas API deterministas. |
| **Contrato** | **Pact JS (`@pact-foundation/pact`)** | Implementa contratos *consumer-driven* con mock de consumidor, archivos Pact versionables y `Verifier` contra `Inventory API` real. |
| **UI (E2E)** | **Playwright + POM** | Auto-waiting nativo (sin `waitForTimeout`), selectores accesibles por rol/etiqueta/texto, ejecución headless en CI y trazas/capturas ante fallo. |
| **Rendimiento** | **Grafana k6** | Scripts versionados en JS, escenarios `constant-vus` / `ramping-vus`, thresholds nativos y generación automática de resúmenes Markdown/JSON. |
| **CI/CD** | **GitHub Actions** | *Composite Action* (`setup-reserva360`), *Reusable Workflows*, *Path-based testing*, `$GITHUB_STEP_SUMMARY` y *environments* con aprobación opcional. |

---

## 6. Ambientes, datos de prueba e independencia estricta (Test Isolation)

* **Ambientes:**
  * **Local:** Node.js `>=20` (validado en `v22.19.0`), `npm install` / `npm ci`, puertos por defecto `3000`, `4001` y `4002` (o puertos efímeros en pruebas automatizadas).
  * **CI (GitHub Actions `ubuntu-latest`):** entorno efímero limpio por job; `setup-reserva360` configura Node `20` con caché npm, instala dependencias, ejecuta `npm run validate` y opcionalmente instala Chromium (`install-browsers`) o levanta servicios (`start-services` con espera de `/health` — usado en `reusable-k6.yml` y `deploy-demo`, mientras `integration`, `contract` y `ui` usan `start-services: "false"` porque levantan sus propios procesos efímeros).
* **Datos iniciales sintéticos:** `R101` (Suite Andina, disponible), `R102` (Habitación Ejecutiva, disponible), `R103` (Habitación Familiar, no disponible) y `R999` (inexistente, para pruebas `404`). No se utiliza ningún dato personal real ni secreto.
* **Independencia estricta (*Test Isolation*):**
  * Ningún test depende del orden de ejecución ni del estado dejado por otro (`workers: 1` en `playwright.config.js`). Cualquier `@TC-*` debe pasar individualmente con `--grep`.
  * **Integración y UI:** `tests/helpers/cluster.js` levanta procesos frescos en puertos TCP libres (`127.0.0.1:0`) y los detiene en bloques `finally`.
  * **Contrato:** cada caso usa un subdirectorio limpio en `pacts/` y `startResettableInventoryProxy()` para reiniciar `Inventory API` en cada `stateHandler`.
  * **k6:** `scripts/run-k6.js` levanta un stack aislado por defecto en local (`USE_EXISTING_SERVICES !== "true"`) y, cuando reutiliza servicios en CI, bloquea objetivos no locales salvo `ALLOW_REMOTE_TARGET=true`.

---

## 7. Criterios de entrada, salida, severidad, regresión y Quality Gates

### Criterios de entrada, salida, suspensión y reanudación
* **Entrada:** dependencias instaladas (`npm ci` en Node `>=20`), `npm run validate` sin errores, servicios respondiendo `200 UP` en `/health` (cuando aplique) y datos iniciales restablecidos.
* **Salida:** 100% de pruebas de integración (`8`), contrato (`11`: `5` consumidor + `6` proveedor sobre 6 contratos) y UI (`5`) aprobadas en suite completa y verificables por ID individual; `smoke` de k6 ejecutado y dentro de umbrales; workflows CI/CD válidos sintácticamente; 0 defectos críticos de automatización abiertos y brechas de la app base documentadas.
* **Suspensión:** fallo de `npm run validate`, fallo en arranque de servicios (`/health`), error de infraestructura en CI o defecto bloqueante en el flujo principal.
* **Reanudación:** corrección del bloqueo verificada, restablecimiento limpio de estado en memoria y re-ejecución completa de la suite afectada.

### Clasificación de severidad de defectos y política de regresión
* **Critical:** corrupción de reservas, doble reserva aceptada, caída sin respuesta controlada, ruptura de contrato en operación principal. Bloquea entrega (`Quality Gate`).
* **High:** fallo en flujo E2E principal, código HTTP erróneo en validación/conflicto, threshold de `smoke` k6 incumplido. Bloquea entrega.
* **Medium:** brecha de validación de borde o ausencia de mecanismo de resiliencia no exigido por la app base (ej. `roomId: ""` en `src/booking.js:14`, ausencia de `AbortSignal.timeout`). Se documenta para remediación planificada.
* **Low:** mejoras cosméticas o de observabilidad menor. No bloquea entrega.
* **Política de regresión:** en PRs se ejecuta regresión selectiva por ruta modificada (`detect-changes.js`) más red de seguridad `@smoke` y contratos + `k6 smoke`; al integrar en `main` se ejecuta la regresión funcional completa (`integration`, `contract`, `ui`) junto con `k6 smoke`.

### Arquitectura de 2 Pipelines en GitHub Actions y Quality Gates

1. **Pipeline de QA (`qa-tests.yml`) – Ejecución granular bajo demanda (`workflow_dispatch`):**
   * Permite seleccionar `suite` (`all`, `integration`, `contract`, `ui`, `none`), `grep_tag` (ej. `@TC-E2E-C3`, `@resilience`, `@booking`) y `k6_scenario` (`none`, `smoke`, `load`, `stress`, `spike`).
2. **Pipeline de Despliegue (`deploy.yml`) – CI/CD por servicio (`pull_request`, `push` a `main`, `workflow_dispatch`):**
   * `detect-changes` evalúa `scripts/detect-changes.js` para activar `inventory-integration`, `booking-integration`, `service-contracts` y `gateway-ui` con red de seguridad `@smoke` en niveles complementarios cuando cambia un único servicio, o ejecución completa en `push` a `main` / cambios compartidos / `all-services`.
   * Activa automáticamente `k6_scenario = smoke` en `pull_request` y `push` a `main` (o el escenario elegido manualmente en `workflow_dispatch`, donde `deploy_demo` inicia en `false` para requerir autorización explícita).
   * Consolida resultados en `quality-gates` (`scripts/render-deploy-summary.js`), bloqueando `deploy-demo` si algún job falla, es cancelado o ejecuta `0` casos funcionales totales.
   * Reutiliza `setup-reserva360` y 4 *Reusable Workflows* (`reusable-integration.yml`, `reusable-contract.yml`, `reusable-ui.yml`, `reusable-k6.yml`) con `permissions: contents: read`.

| Gate | Criterio de aprobación | Aplica en |
| :--- | :--- | :--- |
| **Build & Syntax** | `npm ci` exitoso, `npm run validate` (`0` errores) y `/health` `200 UP` (cuando inicia stack). | `deploy.yml` y `qa-tests.yml` |
| **Integración** | 100% de pruebas seleccionadas/obligatorias aprobadas (`0` fallos, total > 0). | `deploy.yml` (bloquea `deploy-demo`) |
| **Contratos** | 100% de contratos Pact aprobados incluyendo detección de ruptura (`TC-CTR-C6`). | `deploy.yml` (bloquea `deploy-demo`) |
| **UI (E2E)** | 100% de flujos críticos UI aprobados. | `deploy.yml` (bloquea `deploy-demo`) |
| **Rendimiento k6** | **Smoke / Load:** `http_req_failed < 1%`, `p95 GET < 800 ms`, `p95 POST < 1500 ms`, `checks > 99%`.<br>**Stress:** `< 5%`, `< 1500 ms`, `< 2500 ms`, `> 95%`.<br>**Spike:** `< 2%`, `< 1200 ms`, `< 2000 ms`, `> 98%`.<br>*(Objetivos académicos de laboratorio; no garantizan capacidad productiva).* | `smoke` automático en PR/`main` (`deploy.yml`); otros escenarios bajo demanda |

---

## 8. Métricas, supuestos explícitos y preguntas abiertas (`OPEN QUESTIONS`)

### Métricas de calidad
* **Tasa de aprobación (Pass Rate):** `100%` en suites funcionales (`8` integración + `11` contrato [`5` consumer + `6` provider] + `5` UI = `24` ejecuciones).
* **Estabilidad e independencia:** `0%` de fallos intermitentes en ejecución completa o aislada por `@TC-*`.
* **Rendimiento (k6):** `http_req_duration` (`p90` y `p95` separados para `type:read` y `type:booking`), `http_req_failed` (errores técnicos excluyendo `409`), `http_reqs` y `checks`.

### Supuestos explícitos
1. La aplicación base permanece inmutable (`src/*.js` y `public/*`) conforme al enunciado; los hallazgos de validación o resiliencia se reportan como brechas sin parchear la aplicación.
2. En memoria inicial solo existen 2 habitaciones disponibles (`R101`, `R102`), por lo que bajo carga k6 `409 ROOM_UNAVAILABLE` es comportamiento funcional esperado tras agotarse el inventario.
3. Los workflows de GitHub Actions se validaron sintácticamente y mediante ejecución equivalente local de los scripts; la ejecución remota en runners de GitHub depende de tener el repositorio alojado con Actions habilitado y ambiente `demo` configurado.

