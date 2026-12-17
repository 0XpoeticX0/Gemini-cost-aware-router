import { GoogleGenAI } from "@google/genai";

interface Env {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
  GEMINI_API_KEY: string;
}

const DECISION_MODEL = "gemini-decision-2";
const FAST_MODEL = "gemini-3.5-flash-lite";
const REASONING_MODEL = "gemini-3.8-flash";

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" }
  });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health" && request.method === "GET") {
      return json({
        status: "ok",
        service: "gemini-prompt-router",
        decisionModel: DECISION_MODEL,
        fastModel: FAST_MODEL,
        reasoningModel: REASONING_MODEL
      });
    }

    if (url.pathname === "/api/route" && request.method === "POST") {
      if (!env.GEMINI_API_KEY) {
        return json({ error: "Gemini API key is not configured." }, 503);
      }

      const contentLength = Number(request.headers.get("content-length") || 0);

      if (contentLength > 50000) {
        return json({ error: "Request is too large." }, 413);
      }

      let body: { prompt?: unknown; threshold?: unknown };

      try {
        body = await request.json();
      } catch {
        return json({ error: "Invalid JSON request." }, 400);
      }

      const prompt =
        typeof body.prompt === "string" ? body.prompt.trim() : "";

      if (!prompt || prompt.length > 12000) {
        return json({
          error: "Prompt must contain between 1 and 12,000 characters."
        }, 400);
      }

      const threshold =
        typeof body.threshold === "number" ? body.threshold : 0.70;

      if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
        return json({
          error: "Threshold must be between 0.00 and 1.00."
        }, 400);
      }

      const startedAt = Date.now();

      try {
        const ai = new GoogleGenAI({
          apiKey: env.GEMINI_API_KEY,
          apiVersion: "v1beta"
        });

        // Stage 1: Obtain real calibrated routing probabilities.
        const decisionStartedAt = Date.now();

        const decision = await ai.decisions.create({
          model: DECISION_MODEL,
          input: prompt,
          questions: {
            routing: {
              type: "choice",
              instructions:
                "Determine which AI model tier is most appropriate for answering this prompt reliably. " +
                "Evaluate actual task complexity, reasoning depth, technical difficulty, " +
                "number of dependent steps, architectural trade-offs and debugging requirements. " +
                "Do not classify based on prompt length alone.",
              criteria: {
                fast:
                  "Routine, straightforward tasks such as syntax lookups, simple explanations, " +
                  "basic coding questions, formatting, and familiar operations that a lightweight " +
                  "model can answer reliably.",
                reasoning:
                  "Complex coding, multi-step problem solving, advanced debugging, system architecture, " +
                  "distributed systems, technical trade-offs, and tasks requiring deeper analysis."
              }
            }
          }
        });

        const decisionLatencyMs = Date.now() - decisionStartedAt;

        const answer = decision.answers?.routing;

        if (!answer || answer.type !== "choice") {
          throw new Error(
            "Gemini Decisions API did not return a valid choice answer."
          );
        }

        const probabilities = answer.probabilities;

        const fastProbability = probabilities?.fast;
        const reasoningProbability = probabilities?.reasoning;

        const decisionUsage = (
          decision as unknown as {
            usage?: {
              total_input_tokens?: number;
              totalInputTokens?: number;
              total_tokens?: number;
              totalTokens?: number;
            };
          }
        ).usage;

        const rawDecisionInputTokens =
          decisionUsage?.total_input_tokens ??
          decisionUsage?.totalInputTokens;

        const decisionInputTokens =
          typeof rawDecisionInputTokens === "number"
            ? rawDecisionInputTokens
            : null;

        if (
          typeof fastProbability !== "number" ||
          typeof reasoningProbability !== "number" ||
          !Number.isFinite(fastProbability) ||
          !Number.isFinite(reasoningProbability) ||
          fastProbability < 0 ||
          reasoningProbability < 0 ||
          Math.abs(fastProbability + reasoningProbability - 1) > 0.02
        ) {
          throw new Error(
            "Gemini Decisions API returned invalid routing probabilities."
          );
        }

        // Stage 2: Apply the adjustable confidence threshold.
        const selectedTier =
          fastProbability >= threshold ? "fast" : "reasoning";

        const selectedModel =
          selectedTier === "fast" ? FAST_MODEL : REASONING_MODEL;

        // Stage 3: Generate the actual model response.
        const generationStartedAt = Date.now();

        const generation = await ai.models.generateContent({
          model: selectedModel,
          contents: prompt
        });

        const generationLatencyMs = Date.now() - generationStartedAt;
        const totalLatencyMs = Date.now() - startedAt;

        const responseText = generation.text;

        if (!responseText) {
          throw new Error("The selected Gemini model returned an empty response.");
        }

        const usage = generation.usageMetadata;

        return json({
          success: true,
          decisionModel: DECISION_MODEL,
          selectedTier,
          selectedModel,
          threshold,
          probabilities: {
            fast: fastProbability,
            reasoning: reasoningProbability
          },
          routingExplanation:
            selectedTier === "fast"
              ? "Fast-tier probability met or exceeded the configured threshold."
              : "Fast-tier probability was below the configured threshold. Escalated to reasoning.",
          response: responseText,
          latency: {
            decisionMs: decisionLatencyMs,
            generationMs: generationLatencyMs,
            totalMs: totalLatencyMs
          },
          tokens: {
            input: usage?.promptTokenCount ?? null,
            output: usage?.candidatesTokenCount ?? null,
            total: usage?.totalTokenCount ?? null
          },
          decisionTokens: {
            input: decisionInputTokens,
            output: 0,
            total: decisionInputTokens
          },
          timestamp: new Date().toISOString()
        });

      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown Gemini API error.";

        const status = (error as { status?: number }).status;

        console.error("Gemini routing request failed:", message);

        if (status === 429) {
          return json({
            error: "Gemini free-tier quota or rate limit reached. Please try again later."
          }, 429);
        }

        if (status === 401 || status === 403) {
          return json({
            error: "Gemini API authentication failed. Check your API key and model access."
          }, status);
        }

        return json({
          error: "The Gemini routing request failed.",
          details: message.slice(0, 500)
        }, 502);
      }
    }

    if (url.pathname.startsWith("/api/")) {
      return json({ error: "API endpoint not found." }, 404);
    }

    if (request.method === "GET" || request.method === "HEAD") {
      return env.ASSETS.fetch(request);
    }

    return json({ error: "Method not allowed." }, 405);
  }
};

