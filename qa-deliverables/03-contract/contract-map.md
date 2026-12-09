# Mapa de Contratos Consumidor-Proveedor – Reserva360

* **Herramienta elegida:** **Pact JS (`@pact-foundation/pact` v13.2.0)** con `PactV3` + `Verifier` contra `Inventory API` real (`startResettableInventoryProxy`).
* **Justificación:** no existe un archivo OpenAPI mantenido en el repositorio; la relación crítica es consumidor-proveedor entre `BookingAPI` (consumidor HTTP) e `InventoryAPI` (proveedor). Pact valida de forma independiente ambos lados sin depender de los escenarios E2E.
* **Archivo de pruebas:** `tests/contract/booking-inventory.contract.spec.js`
* **Artefactos Pact generados:** `pacts/tc-ctr-c*/BookingAPI-InventoryAPI.json`

## Inventario de contratos

| ID / Caso | Consumidor → Proveedor | Operación HTTP | Estado(s) Pact | Verificación | Estado |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `TC-CTR-C1` | `BookingAPI` → `InventoryAPI` | `GET /rooms/R101/availability` | `la habitación R101 existe y está disponible` | `200`, `Content-Type: application/json`, `{ roomId, available: true, checkedAt (ISO) }` | **PASS** (571 ms) |
| `TC-CTR-C2` | `BookingAPI` → `InventoryAPI` | `GET /rooms/R999/availability` | `la habitación R999 no existe en inventario` | `Booking API` real contra mock Pact + `Verifier` contra `Inventory API` real (`404 ROOM_NOT_FOUND`) | **PASS** (786 ms) |
| `TC-CTR-C3` | `BookingAPI` → `InventoryAPI` | `POST /rooms/R103/reserve` | `la habitación R103 no está disponible para reserva` | `409 { error: { code: "ROOM_UNAVAILABLE", message } }` verificado contra proveedor real | **PASS** (488 ms) |
| `TC-CTR-C4` | `BookingAPI` → `InventoryAPI` | `GET /rooms/R101/availability` + `POST /rooms/R101/reserve` | Consulta previa + reserva disponible `R101` | `Booking API` real completa reserva `201 CONFIRMED` usando mock Pact y `Verifier` valida `200 HELD` en proveedor real | **PASS** (1.0 s) |
| `TC-CTR-C5` | `BookingAPI` → `InventoryAPI` | `POST /rooms/R999/reserve` (`404`) y `GET /rooms/R101/availability` (`500` simulado) | Recurso inexistente + error interno controlado | **Parte 1 (`404`):** verificada contra proveedor real (`code` `^[A-Z_]+$`, `message` string). **Parte 2 (`500`):** verificación *consumer-only* de `Booking API` ante respuesta `500` JSON estable del mock Pact (no verificable contra proveedor real porque `Inventory API` no posee endpoint `500` nativo). | **PASS** (758 ms) |
| `TC-CTR-C6` | `BookingAPI` → `InventoryAPI` | `GET /rooms/R101/availability` (esquema incompatible `habitacionId`, `status`) | `la habitación R101 existe y está disponible` | Prueba negativa de *breaking change*: el `Verifier` rechaza explícitamente el contrato incompatible (`Actual map is missing the following keys: habitacionId, status`) | **PASS** (506 ms / aislado 575 ms) |

## Ejecución y evidencia
* **Suite completa (`npm test`):** `6/6` contratos **PASS**.
* **Aislamiento (`npx playwright test --grep "@TC-CTR-C6"`):** `1/1` **PASS** (2.6 s).
