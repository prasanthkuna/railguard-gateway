/**
 * Prometheus metrics for Railguard payment operations.
 *
 * Exposes /metrics endpoint in Prometheus text format.
 * Metrics include:
 * - railguard_payment_decision_total (counter)
 * - railguard_payment_outcome_total (counter)
 * - railguard_unknown_execution_count (gauge)
 * - railguard_reconciliation_age_seconds (histogram)
 */

export interface Counter {
  inc(labels?: Record<string, string>, value?: number): void
}

export interface Gauge {
  set(value: number, labels?: Record<string, string>): void
  inc(labels?: Record<string, string>, value?: number): void
  dec(labels?: Record<string, string>, value?: number): void
}

export interface Histogram {
  observe(value: number, labels?: Record<string, string>): void
}

class InMemoryCounter implements Counter {
  private values = new Map<string, number>()

  constructor(private name: string) {}

  inc(labels?: Record<string, string>, value = 1) {
    const key = this.labelKey(labels)
    this.values.set(key, (this.values.get(key) || 0) + value)
  }

  private labelKey(labels?: Record<string, string>): string {
    if (!labels) return ""
    return Object.entries(labels)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}="${v}"`)
      .join(",")
  }

  format(): string {
    const lines: string[] = [`# TYPE ${this.name} counter`]
    for (const [labels, value] of this.values.entries()) {
      const labelStr = labels ? `{${labels}}` : ""
      lines.push(`${this.name}${labelStr} ${value}`)
    }
    return lines.join("\n")
  }
}

class InMemoryGauge implements Gauge {
  private values = new Map<string, number>()

  constructor(private name: string) {}

  set(value: number, labels?: Record<string, string>) {
    const key = this.labelKey(labels)
    this.values.set(key, value)
  }

  inc(labels?: Record<string, string>, value = 1) {
    const key = this.labelKey(labels)
    this.values.set(key, (this.values.get(key) || 0) + value)
  }

  dec(labels?: Record<string, string>, value = 1) {
    const key = this.labelKey(labels)
    this.values.set(key, (this.values.get(key) || 0) - value)
  }

  private labelKey(labels?: Record<string, string>): string {
    if (!labels) return ""
    return Object.entries(labels)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}="${v}"`)
      .join(",")
  }

  format(): string {
    const lines: string[] = [`# TYPE ${this.name} gauge`]
    for (const [labels, value] of this.values.entries()) {
      const labelStr = labels ? `{${labels}}` : ""
      lines.push(`${this.name}${labelStr} ${value}`)
    }
    return lines.join("\n")
  }
}

class InMemoryHistogram implements Histogram {
  private buckets = [0.1, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300, 600]
  private counts = new Map<string, number[]>()
  private sums = new Map<string, number>()
  private totals = new Map<string, number>()

  constructor(private name: string) {}

  observe(value: number, labels?: Record<string, string>) {
    const key = this.labelKey(labels)

    // Initialize buckets if first observation for this label set
    if (!this.counts.has(key)) {
      this.counts.set(key, new Array(this.buckets.length + 1).fill(0))
      this.sums.set(key, 0)
      this.totals.set(key, 0)
    }

    // Update sum and count
    this.sums.set(key, (this.sums.get(key) || 0) + value)
    this.totals.set(key, (this.totals.get(key) || 0) + 1)

    // Update buckets
    const bucketCounts = this.counts.get(key)
    if (bucketCounts) {
      for (let i = 0; i < this.buckets.length; i++) {
        if (value <= this.buckets[i]) {
          bucketCounts[i]++
        }
      }
      bucketCounts[this.buckets.length]++ // +Inf bucket
    }
  }

  private labelKey(labels?: Record<string, string>): string {
    if (!labels) return ""
    return Object.entries(labels)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}="${v}"`)
      .join(",")
  }

  format(): string {
    const lines: string[] = [`# TYPE ${this.name} histogram`]

    for (const [labels, bucketCounts] of this.counts.entries()) {
      const labelPrefix = labels ? `{${labels}` : "{"
      const sum = this.sums.get(labels) || 0
      const count = this.totals.get(labels) || 0

      // Bucket lines
      for (let i = 0; i < this.buckets.length; i++) {
        const le = this.buckets[i]
        lines.push(`${this.name}_bucket${labelPrefix},le="${le}"} ${bucketCounts[i]}`)
      }
      lines.push(
        `${this.name}_bucket${labelPrefix},le="+Inf"} ${bucketCounts[this.buckets.length]}`,
      )

      // Sum and count
      const labelStr = labels ? `{${labels}}` : ""
      lines.push(`${this.name}_sum${labelStr} ${sum}`)
      lines.push(`${this.name}_count${labelStr} ${count}`)
    }

    return lines.join("\n")
  }
}

class MetricsRegistry {
  private counters = new Map<string, InMemoryCounter>()
  private gauges = new Map<string, InMemoryGauge>()
  private histograms = new Map<string, InMemoryHistogram>()

  counter(name: string): Counter {
    let counter = this.counters.get(name)
    if (!counter) {
      counter = new InMemoryCounter(name)
      this.counters.set(name, counter)
    }
    return counter
  }

  gauge(name: string): Gauge {
    let gauge = this.gauges.get(name)
    if (!gauge) {
      gauge = new InMemoryGauge(name)
      this.gauges.set(name, gauge)
    }
    return gauge
  }

  histogram(name: string): Histogram {
    let histogram = this.histograms.get(name)
    if (!histogram) {
      histogram = new InMemoryHistogram(name)
      this.histograms.set(name, histogram)
    }
    return histogram
  }

  /**
   * Format all metrics in Prometheus text format.
   */
  format(): string {
    const sections: string[] = []

    for (const counter of this.counters.values()) {
      sections.push(counter.format())
    }

    for (const gauge of this.gauges.values()) {
      sections.push(gauge.format())
    }

    for (const histogram of this.histograms.values()) {
      sections.push(histogram.format())
    }

    return `${sections.join("\n\n")}\n`
  }
}

// Global registry
const registry = new MetricsRegistry()

// Pre-defined metrics
export const paymentDecisionTotal = registry.counter("railguard_payment_decision_total")
export const paymentOutcomeTotal = registry.counter("railguard_payment_outcome_total")
export const unknownExecutionCount = registry.gauge("railguard_unknown_execution_count")
export const reconciliationAgeSeconds = registry.histogram("railguard_reconciliation_age_seconds")

/**
 * Get Prometheus metrics in text format.
 */
export function getMetrics(): string {
  return registry.format()
}

/**
 * Record a payment decision.
 */
export function recordDecision(decision: "ALLOW" | "DENY", rail: string, reason?: string) {
  paymentDecisionTotal.inc({
    decision,
    rail,
    reason: reason || "none",
  })
}

/**
 * Record a payment outcome.
 */
export function recordOutcome(
  outcome: "confirmed" | "failed" | "unknown" | "reversed",
  rail: string,
) {
  paymentOutcomeTotal.inc({
    outcome,
    rail,
  })
}

/**
 * Update the count of executions in UNKNOWN state.
 */
export function setUnknownExecutionCount(count: number, rail: string) {
  unknownExecutionCount.set(count, { rail })
}

/**
 * Record the age of a reconciliation (time from UNKNOWN → resolved).
 */
export function recordReconciliationAge(ageSeconds: number, rail: string, resolution: string) {
  reconciliationAgeSeconds.observe(ageSeconds, {
    rail,
    resolution,
  })
}
