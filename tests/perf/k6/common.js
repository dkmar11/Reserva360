import http from "k6/http";
import { check, group, sleep } from "k6";
import { Counter, Trend } from "k6/metrics";

export const BASE_URL = __ENV.BASE_URL || "http://localhost:3000";

// Métricas personalizadas segregadas entre consultas (GET) y creación de reservas (POST)
export const readReqDuration = new Trend("read_req_duration", true);
export const bookingReqDuration = new Trend("booking_req_duration", true);
export const bookingsConfirmed201 = new Counter("bookings_confirmed_201");
export const bookingsConflict409 = new Counter("bookings_conflict_409");
export const bookingsUnexpectedError = new Counter("bookings_unexpected_error");

// En Reserva360 solo R101 y R102 inician disponibles en memoria; tras reservarse, 409 es respuesta funcional esperada.
const bookingExpectedStatuses = http.expectedStatuses(201, 409);
const ROOM_IDS = ["R101", "R102", "R103"];

export const STANDARD_THRESHOLDS = {
  http_req_failed: ["rate<0.01"],
  "http_req_duration{type:read}": ["p(95)<800"],
  "http_req_duration{type:booking}": ["p(95)<1500"],
  checks: ["rate>0.99"]
};

/**
 * Flujo mixto representativo de usuario en Reserva360:
 * 1. Consulta catálogo de habitaciones (GET /api/inventory/rooms)
 * 2. Consulta puntual de disponibilidad (GET /api/inventory/rooms/:id/availability)
 * 3. Consulta listado de reservas (GET /api/bookings/bookings)
 * 4. Solicitud de reserva (POST /api/bookings/bookings)
 */
export function executeUserFlow() {
  const targetRoom = ROOM_IDS[Math.floor(Math.random() * ROOM_IDS.length)];

  group("01_Consultas_GET", () => {
    const roomsRes = http.get(`${BASE_URL}/api/inventory/rooms`, {
      tags: { type: "read", endpoint: "get_rooms", service: "inventory" }
    });
    readReqDuration.add(roomsRes.timings.duration);

    check(roomsRes, {
      "GET /rooms responde 200": r => r.status === 200,
      "GET /rooms devuelve arreglo data": r => {
        try {
          const body = r.json();
          return Array.isArray(body.data) && body.data.length >= 3;
        } catch (_e) {
          return false;
        }
      }
    });

    const availabilityRes = http.get(
      `${BASE_URL}/api/inventory/rooms/${targetRoom}/availability`,
      {
        tags: { type: "read", endpoint: "get_availability", service: "inventory" }
      }
    );
    readReqDuration.add(availabilityRes.timings.duration);

    check(availabilityRes, {
      "GET /availability responde 200": r => r.status === 200,
      "GET /availability incluye roomId y booleano available": r => {
        try {
          const body = r.json();
          return body.roomId === targetRoom && typeof body.available === "boolean";
        } catch (_e) {
          return false;
        }
      }
    });

    const bookingsListRes = http.get(`${BASE_URL}/api/bookings/bookings`, {
      tags: { type: "read", endpoint: "get_bookings", service: "booking" }
    });
    readReqDuration.add(bookingsListRes.timings.duration);

    check(bookingsListRes, {
      "GET /bookings responde 200": r => r.status === 200
    });
  });

  group("02_Flujo_Reserva_POST", () => {
    const payload = JSON.stringify({
      customerName: `Usuario k6 VU${__VU}-${__ITER}`,
      roomId: targetRoom,
      nights: ( __ITER % 5 ) + 1
    });

    const reserveRes = http.post(`${BASE_URL}/api/bookings/bookings`, payload, {
      headers: { "Content-Type": "application/json" },
      tags: { type: "booking", endpoint: "post_booking", service: "booking" },
      responseCallback: bookingExpectedStatuses
    });
    bookingReqDuration.add(reserveRes.timings.duration);

    if (reserveRes.status === 201) {
      bookingsConfirmed201.add(1);
    } else if (reserveRes.status === 409) {
      bookingsConflict409.add(1);
    } else {
      bookingsUnexpectedError.add(1);
    }

    check(reserveRes, {
      "POST /bookings responde 201 (confirmada) o 409 (sin disponibilidad en memoria)": r =>
        r.status === 201 || r.status === 409,
      "POST /bookings mantiene contrato JSON válido": r => {
        try {
          const body = r.json();
          if (r.status === 201) {
            return body.data && body.data.status === "CONFIRMED";
          }
          if (r.status === 409) {
            return body.error && body.error.code === "ROOM_UNAVAILABLE";
          }
          return false;
        } catch (_e) {
          return false;
        }
      }
    });
  });

  sleep(1);
}

function fmt(value, decimals = 2) {
  return typeof value === "number" && Number.isFinite(value)
    ? value.toFixed(decimals)
    : "N/A";
}

function thresholdBadge(metricObj) {
  const entries = Object.values(metricObj?.thresholds || {});
  if (entries.length === 0) return "Informativo";
  return entries.every(t => t.ok) ? "✅ PASS" : "❌ FAIL";
}

export const DEFAULT_THRESHOLD_TARGETS = {
  failedPct: "< 1.00%",
  readP95: "< 800 ms",
  bookingP95: "< 1500 ms",
  checksPct: "> 99.00%"
};

/**
 * Construye archivos de resumen (JSON + Markdown + salida estándar) sin dependencias externas de red.
 */
export function buildSummary(scenarioName, data, thresholdTargets = DEFAULT_THRESHOLD_TARGETS) {
  const m = data.metrics || {};
  const totalReqs = m.http_reqs?.values?.count ?? 0;
  const reqRate = m.http_reqs?.values?.rate ?? 0;
  const failedRate = (m.http_req_failed?.values?.rate ?? 0) * 100;
  const checksRate = (m.checks?.values?.rate ?? 0) * 100;
  const overallP90 = m.http_req_duration?.values?.["p(90)"];
  const overallP95 = m.http_req_duration?.values?.["p(95)"];
  const readMetric = m["http_req_duration{type:read}"] || m.read_req_duration;
  const bookingMetric = m["http_req_duration{type:booking}"] || m.booking_req_duration;
  const readP90 = readMetric?.values?.["p(90)"];
  const readP95 = readMetric?.values?.["p(95)"];
  const bookingP90 = bookingMetric?.values?.["p(90)"];
  const bookingP95 = bookingMetric?.values?.["p(95)"];
  const confirmed = m.bookings_confirmed_201?.values?.count ?? 0;
  const conflicts = m.bookings_conflict_409?.values?.count ?? 0;
  const unexpected = m.bookings_unexpected_error?.values?.count ?? 0;

  const markdown = [
    `### Resumen k6 – Escenario \`${scenarioName}\``,
    "",
    "| Métrica | Valor observado | Umbral referencia | Estado |",
    "| :--- | :---: | :---: | :---: |",
    `| Total \`http_reqs\` | ${totalReqs} (${fmt(reqRate)} req/s) | Informativo | Informativo |`,
    `| \`http_req_failed\` (errores técnicos) | ${fmt(failedRate)}% | \`${thresholdTargets.failedPct}\` | ${thresholdBadge(m.http_req_failed)} |`,
    `| \`http_req_duration\` global (\`p90\` / \`p95\`) | ${fmt(overallP90)} / ${fmt(overallP95)} ms | Informativo | Informativo |`,
    `| \`http_req_duration{type:read}\` (\`GET\` \`p90\` / \`p95\`) | ${fmt(readP90)} / ${fmt(readP95)} ms | \`${thresholdTargets.readP95}\` | ${thresholdBadge(readMetric)} |`,
    `| \`http_req_duration{type:booking}\` (\`POST\` \`p90\` / \`p95\`) | ${fmt(bookingP90)} / ${fmt(bookingP95)} ms | \`${thresholdTargets.bookingP95}\` | ${thresholdBadge(bookingMetric)} |`,
    `| \`checks\` exitosos | ${fmt(checksRate)}% | \`${thresholdTargets.checksPct}\` | ${thresholdBadge(m.checks)} |`,
    `| Reservas \`201 CONFIRMED\` / \`409 ROOM_UNAVAILABLE\` / Otros | ${confirmed} / ${conflicts} / ${unexpected} | Informativo | Informativo |`,
    ""
  ].join("\n");

  return {
    stdout: `\n${markdown}\n`,
    [`artifacts/k6/${scenarioName}-summary.json`]: JSON.stringify(data, null, 2),
    [`artifacts/k6/${scenarioName}-summary.md`]: markdown
  };
}
