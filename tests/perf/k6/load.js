import { executeUserFlow, buildSummary, STANDARD_THRESHOLDS } from "./common.js";

/**
 * Escenario 2 – LOAD (Ramp-up hasta 20 VUs durante 6 minutos)
 * Propósito: evaluar el comportamiento y la estabilidad bajo la carga esperada de laboratorio.
 */
export const options = {
  stages: [
    { duration: "1m", target: 20 },
    { duration: "4m", target: 20 },
    { duration: "1m", target: 0 }
  ],
  thresholds: STANDARD_THRESHOLDS
};

export default function () {
  executeUserFlow();
}

export function handleSummary(data) {
  return buildSummary("load", data);
}
