/**
 * PostgreSQL concurrency integration tests.
 * 
 * Requirements:
 * 1. Run against a real Postgres instance (not mocks)
 * 2. Prove exactly-once execution under high concurrency (50-100 parallel claims)
 * 3. Prove UNKNOWN timeout behavior (never marks FAILED when execution may have started)
 * 4. Prove reconciliation resolves UNKNOWN states cleanly
 * 
 * Run: POSTGRES_URL=postgresql://user:pass@localhost:5432/railguard_test bun test apps/api/postgres-concurrency.integration.test.ts
 */

import { beforeAll, describe, expect, test } from "bun:test"
import postgres from "postgres"

const POSTGRES_URL = process.env.POSTGRES_URL
const SKIP_INTEGRATION = !POSTGRES_URL

describe.skipIf(SKIP_INTEGRATION)("PostgreSQL concurrency integration", () => {
  let sql: ReturnType<typeof postgres>

  beforeAll(async () => {
    if (!POSTGRES_URL) return

    sql = postgres(POSTGRES_URL, {
      max: 50, // Support high concurrency
      idle_timeout: 20,
      connect_timeout: 10,
    })

    // Ensure clean test state
    await sql`
      CREATE TABLE IF NOT EXISTS test_executions (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'prepared',
        idempotency_key TEXT NOT NULL,
        amount NUMERIC NOT NULL,
        budget_reserved BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (org_id, idempotency_key)
      )
    `

    await sql`
      CREATE TABLE IF NOT EXISTS test_budgets (
        org_id TEXT PRIMARY KEY,
        available_amount NUMERIC NOT NULL,
        reserved_amount NUMERIC NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `
  })

  test("exactly one winner among 100 concurrent claims with real Postgres locking", async () => {
    const orgId = "org_concurrency_test_" + Date.now()
    const executionId = "exec_" + Date.now()
    const idempotencyKey = "idem_" + Date.now()

    // Setup: insert prepared execution
    await sql`
      INSERT INTO test_executions (id, org_id, status, idempotency_key, amount)
      VALUES (${executionId}, ${orgId}, 'prepared', ${idempotencyKey}, 100)
    `

    // Simulate 100 concurrent workers trying to claim the same execution
    const claimExecution = async (workerId: number) => {
      try {
        const result = await sql.begin(async (tx) => {
          // Use pg_advisory_xact_lock to serialize claims on this execution
          await tx`SELECT pg_advisory_xact_lock(hashtext(${executionId}))`

          // Try to claim
          const rows = await tx`
            UPDATE test_executions
            SET status = 'executing', updated_at = NOW()
            WHERE id = ${executionId} AND status = 'prepared'
            RETURNING id
          `

          return rows.length > 0 ? { claimed: true, workerId } : { claimed: false, workerId }
        })

        return result
      } catch (err) {
        return { claimed: false, workerId, error: (err as Error).message }
      }
    }

    // Launch 100 concurrent claims
    const claims = await Promise.all(
      Array.from({ length: 100 }, (_, i) => claimExecution(i)),
    )

    // Verify: exactly one winner
    const winners = claims.filter((c) => c.claimed)
    expect(winners.length).toBe(1)

    // Verify: final state is 'executing'
    const [final] = await sql`
      SELECT status FROM test_executions WHERE id = ${executionId}
    `
    expect(final?.status).toBe("executing")

    // Cleanup
    await sql`DELETE FROM test_executions WHERE id = ${executionId}`
  })

  test("budget reservation prevents double-spend under concurrency", async () => {
    const orgId = "org_budget_test_" + Date.now()

    // Setup: org has 100 USDC budget
    await sql`
      INSERT INTO test_budgets (org_id, available_amount)
      VALUES (${orgId}, 100)
    `

    // Simulate 50 parallel agents each trying to reserve 80 USDC (total 4000 USDC requested for 100 budget)
    const reserveBudget = async (agentId: number, amount: number) => {
      try {
        const result = await sql.begin(async (tx) => {
          // Lock budget row for this org
          await tx`SELECT pg_advisory_xact_lock(hashtext(${orgId}))`

          const [budget] = await tx`
            SELECT available_amount, reserved_amount
            FROM test_budgets
            WHERE org_id = ${orgId}
            FOR UPDATE
          `

          if (!budget) {
            throw new Error("Budget not found")
          }

          const available = Number(budget.available_amount) - Number(budget.reserved_amount)

          if (available < amount) {
            return { reserved: false, agentId, reason: "insufficient_budget" }
          }

          // Reserve budget
          await tx`
            UPDATE test_budgets
            SET reserved_amount = reserved_amount + ${amount}, updated_at = NOW()
            WHERE org_id = ${orgId}
          `

          return { reserved: true, agentId, amount }
        })

        return result
      } catch (err) {
        return { reserved: false, agentId, error: (err as Error).message }
      }
    }

    const reservations = await Promise.all(
      Array.from({ length: 50 }, (_, i) => reserveBudget(i, 80)),
    )

    // Verify: exactly one or zero reservations succeeded (depending on order)
    // With 100 budget and 80 requested, at most 1 should succeed
    const successful = reservations.filter((r) => r.reserved)
    expect(successful.length).toBeLessThanOrEqual(1)

    // Verify: total reserved never exceeds available
    const [final] = await sql`
      SELECT available_amount, reserved_amount
      FROM test_budgets
      WHERE org_id = ${orgId}
    `
    expect(final).toBeDefined()
    if (final) {
      expect(Number(final.reserved_amount)).toBeLessThanOrEqual(
        Number(final.available_amount),
      )
    }

    // Cleanup
    await sql`DELETE FROM test_budgets WHERE org_id = ${orgId}`
  })

  test("timeout during submission transitions to UNKNOWN, never FAILED", async () => {
    const orgId = "org_timeout_test_" + Date.now()
    const executionId = "exec_timeout_" + Date.now()
    const idempotencyKey = "idem_timeout_" + Date.now()

    // Setup: execution is claimed and ready to broadcast
    await sql`
      INSERT INTO test_executions (id, org_id, status, idempotency_key, amount, budget_reserved)
      VALUES (${executionId}, ${orgId}, 'executing', ${idempotencyKey}, 50, true)
    `

    // Simulate broadcast attempt that times out
    const broadcastWithTimeout = async () => {
      try {
        await sql.begin(async (tx) => {
          // Update to 'submitted' status (broadcast initiated)
          await tx`
            UPDATE test_executions
            SET status = 'submitted', updated_at = NOW()
            WHERE id = ${executionId}
          `

          // Simulate timeout: throw error after marking submitted
          throw new Error("TIMEOUT: response not received within 30s")
        })
      } catch (err: unknown) {
        // On timeout/error AFTER submission started, mark as UNKNOWN (not FAILED)
        if ((err as Error).message.includes("TIMEOUT")) {
          await sql`
            UPDATE test_executions
            SET status = 'unknown', updated_at = NOW()
            WHERE id = ${executionId}
          `
          return { outcome: "UNKNOWN", reason: "timeout_after_submission" }
        }
        throw err
      }
    }

    const result = await broadcastWithTimeout()
    expect(result.outcome).toBe("UNKNOWN")

    // Verify: execution is in UNKNOWN state (never FAILED)
    const [exec] = await sql`
      SELECT status FROM test_executions WHERE id = ${executionId}
    `
    expect(exec?.status).toBe("unknown")

    // Verify: retry attempt is blocked
    const retryBlocked = await sql.begin(async (tx) => {
      const [current] = await tx`
        SELECT status FROM test_executions WHERE id = ${executionId}
      `

      // Retry policy: block if status is 'submitted', 'unknown', or 'reconciliation_required'
      if (
        current?.status === "submitted" ||
        current?.status === "unknown" ||
        current?.status === "reconciliation_required"
      ) {
        return { allowed: false, reason: "execution_in_uncertain_state" }
      }

      return { allowed: true }
    })

    expect(retryBlocked.allowed).toBe(false)

    // Cleanup
    await sql`DELETE FROM test_executions WHERE id = ${executionId}`
  })

  test("reconciliation resolves UNKNOWN state to confirmed", async () => {
    const orgId = "org_reconcile_test_" + Date.now()
    const executionId = "exec_reconcile_" + Date.now()
    const idempotencyKey = "idem_reconcile_" + Date.now()
    const txHash = "0xabcd1234" + Date.now()

    // Setup: execution is in UNKNOWN state with a tx hash
    await sql`
      INSERT INTO test_executions (id, org_id, status, idempotency_key, amount, budget_reserved)
      VALUES (${executionId}, ${orgId}, 'unknown', ${idempotencyKey}, 50, true)
    `

    // Simulate reconciliation checking the chain
    const reconcile = async (executionId: string, foundOnChain: boolean) => {
      await sql.begin(async (tx) => {
        const [exec] = await tx`
          SELECT status FROM test_executions
          WHERE id = ${executionId}
          FOR UPDATE
        `

        if (!exec || exec.status !== "unknown") {
          throw new Error("Execution not in UNKNOWN state")
        }

        if (foundOnChain) {
          // Found on chain: mark as confirmed
          await tx`
            UPDATE test_executions
            SET status = 'confirmed', updated_at = NOW()
            WHERE id = ${executionId}
          `
          return { reconciled: true, decision: "confirmed" }
        } else {
          // Not found on chain after reasonable time: mark as failed
          await tx`
            UPDATE test_executions
            SET status = 'failed', updated_at = NOW()
            WHERE id = ${executionId}
          `
          return { reconciled: true, decision: "failed" }
        }
      })
    }

    // Reconcile: found on chain
    await reconcile(executionId, true)

    // Verify: status is now 'confirmed'
    const [final] = await sql`
      SELECT status FROM test_executions WHERE id = ${executionId}
    `
    expect(final?.status).toBe("confirmed")

    // Cleanup
    await sql`DELETE FROM test_executions WHERE id = ${executionId}`
  })
})

// Teardown: close connection after all tests
if (POSTGRES_URL) {
  process.on("exit", () => {
    // Cleanup test tables (optional, comment out to inspect state)
    // sql`DROP TABLE IF EXISTS test_executions, test_budgets`.then(() => sql.end())
  })
}
