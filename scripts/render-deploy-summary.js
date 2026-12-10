const fs = require("fs");
const path = require("path");

/**
 * Consolida los resúmenes generados por cada workflow reutilizable (Integración, Contratos, UI y k6)
 * y publica una tabla ejecutiva + detalle por servicio en $GITHUB_STEP_SUMMARY.
 */
function findFilesRecursive(dir, predicate, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findFilesRecursive(fullPath, predicate, results);
    } else if (predicate(fullPath)) {
      results.push(fullPath);
    }
  }
  return results;
}

function main() {
  const summariesRoot = process.argv[2] || path.resolve(__dirname, "..", "collected-artifacts");
  const scopeReason = process.env.SCOPE_REASON || "Ejecución de pipeline CI/CD";
  const k6Scenario = process.env.K6_SCENARIO || "none";
  const gateResults = {
    inventory: process.env.RESULT_INVENTORY || "skipped",
    booking: process.env.RESULT_BOOKING || "skipped",
    contracts: process.env.RESULT_CONTRACTS || "skipped",
    gatewayUi: process.env.RESULT_GATEWAY_UI || "skipped",
    performance: process.env.RESULT_PERFORMANCE || "skipped"
  };

  const summaryFiles = findFilesRecursive(
    summariesRoot,
    p => p.endsWith(".json") && !p.endsWith("-summary.json")
  );
  const k6MarkdownFiles = findFilesRecursive(summariesRoot, p => p.endsWith("-summary.md"));

  const allMetaJson = summaryFiles
    .map(file => {
      try {
        return JSON.parse(fs.readFileSync(file, "utf8"));
      } catch (_e) {
        return null;
      }
    })
    .filter(Boolean);

  const serviceSummaries = allMetaJson.filter(
    parsed => typeof parsed.slug === "string" && Array.isArray(parsed.cases)
  );
  const k6Meta = allMetaJson.find(parsed => parsed.kind === "k6") || null;

  const ranFunctionalJobs = [
    gateResults.inventory,
    gateResults.booking,
    gateResults.contracts,
    gateResults.gatewayUi
  ].some(res => res !== "skipped");
  const totalCasesExecuted = serviceSummaries.reduce((acc, s) => acc + (s.total || 0), 0);
  const zeroFunctionalCasesExecuted = ranFunctionalJobs && totalCasesExecuted === 0;

  const blockingFailure =
    Object.values(gateResults).some(res => res === "failure" || res === "cancelled") ||
    zeroFunctionalCasesExecuted;

  const lines = [
    `## ${blockingFailure ? "🚫 Quality Gates BLOQUEADOS" : "✅ Quality Gates APROBADOS"} – Reserva360 Deploy Pipeline`,
    "",
    `- **Estrategia de selección:** ${scopeReason}`,
    `- **Performance k6 bajo demanda:** \`${k6Scenario}\``,
    "",
    "### Estado por Servicio y Nivel",
    "",
    "| Servicio / Nivel | Estado del Job | Casos Ejecutados | Aprobados | Fallidos | Filtro / Tags |",
    "| :--- | :---: | :---: | :---: | :---: | :--- |"
  ];

  const statusBadge = st => {
    if (st === "success") return "✅ PASS";
    if (st === "skipped") return "⏭️ SKIPPED";
    return `❌ ${st.toUpperCase()}`;
  };

  const findBySlug = slug => serviceSummaries.find(s => s.slug === slug);
  const rows = [
    ["Integración / API – Inventory", gateResults.inventory, findBySlug("inventory-integration")],
    ["Integración / API – Booking", gateResults.booking, findBySlug("booking-integration")],
    ["Contratos Pact (Booking <-> Inventory)", gateResults.contracts, findBySlug("contracts")],
    ["UI E2E – Frontend & Gateway", gateResults.gatewayUi, findBySlug("gateway-ui")]
  ];

  for (const [name, jobStatus, meta] of rows) {
    lines.push(
      `| ${name} | ${statusBadge(jobStatus)} | ${meta ? meta.total : "-"} | ${meta ? meta.passed : "-"} | ${meta ? meta.failed : "-"} | \`${meta ? meta.filterUsed : "N/A"}\` |`
    );
  }

  lines.push(
    `| Rendimiento k6 (\`${k6Scenario}\`) | ${statusBadge(gateResults.performance)} | ${k6Meta ? k6Meta.total : "-"} | ${k6Meta ? k6Meta.passed : "-"} | ${k6Meta ? k6Meta.failed : "-"} | \`${k6Scenario === "none" ? "Opcional (no solicitado)" : k6Scenario}\` |`
  );
  lines.push("");

  if (serviceSummaries.length > 0) {
    lines.push("### Detalle de casos ejecutados");
    lines.push("");
    for (const summary of serviceSummaries) {
      lines.push(`#### ${summary.label} (\`${summary.filterUsed}\`)`);
      lines.push("");
      if (summary.cases && summary.cases.length > 0) {
        for (const c of summary.cases) {
          const tagsText = c.tags && c.tags.length ? ` — ${c.tags.map(t => `\`${t}\``).join(" ")}` : "";
          lines.push(`- ${c.ok ? "✅" : "❌"} **[${c.project}]** ${c.title}${tagsText} _(${c.durationMs} ms)_`);
        }
      } else {
        lines.push("- _(Sin casos coincidentes)_");
      }
      lines.push("");
    }
  }

  for (const k6Md of k6MarkdownFiles) {
    lines.push(fs.readFileSync(k6Md, "utf8"));
    lines.push("");
  }

  if (zeroFunctionalCasesExecuted) {
    lines.push(
      "> ❌ **Quality Gate fallido:** se ejecutaron jobs funcionales pero el total consolidado de casos ejecutados fue `0` (revisa el filtro `--grep`)."
    );
    lines.push("");
  }

  const finalReport = lines.join("\n");
  console.log(finalReport);

  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${finalReport}\n`, "utf8");
  }

  if (blockingFailure) {
    console.error("Quality Gate fallido: se bloquea la etapa de despliegue.");
    process.exit(1);
  }
}

main();
