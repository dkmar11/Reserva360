const fs = require("fs");
const path = require("path");

/**
 * Extrae todos los casos ejecutados desde el reporte JSON de Playwright,
 * publica una tabla Markdown con la columna de Tags leída directamente de { tag: [...] }
 * en $GITHUB_STEP_SUMMARY y guarda metadatos en artifacts/summaries/<slug>.json.
 */
function normalizeTags(tags = []) {
  return tags.map(t => (t.startsWith("@") ? t : `@${t}`));
}

function collectTests(suite, inheritedProject = "", acc = []) {
  const projectName = suite.project?.name || inheritedProject;

  for (const spec of suite.specs || []) {
    for (const testItem of spec.tests || []) {
      const pName = testItem.projectName || projectName || "default";
      const lastResult = testItem.results?.[testItem.results.length - 1];
      const status = lastResult?.status || testItem.status || "unknown";
      const durationMs = lastResult?.duration ?? 0;

      acc.push({
        title: spec.title,
        project: pName,
        tags: normalizeTags(spec.tags || []),
        ok: status === "passed" || testItem.status === "expected",
        status,
        durationMs
      });
    }
  }

  for (const child of suite.suites || []) {
    collectTests(child, projectName, acc);
  }

  return acc;
}

function main() {
  const label = process.argv[2] || "Suite QA";
  const slug = (process.argv[3] || "suite").replace(/[^a-zA-Z0-9_-]/g, "-");
  const filterUsed = process.argv[4] || "(todos)";

  const rootDir = path.resolve(__dirname, "..");
  const jsonReportPath = path.join(rootDir, "test-results", "results.json");
  const summariesDir = path.join(rootDir, "artifacts", "summaries");
  fs.mkdirSync(summariesDir, { recursive: true });

  let cases = [];
  if (fs.existsSync(jsonReportPath)) {
    const raw = JSON.parse(fs.readFileSync(jsonReportPath, "utf8"));
    for (const rootSuite of raw.suites || []) {
      collectTests(rootSuite, "", cases);
    }
  }

  const passed = cases.filter(c => c.ok).length;
  const failed = cases.length - passed;

  const summaryPayload = {
    label,
    slug,
    filterUsed,
    total: cases.length,
    passed,
    failed,
    cases
  };

  fs.writeFileSync(
    path.join(summariesDir, `${slug}.json`),
    JSON.stringify(summaryPayload, null, 2),
    "utf8"
  );

  const lines = [
    `### ${failed === 0 && cases.length > 0 ? "✅" : "❌"} ${label}`,
    "",
    `- **Filtro / Tags aplicados:** \`${filterUsed}\``,
    `- **Total ejecutados:** ${cases.length} | **Aprobados:** ${passed} | **Fallidos:** ${failed}`,
    ""
  ];

  if (cases.length > 0) {
    lines.push("| Estado | Proyecto | Caso de prueba | Tags | Duración |");
    lines.push("| :---: | :---: | :--- | :--- | :---: |");
    for (const item of cases) {
      const icon = item.ok ? "✅ PASS" : `❌ ${item.status.toUpperCase()}`;
      const tagsLabel = item.tags.length ? item.tags.map(t => `\`${t}\``).join(" ") : "-";
      lines.push(`| ${icon} | \`${item.project}\` | ${item.title} | ${tagsLabel} | ${item.durationMs} ms |`);
    }
    lines.push("");
  } else {
    lines.push("> ⚠️ Ningún caso coincidió con el filtro especificado.\n");
  }

  const markdown = lines.join("\n");
  console.log(`\n${markdown}`);

  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`, "utf8");
  }
}

main();
