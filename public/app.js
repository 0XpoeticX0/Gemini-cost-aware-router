const routerContent = document.getElementById("router-content");
const historyContent = document.getElementById("history-content");

const HISTORY_KEY = "gemini-router-history";
const MAX_HISTORY = 100;

const samplePrompts = [
  {
    name: "Python syntax",
    prompt: "How do I reverse a string in Python? Give a short code example."
  },
  {
    name: "Code explanation",
    prompt: "Explain how Python decorators work with a simple example."
  },
  {
    name: "SQL optimization",
    prompt: "Analyze this SQL query and suggest improvements for performance on a large database."
  },
  {
    name: "System architecture",
    prompt: "Design a distributed system for processing millions of concurrent transactions. Discuss consistency, fault tolerance, partitioning, and scalability trade-offs."
  }
];

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function renderMarkdown(markdown) {
  const codeBlocks = [];

  const protectedText = String(markdown ?? "").replace(
    /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g,
    (_, language, code) => {
      const index = codeBlocks.length;

      codeBlocks.push(
        `<pre class="code-block"><code>${escapeHTML(code.trimEnd())}</code></pre>`
      );

      return `@@CODE_BLOCK_${index}@@`;
    }
  );

  let html = escapeHTML(protectedText)
    .replace(/^### (.*)$/gm, "<h3>$1</h3>")
    .replace(/^## (.*)$/gm, "<h2>$1</h2>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\n/g, "<br>");

  html = html.replace(
    /@@CODE_BLOCK_(\d+)@@/g,
    (_, index) => codeBlocks[Number(index)] ?? ""
  );

  return html;
}

function getHistory() {
  try {
    const history = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(history) ? history : [];
  } catch {
    return [];
  }
}

function saveHistory(item) {
  const history = getHistory();
  history.unshift(item);
  localStorage.setItem(
    HISTORY_KEY,
    JSON.stringify(history.slice(0, MAX_HISTORY))
  );
}

function formatPercent(value) {
  return `${(value * 100).toFixed(2)}%`;
}

function renderRouter() {
  routerContent.innerHTML = `
    <div class="panel">
      <h2>Test your prompt</h2>
      <p class="muted">
        Gemini Decision 2 evaluates your prompt and selects the
        appropriate generation model.
      </p>

      <h3 style="font-size:13px;margin-top:24px">Sample prompts</h3>
      <div class="sample-prompts" id="sample-prompts">
        ${samplePrompts.map((sample, index) => `
          <button class="sample-prompt" type="button"
            data-sample="${index}">
            ${escapeHTML(sample.name)}
          </button>
        `).join("")}
      </div>

      <form id="router-form">
        <div style="margin-top:22px">
          <label for="prompt-input">Your prompt</label>
          <textarea id="prompt-input" maxlength="12000"
            required placeholder="Enter your prompt here..."></textarea>
          <p class="muted" id="character-count"
            style="font-size:11px;text-align:right">0 / 12000</p>
        </div>

        <div style="margin-top:22px">
          <div style="display:flex;justify-content:space-between;gap:12px">
            <label for="threshold">Fast-tier confidence threshold</label>
            <strong id="threshold-value">70%</strong>
          </div>

          <input id="threshold" type="range"
            min="0" max="100" step="5" value="70">

          <p class="muted" style="font-size:12px">
            A higher threshold makes reasoning-tier escalation more likely.
          </p>
        </div>

        <button class="button-primary" type="submit"
          id="send-button" style="margin-top:18px">
          Analyze & Generate
        </button>

        <p id="request-status" class="muted"
          role="status" aria-live="polite"></p>
      </form>
    </div>

    <div class="panel" id="analysis-panel">
      <h2>Routing analysis</h2>
      <p class="muted">Actual probabilities from Gemini Decisions API.</p>

      <div class="grid-2">
        <div class="metric">
          <div class="metric-label">Fast-tier probability</div>
          <div class="metric-value" id="fast-value">--</div>
          <div class="probability-track">
            <div class="probability-fill" id="fast-bar"></div>
          </div>
        </div>

        <div class="metric">
          <div class="metric-label">Reasoning probability</div>
          <div class="metric-value" id="reasoning-value">--</div>
          <div class="probability-track">
            <div class="probability-fill" id="reasoning-bar"></div>
          </div>
        </div>
      </div>

      <div class="grid-2" style="margin-top:16px">
        <div class="metric">
          <div class="metric-label">Selected model</div>
          <div class="metric-value" id="selected-model"
            style="font-size:15px">Not evaluated</div>
        </div>
        <div class="metric">
          <div class="metric-label">Total latency</div>
          <div class="metric-value" id="total-latency"
            style="font-size:20px">--</div>
        </div>
      </div>

      <p id="routing-explanation" class="muted"
        style="margin-top:16px"></p>
    </div>

    <div class="panel">
      <h2>Performance metrics</h2>

      <div class="grid-2">
        <div class="metric">
          <div class="metric-label">Decision latency</div>
          <div class="metric-value" id="decision-latency">--</div>
        </div>
        <div class="metric">
          <div class="metric-label">Generation latency</div>
          <div class="metric-value" id="generation-latency">--</div>
        </div>
        <div class="metric">
          <div class="metric-label">Input tokens</div>
          <div class="metric-value" id="input-tokens">--</div>
        </div>
        <div class="metric">
          <div class="metric-label">Output tokens</div>
          <div class="metric-value" id="output-tokens">--</div>
        </div>
      </div>
    </div>

    <div class="panel">
      <h2>Model response</h2>
      <div class="result muted" id="model-response">
        Submit a prompt to see the actual Gemini response.
      </div>
    </div>
  `;

  document.querySelectorAll("[data-sample]").forEach(button => {
    button.addEventListener("click", () => {
      const sample = samplePrompts[Number(button.dataset.sample)];
      document.getElementById("prompt-input").value = sample.prompt;
      updateCharacterCount();
    });
  });

  const slider = document.getElementById("threshold");

  slider.addEventListener("input", () => {
    document.getElementById("threshold-value").textContent =
      `${slider.value}%`;
  });

  document.getElementById("prompt-input").addEventListener(
    "input",
    updateCharacterCount
  );

  document.getElementById("router-form").addEventListener(
    "submit",
    handleSubmit
  );
}

function updateCharacterCount() {
  const input = document.getElementById("prompt-input");
  document.getElementById("character-count").textContent =
    `${input.value.length} / 12000`;
}

function setMetric(id, value) {
  document.getElementById(id).textContent =
    value === null || value === undefined ? "N/A" : String(value);
}

function displayResult(data) {
  setMetric("fast-value", formatPercent(data.probabilities.fast));
  setMetric("reasoning-value", formatPercent(data.probabilities.reasoning));

  document.getElementById("fast-bar").style.width =
    `${data.probabilities.fast * 100}%`;

  document.getElementById("reasoning-bar").style.width =
    `${data.probabilities.reasoning * 100}%`;

  setMetric("selected-model", data.selectedModel);
  setMetric("total-latency", `${data.latency.totalMs} ms`);
  setMetric("decision-latency", `${data.latency.decisionMs} ms`);
  setMetric("generation-latency", `${data.latency.generationMs} ms`);
  setMetric("input-tokens", data.tokens.input);
  setMetric("output-tokens", data.tokens.output);

  document.getElementById("routing-explanation").textContent =
    data.routingExplanation;

  const response = document.getElementById("model-response");
  response.innerHTML = renderMarkdown(data.response);
  response.classList.remove("muted");
}

async function handleSubmit(event) {
  event.preventDefault();

  const prompt = document.getElementById("prompt-input").value.trim();
  const threshold =
    Number(document.getElementById("threshold").value) / 100;

  const button = document.getElementById("send-button");
  const status = document.getElementById("request-status");

  if (!prompt) {
    status.textContent = "Please enter a prompt.";
    return;
  }

  button.disabled = true;
  button.textContent = "Analyzing and generating...";
  status.textContent =
    "Gemini Decision 2 is evaluating your prompt. Please wait...";

  try {
    const apiResponse = await fetch("/api/route", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        prompt,
        threshold
      })
    });

    const data = await apiResponse.json();

    if (!apiResponse.ok || !data.success) {
      throw new Error(data.error || "Gemini request failed.");
    }

    displayResult(data);

    saveHistory({
      prompt,

      decisionModel: data.decisionModel,
      decisionTokens: data.decisionTokens ?? {
        input: null,
        output: 0,
        total: null
      },

      selectedTier: data.selectedTier,
      selectedModel: data.selectedModel,

      probabilities: data.probabilities,
      threshold: data.threshold,

      latency: data.latency.totalMs,
      latencyBreakdown: data.latency,

      tokens: data.tokens,

      estimatedActualCost: 0,
      timestamp: data.timestamp
    });

    status.textContent =
      `Successfully routed to ${data.selectedModel}.`;

    renderHistory();

  } catch (error) {
    status.textContent =
      error instanceof Error ? error.message : "An unexpected error occurred.";

    console.error("Router request failed:", error);

  } finally {
    button.disabled = false;
    button.textContent = "Analyze & Generate";
  }
}

const MODELS = {
  decision: "gemini-decision-2",
  fast: "gemini-3.5-flash-lite",
  reasoning: "gemini-3.8-flash"
};

const PRICING_PER_MILLION_USD = {
  [MODELS.decision]: { input: 0.10, output: 0 },
  [MODELS.fast]: { input: 0.30, output: 2.50 },
  [MODELS.reasoning]: {
    standard2026: { input: 0.75, output: 3.75 },
    from2027: { input: 1.50, output: 7.50 }
  }
};

const QUOTA_SNAPSHOT = [
  {
    model: "Gemini Decision 2",
    id: MODELS.decision,
    rpm: "200 RPM",
    tpm: "50,000 TPM",
    rpd: "10,000 RPD",
    lowQuota: false
  },
  {
    model: "Gemini 3.5 Flash-Lite",
    id: MODELS.fast,
    rpm: "15 RPM",
    tpm: "250,000 TPM",
    rpd: "500 RPD",
    lowQuota: false
  },
  {
    model: "Gemini 3.8 Flash",
    id: MODELS.reasoning,
    rpm: "5 RPM",
    tpm: "250,000 TPM",
    rpd: "20 RPD",
    lowQuota: true
  }
];

let historyFilter = "";
let historySort = "newest";

function getReasoningRate(timestamp) {
  const date = timestamp ? new Date(timestamp) : new Date();
  const cutoff = new Date("2027-01-01T00:00:00Z");
  return date >= cutoff
    ? PRICING_PER_MILLION_USD[MODELS.reasoning].from2027
    : PRICING_PER_MILLION_USD[MODELS.reasoning].standard2026;
}

function calcModelCost(inputTokens, outputTokens, rate) {
  if (typeof inputTokens !== "number" || typeof outputTokens !== "number") {
    return null;
  }
  return (inputTokens * rate.input + outputTokens * rate.output) / 1_000_000;
}

function formatUsd(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "Unavailable";
  if (value === 0) return "$0.0000";
  return `$${value.toFixed(4)}`;
}

function formatMs(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "--";
  return `${Math.round(value)} ms`;
}

function formatInt(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "--";
  return value.toLocaleString();
}

function computeItemCosts(item) {
  const genIn = item?.tokens?.input;
  const genOut = item?.tokens?.output;
  if (typeof genIn !== "number" || typeof genOut !== "number") {
    return { comparable: false, routedCost: null, baselineCost: null };
  }

  const reasoningRate = getReasoningRate(item.timestamp);
  const baselineCost = calcModelCost(genIn, genOut, reasoningRate);

  const genRate =
    item.selectedModel === MODELS.fast
      ? PRICING_PER_MILLION_USD[MODELS.fast]
      : reasoningRate;
  const genCost = calcModelCost(genIn, genOut, genRate);

  const decIn = item?.decisionTokens?.input;
  if (typeof decIn !== "number") {
    return { comparable: false, routedCost: null, baselineCost: null };
  }
  const decCost = calcModelCost(decIn, 0, PRICING_PER_MILLION_USD[MODELS.decision]);

  return {
    comparable: true,
    routedCost: genCost + decCost,
    baselineCost
  };
}

function exportHistoryCSV(history) {
  const headers = [
    "Timestamp",
    "Prompt",
    "Decision Model",
    "Selected Model",
    "Selected Tier",
    "Fast Probability",
    "Reasoning Probability",
    "Threshold",
    "Decision Latency (ms)",
    "Generation Latency (ms)",
    "Total Latency (ms)",
    "Input Tokens",
    "Output Tokens",
    "Decision Input Tokens",
    "Estimated Paid-Equivalent Cost (USD)"
  ];

  const csvEscape = val => {
    const str = String(val ?? "");
    return `"${str.replace(/"/g, '""')}"`;
  };

  const rows = history.map(item => {
    const costs = computeItemCosts(item);
    return [
      item.timestamp ?? "",
      item.prompt ?? "",
      item.decisionModel ?? MODELS.decision,
      item.selectedModel ?? "",
      item.selectedTier ?? "",
      item.probabilities?.fast ?? "",
      item.probabilities?.reasoning ?? "",
      item.threshold ?? "",
      item.latencyBreakdown?.decisionMs ?? "",
      item.latencyBreakdown?.generationMs ?? "",
      item.latency ?? "",
      item.tokens?.input ?? "",
      item.tokens?.output ?? "",
      item.decisionTokens?.input ?? "",
      costs.comparable ? costs.routedCost.toFixed(6) : "Unavailable"
    ].map(csvEscape).join(",");
  });

  const csv = [headers.map(csvEscape).join(","), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `gemini-router-history-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function renderHistory() {
  const history = getHistory();
  const total = history.length;

  const fastItems = history.filter(item => item.selectedTier === "fast");
  const reasoningItems = history.filter(item => item.selectedTier === "reasoning");
  const fastCount = fastItems.length;
  const reasoningCount = reasoningItems.length;
  const fastPct = total ? ((fastCount / total) * 100).toFixed(1) : "0.0";
  const reasoningPct = total ? ((reasoningCount / total) * 100).toFixed(1) : "0.0";

  const avg = values => {
    const valid = values.filter(v => typeof v === "number" && Number.isFinite(v));
    if (!valid.length) return null;
    return valid.reduce((a, b) => a + b, 0) / valid.length;
  };

  const sum = values => {
    const valid = values.filter(v => typeof v === "number" && Number.isFinite(v));
    if (!valid.length) return null;
    return valid.reduce((a, b) => a + b, 0);
  };

  const avgDecisionMs = avg(history.map(i => i.latencyBreakdown?.decisionMs));
  const avgGenerationMs = avg(history.map(i => i.latencyBreakdown?.generationMs));
  const avgTotalMs = avg(history.map(i => i.latency));

  const avgFastGenMs = avg(fastItems.map(i => i.latencyBreakdown?.generationMs));
  const avgReasoningGenMs = avg(reasoningItems.map(i => i.latencyBreakdown?.generationMs));

  const validLatencies = history.filter(i => typeof i.latency === "number" && Number.isFinite(i.latency));
  const slowestReq = validLatencies.length
    ? validLatencies.reduce((a, b) => (b.latency > a.latency ? b : a))
    : null;
  const fastestReq = validLatencies.length
    ? validLatencies.reduce((a, b) => (b.latency < a.latency ? b : a))
    : null;

  const totalGenIn = sum(history.map(i => i.tokens?.input));
  const totalGenOut = sum(history.map(i => i.tokens?.output));
  const totalDecIn = sum(history.map(i => i.decisionTokens?.input));

  const fastGenIn = sum(fastItems.map(i => i.tokens?.input));
  const fastGenOut = sum(fastItems.map(i => i.tokens?.output));
  const reasoningGenIn = sum(reasoningItems.map(i => i.tokens?.input));
  const reasoningGenOut = sum(reasoningItems.map(i => i.tokens?.output));

  let comparableCount = 0;
  let incompleteCount = 0;
  let totalRoutedCost = 0;
  let totalBaselineCost = 0;

  history.forEach(item => {
    const c = computeItemCosts(item);
    if (c.comparable) {
      comparableCount += 1;
      totalRoutedCost += c.routedCost;
      totalBaselineCost += c.baselineCost;
    } else {
      incompleteCount += 1;
    }
  });

  const savings = comparableCount ? totalBaselineCost - totalRoutedCost : null;
  const savingsPct =
    comparableCount && totalBaselineCost > 0
      ? (savings / totalBaselineCost) * 100
      : null;

  const maxCost = Math.max(totalBaselineCost, totalRoutedCost, 0.000001);
  const baselineBarPct = comparableCount ? (totalBaselineCost / maxCost) * 100 : 0;
  const routedBarPct = comparableCount ? (totalRoutedCost / maxCost) * 100 : 0;

  const filtered = history.filter(item => {
    if (!historyFilter) return true;
    const q = historyFilter.toLowerCase();
    return (
      String(item.prompt ?? "").toLowerCase().includes(q) ||
      String(item.selectedModel ?? "").toLowerCase().includes(q)
    );
  });

  const sorted = [...filtered].sort((a, b) => {
    if (historySort === "latency-desc") return (b.latency ?? 0) - (a.latency ?? 0);
    if (historySort === "latency-asc") return (a.latency ?? 0) - (b.latency ?? 0);
    if (historySort === "model") {
      return String(a.selectedModel ?? "").localeCompare(String(b.selectedModel ?? ""));
    }
    return new Date(b.timestamp ?? 0).getTime() - new Date(a.timestamp ?? 0).getTime();
  });

  const currentReasoningRate = getReasoningRate(new Date().toISOString());

  historyContent.innerHTML = `
    <div class="panel">
      <div class="panel-header">
        <div>
          <h2>Analytics overview</h2>
          <p class="muted">Observed metrics from locally stored routing requests.</p>
        </div>
      </div>

      <div class="grid-3">
        <div class="metric">
          <div class="metric-label">Total successful requests</div>
          <div class="metric-value">${total}</div>
        </div>
        <div class="metric">
          <div class="metric-label">Fast-tier requests</div>
          <div class="metric-value">${fastCount}</div>
          <div class="metric-sub">${fastPct}% of total</div>
        </div>
        <div class="metric">
          <div class="metric-label">Reasoning-tier requests</div>
          <div class="metric-value">${reasoningCount}</div>
          <div class="metric-sub">${reasoningPct}% of total</div>
        </div>

        <div class="metric">
          <div class="metric-label">Avg decision latency</div>
          <div class="metric-value">${formatMs(avgDecisionMs)}</div>
        </div>
        <div class="metric">
          <div class="metric-label">Avg generation latency</div>
          <div class="metric-value">${formatMs(avgGenerationMs)}</div>
        </div>
        <div class="metric">
          <div class="metric-label">Avg total latency</div>
          <div class="metric-value">${formatMs(avgTotalMs)}</div>
        </div>

        <div class="metric">
          <div class="metric-label">Total generation input tokens</div>
          <div class="metric-value">${formatInt(totalGenIn)}</div>
        </div>
        <div class="metric">
          <div class="metric-label">Total generation output tokens</div>
          <div class="metric-value">${formatInt(totalGenOut)}</div>
        </div>
        <div class="metric">
          <div class="metric-label">Total decision input tokens</div>
          <div class="metric-value">${formatInt(totalDecIn)}</div>
        </div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-header">
        <div>
          <h2>Model usage</h2>
          <p class="muted">Request distribution and token volume per Gemini model.</p>
        </div>
      </div>

      <div class="usage-row">
        <div class="usage-header">
          <strong>${MODELS.decision} <span class="badge">Decision</span></strong>
          <div class="usage-stats">
            <span>Requests: ${total} (100% of routed)</span>
            <span>Input tokens: ${formatInt(totalDecIn)}</span>
          </div>
        </div>
        <div class="probability-track">
          <div class="probability-fill" style="width:${total ? 100 : 0}%"></div>
        </div>
      </div>

      <div class="usage-row">
        <div class="usage-header">
          <strong>${MODELS.fast} <span class="badge badge-fast">Fast</span></strong>
          <div class="usage-stats">
            <span>Requests: ${fastCount} (${fastPct}%)</span>
            <span>Input: ${formatInt(fastGenIn)}</span>
            <span>Output: ${formatInt(fastGenOut)}</span>
          </div>
        </div>
        <div class="probability-track">
          <div class="probability-fill" style="width:${total ? fastPct : 0}%;background:var(--success)"></div>
        </div>
      </div>

      <div class="usage-row">
        <div class="usage-header">
          <strong>${MODELS.reasoning} <span class="badge badge-reasoning">Reasoning</span></strong>
          <div class="usage-stats">
            <span>Requests: ${reasoningCount} (${reasoningPct}%)</span>
            <span>Input: ${formatInt(reasoningGenIn)}</span>
            <span>Output: ${formatInt(reasoningGenOut)}</span>
          </div>
        </div>
        <div class="probability-track">
          <div class="probability-fill" style="width:${total ? reasoningPct : 0}%"></div>
        </div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-header">
        <div>
          <h2>Estimated Cost Comparison</h2>
          <p class="muted">Paid-equivalent estimate using observed token counts as a proxy (not actual spending).</p>
        </div>
      </div>

      <div class="grid-4">
        <div class="metric">
          <div class="metric-label">All-${MODELS.reasoning} baseline</div>
          <div class="metric-value">${comparableCount ? formatUsd(totalBaselineCost) : "Unavailable"}</div>
          <div class="metric-sub">${comparableCount} comparable request(s)</div>
        </div>
        <div class="metric">
          <div class="metric-label">Intelligent routing (incl. Decision 2)</div>
          <div class="metric-value">${comparableCount ? formatUsd(totalRoutedCost) : "Unavailable"}</div>
        </div>
        <div class="metric">
          <div class="metric-label">${savings !== null && savings < 0 ? "Additional cost" : "Estimated savings"}</div>
          <div class="metric-value" style="color:${savings !== null && savings < 0 ? "var(--danger)" : "var(--success)"}">
            ${savings !== null ? formatUsd(Math.abs(savings)) : "Unavailable"}
          </div>
          <div class="metric-sub">
            ${savingsPct !== null ? `${Math.abs(savingsPct).toFixed(1)}% ${savings < 0 ? "higher" : "lower"}` : "--"}
          </div>
        </div>
        <div class="metric">
          <div class="metric-label">Actual free-tier API spending</div>
          <div class="metric-value">$0.00</div>
          <div class="metric-sub">Eligible free-tier usage</div>
        </div>
      </div>

      ${comparableCount ? `
        <div class="cost-bar-group">
          <div class="cost-bar-row">
            <span class="muted">All-Reasoning Baseline</span>
            <div class="probability-track">
              <div class="probability-fill" style="width:${baselineBarPct.toFixed(1)}%"></div>
            </div>
            <strong>${formatUsd(totalBaselineCost)}</strong>
          </div>
          <div class="cost-bar-row">
            <span class="muted">Intelligent Routing</span>
            <div class="probability-track">
              <div class="probability-fill" style="width:${routedBarPct.toFixed(1)}%;background:var(--success)"></div>
            </div>
            <strong>${formatUsd(totalRoutedCost)}</strong>
          </div>
        </div>
      ` : ""}

      <p class="muted" style="font-size:12px;margin-top:16px">
        Estimate only: uses observed token counts as a proxy; different models may produce different output lengths.
        Rates per 1M tokens — Decision 2: $${PRICING_PER_MILLION_USD[MODELS.decision].input.toFixed(2)} in / $0 out;
        Flash-Lite: $${PRICING_PER_MILLION_USD[MODELS.fast].input.toFixed(2)} in / $${PRICING_PER_MILLION_USD[MODELS.fast].output.toFixed(2)} out;
        3.8 Flash: $${currentReasoningRate.input.toFixed(2)} in / $${currentReasoningRate.output.toFixed(2)} out.
        ${incompleteCount ? `${incompleteCount} incomplete record(s) without full token counts were excluded.` : ""}
      </p>
    </div>

    <div class="panel">
      <div class="panel-header">
        <div>
          <h2>Performance analytics</h2>
          <p class="muted">Latency breakdown across decision and generation stages.</p>
        </div>
      </div>

      <div class="grid-3">
        <div class="metric">
          <div class="metric-label">Avg ${MODELS.fast} generation</div>
          <div class="metric-value">${formatMs(avgFastGenMs)}</div>
        </div>
        <div class="metric">
          <div class="metric-label">Avg ${MODELS.reasoning} generation</div>
          <div class="metric-value">${formatMs(avgReasoningGenMs)}</div>
        </div>
        <div class="metric">
          <div class="metric-label">Fast vs Reasoning split</div>
          <div class="metric-value">${fastPct}% / ${reasoningPct}%</div>
        </div>
        <div class="metric">
          <div class="metric-label">Fastest recorded request</div>
          <div class="metric-value">${fastestReq ? formatMs(fastestReq.latency) : "--"}</div>
          <div class="metric-sub">${fastestReq ? escapeHTML(fastestReq.selectedModel) : ""}</div>
        </div>
        <div class="metric">
          <div class="metric-label">Slowest recorded request</div>
          <div class="metric-value">${slowestReq ? formatMs(slowestReq.latency) : "--"}</div>
          <div class="metric-sub">${slowestReq ? escapeHTML(slowestReq.selectedModel) : ""}</div>
        </div>
        <div class="metric">
          <div class="metric-label">Avg decision overhead</div>
          <div class="metric-value">${formatMs(avgDecisionMs)}</div>
        </div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-header">
        <div>
          <h2>Quota monitor</h2>
          <p class="muted">User-captured free-tier quota snapshot (not live API quota measurements).</p>
        </div>
      </div>

      <div style="overflow-x:auto">
        <table>
          <thead>
            <tr>
              <th>Model</th>
              <th>RPM</th>
              <th>TPM</th>
              <th>RPD</th>
            </tr>
          </thead>
          <tbody>
            ${QUOTA_SNAPSHOT.map(q => `
              <tr>
                <td><strong>${escapeHTML(q.model)}</strong> <span class="muted">(${escapeHTML(q.id)})</span></td>
                <td>${escapeHTML(q.rpm)}</td>
                <td>${escapeHTML(q.tpm)}</td>
                <td>${escapeHTML(q.rpd)}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>

      <div class="alert-warning">
        <strong>Low daily allowance notice:</strong> ${MODELS.reasoning} is limited to <strong>20 RPD</strong> on the captured free-tier snapshot. Keep the fast-tier confidence threshold balanced to avoid exhausting daily reasoning quota.
      </div>
    </div>

    <div class="panel">
      <div class="panel-header">
        <div>
          <h2>Detailed request history</h2>
          <p class="muted">Locally stored routing decisions (${sorted.length} of ${total} shown).</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="button-secondary" id="export-csv" type="button" ${total === 0 ? "disabled" : ""}>
            Export CSV
          </button>
          <button class="button-danger" id="clear-history" type="button" ${total === 0 ? "disabled" : ""}>
            Clear history
          </button>
        </div>
      </div>

      <div class="toolbar">
        <input type="search" id="history-search" placeholder="Filter by prompt or model..." value="${escapeHTML(historyFilter)}">
        <select id="history-sort">
          <option value="newest" ${historySort === "newest" ? "selected" : ""}>Sort: Newest</option>
          <option value="latency-desc" ${historySort === "latency-desc" ? "selected" : ""}>Sort: Highest latency</option>
          <option value="latency-asc" ${historySort === "latency-asc" ? "selected" : ""}>Sort: Lowest latency</option>
          <option value="model" ${historySort === "model" ? "selected" : ""}>Sort: Selected model</option>
        </select>
      </div>

      ${sorted.length === 0
        ? '<p class="muted">No matching requests found.</p>'
        : `
          <div class="history-table-wrap">
            <table class="history-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th class="history-prompt-col">Prompt</th>
                  <th>Decision model</th>
                  <th>Selected model</th>
                  <th>Fast prob</th>
                  <th>Reasoning prob</th>
                  <th>Threshold</th>
                  <th>Decision ms</th>
                  <th>Generation ms</th>
                  <th>Tokens (in/out)</th>
                  <th>Est. cost</th>
                </tr>
              </thead>
              <tbody>
                ${sorted.map(item => {
                  const costs = computeItemCosts(item);
                  const ts = item.timestamp ? new Date(item.timestamp).toLocaleString() : "--";
                  const inTok = typeof item.tokens?.input === "number" ? item.tokens.input : "--";
                  const outTok = typeof item.tokens?.output === "number" ? item.tokens.output : "--";
                  return `
                    <tr>
                      <td>${escapeHTML(ts)}</td>
                      <td class="history-prompt-cell" title="${escapeHTML(item.prompt)}">
                        ${escapeHTML(String(item.prompt ?? "").slice(0, 80))}${String(item.prompt ?? "").length > 80 ? "..." : ""}
                      </td>
                      <td>${escapeHTML(item.decisionModel ?? MODELS.decision)}</td>
                      <td>${escapeHTML(item.selectedModel ?? "--")}</td>
                      <td>${typeof item.probabilities?.fast === "number" ? formatPercent(item.probabilities.fast) : "--"}</td>
                      <td>${typeof item.probabilities?.reasoning === "number" ? formatPercent(item.probabilities.reasoning) : "--"}</td>
                      <td>${typeof item.threshold === "number" ? `${(item.threshold * 100).toFixed(0)}%` : "--"}</td>
                      <td>${formatMs(item.latencyBreakdown?.decisionMs)}</td>
                      <td>${formatMs(item.latencyBreakdown?.generationMs)}</td>
                      <td>${inTok} / ${outTok}</td>
                      <td>${costs.comparable ? formatUsd(costs.routedCost) : "Unavailable"}</td>
                    </tr>
                  `;
                }).join("")}
              </tbody>
            </table>
          </div>
        `
      }
    </div>

    <div class="panel">
      <div class="panel-header">
        <div>
          <h2>Active configuration</h2>
          <p class="muted">Current runtime routing and deployment settings.</p>
        </div>
      </div>

      <div class="grid-4">
        <div class="metric">
          <div class="metric-label">Decision model</div>
          <div class="metric-value" style="font-size:15px">${MODELS.decision}</div>
        </div>
        <div class="metric">
          <div class="metric-label">Fast model</div>
          <div class="metric-value" style="font-size:15px">${MODELS.fast}</div>
        </div>
        <div class="metric">
          <div class="metric-label">Reasoning model</div>
          <div class="metric-value" style="font-size:15px">${MODELS.reasoning}</div>
        </div>
        <div class="metric">
          <div class="metric-label">Default threshold</div>
          <div class="metric-value" style="font-size:15px">70%</div>
        </div>
        <div class="metric">
          <div class="metric-label">Routing rule</div>
          <div class="metric-value" style="font-size:14px">fastProb >= threshold</div>
        </div>
        <div class="metric">
          <div class="metric-label">API provider</div>
          <div class="metric-value" style="font-size:15px">Google Gemini API</div>
        </div>
        <div class="metric">
          <div class="metric-label">Hosting</div>
          <div class="metric-value" style="font-size:15px">Cloudflare Workers</div>
        </div>
        <div class="metric">
          <div class="metric-label">Tier</div>
          <div class="metric-value" style="font-size:15px">Free-tier</div>
        </div>
      </div>
    </div>
  `;

  document.getElementById("history-search").addEventListener("input", e => {
    historyFilter = e.target.value;
    renderHistory();
    const input = document.getElementById("history-search");
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });

  document.getElementById("history-sort").addEventListener("change", e => {
    historySort = e.target.value;
    renderHistory();
  });

  document.getElementById("export-csv").addEventListener("click", () => {
    exportHistoryCSV(sorted);
  });

  document.getElementById("clear-history").addEventListener("click", () => {
    if (confirm("Clear all locally stored request history?")) {
      localStorage.removeItem(HISTORY_KEY);
      renderHistory();
    }
  });
}

document.querySelectorAll(".tab").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach(tab => {
      tab.classList.toggle("active", tab === button);
    });

    document.querySelectorAll(".tab-content").forEach(section => {
      section.classList.toggle(
        "active",
        section.id === button.dataset.tab
      );
    });

    if (button.dataset.tab === "history") {
      renderHistory();
    }
  });
});

renderRouter();
renderHistory();
