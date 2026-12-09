import { executeUserFlow, buildSummary } from "./common.js";

/**
 * Escenario 3 – STRESS (Incrementos escalonados hasta 50 VUs durante 9 minutos)
 * Propósito: identificar el punto de degradación de latencia y los límites del entorno en memoria.
 */
export const options = {
  scenarios: {
    stress: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "2m", target: 15 },
        { duration: "2m", target: 30 },
        { duration: "2m", target: 50 },
        { duration: "2m", target: 50 },
        { duration: "1m", target: 0 }
      ],
      gracefulRampDown: "10s",
      gracefulStop: "10s"
    }
  },
  thresholds: {
    http_req_failed: ["rate<0.05"],
    "http_req_duration{type:read}": ["p(95)<1500"],
    "http_req_duration{type:booking}": ["p(95)<2500"],
    checks: ["rate>0.95"]
  }
};

export default function () {
  executeUserFlow();
}

export function handleSummary(data) {
  return buildSummary("stress", data, {
    failedPct: "< 5.00%",
    readP95: "< 1500 ms",
    bookingP95: "< 2500 ms",
    checksPct: "> 95.00%"
  });
}
