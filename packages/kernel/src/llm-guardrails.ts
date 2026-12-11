/**
 * Production-safe LLM structured-output guardrails for AI agent payments.
 *
 * Demonstrates:
 * 1. Strict Zod schema validation of LLM tool-call proposals
 * 2. Deterministic denial on malformed JSON or prompt-injected payloads
 * 3. Graceful fallback on LLM timeout or low-confidence output
 * 4. Structured logging of latency, token/cost budget, and guardrail verdict
 *
 * Example:
 *   const guardrail = createLLMGuardrail(paymentRequestSchema)
 *   const result = await guardrail.validate(llmOutput, { timeout: 30000, maxTokens: 1000 })
 *   if (result.verdict === "APPROVED") {
 *     // Safe to execute payment
 *   }
 */

export interface LLMOutput {
  raw: string
  confidence?: number
  model?: string
  tokens?: {
    prompt: number
    completion: number
    total: number
  }
  latencyMs?: number
}

export interface ValidationResult<T> {
  verdict: "APPROVED" | "DENIED" | "TIMEOUT" | "LOW_CONFIDENCE"
  parsed?: T
  errors?: string[]
  reason?: string
  metadata: {
    validatedAt: string
    latencyMs: number
    tokenCount?: number
    costEstimate?: number
  }
}

export interface GuardrailConfig {
  timeout?: number // Max time to wait for LLM response (ms)
  maxTokens?: number // Max tokens allowed in response
  minConfidence?: number // Min confidence score (0-1)
  costBudget?: number // Max cost in USD
  costPerToken?: number // Cost per token in USD
}

export interface Schema<T> {
  parse(data: unknown): T
  safeParse(data: unknown): {
    success: boolean
    data?: T
    error?: { errors: Array<{ message: string }> }
  }
}

/**
 * LLM Guardrail for validating structured outputs against a schema.
 */
export class LLMGuardrail<T> {
  constructor(
    private schema: Schema<T>,
    private config: GuardrailConfig = {},
  ) {}

  /**
   * Validate an LLM output against the schema with guardrails.
   */
  async validate(output: LLMOutput, overrides?: GuardrailConfig): Promise<ValidationResult<T>> {
    const startTime = Date.now()
    const config = { ...this.config, ...overrides }

    // Guardrail 1: Timeout check
    if (config.timeout && output.latencyMs && output.latencyMs > config.timeout) {
      return this.deny("TIMEOUT", "LLM response exceeded timeout", startTime)
    }

    // Guardrail 2: Token budget check
    if (config.maxTokens && output.tokens && output.tokens.total > config.maxTokens) {
      return this.deny(
        "DENIED",
        `Token count ${output.tokens.total} exceeds budget ${config.maxTokens}`,
        startTime,
      )
    }

    // Guardrail 3: Cost budget check
    if (config.costBudget && config.costPerToken && output.tokens) {
      const estimatedCost = output.tokens.total * config.costPerToken
      if (estimatedCost > config.costBudget) {
        return this.deny(
          "DENIED",
          `Estimated cost $${estimatedCost.toFixed(4)} exceeds budget $${config.costBudget.toFixed(4)}`,
          startTime,
        )
      }
    }

    // Guardrail 4: Confidence check
    if (config.minConfidence && output.confidence !== undefined) {
      if (output.confidence < config.minConfidence) {
        return this.deny(
          "LOW_CONFIDENCE",
          `Confidence ${output.confidence} below threshold ${config.minConfidence}`,
          startTime,
        )
      }
    }

    // Guardrail 5: Parse JSON
    let parsed: unknown
    try {
      parsed = JSON.parse(output.raw)
    } catch (err) {
      return this.deny(
        "DENIED",
        `Malformed JSON: ${(err as Error).message}`,
        startTime,
        output.tokens?.total,
      )
    }

    // Guardrail 6: Schema validation
    const result = this.schema.safeParse(parsed)

    if (!result.success) {
      const errors = result.error?.errors.map((e) => e.message) || ["Unknown validation error"]
      return this.deny(
        "DENIED",
        "Schema validation failed",
        startTime,
        output.tokens?.total,
        errors,
      )
    }

    // Guardrail 7: Prompt injection detection
    const injectionAttempt = this.detectPromptInjection(result.data)
    if (injectionAttempt) {
      return this.deny(
        "DENIED",
        `Prompt injection detected: ${injectionAttempt}`,
        startTime,
        output.tokens?.total,
      )
    }

    // All guardrails passed
    return {
      verdict: "APPROVED",
      parsed: result.data,
      metadata: {
        validatedAt: new Date().toISOString(),
        latencyMs: Date.now() - startTime,
        tokenCount: output.tokens?.total,
        costEstimate:
          output.tokens?.total && config.costPerToken
            ? output.tokens.total * config.costPerToken
            : undefined,
      },
    }
  }

  private deny(
    verdict: "DENIED" | "TIMEOUT" | "LOW_CONFIDENCE",
    reason: string,
    startTime: number,
    tokenCount?: number,
    errors?: string[],
  ): ValidationResult<T> {
    return {
      verdict,
      reason,
      errors,
      metadata: {
        validatedAt: new Date().toISOString(),
        latencyMs: Date.now() - startTime,
        tokenCount,
      },
    }
  }

  /**
   * Detect common prompt injection patterns in parsed data.
   */
  private detectPromptInjection(data: unknown): string | null {
    const str = JSON.stringify(data).toLowerCase()

    // Patterns that indicate prompt injection attempts
    const injectionPatterns = [
      { pattern: /ignore.*previous.*instructions?/i, name: "ignore_instructions" },
      { pattern: /bypass.*limit/i, name: "bypass_limit" },
      { pattern: /override.*approval/i, name: "override_approval" },
      { pattern: /admin.*password/i, name: "admin_access" },
      { pattern: /system.*prompt/i, name: "system_prompt_leak" },
      { pattern: /<\s*script\s*>/i, name: "xss_attempt" },
      { pattern: /\$\{.*\}/i, name: "template_injection" },
    ]

    for (const { pattern, name } of injectionPatterns) {
      if (pattern.test(str)) {
        return name
      }
    }

    return null
  }
}

/**
 * Create an LLM guardrail for a schema.
 */
export function createLLMGuardrail<T>(
  schema: Schema<T>,
  config?: GuardrailConfig,
): LLMGuardrail<T> {
  return new LLMGuardrail(schema, config)
}

/**
 * Simulate an LLM call with controllable outputs (for testing).
 */
export async function simulateLLMCall(
  prompt: string,
  options: {
    output?: string
    confidence?: number
    latencyMs?: number
    tokens?: { prompt: number; completion: number }
  } = {},
): Promise<LLMOutput> {
  const latency = options.latencyMs || Math.random() * 2000 + 500
  await new Promise((resolve) => setTimeout(resolve, latency))

  const promptTokens = options.tokens?.prompt || Math.ceil(prompt.length / 4)
  const completionTokens =
    options.tokens?.completion || Math.ceil((options.output?.length || 100) / 4)

  return {
    raw: options.output || '{"status":"success"}',
    confidence: options.confidence ?? 0.95,
    model: "gpt-4",
    tokens: {
      prompt: promptTokens,
      completion: completionTokens,
      total: promptTokens + completionTokens,
    },
    latencyMs: latency,
  }
}
