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

## 3. Enfoque por nivel de prueba y Nomenclatura de casos

> **Distinción explícita entre niveles:** las pruebas de **Contrato** (`tests/contract/`) verifican compatibilidad de esquema, método, ruta, cabeceras y estados HTTP entre consumidor (`BookingAPI`) y proveedor (`InventoryAPI`) de forma independiente mediante Pact; las pruebas de **Integración** (`tests/integration/`) validan comportamiento funcional, reglas de negocio, concurrencia y manejo de fallos sobre los procesos reales conectados.

| Nivel | Cantidad | Qué se prueba | Justificación |
| :--- | :---: | :--- | :--- |
| **Integración** | 8 casos | Reserva exitosa, rechazo por habitación ocupada o inexistente, validación de datos sin llamar a inventario, caída de inventario, doble reserva concurrente y recuperación ante fallos del servicio o del Gateway. | Valida la colaboración real entre procesos y manejo controlado de fallos sin depender de la UI. |
| **Contrato (Pact)** | 6 contratos | Acuerdos HTTP de disponibilidad, habitación inexistente, conflicto al reservar, reserva exitosa y estructura estable de errores (separados en consumidor y proveedor), más detección de cambios incompatibles. | Desacopla expectativas del consumidor y verificación del proveedor antes de integrar o desplegar servicios por separado. |
| **UI / E2E** | 5 casos | Carga de habitaciones, bloqueo de selección de habitación no disponible, reserva válida con confirmación, mensajes de validación ante datos inválidos y actualización visual de disponibilidad y listado. | Verifica la experiencia real en navegador Chromium, el proxy Gateway y la sincronización del DOM. |
| **Rendimiento (k6)** | 4 escenarios | Pruebas de humo, carga esperada, estrés progresivo y picos súbitos sobre consultas de disponibilidad y creación de reservas. | Mide latencia (`p90`/`p95`), tasa de error técnico y throughput distinguiendo `201` de `409` funcional. |

### Nomenclatura de nombres de casos y tags en 3 dimensiones

1. **Nomenclatura estándar de nombres de casos (`TC-<TIPO>-C<N>-<Escenario>`):**
   * `TC`: *Test Case*.
   * `<TIPO>`: nivel de prueba (`INT` = Integración, `CTR` = Contrato, `E2E` = UI End-to-End).
   * `C<N>`: número correlativo del caso (`C1`, `C2`, …).
   * `<Escenario>`: descripción breve del comportamiento validado (p. ej. `TC-E2E-C3-Registro de reserva válida y mensaje de confirmación`).

2. **Nomenclatura de tags en 3 dimensiones (definidos en un único lugar: `{ tag: [...] }`):**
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

## 4. Herramientas seleccionadas y justificación técnica

| Área | Herramienta | Justificación |
| :--- | :--- | :--- |
| **Integración** | **Playwright** (`APIRequestContext`) | Unifica el runner, el sistema nativo de tags (`--grep`) y los reportes (`list`, `html`, `json`, `junit`) con pruebas API, ademas puede ser reutilizado en la capa de UI. |
| **Contrato** | **Pact JS (`@pact-foundation/pact`)** | Implementa contratos *consumer-driven* con mock de consumidor, archivos Pact versionables y `Verifier` contra `Inventory API` real. |
| **UI (E2E)** | **Playwright + POM** | Auto-waiting nativo (sin `waitForTimeout`), selectores accesibles por rol/etiqueta/texto, ejecución headless en CI y trazas/capturas ante fallo. |
| **Rendimiento** | **Grafana k6** | Scripts versionados en JS, escenarios `constant-vus` / `ramping-vus`, thresholds nativos y generación automática de resúmenes Markdown/JSON. |
| **CI/CD** | **GitHub Actions** | *Composite Action* (`setup-reserva360`), *Reusable Workflows*, *Path-based testing*, `$GITHUB_STEP_SUMMARY` y *environments* con aprobación opcional. |

---

## 5. Ambientes, datos de prueba e independencia estricta (Test Isolation)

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

## 6. Criterios de entrada, salida

### Criterios de entrada, salida
* **Entrada:** dependencias instaladas (`npm ci` en Node `>=20`), `npm run validate` sin errores, servicios respondiendo `200 UP` en `/health` (cuando aplique) y datos iniciales restablecidos.
* **Salida:** 100% de pruebas de integración (`8`), contrato (`11`: `5` consumidor + `6` proveedor sobre 6 contratos) y UI (`5`) aprobadas en suite completa y verificables por ID individual; `smoke` de k6 ejecutado y dentro de umbrales; workflows CI/CD válidos sintácticamente; 0 defectos críticos de automatización abiertos y brechas de la app base documentadas.


---

## 7. Estrategia de CI/CD (2 Pipelines), Path-Based Testing y Quality Gates

La automatización en GitHub Actions se divide en **dos pipelines con propósitos distintos** para equilibrar velocidad en cada cambio de código y control granular para el equipo de QA:

| Pipeline | Archivo | Disparadores | Propósito y alcance |
| :--- | :--- | :--- | :--- |
| **1. CI/CD por Commit / PR y Despliegue** | `.github/workflows/deploy.yml` | Automático en `pull_request` y `push` a `main` (+ `workflow_dispatch` manual) | Valida los servicios afectados mediante *Path-based testing* en PRs, ejecuta regresión completa + `k6 smoke` en `main`, evalúa **Quality Gates** y habilita `deploy-demo` solo si todos los controles aprueban. |
| **2. QA Bajo Demanda (Granular)** | `.github/workflows/qa-tests.yml` | Manual (`workflow_dispatch`) | Permite a QA ejecutar una suite específica (`all`, `integration`, `contract`, `ui`, `none`), filtrar un solo caso o dominio por tag (`@TC-E2E-C3`, `@resilience`, `@consumer`, `@provider`, `@booking`) y lanzar cargas pesadas de k6 (`smoke`, `load`, `stress`, `spike`) bajo demanda sin bloquear commits diarios. |

### Estrategia de pruebas selectivas por cambio (*Path-based Testing* en `deploy.yml`)
El job `detect-changes` (`scripts/detect-changes.js`) inspecciona el `git diff` para optimizar tiempo de feedback sin perder cobertura crítica:

| Cambio detectado | Suites activadas automáticamente | Rendimiento k6 |
| :--- | :--- | :---: |
| **`src/inventory.js`** | Integración `@inventory` + Contratos `@inventory` (`@consumer` → `@provider`) + red de seguridad UI `@smoke` | `smoke` |
| **`src/booking.js`** | Integración `@booking` + Contratos `@booking` + red de seguridad UI `@smoke` | `smoke` |
| **`src/gateway.js` o `public/**`** | UI E2E completa (`@ui`) + red de seguridad Integración `@smoke` | `smoke` |

### Arquitectura modular reutilizable y seguridad
* **Zero duplicación:** ambos pipelines comparten una *Composite Action* (`.github/actions/setup-reserva360/action.yml`: Node `20`, caché npm, `npm ci`, `npm run validate`, Chromium y `/health` opcionales) y **4 *Reusable Workflows*** independientes (`reusable-integration.yml`, `reusable-contract.yml`, `reusable-ui.yml`, `reusable-k6.yml`).
* **Mínimo privilegio y despliegue seguro:** todos los workflows declaran `permissions: contents: read`. El job `deploy-demo` utiliza el environment `demo` (apto para revisores obligatorios en GitHub), inicia con `deploy_demo: false` en ejecución manual, valida post-deploy (`/api/health` con `"UP"`) y empaqueta `src/`, `public/`, `package.json`, `package-lock.json` y `README.md`.

### Quality Gates

| Gate | Criterio de aprobación | Aplica en |
| :--- | :--- | :--- |
| **Build & Syntax** | `npm ci` exitoso, `npm run validate` (`0` errores) y `/health` `200 UP` (cuando inicia stack). | `deploy.yml` y `qa-tests.yml` |
| **Integración** | 100% de pruebas seleccionadas/obligatorias aprobadas (`0` fallos y total consolidado > `0`). | `deploy.yml` (bloquea `deploy-demo`) |
| **Contratos** | 100% de contratos Pact aprobados (`@consumer` + `@provider`, incluyendo detección de ruptura `TC-CTR-C6`). | `deploy.yml` (bloquea `deploy-demo`) |
| **UI (E2E)** | 100% de flujos críticos UI aprobados. | `deploy.yml` (bloquea `deploy-demo`) |
| **Rendimiento k6** | **Smoke / Load:** `http_req_failed < 1%`, `p95 GET < 800 ms`, `p95 POST < 1500 ms`, `checks > 99%`.<br>**Stress:** `< 5%`, `< 1500 ms`, `< 2500 ms`, `> 95%`.<br>**Spike:** `< 2%`, `< 1200 ms`, `< 2000 ms`, `> 98%`.<br>*(Objetivos académicos de laboratorio; no garantizan capacidad productiva).* | `smoke` automático en PR/`main` (`deploy.yml`); otros escenarios bajo demanda |
