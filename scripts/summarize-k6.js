const fs = require("fs");
const path = require("path");

/**
 * Lee artifacts/k6/<scenario>-summary.json generado por k6, construye un reporte Markdown
 * con tablas de métricas/thresholds y detalle de checks por grupo (mismo formato visual que Playwright),
 * lo publica en $GITHUB_STEP_SUMMARY y guarda metadatos en artifacts/summaries/k6-<scenario>.json.
 */
function fmt(value, decimals = 2) {
  return typeof value === "number" && Number.isFinite(value) ? value.toFixed(decimals) : "N/A";
}

function collectChecks(group, acc = []) {
  if (!group) return acc;
  const groupName = group.name || "root";

  for (const chk of group.checks || []) {
    const passes = chk.passes ?? 0;
    const fails = chk.fails ?? 0;
    const total = passes + fails;
    const rate = total > 0 ? (passes / total) * 100 : 100;
    acc.push({
      group: groupName,
      name: chk.name,
      passes,
      fails,
      rate,
      ok: fails === 0 && passes > 0
    });
  }

  for (const child of group.groups || []) {
    collectChecks(child, acc);
  }

  return acc;
}

function evaluateThresholds(metrics = {}) {
  let passed = 0;
  let failed = 0;
  for (const metric of Object.values(metrics)) {
    for (const result of Object.values(metric?.thresholds || {})) {
      if (result.ok) passed++;
      else failed++;
    }
  }
  return { passed, failed, total: passed + failed };
}

function thresholdInfo(metricObj) {
  const entries = Object.entries(metricObj?.thresholds || {});
  if (entries.length === 0) {
    return { badge: "ℹ️ INFO", target: "Informativo" };
  }
  const allOk = entries.every(([, r]) => r.ok);
  const expr = entries.map(([k]) => `\`${k}\``).join(", ");
  return {
    badge: allOk ? "✅ PASS" : "❌ FAIL",
    target: expr
  };
}

function main() {
  const scenario = (process.argv[2] || process.env.SCENARIO || "smoke").toLowerCase();
  const rootDir = path.resolve(__dirname, "..");
  const k6Dir = path.join(rootDir, "artifacts", "k6");
  const summariesDir = path.join(rootDir, "artifacts", "summaries");
  const jsonPath = path.join(k6Dir, `${scenario}-summary.json`);
  const mdPath = path.join(k6Dir, `${scenario}-summary.md`);

  fs.mkdirSync(k6Dir, { recursive: true });
  fs.mkdirSync(summariesDir, { recursive: true });

  if (!fs.existsSync(jsonPath)) {
    const fallback = [
      `### ❌ Rendimiento k6 – Escenario \`${scenario}\``,
      "",
      `> ⚠️ No se encontró el archivo de resultados \`artifacts/k6/${scenario}-summary.json\`.`,
      ""
    ].join("\n");
    console.log(`\n${fallback}`);
    if (process.env.GITHUB_STEP_SUMMARY) {
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${fallback}\n`, "utf8");
    }
    return;
  }

  const data = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
  const m = data.metrics || {};
  const durationSec = (data.state?.testRunDurationMs ?? 0) / 1000;
  const maxVus = m.vus_max?.values?.max ?? m.vus?.values?.max ?? 0;
  const iterations = m.iterations?.values?.count ?? 0;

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

  const checksList = collectChecks(data.root_group);
  const checksPassedCount = checksList.filter(c => c.ok).length;
  const checksFailedCount = checksList.length - checksPassedCount;
  const thresholds = evaluateThresholds(m);
  const overallOk = thresholds.failed === 0 && checksFailedCount === 0;

  const failedTh = thresholdInfo(m.http_req_failed);
  const readTh = thresholdInfo(readMetric);
  const bookingTh = thresholdInfo(bookingMetric);
  const checksTh = thresholdInfo(m.checks);

  const lines = [
    `### ${overallOk ? "✅" : "❌"} Rendimiento k6 – Escenario \`${scenario}\``,
    "",
    `- **Escenario:** \`${scenario}\` | **VUs máx:** ${maxVus} | **Duración:** ${fmt(durationSec)} s | **Iteraciones:** ${iterations}`,
    `- **Thresholds:** ${thresholds.passed}/${thresholds.total} aprobados | **Checks distintos:** ${checksPassedCount}/${checksList.length} aprobados | **Fallidos:** ${checksFailedCount}`,
    "",
    "| Estado | Métrica | Valor observado | Umbral referencia |",
    "| :---: | :--- | :---: | :---: |",
    `| ℹ️ INFO | Total \`http_reqs\` | ${totalReqs} (${fmt(reqRate)} req/s) | Informativo |`,
    `| ${failedTh.badge} | \`http_req_failed\` (errores técnicos) | ${fmt(failedRate)}% | ${failedTh.target} |`,
    `| ℹ️ INFO | \`http_req_duration\` global (\`p90\` / \`p95\`) | ${fmt(overallP90)} / ${fmt(overallP95)} ms | Informativo |`,
    `| ${readTh.badge} | \`http_req_duration{type:read}\` (\`GET\` \`p90\` / \`p95\`) | ${fmt(readP90)} / ${fmt(readP95)} ms | ${readTh.target} |`,
    `| ${bookingTh.badge} | \`http_req_duration{type:booking}\` (\`POST\` \`p90\` / \`p95\`) | ${fmt(bookingP90)} / ${fmt(bookingP95)} ms | ${bookingTh.target} |`,
    `| ${checksTh.badge} | \`checks\` globales | ${fmt(checksRate)}% | ${checksTh.target} |`,
    `| ℹ️ INFO | Reservas \`201 CONFIRMED\` / \`409 ROOM_UNAVAILABLE\` / Otros | ${confirmed} / ${conflicts} / ${unexpected} | Informativo |`,
    ""
  ];

  if (checksList.length > 0) {
    lines.push("| Estado | Grupo | Check ejecutado | Aprobados | Fallidos | Tasa |");
    lines.push("| :---: | :---: | :--- | :---: | :---: | :---: |");
    for (const chk of checksList) {
      lines.push(
        `| ${chk.ok ? "✅ PASS" : "❌ FAIL"} | \`${chk.group}\` | ${chk.name} | ${chk.passes} | ${chk.fails} | ${fmt(chk.rate)}% |`
      );
    }
    lines.push("");
  }

  const markdown = lines.join("\n");
  fs.writeFileSync(mdPath, markdown, "utf8");

  const metaPayload = {
    slug: `k6-${scenario}`,
    kind: "k6",
    scenario,
    total: checksList.length,
    passed: checksPassedCount,
    failed: checksFailedCount,
    thresholdsPassed: thresholds.passed,
    thresholdsFailed: thresholds.failed,
    filterUsed: `k6 | scenario=${scenario}`
  };
  fs.writeFileSync(
    path.join(summariesDir, `k6-${scenario}.json`),
    JSON.stringify(metaPayload, null, 2),
    "utf8"
  );

  console.log(`\n${markdown}`);

  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`, "utf8");
  }
}

main();
