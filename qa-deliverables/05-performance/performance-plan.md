# Plan de Rendimiento y Observabilidad (k6) – Reserva360

* **Documento detallado de resultados y análisis:** [doc/performance-report.md](../../doc/performance-report.md)
* **Scripts:** `tests/perf/k6/common.js`, `smoke.js`, `load.js`, `stress.js`, `spike.js`
* **Runner seguro:** `scripts/run-k6.js` (levanta stack aislado local por defecto y bloquea targets no locales si `ALLOW_REMOTE_TARGET !== "true"`).

## Modelo de carga y justificación

| Escenario | Executor k6 | Carga / Etapas | Justificación | Thresholds (objetivos de laboratorio) |
| :--- | :--- | :--- | :--- | :--- |
| **Smoke** | `constant-vus` | `1 VU` por `1m` (`gracefulStop: 10s`) | Validar el flujo completo `GET` + `POST` sin errores técnicos antes de habilitar cargas mayores o despliegue | `http_req_failed < 1%`, `p(95) GET < 800 ms`, `p(95) POST < 1500 ms`, `checks > 99%` |
| **Load** | `ramping-vus` | `0→20` (`1m`), `20` (`4m`), `20→0` (`1m`) (`gracefulRampDown/Stop: 10s`) | Evaluar estabilidad bajo carga nominal de laboratorio | `http_req_failed < 1%`, `p(95) GET < 800 ms`, `p(95) POST < 1500 ms`, `checks > 99%` |
| **Stress** | `ramping-vus` | `15→30→50→50→0 VUs` (`9m`) | Detectar saturación de sockets o event loop más allá de la carga esperada | `http_req_failed < 5%`, `p(95) GET < 1500 ms`, `p(95) POST < 2500 ms`, `checks > 95%` |
| **Spike** | `ramping-vus` | `5→40→40→5→0 VUs` (`4m`) | Observar reacción ante ráfaga súbita y recuperación posterior | `http_req_failed < 2%`, `p(95) GET < 1200 ms`, `p(95) POST < 2000 ms`, `checks > 98%` |

## Datos de prueba y aislamiento entre VUs
* Cada iteración construye un `customerName` único (`Usuario k6 VU${__VU}-${__ITER}`), alternando entre `R101`, `R102` y `R103`.
* Como solo `R101` y `R102` inician disponibles en memoria, `http.expectedStatuses(201, 409)` evita que los rechazos funcionales `409 ROOM_UNAVAILABLE` contaminen `http_req_failed`, contabilizándose por separado en `bookings_confirmed_201` y `bookings_conflict_409`.

## Estado de ejecución y observabilidad
* **`smoke` (`npm run perf:smoke`):** ejecutado localmente con `k6 v2.4.0` antes de la migración a `scenarios` explícitos: `240` peticiones (`3.96 req/s`), `http_req_failed = 0.00%`, `p(95) GET = 2.95 ms`, `p(95) POST = 7.87 ms`, `checks = 100.00%`, reservas `2` `201` / `58` `409` / `0` otros (**4/4 thresholds PASS**). Tras migrar los 4 scripts al bloque `scenarios`, `k6 inspect` validó `smoke`, `load`, `stress` y `spike` sin advertencias; la re-ejecución completa de `perf:smoke` quedó pendiente (`NOT RE-RUN` tras refactor por denegación del usuario).
* **`load`, `stress`, `spike`:** **NOT RUN** en esta sesión. Comandos: `npm run perf:load`, `npm run perf:stress`, `npm run perf:spike`.
* **Observabilidad:** logs en `logs/reserva360-services.log` (CI), `/health` y `/api/health`, más `artifacts/k6/*-summary.{json,md}`. No existe trazabilidad distribuida ni Prometheus en la app base.
