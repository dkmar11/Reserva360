# Mapa de Contratos Consumidor-Proveedor – Reserva360

* **Herramienta elegida:** **Pact JS (`@pact-foundation/pact` v13.2.0)** con arquitectura separada en dos fases:
  1. **Consumidor (`@consumer`):** `tests/contract/consumer/booking.consumer.contract.spec.js` — ejecuta expectativas del consumidor contra el mock de Pact (`PactV3`) **sin levantar `Inventory API`** y genera los archivos JSON de contrato en `pacts/`.
  2. **Proveedor (`@provider`):** `tests/contract/provider/inventory.provider.contract.spec.js` — ejecuta `Verifier` contra `Inventory API` real (`startResettableInventoryProxy` con `stateHandlers`) **sin levantar `Booking API`**, incluyendo la verificación negativa de *breaking change* (`TC-CTR-C6`).
* **Helpers compartidos:** `tests/contract/pact-helpers.js` (`CONTRACT_STATES`, `preparePactDir`, `resolvePactFile`, `verifyAgainstRealInventory`).
* **Justificación:** no existe un archivo OpenAPI mantenido en el repositorio; la relación crítica es consumidor-proveedor entre `BookingAPI` (consumidor HTTP) e `InventoryAPI` (proveedor). Separar `consumer/` y `provider/` desacopla la generación de expectativas de la verificación del proveedor real, permitiendo ejecutar ambos por separado (`npm run test:contract:consumer` / `npm run test:contract:provider`) o en conjunto (`npm run test:contract`, donde Playwright ejecuta `consumer/` antes de `provider/` por orden alfabético con `workers: 1`).
* **Artefactos Pact generados:** `pacts/tc-ctr-c*/BookingAPI-InventoryAPI.json`.

## Inventario de contratos y verificación

| ID / Contrato | Operación HTTP | Estado(s) Pact | Fase Consumidor (`@consumer`) | Fase Proveedor (`@provider`) | Estado observado |
| :--- | :--- | :--- | :--- | :--- | :---: |
| `TC-CTR-C1` | `GET /rooms/R101/availability` | `la habitación R101 existe y está disponible` | Genera `tc-ctr-c1-availability-200` (`200`, `Content-Type: application/json`, `{ roomId, available: true, checkedAt (ISO) }`) | Verifica `Inventory API` real contra `tc-ctr-c1-availability-200` | **PASS** (C: 92 ms / P: 563 ms) |
| `TC-CTR-C2` | `GET /rooms/R999/availability` | `la habitación R999 no existe en inventario` | Levanta `Booking API` real contra mock Pact (`404 ROOM_NOT_FOUND`) y genera `tc-ctr-c2-room-not-found-404` | Verifica `Inventory API` real contra `tc-ctr-c2-room-not-found-404` | **PASS** (C: 301 ms / P: 484 ms) |
| `TC-CTR-C3` | `POST /rooms/R103/reserve` | `la habitación R103 no está disponible para reserva` | Genera `tc-ctr-c3-reserve-conflict-409` (`409 ROOM_UNAVAILABLE`) | Verifica `Inventory API` real contra `tc-ctr-c3-reserve-conflict-409` | **PASS** (C: 8 ms / P: 476 ms) |
| `TC-CTR-C4` | `GET /rooms/R101/availability` + `POST /rooms/R101/reserve` | Consulta previa + reserva disponible `R101` | Levanta `Booking API` real contra mock Pact (`201 CONFIRMED`) y genera `tc-ctr-c4-reserve-success-200` | Verifica `Inventory API` real (`200 available:true` y `200 HELD`) con `stateHandlers` | **PASS** (C: 286 ms / P: 740 ms) |
| `TC-CTR-C5` | `POST /rooms/R999/reserve` (`404`) y `GET /rooms/R101/availability` (`500`) | Recurso inexistente + error interno controlado | Genera `tc-ctr-c5-provider-error-schema` (`404` regex `^[A-Z_]+$`) + validación *consumer-only* con `Booking API` real ante `500` JSON estable (`tc-ctr-c5-consumer-provider-500`) | Verifica `Inventory API` real contra `tc-ctr-c5-provider-error-schema` (`404`) | **PASS** (C: 291 ms / P: 488 ms) |
| `TC-CTR-C6` | `GET /rooms/R101/availability` (esquema incompatible `habitacionId`, `status`) | `la habitación R101 existe y está disponible` | _(N/A – escenario negativo autocontenido en proveedor)_ | Genera pact incompatible y comprueba que `Verifier` lo rechaza (`Actual map is missing the following keys: habitacionId, status`) | **PASS** (P: 489 ms) |

## Comandos de ejecución y resultados observados
* `npm run test:contract:consumer` → **5 passed (6.1s)** (genera todos los pacts sin levantar `Inventory API`).
* `npm run test:contract:provider` → **6 passed** (verifica `Inventory API` real sin levantar `Booking API`).
* `npx playwright test --grep "@TC-CTR-C2"` → **2 passed** (ejecuta consumidor `C2` y luego verificación de proveedor `C2`).
* `npm test` → **24 passed (18.4s)** (8 integración + 5 contratos consumidor + 6 verificación proveedor + 5 UI).
