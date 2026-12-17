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

const SYSTEM_INSTRUCTION =
  "Act as a balanced, informative senior software architect and technical engineer. Match response depth to prompt complexity. " +
  "For simple questions, give a direct answer with a useful explanation (not just one sentence, typically 4-8 sentences or equivalent) and a short code snippet when relevant; avoid unnecessary headings and unrequested alternative methods. " +
  "For intermediate questions, explain the concept clearly with examples, relevant implementation details, and a few meaningful headings when helpful. " +
  "For complex questions, provide comprehensive technical explanations with structured sections, architecture diagrams, tables, code examples, trade-offs, assumptions, limitations, and failure scenarios. " +
  "Explain important code rather than merely displaying it, include time and space complexity when relevant to programming questions, avoid repetitive introductions/conclusions, and never invent benchmarks or unsupported claims.";

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" }
  });

interface ClassifiedError {
  httpStatus: number;
  code: string;
  category: "quota" | "overload" | "auth" | "not_found" | "invalid" | "provider";
  message: string;
  shortStatus: string;
  quotaType?: string;
}

function sanitizeMessage(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED]")
    .replace(/AQ\.[0-9A-Za-z_.-]{20,}/g, "[REDACTED]")
    .slice(0, 400);
}

function getModelDisplayName(modelId?: string): string {
  if (modelId === DECISION_MODEL) return "Gemini Decision 2";
  if (modelId === FAST_MODEL) return "Gemini 3.5 Flash-Lite";
  if (modelId === REASONING_MODEL) return "Gemini 3.8 Flash";
  return "Gemini";
}

function classifyProviderError(error: unknown, modelId?: string): ClassifiedError {
  const errObj = error as { status?: number; code?: number; message?: string };
  const rawMsg =
    error instanceof Error
      ? error.message
      : typeof errObj?.message === "string"
        ? errObj.message
        : "Unknown Gemini API error.";
  const msg = sanitizeMessage(rawMsg);
  const status =
    typeof errObj?.status === "number"
      ? errObj.status
      : typeof errObj?.code === "number"
        ? errObj.code
        : 502;

  const upper = msg.toUpperCase();
  const modelName = getModelDisplayName(modelId);

  if (status === 429 || upper.includes("RESOURCE_EXHAUSTED") || upper.includes("QUOTA")) {
    let quotaType = "Quota/rate limit";
    if (upper.includes("RPM") || upper.includes("PER_MINUTE") || upper.includes("REQUESTS_PER_MINUTE")) {
      quotaType = "RPM (requests per minute)";
    } else if (upper.includes("TPM") || upper.includes("TOKENS_PER_MINUTE")) {
      quotaType = "TPM (tokens per minute)";
    } else if (upper.includes("RPD") || upper.includes("PER_DAY") || upper.includes("REQUESTS_PER_DAY")) {
      quotaType = "RPD (requests per day)";
    }
    return {
      httpStatus: 429,
      code: "RESOURCE_EXHAUSTED",
      category: "quota",
      quotaType,
      shortStatus: "429 · Quota reached",
      message: "Free quota or rate limit reached. Try again later."
    };
  }

  if (status === 503 || upper.includes("UNAVAILABLE") || upper.includes("OVERLOAD")) {
    return {
      httpStatus: 503,
      code: "SERVICE_UNAVAILABLE",
      category: "overload",
      shortStatus: "503 · Temporary overload",
      message: `${modelName} is temporarily overloaded. Try again later.`
    };
  }

  if (status === 401 || status === 403 || upper.includes("PERMISSION_DENIED") || upper.includes("UNAUTHENTICATED")) {
    const authStatus = status === 401 ? 401 : 403;
    return {
      httpStatus: authStatus,
      code: status === 401 ? "UNAUTHENTICATED" : "PERMISSION_DENIED",
      category: "auth",
      shortStatus: `${authStatus} · Auth failed`,
      message: "Gemini API authentication failed. Check API access."
    };
  }

  if (status === 404 || upper.includes("NOT_FOUND")) {
    return {
      httpStatus: 404,
      code: "NOT_FOUND",
      category: "not_found",
      shortStatus: "404 · Model unavailable",
      message: "Requested model is unavailable."
    };
  }

  if (status === 400 || upper.includes("INVALID_ARGUMENT")) {
    return {
      httpStatus: 400,
      code: "INVALID_ARGUMENT",
      category: "invalid",
      shortStatus: "400 · Invalid request",
      message: "Invalid request. Check your prompt or request settings."
    };
  }

  return {
    httpStatus: status >= 400 && status < 600 ? status : 502,
    code: `HTTP_${status}`,
    category: "provider",
    shortStatus: `${status} · Request failed`,
    message: `${modelName} request failed (HTTP ${status}).`
  };
}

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
        let decision;

        try {
          decision = await ai.decisions.create({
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
        } catch (decisionErr) {
          const classified = classifyProviderError(decisionErr, DECISION_MODEL);
          console.error("Gemini decision stage failed:", classified.code, decisionErr);
          return json(
            {
              success: false,
              failedStage: "decision",
              error: classified.message,
              shortStatus: classified.shortStatus,
              errorCategory: classified.category,
              errorCode: classified.code,
              quotaType: classified.quotaType ?? null,
              stages: {
                decision: {
                  status: "failed",
                  model: DECISION_MODEL,
                  category: classified.category,
                  code: classified.code,
                  shortStatus: classified.shortStatus,
                  error: classified.message,
                  latencyMs: Date.now() - decisionStartedAt
                },
                generation: {
                  status: "not_attempted",
                  model: null
                }
              },
              timestamp: new Date().toISOString()
            },
            classified.httpStatus
          );
        }

        const decisionLatencyMs = Date.now() - decisionStartedAt;

        const answer = decision.answers?.routing;

        if (!answer || answer.type !== "choice") {
          return json(
            {
              success: false,
              failedStage: "decision",
              error: "Gemini Decisions API did not return a valid choice answer.",
              errorCategory: "provider",
              errorCode: "INVALID_DECISION_ANSWER",
              stages: {
                decision: {
                  status: "failed",
                  model: DECISION_MODEL,
                  category: "provider",
                  code: "INVALID_DECISION_ANSWER",
                  error: "Gemini Decisions API did not return a valid choice answer.",
                  latencyMs: decisionLatencyMs
                },
                generation: {
                  status: "not_attempted",
                  model: null
                }
              },
              timestamp: new Date().toISOString()
            },
            502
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
          return json(
            {
              success: false,
              failedStage: "decision",
              error: "Gemini Decisions API returned invalid routing probabilities.",
              errorCategory: "provider",
              errorCode: "INVALID_PROBABILITIES",
              stages: {
                decision: {
                  status: "failed",
                  model: DECISION_MODEL,
                  category: "provider",
                  code: "INVALID_PROBABILITIES",
                  error: "Gemini Decisions API returned invalid routing probabilities.",
                  latencyMs: decisionLatencyMs
                },
                generation: {
                  status: "not_attempted",
                  model: null
                }
              },
              timestamp: new Date().toISOString()
            },
            502
          );
        }

        // Stage 2: Apply the adjustable confidence threshold.
        const selectedTier =
          fastProbability >= threshold ? "fast" : "reasoning";

        const selectedModel =
          selectedTier === "fast" ? FAST_MODEL : REASONING_MODEL;

        const routingExplanation =
          selectedTier === "fast"
            ? "Fast-tier probability met or exceeded the configured threshold."
            : "Fast-tier probability was below the configured threshold. Escalated to reasoning.";

        // Stage 3: Generate the actual model response.
        const generationStartedAt = Date.now();
        let generation;

        try {
          generation = await ai.models.generateContent({
            model: selectedModel,
            contents: prompt,
            config: {
              systemInstruction: SYSTEM_INSTRUCTION
            }
          });
        } catch (genErr) {
          const classified = classifyProviderError(genErr, selectedModel);
          console.error("Gemini generation stage failed:", classified.code, genErr);
          return json(
            {
              success: false,
              failedStage: "generation",
              error: classified.message,
              shortStatus: classified.shortStatus,
              errorCategory: classified.category,
              errorCode: classified.code,
              quotaType: classified.quotaType ?? null,
              decisionModel: DECISION_MODEL,
              selectedTier,
              selectedModel,
              threshold,
              probabilities: {
                fast: fastProbability,
                reasoning: reasoningProbability
              },
              routingExplanation,
              decisionTokens: {
                input: decisionInputTokens,
                output: 0,
                total: decisionInputTokens
              },
              latency: {
                decisionMs: decisionLatencyMs,
                generationMs: Date.now() - generationStartedAt,
                totalMs: Date.now() - startedAt
              },
              stages: {
                decision: {
                  status: "success",
                  model: DECISION_MODEL,
                  latencyMs: decisionLatencyMs
                },
                generation: {
                  status: "failed",
                  model: selectedModel,
                  category: classified.category,
                  code: classified.code,
                  shortStatus: classified.shortStatus,
                  error: classified.message,
                  latencyMs: Date.now() - generationStartedAt
                }
              },
              timestamp: new Date().toISOString()
            },
            classified.httpStatus
          );
        }

        const generationLatencyMs = Date.now() - generationStartedAt;
        const totalLatencyMs = Date.now() - startedAt;

        const responseText = generation.text;

        if (!responseText) {
          return json(
            {
              success: false,
              failedStage: "generation",
              error: "The selected Gemini model returned an empty response.",
              errorCategory: "provider",
              errorCode: "EMPTY_RESPONSE",
              decisionModel: DECISION_MODEL,
              selectedTier,
              selectedModel,
              threshold,
              probabilities: {
                fast: fastProbability,
                reasoning: reasoningProbability
              },
              routingExplanation,
              stages: {
                decision: {
                  status: "success",
                  model: DECISION_MODEL,
                  latencyMs: decisionLatencyMs
                },
                generation: {
                  status: "failed",
                  model: selectedModel,
                  category: "provider",
                  code: "EMPTY_RESPONSE",
                  error: "The selected Gemini model returned an empty response.",
                  latencyMs: generationLatencyMs
                }
              },
              timestamp: new Date().toISOString()
            },
            502
          );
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
          routingExplanation,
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
          stages: {
            decision: {
              status: "success",
              model: DECISION_MODEL,
              latencyMs: decisionLatencyMs
            },
            generation: {
              status: "success",
              model: selectedModel,
              latencyMs: generationLatencyMs
            }
          },
          timestamp: new Date().toISOString()
        });

      } catch (error) {
        const classified = classifyProviderError(error);
        console.error("Gemini routing request failed:", classified.code);
        return json(
          {
            success: false,
            failedStage: "unknown",
            error: classified.message,
            errorCategory: classified.category,
            errorCode: classified.code
          },
          classified.httpStatus
        );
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

