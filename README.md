# Gemini Cost-Aware Router

**Intelligent model selection for efficient, cost-aware AI inference.**

> **Live Application:** [https://gemini-prompt-router.mahifwk.workers.dev/](https://gemini-prompt-router.mahifwk.workers.dev/)
>
> Publicly accessible instance of **Gemini Cost-Aware Router** for cost-aware AI model routing. Usage is subject to Google Gemini API quotas, and request history/analytics are stored locally in each visitor's browser (`localStorage`).

Sending every prompt to a powerful reasoning model can increase inference costs and response latency, even for simple, routine tasks. On the other hand, relying only on lightweight models can compromise response quality when handling complex prompts that require deeper reasoning. This creates a trade-off between cost efficiency and response quality in AI applications.

**Gemini Cost-Aware Router** addresses this challenge by evaluating prompt complexity using the Gemini Decisions API (`gemini-decision-2`). Based on the resulting routing probabilities and a configurable confidence threshold, it dynamically selects either a fast model (`gemini-3.5-flash-lite`) for simpler tasks or a reasoning model (`gemini-3.8-flash`) for more complex requests. This approach aims to reduce unnecessary use of heavier models while maintaining response quality for complex tasks.

![Gemini Cost-Aware Router Architecture](docs/images/architecture.png)

---

## Table of Contents

- [Core Architecture](#core-architecture)
- [Models Used](#models-used)
- [Cost Optimization](#cost-optimization)
- [Features](#features)
- [Technology Stack](#technology-stack)
- [Setup and Deployment](#setup-and-deployment)
- [API Documentation](#api-documentation)
- [Limitations](#limitations)

---

## Core Architecture

1. The user submits a prompt and confidence threshold through the static web UI.
2. **Cloudflare Workers** (`src/index.ts`) receives `POST /api/route` (while serving static assets from `./public` via `ASSETS` with `run_worker_first: ["/api/*"]`).
3. The Worker calls the **Gemini Decisions API** (`gemini-decision-2`) to evaluate prompt complexity and obtain calibrated `fast` and `reasoning` probabilities.
4. The Worker compares `P(fast) >= threshold` to select either `gemini-3.5-flash-lite` or `gemini-3.8-flash`.
5. The selected Gemini model generates the response.
6. The Worker returns the response, routing probabilities, latency breakdown, token usage, and stage status to the browser, which updates the UI and saves history in `localStorage`.

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Browser as Browser UI (public/app.js)
    participant Worker as Cloudflare Worker (src/index.ts)
    participant Decision as Gemini Decisions API
    participant Gen as Gemini Generation API

    User->>Browser: Submit prompt & threshold (0–100%)
    Browser->>Worker: POST /api/route { prompt, threshold }
    Worker->>Decision: decisions.create(gemini-decision-2)
    Decision-->>Worker: P(fast), P(reasoning), decisionTokens
    Note over Worker: Select fast if P(fast) >= threshold, else reasoning
    Worker->>Gen: models.generateContent(selectedModel, prompt)
    Gen-->>Worker: responseText, usageMetadata
    Worker-->>Browser: JSON { probabilities, selectedModel, response, latency, tokens, stages }
    Browser->>Browser: Render Markdown, update Model Status & save to localStorage
```

---

## Models Used

| Role | Model ID | Purpose |
| :--- | :--- | :--- |
| **Decision** | `gemini-decision-2` | Evaluates prompt complexity and returns calibrated `fast` and `reasoning` probabilities |
| **Fast** | `gemini-3.5-flash-lite` | Handles routine syntax lookups, simple explanations, and straightforward tasks |
| **Reasoning** | `gemini-3.8-flash` | Handles complex coding, multi-step debugging, and system architecture |

---

## Cost Optimization

Routing routine prompts to `gemini-3.5-flash-lite` avoids unnecessary calls to `gemini-3.8-flash` when a lightweight model is sufficient.

In the **History & Config** tab, the **Estimated Cost Comparison** panel compares:
- **All-Reasoning Baseline:** Observed generation input/output tokens priced at `gemini-3.8-flash` rates.
- **Intelligent Routing:** Observed `gemini-decision-2` input tokens plus the selected generation model's token cost.

> **Note:** These figures are **hypothetical paid-equivalent estimates** computed from observed token counts as a proxy, not independently benchmarked savings or actual cash spending. Incomplete records missing token counts are marked unavailable and excluded from comparable totals.

---

## Features

- **Adjustable routing confidence threshold:** `0%–100%` slider (default `70%`).
- **Fast and reasoning model selection:** `P(fast) >= threshold` routes to `gemini-3.5-flash-lite`; otherwise `gemini-3.8-flash`.
- **Sample prompts:** Four built-in prompts (*Python syntax*, *Code explanation*, *SQL optimization*, *System architecture*).
- **Response rendering and controls:** Technical-document Markdown renderer (headings, tables, nested lists, fenced code blocks with language labels) with Copy response, Copy code block, Download `.md`, and Clear.
- **Token usage and latency metrics:** Decision latency, generation latency, total latency, and input/output token counts.
- **Request history and analytics:** Per-browser `localStorage` history, model usage distribution, success/failure counts, search, sorting, and **CSV export**.
- **Model status & quota monitor:** Tracks locally observed success/failure states and displays a user-captured free-tier quota snapshot.

---

## Technology Stack

- **Backend:** TypeScript, Cloudflare Workers (`wrangler.jsonc`)
- **AI:** Google Gemini Developer API, Gemini Decisions API, `@google/genai`
- **Frontend:** HTML, CSS, Vanilla JavaScript (`public/`)
- **Tooling:** Node.js, npm, Wrangler

---

## Setup and Deployment

### Local Development (Windows PowerShell)

1. **Clone and install dependencies:**
   ```powershell
   git clone https://github.com/0XpoeticX0/Routing-Models-gemini-cost-aware-router.git
   cd Routing-Models-gemini-cost-aware-router
   npm.cmd install
   ```

2. **Configure local API key:**
   Create `.dev.vars` in the project root (excluded by `.gitignore`):
   ```text
   GEMINI_API_KEY=YOUR_GEMINI_API_KEY
   ```

3. **Start the local dev server:**
   ```powershell
   npx.cmd wrangler dev
   ```
   Open `http://localhost:8787`.

### Cloudflare Workers Deployment

- Configured in `wrangler.jsonc` (`main: "src/index.ts"`, `assets.directory: "./public"`, `run_worker_first: ["/api/*"]`).
- Store the production API key as an encrypted Worker secret:
  ```powershell
  npx.cmd wrangler secret put GEMINI_API_KEY
  ```
- Deploy with:
  ```powershell
  npm.cmd run deploy
  ```

---

## API Documentation

### `GET /api/health`
Returns service status and configured model IDs (`gemini-decision-2`, `gemini-3.5-flash-lite`, `gemini-3.8-flash`).

### `POST /api/route`
**Request:**
```json
{
  "prompt": "How do I reverse a string in Python?",
  "threshold": 0.7
}
```

**Success Response (`200 OK`):**
Returns `success: true`, `decisionModel`, `selectedTier`, `selectedModel`, `threshold`, `probabilities` (`fast`, `reasoning`), `routingExplanation`, `response`, `latency` (`decisionMs`, `generationMs`, `totalMs`), `tokens` (`input`, `output`, `total`), `decisionTokens`, `stages` (`decision`, `generation`), and `timestamp`.

**Error Handling:**
- `400`: Invalid JSON, prompt length outside `1–12,000` characters, threshold outside `0–1`, or invalid API parameter.
- `401 / 403`: Gemini API authentication failure.
- `404`: Requested model unavailable.
- `413`: Request payload exceeds 50,000 bytes.
- `429`: Free quota or rate limit reached.
- `503`: Missing `GEMINI_API_KEY` or temporary model overload.

---

## Limitations

- **Gemini API Quotas & Availability:** Subject to Google Gemini API rate limits, daily quotas, and model availability; free-tier quotas are neither unlimited nor guaranteed.
- **Variable Latency:** End-to-end latency depends on both the decision call and generation model inference time.
- **Browser-Local History:** Analytics and request history are stored in `localStorage` per browser and are not shared across users.
- **Unauthenticated Public Access:** `/api/route` currently has no user authentication; public traffic can consume the project's API quota.
