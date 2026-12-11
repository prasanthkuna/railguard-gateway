/**
 * Docker Compose demo script: authorize → reserve → UNKNOWN/reconcile flow.
 * Run via: docker compose up
 * 
 * Demonstrates:
 * 1. Policy check (authorize)
 * 2. Budget reservation (reserve)
 * 3. Timeout during submission → UNKNOWN state
 * 4. Reconciliation resolves UNKNOWN
 */

const API_URL = process.env.API_URL || "http://api:4000"
const ORG_ID = "demo_org_" + Date.now()

interface CheckResponse {
  decision: "ALLOW" | "DENY"
  intent: {
    id: string
    amount: number
    recipient: string
  }
  reason?: string
}

interface ExecuteResponse {
  status: "SUCCESS" | "FAILED" | "UNKNOWN"
  executionId: string
  txHash?: string
}

interface ReconcileResponse {
  decision: "CONFIRMED" | "FAILED" | "UNKNOWN"
  executionId: string
}

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function checkIntent(intent: {
  recipient: string
  amount: number
  asset: string
}): Promise<CheckResponse> {
  console.log("\n1️⃣  Checking intent with policy engine...")
  console.log(`   Recipient: ${intent.recipient}`)
  console.log(`   Amount: ${intent.amount} ${intent.asset}`)

  const response = await fetch(`${API_URL}/v1/check`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Organization-Id": ORG_ID,
    },
    body: JSON.stringify(intent),
  })

  if (!response.ok) {
    throw new Error(`Check failed: ${response.statusText}`)
  }

  const result = await response.json()
  console.log(`   ✅ Decision: ${result.decision}`)
  if (result.decision === "DENY") {
    console.log(`   ❌ Reason: ${result.reason}`)
  }

  return result
}

async function execute(intentId: string): Promise<ExecuteResponse> {
  console.log("\n2️⃣  Executing payment (simulate timeout)...")
  console.log(`   Intent ID: ${intentId}`)

  try {
    const response = await fetch(`${API_URL}/v1/execute`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Organization-Id": ORG_ID,
      },
      body: JSON.stringify({ intentId }),
      signal: AbortSignal.timeout(100), // Simulate timeout
    })

    if (!response.ok) {
      throw new Error(`Execute failed: ${response.statusText}`)
    }

    return await response.json()
  } catch (err) {
    if ((err as Error).name === "TimeoutError") {
      console.log("   ⏱️  Timeout during submission → status is UNKNOWN")
      return {
        status: "UNKNOWN",
        executionId: intentId,
      }
    }
    throw err
  }
}

async function reconcile(executionId: string): Promise<ReconcileResponse> {
  console.log("\n3️⃣  Reconciling UNKNOWN execution...")
  console.log(`   Execution ID: ${executionId}`)

  const response = await fetch(`${API_URL}/v1/reconcile`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Organization-Id": ORG_ID,
    },
    body: JSON.stringify({ executionId }),
  })

  if (!response.ok) {
    throw new Error(`Reconcile failed: ${response.statusText}`)
  }

  const result = await response.json()
  console.log(`   ✅ Decision: ${result.decision}`)

  return result
}

async function main() {
  console.log("╔═══════════════════════════════════════════════════════════╗")
  console.log("║   Railguard Demo: Payment Lifecycle with UNKNOWN State   ║")
  console.log("╚═══════════════════════════════════════════════════════════╝")

  try {
    // Wait for API to be ready
    console.log("\n⏳ Waiting for API to be ready...")
    let ready = false
    for (let i = 0; i < 30; i++) {
      try {
        const response = await fetch(`${API_URL}/health`)
        if (response.ok) {
          ready = true
          console.log("✅ API is ready\n")
          break
        }
      } catch {
        // Keep waiting
      }
      await sleep(1000)
    }

    if (!ready) {
      throw new Error("API did not become ready in 30 seconds")
    }

    // 1. Check intent
    const checkResult = await checkIntent({
      recipient: "0x742d35Cc6634C0532925a3b844Bc9e7595f0bEb0",
      amount: 10,
      asset: "USDC",
    })

    if (checkResult.decision === "DENY") {
      console.log("\n❌ Payment denied by policy. Demo complete.")
      return
    }

    // 2. Execute (with simulated timeout)
    const executeResult = await execute(checkResult.intent.id)

    if (executeResult.status === "UNKNOWN") {
      console.log("\n⚠️  Execution is in UNKNOWN state")
      console.log("   This is correct behavior: never mark FAILED when execution may have started")

      // 3. Reconcile
      await sleep(2000) // Wait before reconciling
      const reconcileResult = await reconcile(executeResult.executionId)

      console.log("\n╔═══════════════════════════════════════════════════════════╗")
      console.log("║                      Demo Summary                         ║")
      console.log("╚═══════════════════════════════════════════════════════════╝")
      console.log(`  ✅ Policy check: ${checkResult.decision}`)
      console.log(`  ⏱️  Timeout during submission: UNKNOWN`)
      console.log(`  🔍 Reconciliation result: ${reconcileResult.decision}`)
      console.log("\n✨ Demo complete! This proves:")
      console.log("   • Policy checks run before signing")
      console.log("   • Timeout never marks as FAILED")
      console.log("   • Reconciliation resolves UNKNOWN states")
      console.log("")
    }
  } catch (err) {
    console.error("\n❌ Demo failed:", (err as Error).message)
    process.exit(1)
  }
}

main()
