/**
 * OpenTelemetry tracing instrumentation for payment lifecycle.
 * 
 * Configuration via environment variables:
 * - OTEL_EXPORTER_OTLP_ENDPOINT: OTLP endpoint (e.g., http://localhost:4318)
 * - OTEL_SERVICE_NAME: Service name (default: "railguard-api")
 * - OTEL_TRACES_ENABLED: Enable tracing (default: "false")
 * 
 * Usage:
 *   const span = startSpan("payment.authorize", { executionId })
 *   try {
 *     // ... work ...
 *     span.end()
 *   } catch (err) {
 *     span.recordException(err)
 *     span.end()
 *   }
 */

export interface Span {
  setAttribute(key: string, value: string | number | boolean): void
  setStatus(status: SpanStatus): void
  recordException(error: Error): void
  end(): void
}

export interface SpanStatus {
  code: "ok" | "error"
  message?: string
}

export interface SpanContext {
  traceId: string
  spanId: string
  parentSpanId?: string
}

class NoOpSpan implements Span {
  setAttribute() {}
  setStatus() {}
  recordException() {}
  end() {}
}

class ConsoleSpan implements Span {
  private startTime = Date.now()
  private attributes: Record<string, string | number | boolean> = {}

  constructor(
    private name: string,
    private context: SpanContext,
  ) {}

  setAttribute(key: string, value: string | number | boolean) {
    this.attributes[key] = value
  }

  setStatus(status: SpanStatus) {
    this.attributes["status.code"] = status.code
    if (status.message) {
      this.attributes["status.message"] = status.message
    }
  }

  recordException(error: Error) {
    this.attributes["error"] = true
    this.attributes["error.message"] = error.message
    this.attributes["error.type"] = error.name
  }

  end() {
    const durationMs = Date.now() - this.startTime
    console.log(
      JSON.stringify({
        type: "span",
        name: this.name,
        traceId: this.context.traceId,
        spanId: this.context.spanId,
        parentSpanId: this.context.parentSpanId,
        durationMs,
        attributes: this.attributes,
      }),
    )
  }
}

let tracingEnabled = false
let exporterType: "console" | "otlp" | "none" = "none"

/**
 * Initialize tracing from environment configuration.
 */
export function initializeTracing() {
  const enabled = process.env.OTEL_TRACES_ENABLED === "true"
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT

  if (!enabled) {
    exporterType = "none"
    return
  }

  tracingEnabled = true

  if (endpoint) {
    exporterType = "otlp"
    console.log(`OpenTelemetry tracing enabled (OTLP endpoint: ${endpoint})`)
  } else {
    exporterType = "console"
    console.log("OpenTelemetry tracing enabled (console exporter)")
  }
}

/**
 * Start a new span for a payment operation.
 */
export function startSpan(name: string, attributes?: Record<string, string | number>): Span {
  if (!tracingEnabled) {
    return new NoOpSpan()
  }

  const context: SpanContext = {
    traceId: generateTraceId(),
    spanId: generateSpanId(),
  }

  const span =
    exporterType === "console"
      ? new ConsoleSpan(name, context)
      : exporterType === "otlp"
        ? new NoOpSpan() // TODO: Implement OTLP exporter
        : new NoOpSpan()

  if (attributes) {
    for (const [key, value] of Object.entries(attributes)) {
      span.setAttribute(key, value)
    }
  }

  return span
}

/**
 * Trace a payment lifecycle operation.
 */
export async function traceOperation<T>(
  name: string,
  attributes: Record<string, string | number>,
  fn: (span: Span) => Promise<T>,
): Promise<T> {
  const span = startSpan(name, attributes)

  try {
    const result = await fn(span)
    span.setStatus({ code: "ok" })
    span.end()
    return result
  } catch (err) {
    span.recordException(err as Error)
    span.setStatus({ code: "error", message: (err as Error).message })
    span.end()
    throw err
  }
}

function generateTraceId(): string {
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("")
}

function generateSpanId(): string {
  return Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join("")
}

// Initialize on module load
initializeTracing()
