# Arquitectura y Validación CI/CD – Reserva360

## 1. Diagrama de flujo del pipeline de despliegue (`deploy.yml`)

```mermaid
flowchart TD
    T["Trigger: pull_request / push(main) / workflow_dispatch"] --> D["detect-changes (scripts/detect-changes.js)"]
    D -->|Path-based / main| INV["inventory-integration (reusable-integration.yml)"]
    D -->|Path-based / main| BKG["booking-integration (reusable-integration.yml)"]
    D -->|Path-based / main| CTR["service-contracts (reusable-contract.yml)"]
    D -->|Path-based / main| UI["gateway-ui (reusable-ui.yml)"]
    D -->|PR/main: smoke; manual: none..spike| K6["performance-on-demand (reusable-k6.yml)"]
    INV --> QG["quality-gates (scripts/render-deploy-summary.js)"]
    BKG --> QG
    CTR --> QG
    UI --> QG
    K6 --> QG
    QG -->|PASS + push main o deploy_demo=true| DEP["deploy-demo (environment: demo)"]
```

## 2. Workflows y acciones reutilizables
* **Composite Action:** `.github/actions/setup-reserva360/action.yml` — Node `20` con `cache: "npm"`, `npm ci` (si hay lockfile), `npm run validate`, instalación opcional de Chromium (`install-browsers`) y arranque opcional de servicios con sondeo `/health` (`start-services`).
* **Reusable Workflows:** `reusable-integration.yml`, `reusable-contract.yml`, `reusable-ui.yml`, `reusable-k6.yml`.
* **Pipelines principales:**
  * `.github/workflows/qa-tests.yml`: ejecución manual granular (`suite`, `grep_tag`, `k6_scenario`).
  * `.github/workflows/deploy.yml`: validación por servicio en `pull_request` / `push` a `main` / manual (`deploy_demo` con valor por defecto `false`).

## 3. Quality Gates, permisos y secretos
* **Permisos:** todos los workflows declaran el principio de mínimo privilegio `permissions: contents: read`.
* **Quality Gates (`scripts/render-deploy-summary.js`):** bloquean `deploy-demo` si cualquier job ejecutado termina en `failure` o `cancelled`, o si se ejecutaron jobs funcionales pero el total consolidado de casos fue `0`.
* **Secrets / Variables / Environments:**
  * No se requieren secretos personalizados ni credenciales hardcodeadas en YAML.
  * El despliegue usa el Environment `demo` de GitHub (`environment: name: demo`), donde deben configurarse *Required Reviewers* si se desea aprobación manual en `push` a `main`.

## 4. Resultados de validación y limitaciones
* **Validación YAML local:** `python` `yaml.safe_load` sobre los **7 archivos** (`.github/workflows/*.yml` y `.github/actions/setup-reserva360/action.yml`) → **PASS**.
* **Validación de sintaxis y scripts:** `npm run validate` → **PASS** (10 archivos); `node scripts/detect-changes.js` → **PASS**.
* **Limitación explícita:** la ejecución remota real dentro de GitHub Actions (`ubuntu-latest`) está **NOT RUN** al trabajar localmente sin `push` al remoto.
