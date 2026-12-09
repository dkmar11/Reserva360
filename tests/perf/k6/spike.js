import { executeUserFlow, buildSummary } from "./common.js";

/**
 * Escenario 4 – SPIKE (Pico súbito de 5 VUs a 40 VUs durante 4 minutos)
 * Propósito: observar la reacción ante un pico abrupto de tráfico y la recuperación posterior.
 */
export const options = {
  scenarios: {
    spike: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "30s", target: 5 },
        { duration: "30s", target: 40 },
        { duration: "1m30s", target: 40 },
        { duration: "1m", target: 5 },
        { duration: "30s", target: 0 }
      ],
      gracefulRampDown: "10s",
      gracefulStop: "10s"
    }
  },
  thresholds: {
    http_req_failed: ["rate<0.02"],
    "http_req_duration{type:read}": ["p(95)<1200"],
    "http_req_duration{type:booking}": ["p(95)<2000"],
    checks: ["rate>0.98"]
  }
};

export default function () {
  executeUserFlow();
}

export function handleSummary(data) {
  return buildSummary("spike", data, {
    failedPct: "< 2.00%",
    readP95: "< 1200 ms",
    bookingP95: "< 2000 ms",
    checksPct: "> 98.00%"
  });
}
