/**
 * Structured JSON logging with correlation IDs for payment lifecycle tracing.
 * 
 * Usage:
 *   const log = createLogger({ service: "api", requestId: req.id })
 *   log.info("payment_authorized", { executionId, amount })
 */

export interface LogContext {
  service: string
  requestId?: string
  executionId?: string
  organizationId?: string
  [key: string]: unknown
}

export type LogLevel = "debug" | "info" | "warn" | "error"

export interface LogEntry {
  timestamp: string
  level: LogLevel
  message: string
  context: LogContext
  data?: Record<string, unknown>
}

export interface Logger {
  debug(message: string, data?: Record<string, unknown>): void
  info(message: string, data?: Record<string, unknown>): void
  warn(message: string, data?: Record<string, unknown>): void
  error(message: string, error?: Error, data?: Record<string, unknown>): void
}

class StructuredLogger implements Logger {
  constructor(private baseContext: LogContext) {}

  private log(level: LogLevel, message: string, data?: Record<string, unknown>, error?: Error) {
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      message,
      context: this.baseContext,
      data,
    }

    if (error) {
      entry.data = {
        ...entry.data,
        error: {
          message: error.message,
          stack: error.stack,
          name: error.name,
        },
      }
    }

    // Write to stdout as JSON (parseable by log aggregators)
    console.log(JSON.stringify(entry))
  }

  debug(message: string, data?: Record<string, unknown>) {
    this.log("debug", message, data)
  }

  info(message: string, data?: Record<string, unknown>) {
    this.log("info", message, data)
  }

  warn(message: string, data?: Record<string, unknown>) {
    this.log("warn", message, data)
  }

  error(message: string, error?: Error, data?: Record<string, unknown>) {
    this.log("error", message, data, error)
  }

  /**
   * Create a child logger with additional context.
   */
  child(additionalContext: Partial<LogContext>): Logger {
    return new StructuredLogger({
      ...this.baseContext,
      ...additionalContext,
    })
  }
}

/**
 * Create a structured logger with base context.
 */
export function createLogger(context: LogContext): Logger {
  return new StructuredLogger(context)
}

/**
 * Generate a unique request ID for correlation.
 */
export function generateRequestId(): string {
  return `req_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`
}
