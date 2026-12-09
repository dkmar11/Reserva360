# Resumen de Estrategia de Pruebas – Reserva360

El documento maestro y canónico de estrategia de pruebas del proyecto reside en:

* **[doc/test-strategy.md](../../doc/test-strategy.md)**

Este archivo actúa como punto de enlace de la estructura `qa-deliverables/01-strategy/` hacia el documento principal para evitar duplicación y desincronización.

## Puntos cubiertos en `doc/test-strategy.md`
1. **Arquitectura, propósito y alcance:** puertos (`3000`, `4001`, `4002`), flujo extremo a extremo, elementos in-scope y out-of-scope.
2. **Registro de riesgos (`R1`–`R7`):** probabilidad, impacto, prioridad, mitigación y casos/artefactos de verificación, incluyendo brechas observadas en `src/booking.js` y `src/gateway.js`.
3. **Enfoque por nivel y taxonomía en 3 dimensiones:** distinción explícita entre Contrato (`TC-CTR-C1..C6`) e Integración (`TC-INT-C1..C8`), UI E2E (`TC-E2E-C1..C5`), Rendimiento (`k6`), Resiliencia (`@resilience`) y Seguridad.
4. **Matriz de cobertura:** trazabilidad completa `REQ-01..REQ-07` → Riesgo → Nivel → Casos → Evidencia.
5. **Herramientas y justificación técnica:** Playwright, Pact JS, Grafana k6, GitHub Actions.
6. **Ambientes y Test Isolation:** puertos TCP efímeros por proceso en `tests/helpers/cluster.js` y guarda de target local en `scripts/run-k6.js`.
7. **Entrada/Salida, severidad, regresión y Quality Gates:** umbrales diferenciados por escenario k6 como objetivos de laboratorio (sin reclamar certificación ISO).
8. **Supuestos explícitos y `OPEN QUESTIONS`:** aprobación de ambiente `demo`, remediación futura de `src/`, autenticación (`R4`) y ejecución de `load`/`stress`/`spike`.
