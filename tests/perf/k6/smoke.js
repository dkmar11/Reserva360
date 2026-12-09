import { executeUserFlow, buildSummary, STANDARD_THRESHOLDS } from "./common.js";

/**
 * Escenario 1 – SMOKE (1 VU constante durante 1 minuto)
 * Propósito: comprobar que los scripts k6 y los endpoints principales responden sin errores técnicos.
 */
export const options = {
  scenarios: {
    smoke: {
      executor: "constant-vus",
      vus: 1,
      duration: "1m",
      gracefulStop: "10s"
    }
  },
  thresholds: STANDARD_THRESHOLDS
};

export default function () {
  executeUserFlow();
}

export function handleSummary(data) {
  return buildSummary("smoke", data);
}
