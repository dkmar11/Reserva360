# Matriz de Pruebas de Resiliencia – Reserva360

> **Alcance y seguridad:** todos los experimentos son acotados, deterministas y ejecutados exclusivamente contra instancias efímeras en `127.0.0.1`. No demuestran resiliencia productiva; validan degradación controlada y recuperación local de los procesos existentes.

## 1. Matriz de experimentos ejecutados

| ID | Dependencia / Modo de fallo | Hipótesis | Alcance de inyección y límite de seguridad | Señal observable y rollback | Resultado observado |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `TC-INT-C5` | `Inventory API` inaccesible (puerto cerrado) | `Booking API` rechaza la reserva con `503` sin registrar reserva parcial | Puerto efímero libre en `127.0.0.1` sin servidor; 1 petición `POST /bookings` | `503 INVENTORY_SERVICE_UNAVAILABLE`, `GET /bookings` vacío; limpieza en `finally` | **PASS** (293 ms) |
| `TC-INT-C7` | `Inventory API` devuelve HTTP `500` transitorio y luego se recupera | `Booking API` propaga error controlado sin bloquear `R101`, y al restablecer inventario la nueva solicitud confirma `201` | `startFaultInjectableProxy` delante de `Inventory API` (`mode: "500"` → `"pass"`), 2 peticiones | En `"500"`: `500 INVENTORY_INTERNAL_ERROR`, `GET /bookings` vacío, `R101` `available: true`. En `"pass"`: `201 CONFIRMED`, `R101` `available: false` | **PASS** (577 ms / aislado 632 ms) |
| `TC-INT-C8` | Caída de `Booking API` detrás de `Gateway` y reinicio posterior | `Gateway` degrada `/api/bookings/*` con `503` manteniendo `/api/health` y `/api/inventory/rooms` en `200`, y recupera al volver `Booking API` | Detención controlada (`booking.stop()`) y reinicio en el mismo puerto (`startBooking`) | Degradado: `/api/bookings/bookings` `503 UPSTREAM_UNAVAILABLE`, `/api/health` e `/api/inventory/rooms` `200`. Recuperado: `/api/bookings/bookings` `200 { data: [] }` | **PASS** (1.0 s) |

## 2. Brechas de implementación en la aplicación base (separadas de los tests)
Las siguientes capacidades de resiliencia **no están implementadas** en `src/booking.js` ni `src/gateway.js` (no se modificó `src/` conforme al alcance del proyecto):
1. **Timeouts explícitos:** `fetch(...)` en `src/booking.js:21,28` y `src/gateway.js:15` carece de `AbortSignal.timeout(...)`.
2. **Reintentos / Backoff / Jitter:** no existen reintentos automáticos en operaciones idempotentes de lectura (`GET /availability`, `GET /rooms`).
3. **Circuit Breaker y Bulkhead:** no hay aislamiento por circuitos ni límites de concurrencia ante degradación prolongada.
4. **Idempotency Keys en `POST /bookings`:** `Booking API` no acepta clave de idempotencia del cliente; ante un timeout ambiguo tras `POST /rooms/:id/reserve` (`HELD`) antes de registrar en memoria, un reintento ciego produciría `409 ROOM_UNAVAILABLE`.
5. **Salud superficial vs negocio:** `/api/health` en `src/gateway.js:31` siempre responde `200 UP` aunque `Booking API` o `Inventory API` estén caídos (demostrado en `TC-INT-C8`).
