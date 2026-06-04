const state = { cases: [], errors: [] };

const $ = (selector) => document.querySelector(selector);
const sections = ["#review", "#filters", "#dashboard", "#agents", "#cases", "#missed", "#trends", "#export"].map($);
const filterIds = ["startDate", "endDate", "agentFilter", "caseFilter", "minScore", "maxScore", "missedOnly", "perfectOnly"];

function pct(value) {
  const number = Number(value);
  return Number.isFinite(number) ? `${number.toFixed(2)}%` : "";
}

function fmt(value, digits = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(digits) : "";
}

function avg(values) {
  const clean = values.map(Number).filter(Number.isFinite);
  return clean.length ? clean.reduce((sum, value) => sum + value, 0) / clean.length : 0;
}

function showSections() {
  sections.forEach((section) => section.classList.remove("hidden"));
}

function htmlEscape(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
}

function csvEscape(value) {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function downloadCsv(fileName, rows) {
  const blob = new Blob([rows.map((row) => row.map(csvEscape).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function getFilters() {
  const filters = {};
  for (const id of filterIds) {
    const el = $(`#${id}`);
    filters[id] = el.type === "checkbox" ? el.checked : el.value.trim();
  }
  return filters;
}

function filteredCases() {
  const filters = getFilters();
  return state.cases.filter((item) => {
    const score = Number(item.qcPercentage);
    const itemDate = item.evaluationDate ? new Date(`${item.evaluationDate}T00:00:00`) : null;
    if (filters.startDate && itemDate && itemDate < new Date(`${filters.startDate}T00:00:00`)) return false;
    if (filters.endDate && itemDate && itemDate > new Date(`${filters.endDate}T00:00:00`)) return false;
    if (filters.agentFilter && item.agentName !== filters.agentFilter) return false;
    if (filters.caseFilter && !String(item.caseNumber || "").toLowerCase().includes(filters.caseFilter.toLowerCase())) return false;
    if (filters.minScore && score < Number(filters.minScore)) return false;
    if (filters.maxScore && score > Number(filters.maxScore)) return false;
    if (filters.missedOnly && Number(item.missedItemCount) <= 0) return false;
    if (filters.perfectOnly && score < 99.995) return false;
    return true;
  });
}

function missedItemsFor(cases) {
  return cases.flatMap((item) => item.missedItems || []);
}

function buildAgentSummaries(cases) {
  const agents = new Map();
  for (const item of cases) {
    const name = item.agentName || "Unknown";
    if (!agents.has(name)) {
      agents.set(name, {
        agentName: name,
        reviewedCaseCount: 0,
        scores: [],
        perfectCaseCount: 0,
        casesWithMissedItems: 0,
        totalMissedItems: 0,
        caseNumbers: [],
        missedItems: [],
      });
    }
    const agent = agents.get(name);
    agent.reviewedCaseCount += 1;
    agent.scores.push(Number(item.qcPercentage || 0));
    agent.perfectCaseCount += Number(item.qcPercentage) >= 99.995 ? 1 : 0;
    agent.casesWithMissedItems += Number(item.missedItemCount) > 0 ? 1 : 0;
    agent.totalMissedItems += Number(item.missedItemCount || 0);
    agent.caseNumbers.push(item.caseNumber);
    agent.missedItems.push(...(item.missedItems || []));
  }
  return [...agents.values()]
    .map((agent) => ({
      ...agent,
      averageQualityScore: avg(agent.scores),
      missedItemRate: agent.reviewedCaseCount ? agent.totalMissedItems / agent.reviewedCaseCount : 0,
    }))
    .sort((a, b) => b.averageQualityScore - a.averageQualityScore || a.agentName.localeCompare(b.agentName));
}

function categoryCounts(missedItems) {
  const counts = new Map();
  for (const item of missedItems) {
    const key = item.category || "Uncategorized";
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

function updateAgentFilter() {
  const current = $("#agentFilter").value;
  const agents = [...new Set(state.cases.map((item) => item.agentName).filter(Boolean))].sort();
  $("#agentFilter").innerHTML = `<option value="">All agents</option>${agents.map((agent) => `<option>${htmlEscape(agent)}</option>`).join("")}`;
  $("#agentFilter").value = agents.includes(current) ? current : "";
}

function renderReview() {
  $("#reviewRows").innerHTML = state.cases
    .map(
      (item, index) => `
      <tr>
        <td>${htmlEscape(item.fileName)}</td>
        <td><input data-edit="${index}:caseNumber" value="${htmlEscape(item.caseNumber)}" /></td>
        <td><input data-edit="${index}:agentName" value="${htmlEscape(item.agentName)}" /></td>
        <td><input type="date" data-edit="${index}:evaluationDate" value="${htmlEscape(item.evaluationDate)}" /></td>
        <td class="${Number(item.qcPercentage) >= 99.995 ? "score-good" : "score-bad"}">${pct(item.qcPercentage)}</td>
        <td>${item.missedItemCount}</td>
      </tr>`
    )
    .join("");
}

function renderKpis(cases, agents, missedItems) {
  const mostReviewed = [...agents].sort((a, b) => b.reviewedCaseCount - a.reviewedCaseCount)[0];
  const mostMissed = [...agents].sort((a, b) => b.totalMissedItems - a.totalMissedItems)[0];
  const topCategory = categoryCounts(missedItems)[0];
  const cards = [
    ["Team Internal Quality", pct(avg(cases.map((item) => item.qcPercentage)))],
    ["Uploaded QC Files", state.cases.length],
    ["QC-Reviewed Cases", cases.length],
    ["Total Missed Items", missedItems.length],
    ["Agents Reviewed", agents.length],
    ["Most Reviewed", mostReviewed ? `${mostReviewed.agentName} (${mostReviewed.reviewedCaseCount})` : ""],
    ["Most Missed Items", mostMissed ? `${mostMissed.agentName} (${mostMissed.totalMissedItems})` : ""],
    ["Top Missed Category", topCategory ? `${topCategory.label} (${topCategory.value})` : "None"],
  ];
  $("#kpis").innerHTML = cards.map(([label, value]) => `<div class="kpi"><span>${htmlEscape(label)}</span><strong>${htmlEscape(value)}</strong></div>`).join("");
}

function barChart(rows, { max = 0, percent = false, color = "#2563eb" } = {}) {
  if (!rows.length) return `<div class="empty">No data available.</div>`;
  const width = 660;
  const rowHeight = 34;
  const height = Math.max(132, rows.length * rowHeight + 36);
  const labelWidth = 190;
  const top = Math.max(max, ...rows.map((row) => row.value), 1);
  return `
    <svg viewBox="0 0 ${width} ${height}" role="img">
      ${rows
        .map((row, index) => {
          const y = 24 + index * rowHeight;
          const barWidth = ((width - labelWidth - 82) * row.value) / top;
          return `
            <text x="0" y="${y + 15}" font-size="12" fill="#334155">${htmlEscape(row.label).slice(0, 27)}</text>
            <rect x="${labelWidth}" y="${y}" width="${barWidth}" height="20" rx="3" fill="${color}"></rect>
            <text x="${labelWidth + barWidth + 8}" y="${y + 15}" font-size="12" fill="#172033">${percent ? pct(row.value) : fmt(row.value)}</text>`;
        })
        .join("")}
    </svg>`;
}

function donutChart(rows) {
  if (!rows.length) return `<div class="empty">No missed items found.</div>`;
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  let offset = 25;
  const colors = ["#0f766e", "#2563eb", "#b45309", "#7c3aed", "#b91c1c", "#475569"];
  const slices = rows
    .slice(0, 6)
    .map((row, index) => {
      const length = (row.value / total) * 100;
      const svg = `<circle cx="86" cy="86" r="48" fill="transparent" stroke="${colors[index]}" stroke-width="24" stroke-dasharray="${length} ${100 - length}" stroke-dashoffset="${offset}" />`;
      offset -= length;
      return svg;
    })
    .join("");
  const legend = rows
    .slice(0, 6)
    .map((row, index) => `<rect x="170" y="${36 + index * 24}" width="12" height="12" fill="${colors[index]}"></rect><text x="190" y="${47 + index * 24}" font-size="12">${htmlEscape(row.label).slice(0, 34)} (${row.value})</text>`)
    .join("");
  return `<svg viewBox="0 0 540 180"><g transform="rotate(-90 86 86)">${slices}</g><text x="86" y="91" text-anchor="middle" font-size="18" font-weight="700">${total}</text>${legend}</svg>`;
}

function lineChart(cases) {
  const dated = cases
    .filter((item) => item.evaluationDate && Number.isFinite(Number(item.qcPercentage)))
    .sort((a, b) => a.evaluationDate.localeCompare(b.evaluationDate));
  if (!dated.length) return `<div class="empty">No dated cases available for trend.</div>`;
  const groups = new Map();
  for (const item of dated) {
    if (!groups.has(item.evaluationDate)) groups.set(item.evaluationDate, []);
    groups.get(item.evaluationDate).push(Number(item.qcPercentage));
  }
  const rows = [...groups.entries()].map(([label, values]) => ({ label, value: avg(values) }));
  const width = 720;
  const height = 250;
  const pad = 38;
  const min = Math.min(90, ...rows.map((row) => row.value));
  const max = 100;
  const x = (index) => pad + (index * (width - pad * 2)) / Math.max(rows.length - 1, 1);
  const y = (value) => height - pad - ((value - min) * (height - pad * 2)) / Math.max(max - min, 1);
  return `
    <svg viewBox="0 0 ${width} ${height}">
      <line x1="${pad}" y1="${height - pad}" x2="${width - pad}" y2="${height - pad}" stroke="#cbd5e1" />
      <line x1="${pad}" y1="${pad}" x2="${pad}" y2="${height - pad}" stroke="#cbd5e1" />
      <polyline points="${rows.map((row, index) => `${x(index)},${y(row.value)}`).join(" ")}" fill="none" stroke="#0f766e" stroke-width="3" />
      ${rows
        .map((row, index) => `<circle cx="${x(index)}" cy="${y(row.value)}" r="4" fill="#0f766e"></circle><text x="${x(index)}" y="${height - 10}" text-anchor="middle" font-size="10" fill="#475569">${htmlEscape(row.label.slice(5))}</text>`)
        .join("")}
      <text x="${pad}" y="20" font-size="11" fill="#475569">${pct(max)}</text>
      <text x="${pad}" y="${height - pad - 6}" font-size="11" fill="#475569">${pct(min)}</text>
    </svg>`;
}

function renderTable(selector, headers, rows) {
  $(selector).innerHTML = `
    <thead><tr>${headers.map((header) => `<th>${htmlEscape(header)}</th>`).join("")}</tr></thead>
    <tbody>${
      rows.length
        ? rows.map((row) => `<tr>${row.map((cell) => `<td>${htmlEscape(cell)}</td>`).join("")}</tr>`).join("")
        : `<tr><td colspan="${headers.length}" class="empty">No data available.</td></tr>`
    }</tbody>`;
}

function renderAll() {
  showSections();
  updateAgentFilter();
  renderReview();
  const cases = filteredCases();
  const agents = buildAgentSummaries(cases);
  const missedItems = missedItemsFor(cases);

  renderKpis(cases, agents, missedItems);
  $("#qualityChart").innerHTML = barChart(agents.map((item) => ({ label: item.agentName, value: item.averageQualityScore })), { max: 100, percent: true, color: "#0f766e" });
  $("#missedChart").innerHTML = barChart(agents.map((item) => ({ label: item.agentName, value: item.totalMissedItems })), { color: "#b45309" });
  $("#categoryChart").innerHTML = donutChart(categoryCounts(missedItems));
  $("#trendChart").innerHTML = lineChart(cases);

  renderTable("#agentTable", ["Rank", "Agent", "Reviewed Cases", "Average IQ", "Perfect Cases", "Cases With Misses", "Missed Items", "Missed Item Rate", "Cases"], agents.map((item, index) => [index + 1, item.agentName, item.reviewedCaseCount, pct(item.averageQualityScore), item.perfectCaseCount, item.casesWithMissedItems, item.totalMissedItems, fmt(item.missedItemRate, 2), item.caseNumbers.join(", ")]));
  renderTable("#caseTable", ["Case", "Agent", "Date", "QC %", "Points Earned", "Points Possible", "Missed", "File"], cases.map((item) => [item.caseNumber, item.agentName, item.evaluationDate, pct(item.qcPercentage), fmt(item.totalPointsEarned, 2), fmt(item.totalPointsPossible, 2), item.missedItemCount, item.fileName]));
  renderTable("#missedTable", ["Case", "Agent", "Date", "Category", "Criterion", "Score", "Possible", "Deduction", "Notes"], missedItems.map((item) => [item.caseNumber, item.agentName, item.evaluationDate, item.category, item.criterion, item.score, item.pointsPossible, item.deduction, item.notes]));
}

async function uploadFiles(files) {
  const xlsxFiles = [...files].filter((file) => file.name.toLowerCase().endsWith(".xlsx"));
  if (!xlsxFiles.length) {
    $("#status").textContent = "Choose one or more .xlsx files.";
    return;
  }

  $("#status").textContent = `Processing ${xlsxFiles.length} file(s)...`;
  for (const file of xlsxFiles) {
    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) },
        body: await file.arrayBuffer(),
      });
      const payload = await response.json();
      if (!response.ok || !payload.ok) throw new Error(payload.error || "File could not be read.");
      state.cases.push(payload.result);
    } catch (error) {
      state.errors.push({ fileName: file.name, error: error.message });
    }
    $("#status").textContent = `Processed ${state.cases.length + state.errors.length} of ${xlsxFiles.length} file(s).`;
  }

  const errorText = state.errors.length ? ` ${state.errors.length} file(s) failed; details are in the browser console.` : "";
  $("#status").textContent = `Loaded ${state.cases.length} case review(s).${errorText}`;
  if (state.errors.length) console.table(state.errors);
  renderAll();
}

$("#fileInput").addEventListener("change", (event) => uploadFiles(event.target.files));

document.addEventListener("input", (event) => {
  const edit = event.target.dataset.edit;
  if (edit) {
    const [indexText, field] = edit.split(":");
    const item = state.cases[Number(indexText)];
    item[field] = event.target.value;
    for (const missed of item.missedItems || []) {
      if (field === "agentName") missed.agentName = event.target.value;
      if (field === "caseNumber") missed.caseNumber = event.target.value;
      if (field === "evaluationDate") missed.evaluationDate = event.target.value;
    }
    renderAll();
    return;
  }
  if (filterIds.includes(event.target.id)) renderAll();
});

$("#resetFilters").addEventListener("click", () => {
  for (const id of filterIds) {
    const el = $(`#${id}`);
    if (el.type === "checkbox") el.checked = false;
    else el.value = "";
  }
  renderAll();
});

$("#clearBtn").addEventListener("click", () => {
  state.cases = [];
  state.errors = [];
  $("#status").textContent = "Cleared loaded data.";
  sections.forEach((section) => section.classList.add("hidden"));
});

$("#export").addEventListener("click", (event) => {
  const type = event.target.dataset.export;
  if (!type) return;
  const cases = filteredCases();
  const agents = buildAgentSummaries(cases);
  const missedItems = missedItemsFor(cases);
  if (type === "cases") {
    downloadCsv("raw-extracted-qc-cases.csv", [
      ["id", "fileName", "caseNumber", "agentName", "evaluationDate", "totalPointsEarned", "totalPointsPossible", "qcPercentage", "missedItemCount"],
      ...cases.map((item) => [item.id, item.fileName, item.caseNumber, item.agentName, item.evaluationDate, item.totalPointsEarned, item.totalPointsPossible, item.qcPercentage, item.missedItemCount]),
    ]);
  }
  if (type === "agents") {
    downloadCsv("agent-summary.csv", [
      ["agentName", "reviewedCaseCount", "averageQualityScore", "perfectCaseCount", "casesWithMissedItems", "totalMissedItems", "missedItemRate", "caseNumbers"],
      ...agents.map((item) => [item.agentName, item.reviewedCaseCount, item.averageQualityScore, item.perfectCaseCount, item.casesWithMissedItems, item.totalMissedItems, item.missedItemRate, item.caseNumbers.join("; ")]),
    ]);
  }
  if (type === "missed") {
    downloadCsv("missed-item-details.csv", [
      ["caseNumber", "agentName", "evaluationDate", "category", "criterion", "score", "pointsPossible", "deduction", "notes"],
      ...missedItems.map((item) => [item.caseNumber, item.agentName, item.evaluationDate, item.category, item.criterion, item.score, item.pointsPossible, item.deduction, item.notes]),
    ]);
  }
});
