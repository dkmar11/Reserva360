# Reporte de Pruebas de Rendimiento (k6) – Reserva360

## 1. Supuestos de laboratorio y diseño de carga

* **Entorno bajo prueba:** Reserva360 ejecutando sus tres procesos Node.js (`gateway :3000`, `inventory :4001`, `booking :4002`) sobre almacenamiento en memoria.
* **Alcance de los valores de carga:** los perfiles de usuarios virtuales (VUs) son referencias académicas de laboratorio y no representan garantías de capacidad productiva.
* **Separación de mediciones:** cada iteración ejercita consultas (`GET /api/inventory/rooms`, `GET /api/inventory/rooms/:id/availability`, `GET /api/bookings/bookings`) etiquetadas con `type:read` y creación de reservas (`POST /api/bookings/bookings`) etiquetada con `type:booking`.
* **Modelado del inventario en memoria (`201` vs `409`):** dado que inicialmente solo `R101` y `R102` están disponibles y no se altera la aplicación base, tras confirmarse las primeras dos reservas (`201 CONFIRMED`) las solicitudes posteriores reciben `409 ROOM_UNAVAILABLE`. Los scripts k6 registran ambos resultados en contadores separados (`bookings_confirmed_201` y `bookings_conflict_409`) usando `http.expectedStatuses(201, 409)` para que `http_req_failed` mida exclusivamente **fallos técnicos** (`5xx`, timeouts, rechazos de red o respuestas inesperadas).

---

## 2. Escenarios implementados y Thresholds

| Escenario | Script | Perfil de carga | Duración | Thresholds evaluados |
| :--- | :--- | :--- | :---: | :--- |
| **Smoke** | `tests/perf/k6/smoke.js` | `1 VU` constante | `1 min` | `http_req_failed < 1%`, `p(95) GET < 800 ms`, `p(95) POST < 1500 ms`, `checks > 99%` |
| **Load** | `tests/perf/k6/load.js` | Ramp-up `0 → 20 VUs` (`1m`), meseta `20 VUs` (`4m`), bajada (`1m`) | `6 min` | `http_req_failed < 1%`, `p(95) GET < 800 ms`, `p(95) POST < 1500 ms`, `checks > 99%` |
| **Stress** | `tests/perf/k6/stress.js` | Escalones `15 → 30 → 50 VUs` + bajada | `9 min` | `http_req_failed < 5%`, `p(95) GET < 1500 ms`, `p(95) POST < 2500 ms`, `checks > 95%` |
| **Spike** | `tests/perf/k6/spike.js` | Base `5 VUs` → pico súbito `40 VUs` → retorno `5 VUs` | `4 min` | `http_req_failed < 2%`, `p(95) GET < 1200 ms`, `p(95) POST < 2000 ms`, `checks > 98%` |

---

## 3. Resumen de resultados obtenidos

> Al ejecutar `npm run perf:smoke`, `npm run perf:load`, `npm run perf:stress` y `npm run perf:spike`, k6 genera automáticamente los archivos `artifacts/k6/<escenario>-summary.md` y `artifacts/k6/<escenario>-summary.json` para completar esta tabla con las evidencias de tu entorno.

| Escenario | `http_reqs` (req/s) | `http_req_failed` | `p(95)` GET (`read`) | `p(95)` POST (`booking`) | `checks` | Reservas `201` / `409` | Resultado Thresholds |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Smoke** | _Pendiente ejecución_ | _Pendiente_ | _Pendiente_ | _Pendiente_ | _Pendiente_ | _Pendiente_ | _Pendiente_ |
| **Load** | _Pendiente ejecución_ | _Pendiente_ | _Pendiente_ | _Pendiente_ | _Pendiente_ | _Pendiente_ | _Pendiente_ |
| **Stress** | _Pendiente ejecución_ | _Pendiente_ | _Pendiente_ | _Pendiente_ | _Pendiente_ | _Pendiente_ | _Pendiente_ |
| **Spike** | _Pendiente ejecución_ | _Pendiente_ | _Pendiente_ | _Pendiente_ | _Pendiente_ | _Pendiente_ | _Pendiente_ |

---

## 4. Análisis técnico de cuellos de botella y recomendaciones

1. **Amplificación de saltos HTTP en el flujo de reserva (`POST /api/bookings/bookings`):**
   * Una reserva atraviesa el `Gateway (:3000)` → `Booking API (:4002)` → `GET /availability (:4001)` y, si hay disponibilidad, un segundo salto `POST /reserve (:4001)`. Bajo estrés o picos abruptos, esta cadena secuencial multiplica el uso de sockets efímeros y la latencia extremo a extremo respecto a las consultas directas `GET`.
   * **Recomendación:** consolidar la verificación y bloqueo de habitación en una sola operación atómica en `Inventory API` (`POST /rooms/:id/reserve`) eliminando el `GET /availability` previo redundante.
2. **Ausencia de timeouts explícitos en `fetch` upstream:**
   * Ni `src/gateway.js` ni `src/booking.js` configuran `AbortSignal.timeout(...)` en sus llamadas `fetch`. Si `Inventory API` se satura en el escenario **Stress**, las conexiones quedan retenidas aumentando la cola del event loop.
   * **Recomendación:** incorporar timeouts explícitos (p. ej. `2000 ms`) y reutilización de conexiones HTTP Keep-Alive (`undici` Agent).
3. **Crecimiento lineal en memoria de `GET /bookings`:**
   * En pruebas prolongadas con múltiples confirmaciones, devolver el arreglo completo sin paginación incrementa el tamaño de serialización JSON.
   * **Recomendación:** paginar `GET /bookings` (`limit`/`offset`) al evolucionar hacia persistencia real.
