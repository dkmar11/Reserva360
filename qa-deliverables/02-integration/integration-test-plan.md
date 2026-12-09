# Plan y Evidencia de Pruebas de Integración – Reserva360

* **Archivo de pruebas:** `tests/integration/booking-inventory.integration.spec.js`
* **Helpers de aislamiento:** `tests/helpers/cluster.js` (`startBookingAndInventory`, `startBooking`, `startInventory`, `startGateway`, `startSpyServer`, `startFaultInjectableProxy`)
* **Comando de suite:** `npm run test:integration` (también incluido en `npm test`)

## Escenarios implementados y resultados observados

| ID / Título | Req | Setup / Límite probado | Resultado esperado | Resultado observado |
| :--- | :--- | :--- | :--- | :--- |
| `TC-INT-C1-Reserva exitosa en habitación disponible y actualización de inventario` | REQ-02 | `Booking API` + `Inventory API` reales en puertos efímeros | `POST /bookings` `201 CONFIRMED` (`B0001`), `R101` pasa a `available: false`, listado con 1 reserva | **PASS** (603 ms) |
| `TC-INT-C2-Rechazo de reserva por habitación no disponible conservando error 409` | REQ-02 | `Booking API` + `Inventory API` reales; `R103` no disponible | `409 ROOM_UNAVAILABLE`, `GET /bookings` vacío y `R103` sigue `available: false` | **PASS** (551 ms) |
| `TC-INT-C3-Propagación controlada de error 404 para habitación inexistente` | REQ-02 | `Booking API` + `Inventory API` reales; `R999` inexistente | `404 ROOM_NOT_FOUND`, `GET /bookings` vacío y `R101`/`R102` intactas (`available: true`) | **PASS** (551 ms) |
| `TC-INT-C4-Rechazo 400 por datos inválidos sin invocar a Inventory API` | REQ-02 | `Booking API` real + `startSpyServer()` (7 payloads inválidos: espacios, `nights` `0`/`31`/`2.5`/`"2"`, `roomId` omitido/`101`) | Todos `400 VALIDATION_ERROR`, **0 llamadas** recibidas por `Inventory` spy y `GET /bookings` vacío | **PASS** (288 ms) |
| `TC-INT-C5-Respuesta 503 controlada ante fallo de Inventory API sin confirmar reserva` | REQ-02 | `Booking API` apuntando a puerto libre cerrado | `503 INVENTORY_SERVICE_UNAVAILABLE` y `GET /bookings` vacío | **PASS** (293 ms) |
| `TC-INT-C6-Control de doble intento concurrente sobre la misma habitación` | REQ-02 | Dos `APIRequestContext` en `Promise.all` sobre `R102` | Exactamente `[201, 409]`, `409` con `ROOM_UNAVAILABLE`, 1 reserva `CONFIRMED` y `R102` `available: false` | **PASS** (574 ms) |
| `TC-INT-C7-Recuperación controlada de Booking API tras fallo transitorio 5xx de Inventory API` | REQ-02 / Resiliencia | `Inventory` real + `startFaultInjectableProxy` (`"500"` → `"pass"`) + `Booking` | En `"500"` propaga `500 INVENTORY_INTERNAL_ERROR` sin crear reserva ni bloquear `R101`; al pasar a `"pass"` reintento retorna `201 CONFIRMED` | **PASS** (577 ms / aislado 632 ms) |
| `TC-INT-C8-Degradación 503 y recuperación del Gateway ante caída de Booking API` | REQ-02 / Resiliencia | `Inventory` + `Booking` + `Gateway`; parada y reinicio de `Booking` en su puerto | Con `Booking` detenido, `/api/bookings/bookings` responde `503 UPSTREAM_UNAVAILABLE` mientras `/api/health` e `/api/inventory/rooms` siguen `200`; tras reiniciar `Booking` vuelve a `200` | **PASS** (1.0 s) |

## Resumen de ejecución
* **Suite completa (`npm test`):** `8/8` casos de integración **PASS**.
* **Aislamiento por ID (`npx playwright test --grep "@TC-INT-C7"`):** `1/1` **PASS** (1.9 s).
* **Nota de brecha conocida:** `roomId: ""` (cadena vacía) no forma parte de `TC-INT-C4` porque `src/booking.js:14` no valida `!roomId.trim()`, provocando `503` al intentar parsear HTML `404` de Express en `Inventory API`. Se documenta en `FINAL-REVIEW.md`.
