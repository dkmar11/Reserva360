# Reporte de Pruebas de Rendimiento (k6) – Reserva360

## 1. Supuestos de laboratorio y diseño de carga

* **Entorno bajo prueba:** Reserva360 ejecutando sus tres procesos Node.js (`gateway`, `inventory`, `booking`) sobre almacenamiento en memoria en entorno local (`http://127.0.0.1:<puerto>` vía `scripts/run-k6.js` o `http://localhost:3000` en CI).
* **Alcance de los valores de carga:** los perfiles de usuarios virtuales (VUs) y thresholds definidos son **objetivos académicos de laboratorio** para validar estabilidad relativa y detectar cuellos de botella; no constituyen garantías de capacidad productiva.
* **Separación de mediciones:** cada iteración ejercita consultas (`GET /api/inventory/rooms`, `GET /api/inventory/rooms/:id/availability`, `GET /api/bookings/bookings`) etiquetadas con `type:read` y creación de reservas (`POST /api/bookings/bookings`) etiquetada con `type:booking`.
* **Modelado del inventario en memoria (`201` vs `409`):** dado que inicialmente solo `R101` y `R102` están disponibles y no se altera la aplicación base, tras confirmarse las primeras dos reservas (`201 CONFIRMED`) las solicitudes posteriores reciben `409 ROOM_UNAVAILABLE`. Los scripts k6 registran ambos resultados en contadores separados (`bookings_confirmed_201` y `bookings_conflict_409`) usando `http.expectedStatuses(201, 409)` para que `http_req_failed` mida exclusivamente **fallos técnicos** (`5xx`, timeouts, rechazos de red o respuestas inesperadas).
* **Seguridad del objetivo:** `scripts/run-k6.js` bloquea la ejecución contra objetivos que no sean `localhost`/`127.0.0.1`/`::1` salvo que `ALLOW_REMOTE_TARGET=true` sea declarado explícitamente.

---

## 2. Escenarios implementados y Thresholds

| Escenario | Script | Perfil de carga | Duración | Thresholds evaluados |
| :--- | :--- | :--- | :---: | :--- |
| **Smoke** | `tests/perf/k6/smoke.js` | `1 VU` constante (`constant-vus`, `gracefulStop: 10s`) | `1 min` | `http_req_failed < 1%`, `p(95) GET < 800 ms`, `p(95) POST < 1500 ms`, `checks > 99%` |
| **Load** | `tests/perf/k6/load.js` | `ramping-vus`: `0 → 20 VUs` (`1m`), meseta `20 VUs` (`4m`), bajada (`1m`) | `6 min` | `http_req_failed < 1%`, `p(95) GET < 800 ms`, `p(95) POST < 1500 ms`, `checks > 99%` |
| **Stress** | `tests/perf/k6/stress.js` | `ramping-vus`: `15 → 30 → 50 VUs` + bajada | `9 min` | `http_req_failed < 5%`, `p(95) GET < 1500 ms`, `p(95) POST < 2500 ms`, `checks > 95%` |
| **Spike** | `tests/perf/k6/spike.js` | `ramping-vus`: base `5 VUs` → pico súbito `40 VUs` → retorno `5 VUs` | `4 min` | `http_req_failed < 2%`, `p(95) GET < 1200 ms`, `p(95) POST < 2000 ms`, `checks > 98%` |

---

## 3. Resumen de resultados obtenidos

> Al ejecutar `npm run perf:smoke`, `npm run perf:load`, `npm run perf:stress` y `npm run perf:spike`, k6 genera `artifacts/k6/<escenario>-summary.md` y `artifacts/k6/<escenario>-summary.json`.

| Escenario | Estado | `http_reqs` (req/s) | `http_req_failed` | `p(95)` GET (`read`) | `p(95)` POST (`booking`) | `checks` | Reservas `201` / `409` / Otros | Resultado Thresholds |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Smoke** (`npm run perf:smoke`) | PASS (ver nota) | `240` (`3.96 req/s`) | `0.00%` | `2.95 ms` (`p90: 2.48 ms`) | `7.87 ms` (`p90: 4.39 ms`) | `100.00%` | `2 / 58 / 0` | **PASS** (4/4) |
| **Load** (`npm run perf:load`) | NOT RUN | - | - | - | - | - | - | Pendiente ejecución local/bajo demanda |
| **Stress** (`npm run perf:stress`) | NOT RUN | - | - | - | - | - | - | Pendiente ejecución bajo demanda |
| **Spike** (`npm run perf:spike`) | NOT RUN | - | - | - | - | - | - | Pendiente ejecución bajo demanda |

> **Nota de trazabilidad sobre `Smoke`:** las métricas mostradas corresponden a la ejecución real observada de `npm run perf:smoke` con `k6 v2.4.0` en Windows (`60` iteraciones completas, `http_req_duration` global `p90 = 3.06 ms`, `p95 = 3.87 ms`). Posteriormente se migraron los 4 scripts k6 al bloque explícito `scenarios` para eliminar la advertencia de `gracefulStop` en nivel raíz; la validez sintáctica de los 4 scripts actualizados fue verificada con `k6 inspect` (`inspect OK`), quedando la re-ejecución completa post-ajuste pendiente de confirmación del usuario.

---

## 4. Observabilidad y limitaciones del entorno

* **Señales disponibles hoy:** `stdout`/`stderr` de los tres procesos Node.js (`logs/reserva360-services.log` en CI), endpoints `GET /health` (Inventory/Booking) y `GET /api/health` (Gateway), más los resúmenes JSON/Markdown exportados por `common.js` en `artifacts/k6/`.
* **Limitaciones explícitas:** Reserva360 **no** implementa trazabilidad distribuida (*OpenTelemetry* / `X-Request-Id`), exportación Prometheus ni métricas internas de event loop; por ello las latencias observadas se correlacionan a nivel de peticiones HTTP externas desde k6.

---

## 5. Análisis técnico de cuellos de botella y recomendaciones

1. **Amplificación de saltos HTTP en el flujo de reserva (`POST /api/bookings/bookings`):**
   * Una reserva atraviesa el `Gateway` → `Booking API` → `GET /availability` y, si hay disponibilidad, un segundo salto `POST /reserve` en `Inventory API`. Incluso en `smoke` (`1 VU`), el `p(95)` de `POST` (`7.87 ms`) fue más del doble que el de `GET` (`2.95 ms`). Bajo estrés o picos abruptos, esta cadena secuencial multiplica la latencia extremo a extremo y el consumo de sockets efímeros.
   * **Recomendación:** consolidar la verificación y bloqueo de habitación en una sola operación atómica en `Inventory API` (`POST /rooms/:id/reserve`).
2. **Ausencia de timeouts explícitos en `fetch` upstream:**
   * Ni `src/gateway.js` ni `src/booking.js` configuran `AbortSignal.timeout(...)` en sus llamadas `fetch`. Si `Inventory API` se satura bajo **Stress**, las conexiones quedan retenidas aumentando la cola del event loop.
   * **Recomendación:** incorporar timeouts explícitos (p. ej. `2000 ms`) y reutilización de conexiones HTTP Keep-Alive.
3. **Crecimiento lineal en memoria de `GET /bookings`:**
   * En pruebas prolongadas con múltiples confirmaciones, devolver el arreglo completo sin paginación incrementa el tamaño de serialización JSON.
   * **Recomendación:** paginar `GET /bookings` (`limit`/`offset`) al evolucionar hacia persistencia real.
