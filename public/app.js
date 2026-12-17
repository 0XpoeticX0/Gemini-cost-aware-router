const routerContent = document.getElementById("router-content");
const historyContent = document.getElementById("history-content");

const HISTORY_KEY = "gemini-router-history";
const MODEL_STATUS_KEY = "gemini-router-model-status";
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

let lastRawResponse = "";

function formatInlineMarkdown(text) {
  return escapeHTML(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");
}

function renderMarkdown(markdown) {
  const codeBlocks = [];
  const raw = String(markdown ?? "");

  const withPlaceholders = raw.replace(
    /```([a-zA-Z0-9_+-]*)\r?\n([\s\S]*?)```/g,
    (_, language, code) => {
      const index = codeBlocks.length;
      const langLabel = language ? escapeHTML(language) : "text";
      const trimmed = code.replace(/\r?\n$/, "");
      codeBlocks.push(
        `<div class="code-block-wrap">` +
          `<div class="code-block-header">` +
            `<span class="code-lang">${langLabel}</span>` +
            `<button class="copy-code-btn" type="button" data-copy-code="${index}">Copy</button>` +
          `</div>` +
          `<pre><code>${escapeHTML(trimmed)}</code></pre>` +
        `</div>`
      );
      return `\n@@CODE_BLOCK_${index}@@\n`;
    }
  );

  const lines = withPlaceholders.split(/\r?\n/);
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    const codeMatch = trimmed.match(/^@@CODE_BLOCK_(\d+)@@$/);
    if (codeMatch) {
      out.push(codeBlocks[Number(codeMatch[1])] ?? "");
      i += 1;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      out.push("<hr>");
      i += 1;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      out.push(`<h${level}>${formatInlineMarkdown(headingMatch[2])}</h${level}>`);
      i += 1;
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      out.push(`<blockquote>${quoteLines.map(formatInlineMarkdown).join("<br>")}</blockquote>`);
      continue;
    }

    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(lines[i + 1])
    ) {
      const parseRow = row =>
        row
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map(cell => cell.trim());

      const headers = parseRow(lines[i]);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().includes("|") && !lines[i].trim().startsWith("@@CODE_BLOCK_")) {
        rows.push(parseRow(lines[i]));
        i += 1;
      }
      out.push(
        `<div class="md-table-wrap"><table>` +
          `<thead><tr>${headers.map(h => `<th>${formatInlineMarkdown(h)}</th>`).join("")}</tr></thead>` +
          `<tbody>${rows.map(r => `<tr>${headers.map((_, idx) => `<td>${formatInlineMarkdown(r[idx] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody>` +
        `</table></div>`
      );
      continue;
    }

    if (/^\s*([-*+]|\d+\.)\s+/.test(line)) {
      const listHtml = [];
      const stack = [];

      const closeToIndent = targetIndent => {
        while (stack.length && stack[stack.length - 1].indent >= targetIndent) {
          const top = stack.pop();
          listHtml.push(`</li></${top.tag}>`);
        }
      };

      while (i < lines.length) {
        const l = lines[i];
        const m = l.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
        if (!m) break;
        const indent = m[1].length;
        const tag = /^\d+\./.test(m[2]) ? "ol" : "ul";
        const content = formatInlineMarkdown(m[3]);

        if (!stack.length || indent > stack[stack.length - 1].indent) {
          stack.push({ tag, indent });
          listHtml.push(`<${tag}><li>${content}`);
        } else if (indent === stack[stack.length - 1].indent) {
          if (stack[stack.length - 1].tag !== tag) {
            const top = stack.pop();
            listHtml.push(`</li></${top.tag}><${tag}><li>${content}`);
            stack.push({ tag, indent });
          } else {
            listHtml.push(`</li><li>${content}`);
          }
        } else {
          closeToIndent(indent + 1);
          if (!stack.length || stack[stack.length - 1].tag !== tag) {
            if (stack.length) {
              const top = stack.pop();
              listHtml.push(`</li></${top.tag}>`);
            }
            stack.push({ tag, indent });
            listHtml.push(`<${tag}><li>${content}`);
          } else {
            listHtml.push(`</li><li>${content}`);
          }
        }
        i += 1;
      }
      closeToIndent(0);
      out.push(listHtml.join(""));
      continue;
    }

    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().match(/^@@CODE_BLOCK_\d+@@$/) &&
      !lines[i].trim().match(/^(#{1,4})\s+/) &&
      !lines[i].trim().startsWith(">") &&
      !lines[i].match(/^\s*([-*+]|\d+\.)\s+/) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    out.push(`<p>${paraLines.map(formatInlineMarkdown).join(" ")}</p>`);
  }

  return out.join("\n");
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

function getModelDisplayName(modelId) {
  if (modelId === MODELS.decision) return "Gemini Decision 2";
  if (modelId === MODELS.fast) return "Gemini 3.5 Flash-Lite";
  if (modelId === MODELS.reasoning) return "Gemini 3.8 Flash";
  return modelId || "Unknown model";
}

function getDefaultModelStatus() {
  return {
    [MODELS.decision]: {
      role: "Routing classifier (Decision API)",
      quota: "200 RPM / 50,000 TPM / 10,000 RPD",
      tone: "neutral",
      label: "Not used yet",
      lastError: null,
      lastSuccessAt: null,
      successCount: 0,
      failureCount: 0
    },
    [MODELS.fast]: {
      role: "Fast-tier generation",
      quota: "15 RPM / 250,000 TPM / 500 RPD",
      tone: "neutral",
      label: "Not used yet",
      lastError: null,
      lastSuccessAt: null,
      successCount: 0,
      failureCount: 0
    },
    [MODELS.reasoning]: {
      role: "Reasoning-tier generation",
      quota: "5 RPM / 250,000 TPM / 20 RPD",
      tone: "neutral",
      label: "Not used yet",
      lastError: null,
      lastSuccessAt: null,
      successCount: 0,
      failureCount: 0
    }
  };
}

function getModelStatusMap() {
  const defaults = getDefaultModelStatus();
  try {
    const saved = JSON.parse(localStorage.getItem(MODEL_STATUS_KEY) || "{}");
    if (!saved || typeof saved !== "object") return defaults;
    Object.keys(defaults).forEach(modelId => {
      if (saved[modelId] && typeof saved[modelId] === "object") {
        defaults[modelId] = { ...defaults[modelId], ...saved[modelId] };
      }
    });
    return defaults;
  } catch {
    return defaults;
  }
}

function saveModelStatusMap(map) {
  localStorage.setItem(MODEL_STATUS_KEY, JSON.stringify(map));
}

function recordModelOutcome(modelId, outcome) {
  if (!modelId) return;
  const map = getModelStatusMap();
  if (!map[modelId]) return;
  const entry = map[modelId];

  if (outcome.status === "success") {
    entry.tone = "green";
    entry.label = "Last call successful";
    entry.lastError = null;
    entry.lastSuccessAt = outcome.timestamp || new Date().toISOString();
    entry.successCount = (entry.successCount || 0) + 1;
  } else {
    if (outcome.category === "quota") {
      entry.tone = "red";
      entry.label = "Quota reached";
    } else if (outcome.category === "overload") {
      entry.tone = "red";
      entry.label = "Failed";
    } else {
      entry.tone = "red";
      entry.label = "Failed";
    }
    entry.lastError = outcome.shortStatus || "Request failed";
    entry.failureCount = (entry.failureCount || 0) + 1;
  }

  saveModelStatusMap(map);
}

function renderModelStatusMonitor() {
  const container = document.getElementById("model-status-monitor");
  if (!container) return;
  const map = getModelStatusMap();
  const order = [MODELS.decision, MODELS.fast, MODELS.reasoning];

  container.innerHTML = `
    <div class="grid-3">
      ${order.map(modelId => {
        const s = map[modelId];
        const pillClass =
          s.tone === "green"
            ? "status-pill-green"
            : s.tone === "red"
              ? "status-pill-red"
              : "status-pill-neutral";
        const lastOk = s.lastSuccessAt
          ? new Date(s.lastSuccessAt).toLocaleString()
          : "None yet";
        return `
          <div class="status-card">
            <div class="status-card-header">
              <strong>${escapeHTML(modelId)}</strong>
              <span class="status-pill ${pillClass}">${escapeHTML(s.label)}</span>
            </div>
            <div class="status-card-meta">
              <div><strong>Role:</strong> ${escapeHTML(s.role)}</div>
              <div><strong>Captured quota:</strong> ${escapeHTML(s.quota)}</div>
              <div><strong>Observed locally:</strong> ${s.successCount || 0} ok / ${s.failureCount || 0} failed</div>
              <div><strong>Last success:</strong> ${escapeHTML(lastOk)}</div>
            </div>
            ${s.lastError ? `<div class="status-card-error">${escapeHTML(s.lastError)}</div>` : ""}
          </div>
        `;
      }).join("")}
    </div>
    <p class="muted" style="font-size:12px;margin-top:12px;margin-bottom:0">
      Quota limits above are a user-provided snapshot, not live remaining-quota measurements. Request counts reflect locally observed browser calls only.
    </p>
  `;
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
      <h2>Model Status & Quota Monitor</h2>
      <p class="muted">Observed status and user-captured free-tier quota snapshot for each model.</p>
      <div id="model-status-monitor"></div>
    </div>

    <div class="panel">
      <div class="panel-header">
        <div>
          <h2>Model response</h2>
          <p class="muted">Formatted technical output from the selected Gemini model.</p>
        </div>
        <div class="response-actions">
          <span class="copy-feedback" id="copy-feedback"></span>
          <button class="button-secondary" id="copy-response-btn" type="button" disabled>Copy response</button>
          <button class="button-secondary" id="download-md-btn" type="button" disabled>Download .md</button>
          <button class="button-secondary" id="clear-response-btn" type="button" disabled>Clear</button>
        </div>
      </div>
      <div class="result markdown-body muted" id="model-response">
        Submit a prompt to see the actual Gemini response.
      </div>
    </div>
  `;

  renderModelStatusMonitor();

  document.querySelectorAll("[data-sample]").forEach(button => {
    button.addEventListener("click", () => {
      document.querySelectorAll("[data-sample]").forEach(b => {
        b.classList.toggle("active", b === button);
      });
      const sample = samplePrompts[Number(button.dataset.sample)];
      document.getElementById("prompt-input").value = sample.prompt;
      updateCharacterCount();
      clearRouterResults();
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

  document.getElementById("copy-response-btn").addEventListener("click", async () => {
    if (!lastRawResponse) return;
    await navigator.clipboard.writeText(lastRawResponse);
    const fb = document.getElementById("copy-feedback");
    fb.textContent = "Copied!";
    setTimeout(() => { fb.textContent = ""; }, 2000);
  });

  document.getElementById("download-md-btn").addEventListener("click", () => {
    if (!lastRawResponse) return;
    const blob = new Blob([lastRawResponse], { type: "text/markdown;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `gemini-response-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  });

  document.getElementById("clear-response-btn").addEventListener("click", () => {
    clearRouterResults();
  });

  document.getElementById("model-response").addEventListener("click", async e => {
    const btn = e.target.closest("[data-copy-code]");
    if (!btn) return;
    const codeEl = btn.closest(".code-block-wrap")?.querySelector("pre code");
    if (!codeEl) return;
    await navigator.clipboard.writeText(codeEl.textContent || "");
    btn.textContent = "Copied!";
    setTimeout(() => { btn.textContent = "Copy"; }, 1800);
  });
}

function clearRouterResults() {
  setMetric("fast-value", "--");
  setMetric("reasoning-value", "--");
  document.getElementById("fast-bar").style.width = "0%";
  document.getElementById("reasoning-bar").style.width = "0%";
  setMetric("selected-model", "Not evaluated");
  setMetric("total-latency", "--");
  setMetric("decision-latency", "--");
  setMetric("generation-latency", "--");
  setMetric("input-tokens", "--");
  setMetric("output-tokens", "--");
  document.getElementById("routing-explanation").textContent = "";
  lastRawResponse = "";
  const response = document.getElementById("model-response");
  response.textContent = "Submit a prompt to see the actual Gemini response.";
  response.classList.add("muted");
  document.getElementById("copy-response-btn").disabled = true;
  document.getElementById("download-md-btn").disabled = true;
  document.getElementById("clear-response-btn").disabled = true;
  const status = document.getElementById("request-status");
  status.className = "muted";
  status.textContent = "";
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

  lastRawResponse = String(data.response ?? "");
  const response = document.getElementById("model-response");
  response.innerHTML = renderMarkdown(lastRawResponse);
  response.classList.remove("muted");
  document.getElementById("copy-response-btn").disabled = false;
  document.getElementById("download-md-btn").disabled = false;
  document.getElementById("clear-response-btn").disabled = false;
}

async function handleSubmit(event) {
  event.preventDefault();

  const prompt = document.getElementById("prompt-input").value.trim();
  const threshold =
    Number(document.getElementById("threshold").value) / 100;

  const button = document.getElementById("send-button");
  const status = document.getElementById("request-status");

  if (!prompt) {
    status.className = "status-banner status-banner-warning";
    status.textContent = "Please enter a prompt.";
    return;
  }

  button.disabled = true;
  button.textContent = "Analyzing and generating...";
  status.className = "muted";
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
    const ts = data.timestamp || new Date().toISOString();

    if (data.stages?.decision?.status === "success") {
      recordModelOutcome(data.stages.decision.model || MODELS.decision, {
        status: "success",
        timestamp: ts
      });
    } else if (data.stages?.decision?.status === "failed") {
      recordModelOutcome(data.stages.decision.model || MODELS.decision, {
        status: "failed",
        category: data.stages.decision.category || data.errorCategory,
        shortStatus: data.stages.decision.shortStatus || data.shortStatus
      });
    }

    if (data.stages?.generation?.status === "success") {
      recordModelOutcome(data.stages.generation.model || data.selectedModel, {
        status: "success",
        timestamp: ts
      });
    } else if (data.stages?.generation?.status === "failed") {
      recordModelOutcome(data.stages.generation.model || data.selectedModel, {
        status: "failed",
        category: data.stages.generation.category || data.errorCategory,
        shortStatus: data.stages.generation.shortStatus || data.shortStatus
      });
    }

    if (data.probabilities && data.selectedModel) {
      setMetric("fast-value", formatPercent(data.probabilities.fast));
      setMetric("reasoning-value", formatPercent(data.probabilities.reasoning));
      document.getElementById("fast-bar").style.width =
        `${data.probabilities.fast * 100}%`;
      document.getElementById("reasoning-bar").style.width =
        `${data.probabilities.reasoning * 100}%`;
      setMetric("selected-model", data.selectedModel);
      if (data.latency?.decisionMs !== undefined) {
        setMetric("decision-latency", `${data.latency.decisionMs} ms`);
      }
      if (data.routingExplanation) {
        document.getElementById("routing-explanation").textContent =
          data.routingExplanation;
      }
    }

    renderModelStatusMonitor();

    if (!apiResponse.ok || !data.success) {
      status.className = "status-banner status-banner-error";
      status.textContent =
        data.error || "Request failed. Please try again.";
      return;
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

    status.className = "status-banner status-banner-success";
    status.textContent =
      `Completed — ${getModelDisplayName(data.selectedModel)}.`;

    renderHistory();

  } catch (error) {
    status.className = "status-banner status-banner-error";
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
  const modelStatusMap = getModelStatusMap();
  const decStatus = modelStatusMap[MODELS.decision];
  const fastStatus = modelStatusMap[MODELS.fast];
  const reasoningStatus = modelStatusMap[MODELS.reasoning];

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
            <span>Success / Failed: ${decStatus.successCount || 0} / ${decStatus.failureCount || 0}</span>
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
            <span>Success / Failed: ${fastStatus.successCount || 0} / ${fastStatus.failureCount || 0}</span>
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
            <span>Success / Failed: ${reasoningStatus.successCount || 0} / ${reasoningStatus.failureCount || 0}</span>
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
