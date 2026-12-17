# Gemini Prompt Router

> **Live Demo:** [https://gemini-prompt-router.mahifwk.workers.dev/](https://gemini-prompt-router.mahifwk.workers.dev/)
>
> Publicly accessible demo for testing intelligent Gemini model routing. Usage is subject to Google Gemini free-tier quotas, and analytics/request history are stored locally in each visitor's browser (`localStorage`).

An intelligent AI model-routing and observability application built on **Cloudflare Workers** and the **Google Gemini Developer API**.

Sending every prompt to an advanced reasoning model wastes resources and adds unnecessary latency on routine tasks, while sending every prompt to a lightweight model reduces quality on complex problems. **Gemini Prompt Router** addresses this by evaluating each prompt with the **Gemini Decisions API** (`gemini-decision-2`), obtaining calibrated routing probabilities, and selecting the appropriate generation model using a configurable confidence threshold.

![Gemini Prompt Router Architecture](docs/images/architecture.png)

*Architecture overview: Cloudflare Workers serves the static Router Web UI and executes `/api/route`, scoring prompts with `gemini-decision-2` before routing to `gemini-3.5-flash-lite` or `gemini-3.8-flash`. Request history and analytics are persisted per browser in `localStorage`.*

---

## Table of Contents

- [Project Background and Reference](#project-background-and-reference)
- [Implemented Architecture](#implemented-architecture)
- [Routing Logic](#routing-logic)
- [Request Lifecycle](#request-lifecycle)
- [Technology Stack](#technology-stack)
- [Features](#features)
- [Free-Tier Architecture and Cost](#free-tier-architecture-and-cost)
- [Analytics Limitations](#analytics-limitations)
- [Project Structure](#project-structure)
- [Local Windows Setup](#local-windows-setup)
- [API Documentation](#api-documentation)
- [Security and Deployment](#security-and-deployment)

---

## Project Background and Reference

This project is conceptually inspired by Google's Codelab: [Routing Models with the Gemini Decisions API and API Gateway Model Routing](https://codelabs.developers.google.com/routing-models-api-gateway-decisions-api).

Key concepts adapted from the Codelab:
- **Decoupled evaluation and generation:** Separating prompt complexity scoring from response generation.
- **Calibrated probabilities:** Using a dedicated decision model rather than asking a chat LLM to output routing JSON.
- **Adjustable confidence thresholds:** Tuning the trade-off between speed/cost and reasoning depth.
- **Dynamic model selection:** Routing each prompt to the tier best suited to its complexity.
- **Observability:** Measuring model usage, latency, and estimated paid-equivalent cost.

**Key architectural difference:** Rather than using managed Google Cloud API Gateway, this implementation runs on **Cloudflare Workers** with static assets and the **Google Gemini Developer API** (`@google/genai`) to maintain a zero-cost, serverless architecture.

---

## Implemented Architecture

### A. Router Web UI
- Built with HTML, CSS, and Vanilla JavaScript (`public/index.html`, `public/styles.css`, `public/app.js`).
- Four clickable sample prompts (*Python syntax*, *Code explanation*, *SQL optimization*, *System architecture*).
- Prompt input with live character counter (`0 / 12000`).
- Adjustable **Fast-Tier Confidence Threshold** slider (`0%–100%`, default `70%`).
- Calibrated probability visualization, selected model display, and latency/token metrics.
- Technical-document Markdown renderer with code-block copy buttons, Copy response, and Download `.md`.
- Model status & quota monitor cards, plus the History & Config analytics dashboard.

### B. Decision Scorer
- **Model:** `gemini-decision-2`
- Called via the Gemini Decisions API (`ai.decisions.create`) using `apiVersion: "v1beta"`.
- Evaluates task complexity, reasoning depth, and technical difficulty, returning calibrated probabilities for `fast` and `reasoning`.
- Scoring is completely separate from generation.

### C. Generation Models
- **Fast tier (`gemini-3.5-flash-lite`):** Intended for routine syntax lookups, simple explanations, formatting, and straightforward coding questions.
- **Reasoning tier (`gemini-3.8-flash`):** Intended for complex coding, multi-step debugging, system architecture, and technical trade-off analysis.

---

## Routing Logic

```text
P(fast) >= threshold  ->  Gemini 3.5 Flash-Lite (gemini-3.5-flash-lite)
P(fast) <  threshold  ->  Gemini 3.8 Flash (gemini-3.8-flash)
```

- **Default threshold:** `70%` (`0.70`)
- **Adjustable range:** `0%` to `100%` (`0.00` to `1.00`)
- Raising the threshold makes reasoning-tier escalation more likely; lowering it makes fast-tier selection more likely.
- The threshold does **not** guarantee any particular distribution; actual selection depends on the calibrated probabilities returned by `gemini-decision-2`.

```mermaid
flowchart LR
    P["Prompt + Threshold"] --> D["gemini-decision-2<br/>Returns P(fast), P(reasoning)"]
    D --> C{"P(fast) >= threshold?"}
    C -->|Yes| F["gemini-3.5-flash-lite<br/>(Fast Tier)"]
    C -->|No| R["gemini-3.8-flash<br/>(Reasoning Tier)"]
```

---

## Request Lifecycle

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Browser as Browser UI (app.js)
    participant Worker as Cloudflare Worker (index.ts)
    participant Decision as Gemini Decisions API
    participant Gen as Gemini Generation API

    User->>Browser: Submit prompt & threshold (0–100%)
    Browser->>Worker: POST /api/route { prompt, threshold }
    Worker->>Decision: decisions.create(gemini-decision-2)
    Decision-->>Worker: P(fast), P(reasoning), decisionTokens
    Note over Worker: Compare P(fast) >= threshold
    Worker->>Gen: models.generateContent(selectedModel, prompt)
    Gen-->>Worker: responseText, usageMetadata
    Worker-->>Browser: JSON { probabilities, selectedModel, response, latency, tokens, stages }
    Browser->>Browser: Render Markdown, update Model Status & save to localStorage
```

---

## Technology Stack

| Layer | Technology |
| :--- | :--- |
| **Backend Runtime** | TypeScript, Cloudflare Workers |
| **Static Hosting** | Cloudflare Static Assets (`./public`) |
| **AI SDK & API** | `@google/genai`, Google Gemini Developer API, Gemini Decisions API |
| **Frontend** | HTML, CSS, Vanilla JavaScript |
| **Tooling** | Node.js, npm, Wrangler |
| **Version Control** | Git, GitHub |

---

## Features

### Router
- Prompt testing with character counter and 4 sample prompts.
- Adjustable confidence threshold (`0–100%`).
- Real calibrated routing probabilities (`fast` and `reasoning`).
- Dynamic generation model selection.
- Technical-document Markdown rendering with copy/download controls.
- Decision, generation, and total latency measurements.
- Input/output token metrics.
- Model status monitoring (green/red/neutral badges) and free-tier quota snapshot.
- Concise, stage-aware API error messages (`429`, `503`, `401/403`, `404`, `400`).

### History & Config
- Total request counts and fast vs. reasoning distribution.
- Per-model usage with request counts, success/failure counts, and token consumption.
- Estimated paid-equivalent cost comparison and estimated savings.
- Performance analytics (average latencies, fastest/slowest request).
- Quota monitor table with low-RPD notice for `gemini-3.8-flash`.
- Detailed 11-column request history with search, sorting, Clear History, and CSV export.
- Active routing configuration summary.

---

## Free-Tier Architecture and Cost

- **Hosting:** Cloudflare Workers Free Plan.
- **AI:** Google Gemini Developer API free tier.
- **Zero-cost design:** No paid Google Cloud API Gateway, no Cloud Run, no paid database, and no paid external analytics dependencies. Zero cost depends on staying within free-tier eligibility, quotas, and service terms.

### Captured Quota Snapshot

| Model | RPM | TPM | RPD |
|---|---:|---:|---:|
| Gemini Decision 2 | 200 | 50,000 | 10,000 |
| Gemini 3.5 Flash-Lite | 15 | 250,000 | 500 |
| Gemini 3.8 Flash | 5 | 250,000 | 20 |

*User-captured AI Studio quota snapshot, December 17, 2026. Not live remaining-quota measurements or universal limits.*

### Cost Dashboard Methodology
- Actual eligible free-tier API spending is **$0.00**.
- Paid-equivalent cost is a hypothetical estimate using observed token counts as a proxy.
- Estimated savings compare intelligent routing (including `gemini-decision-2` input overhead) against routing every comparable request to `gemini-3.8-flash`.
- Records missing token data are marked unavailable and excluded from comparable cost totals rather than fabricated.

---

## Analytics Limitations

- `localStorage` stores request history and model status separately in each browser; analytics are not globally shared between users.
- Quota figures are captured snapshots, not live provider quota measurements.

---

## Project Structure

```text
gemini-prompt-router/
├── public/
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── src/
│   └── index.ts
├── docs/
│   └── images/
│       └── architecture.png
├── .gitignore
├── package.json
├── package-lock.json
├── wrangler.jsonc
└── README.md
```

---

## Local Windows Setup

1. **Clone and install dependencies:**
   ```powershell
   git clone https://github.com/0XpoeticX0/gemini-prompt-router.git
   cd gemini-prompt-router
   npm.cmd install
   ```

2. **Get an API key** from [Google AI Studio](https://aistudio.google.com/) and create `.dev.vars` in the project root:
   ```text
   GEMINI_API_KEY=YOUR_GEMINI_API_KEY
   ```

3. **Run the local dev server:**
   ```powershell
   npx.cmd wrangler dev
   ```

4. **Open:**
   ```text
   http://localhost:8787
   ```

---

## API Documentation

### `GET /api/health`
Returns service status and configured model identifiers (`gemini-decision-2`, `gemini-3.5-flash-lite`, `gemini-3.8-flash`).

### `POST /api/route`
Evaluates a prompt with `gemini-decision-2`, selects a generation model, and returns the generated response with stage telemetry.

**Request:**
```json
{
  "prompt": "How do I reverse a string in Python?",
  "threshold": 0.7
}
```

**Sanitized Success Response:**
```json
{
  "success": true,
  "decisionModel": "gemini-decision-2",
  "selectedTier": "fast",
  "selectedModel": "gemini-3.5-flash-lite",
  "threshold": 0.7,
  "probabilities": {
    "fast": 0.9852,
    "reasoning": 0.0148
  },
  "routingExplanation": "Fast-tier probability met or exceeded the configured threshold.",
  "response": "...",
  "latency": {
    "decisionMs": 1936,
    "generationMs": 9452,
    "totalMs": 11389
  },
  "tokens": {
    "input": 16,
    "output": 127,
    "total": 143
  },
  "decisionTokens": {
    "input": 12,
    "output": 0,
    "total": 12
  },
  "stages": {
    "decision": { "status": "success", "model": "gemini-decision-2", "latencyMs": 1936 },
    "generation": { "status": "success", "model": "gemini-3.5-flash-lite", "latencyMs": 9452 }
  },
  "timestamp": "2026-12-17T14:57:30.224Z"
}
```

**Error Responses & Model Status Handling:**
- `429`: `"Free quota or rate limit reached. Try again later."` (`429 · Quota reached`)
- `503`: `"<Model> is temporarily overloaded. Try again later."` (`503 · Temporary overload`)
- `401 / 403`: `"Gemini API authentication failed. Check API access."`
- `404`: `"Requested model is unavailable."`
- `400`: `"Invalid request. Check your prompt or request settings."`
- If the Decision stage fails, generation is marked `not_attempted`. If generation fails, Decision status and routing probabilities are preserved.

---

## Security and Deployment

- **API Key Management:** Stored in `.dev.vars` locally (excluded via `.gitignore`). For production, configure `GEMINI_API_KEY` as an encrypted Cloudflare Worker secret.
- **Access Control:** The application currently has no login or authentication; public deployment requires rate limiting and abuse protection to prevent exhausting the owner's Gemini quota.
- **Deployment Status:** Deployed at [https://gemini-prompt-router.mahifwk.workers.dev/](https://gemini-prompt-router.mahifwk.workers.dev/) via Cloudflare Workers & GitHub integration (`0XpoeticX0/gemini-prompt-router`).
