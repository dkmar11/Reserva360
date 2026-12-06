# Test Strategy – Reserva360

## 1. Descripción del sistema, arquitectura y alcance

**Reserva360** es una aplicación web distribuida (Node.js `>=20`, Express) para consultar disponibilidad de habitaciones y registrar reservas hoteleras con almacenamiento en memoria.

### Arquitectura

| Componente | Responsabilidad | Puerto |
| :--- | :--- | :---: |
| **Frontend + Gateway** (`src/gateway.js`, `public/`) | Interfaz web y proxy hacia las APIs (`/api/inventory/*`, `/api/bookings/*`, `/api/health`) | `3000` |
| **Inventory API** (`src/inventory.js`) | Gestión de habitaciones, consulta de disponibilidad y reserva en inventario | `4001` |
| **Booking API** (`src/booking.js`) | Validación y registro de reservas; consume Inventory API | `4002` |

**Flujo principal:** el usuario consulta habitaciones en el frontend; al confirmar una reserva, el frontend envía la solicitud a `Booking API`, que valida los datos, consulta disponibilidad en `Inventory API`, solicita reservar la habitación y, si se confirma, registra la reserva (`CONFIRMED`).

### Alcance (In-Scope)
* Pruebas de integración entre `Booking API` e `Inventory API` (mín. 5 escenarios).
* Pruebas de contrato consumidor-proveedor entre `Booking API` e `Inventory API` (mín. 5 contratos).
* Pruebas UI end-to-end sobre los flujos críticos de la interfaz web (mín. 5 escenarios).
* Pruebas de rendimiento con k6 (Smoke, Load, Stress y Spike), ejecutables de forma **opcional bajo demanda**.
* Dos pipelines en GitHub Actions: uno enfocado en **ejecución granular de QA** y otro en **CI/CD y despliegue por servicio** con Quality Gates y reportes.

### Fuera de alcance (Out-of-Scope)
* Desarrollo de nuevas funcionalidades de negocio (autenticación, pagos, persistencia en BD).
* Pruebas de penetración, auditorías de seguridad o compatibilidad móvil/navegadores obsoletos.
* Pruebas de carga contra entornos productivos o compartidos.

---

## 2. Análisis de riesgos priorizados

> El siguiente análisis de riesgos incluye tanto riesgos activos de la aplicación base como riesgos identificados sobre funcionalidades no existentes todavía que no se implementarán en este alcance.

| ID | Riesgo | Probabilidad | Impacto | Prioridad | Mitigación |
| :---: | :--- | :---: | :---: | :---: | :--- |
| **R1** | Reserva duplicada o estado inconsistente al intentar reservar una habitación ya ocupada o inexistente | Alta | Alto | **Crítica** | Pruebas de integración validando rechazo `409`/`404` e idempotencia. |
| **R2** | Ruptura de contrato entre `Booking API` (consumidor) e `Inventory API` (proveedor) | Media | Alto | **Alta** | Pruebas de contrato automatizadas en cada PR verificando rutas, códigos HTTP y esquemas. |
| **R3** | Fallo no controlado o creación de reservas inválidas ante caída de `Inventory API` | Media | Alto | **Alta** | Prueba de integración simulando indisponibilidad de inventario (esperado `503` sin crear reserva). |
| **R4** | Accesos no autorizados a las APIs, ya que no existen mecanismos de seguridad | Media | Media | **Media** | Riesgo aceptado para laboratorio; en una etapa futura se implementarán mecanismos de autenticación y autorización. |
| **R5** | Degradación de latencia o errores bajo carga concurrente en consultas y reservas | Media | Alto | **Alta** | Suite de rendimiento k6 (4 escenarios) con thresholds explícitos ejecutables bajo demanda en CI/CD. |

---

## 3. Enfoque por nivel de prueba y taxonomía de casos

| Nivel | Qué se prueba | Justificación |
| :--- | :--- | :--- |
| **Integración** (mín. 5) | Colaboración real entre `Booking API` e `Inventory API`: reserva exitosa (`201`), habitación no disponible (`409`), inexistente (`404`), datos inválidos sin invocar inventario (`400`) y fallo de inventario (`503`). | Valida la lógica de negocio distribuida y el manejo de errores entre servicios de forma rápida y determinista, sin depender de la UI. |
| **Contrato** (mín. 5) | Acuerdo HTTP entre `Booking API` e `Inventory API` (método, ruta, códigos `200`/`404`/`409`/error, estructura y campos obligatorios de request/response). | Previene incompatibilidades (*breaking changes*) entre servicios antes de integrarlos o desplegarlos. |
| **UI / E2E** (mín. 5) | Flujos críticos desde el navegador: carga de habitaciones, bloqueo de selección de `R103`, reserva válida con confirmación, validación de datos inválidos y actualización de disponibilidad + listado. | Verifica la experiencia real del usuario final, el enrutamiento del Gateway y la sincronización visual del DOM. |
| **Rendimiento** (4 escenarios) | Comportamiento de endpoints de consulta (`GET`) y reserva (`POST`) bajo carga con k6: **Smoke** (1 VU, 1 min), **Load** (hasta 20 VUs, 5–8 min), **Stress** (40–60 VUs, 8–10 min) y **Spike** (pico 40 VUs, 3–5 min). | Permite medir latencia (`p95`), tasa de error y throughput bajo concurrencia e identificar límites y cuellos de botella en laboratorio bajo demanda. |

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
| **1. ID único** | `@TC-INT-C1`, `@TC-CTR-C2`, `@TC-E2E-C3` | Ejecutar un caso específico de forma aislada desde el pipeline de QA. |
| **2. Servicio / dominio** | `@inventory`, `@booking`, `@gateway` | Agrupar, filtrar y reportar pruebas por servicio en el pipeline de despliegue. |
| **3. Tipo / prioridad** | `@smoke`, `@regression`, `@critical`, `@negative`, `@integration`, `@contract`, `@ui` | Seleccionar profundidad de ejecución (ej. smoke rápido vs. regresión completa). |

* **Ejemplo de definición y ejecución selectiva:**
  `test('TC-E2E-C3-Registro de reserva válida y mensaje de confirmación', { tag: ['@TC-E2E-C3', '@booking', '@gateway', '@smoke', '@critical', '@ui'] }, ...)`
  Ejecución independiente mediante `npx playwright test --grep "@TC-E2E-C3"` o por servicio con `--grep "@booking"`.

---

## 4. Herramientas seleccionadas y justificación técnica

| Área | Herramienta | Justificación |
| :--- | :--- | :--- |
| **Integración** | **Playwright** (`APIRequestContext`) | Permite integración rápida con pruebas UI, reutilizar precondiciones en backend cuando el frontend las requiere y unificar el sistema nativo de tags (`--grep`) para ejecución independiente. |
| **Contrato** | **Pact JS** | Estándar para pruebas de contrato consumidor-proveedor; verifica esquemas, cabeceras y códigos HTTP reales en el pipeline. |
| **UI (E2E)** | **Playwright** | Auto-waiting nativo (evita esperas fijas), selectores mantenibles, soporte nativo de tags, ejecución headless en CI y reportes HTML con trazas. |
| **Rendimiento** | **k6** | Bajo consumo de recursos, scripts en JS, thresholds nativos para Quality Gates y métricas detalladas (`http_req_duration`, `http_req_failed`, `http_reqs`, `checks`). |
| **CI/CD** | **GitHub Actions** | Integración nativa con PRs y `main`, ejecución manual parametrizada (`workflow_dispatch`), *Reusable Workflows* / *Composite Actions*, *Path-based testing*, `$GITHUB_STEP_SUMMARY` y publicación de artifacts. |

---

## 5. Ambientes, datos de prueba e independencia estricta (Test Isolation)

* **Ambientes:**
  * **Local:** Node.js `>=20`, `npm ci`, servicios en puertos `3000`, `4001` y `4002`.
  * **CI (GitHub Actions `ubuntu-latest`):** entorno efímero limpio por ejecución; los servicios se levantan mediante una acción reutilizable verificando `/health` antes de ejecutar pruebas.
* **Datos iniciales:** `R101` (Suite Andina, disponible), `R102` (Habitación Ejecutiva, disponible), `R103` (Habitación Familiar, no disponible) y `R999` (inexistente, para pruebas `404`).
* **Independencia estricta de cada test (*Test Isolation*):**
  * Ningún caso de prueba puede depender del orden de ejecución ni del estado dejado por otro caso; cualquier prueba seleccionada individualmente por su ID (`@TC-INT-C2`, `@TC-E2E-C5`, etc.) debe pasar en solitario con el mismo resultado que dentro de la suite completa.
  * **Integración:** cada prueba levanta instancias limpias en puertos efímeros dedicados (o reinicia servicios antes del caso) y libera recursos al finalizar.
  * **Contrato:** uso del mock de Pact para el consumidor y *provider state handlers* que reinician `Inventory API` antes de interacciones que mutan estado.
  * **UI y k6:** reinicio limpio de procesos antes de cada test/escenario que modifique inventario en memoria; en k6, diferenciar errores técnicos (`5xx`/red) de rechazos funcionales esperados (`409`) al agotarse las 2 habitaciones iniciales.

---

## 6. Criterios de entrada, salida, suspensión y reanudación

* **Entrada:** código y dependencias instaladas (`npm ci` en Node `>=20`), los tres servicios respondiendo `200 UP` en `/health` y datos iniciales restablecidos.
* **Salida:** 100% de pruebas de integración (≥5), contrato (≥5) y UI (≥5) aprobadas con ejecución independiente verificada; 4 escenarios de k6 ejecutados y analizados; ambos pipelines CI/CD operativos con Quality Gates, resumen automático y artifacts publicados; 0 defectos críticos abiertos.
* **Suspensión:** fallo en el arranque de cualquier servicio, fallo de infraestructura en CI o defecto bloqueante que impida ejecutar el flujo principal.
* **Reanudación:** corrección del bloqueo verificada mediante `/health`, restablecimiento del estado en memoria y re-ejecución completa de las suites afectadas.

---

## 7. Estrategia de CI/CD, Quality Gates y métricas de calidad

### Arquitectura de 2 Pipelines en GitHub Actions

1. **Pipeline de QA (`qa-tests.yml`) – Ejecución específica de pruebas (`workflow_dispatch`):**
   * Diseñado para ejecución bajo demanda orientada a QA.
   * Permite seleccionar:
     * **Suite:** `all`, `integration`, `contract`, `ui` o `performance`.
     * **Filtro por tag o caso específico:** p. ej. `@TC-E2E-C3`, `@TC-INT-C1`, `@booking`, `@smoke` (pasado a `--grep`).
     * **Escenario de rendimiento k6 (opcional, solo bajo demanda):** `none`, `smoke`, `load`, `stress` o `spike`.

2. **Pipeline de Despliegue (`deploy.yml`) – CI/CD por servicio (`pull_request`, `push` a `main` y manual):**
   * Organiza la validación **separada por servicio** (`inventory`, `booking`, `gateway/ui`) antes de habilitar el job de despliegue.
   * **Pruebas selectivas por cambio de servicio (*Path-based testing*):** detecta qué archivos cambiaron para enfocar la ejecución en el servicio afectado manteniendo la red de seguridad de contratos y `@smoke`:
     * `src/inventory.js` → pruebas `@inventory` + contratos de proveedor + `@smoke`.
     * `src/booking.js` → pruebas `@booking` + contratos de consumidor + `@smoke`.
     * `src/gateway.js` o `public/**` → pruebas `@gateway` / `@ui` + `@smoke`.
     * En `main` / antes de desplegar, se validan las suites obligatorias de integración, contratos y UI.
   * **Rendimiento opcional bajo demanda:** las pruebas k6 no corren por defecto en cada ejecución; pueden activarse explícitamente bajo demanda (incluyendo `smoke` como gate opcional cuando se requiera validar rendimiento previo a liberar).
   * **Reporte resumen automático (`$GITHUB_STEP_SUMMARY`):** genera al cierre una tabla Markdown detallando por servicio qué flujos y casos (tags/IDs) se ejecutaron, su estado y los artifacts publicados.

* **Reutilización entre ambos pipelines (*Reusable Workflows / Composite Actions*):**
  * La instalación (`npm ci`), el arranque de servicios con espera de `/health` y la ejecución por nivel se separan en una *Composite Action* (`setup-reserva360`) y 4 *Reusable Workflows* independientes (`reusable-integration.yml`, `reusable-contract.yml`, `reusable-ui.yml` y `reusable-k6.yml`), evitando duplicar lógica entre `qa-tests.yml` y `deploy.yml`.

### Quality Gates

| Gate | Criterio de aprobación | Aplica en |
| :--- | :--- | :--- |
| **Build & Health** | `npm ci` exitoso y los 3 servicios operativos (`200 UP`). | `deploy.yml` y `qa-tests.yml` |
| **Integración** | 100% de pruebas seleccionadas/obligatorias aprobadas (0 fallos). | `deploy.yml` (bloquea despliegue) |
| **Contratos** | 100% de contratos consumidor-proveedor verificados. | `deploy.yml` (bloquea despliegue) |
| **UI (E2E)** | 100% de escenarios críticos aprobados. | `deploy.yml` (bloquea despliegue) |
| **Rendimiento k6 (bajo demanda)** | Al ejecutarse: `http_req_failed < 1%`, `p95 GET < 800 ms`, `p95 reserva < 1500 ms`, `checks > 99%`. | `qa-tests.yml` / opcional en `deploy.yml` |

### Métricas de calidad
* **Tasa de aprobación (Pass Rate):** `100%` en suites funcionales (integración, contrato y UI).
* **Estabilidad e independencia:** `0%` de flakiness tanto en ejecución completa como por caso individual (`@ID`).
* **Rendimiento (k6):** `http_req_duration` (`p95 GET < 800 ms`, `p95 reserva < 1500 ms`), `http_req_failed < 1%`, `http_reqs` (throughput) y `checks > 99%`.
