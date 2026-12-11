import type { AuthorizationGrant } from "../authority"
/** Deferred rails — interface conformance only (not enabled in this open-source build).
 *  EVM settlement verification for Arbitrum Sepolia lives in `@railguard/settlement` (see `evidence/arbitrum-sepolia`). */
import type {
  ExecutionObservation,
  ExecutionRail,
  ExecutionSubmission,
  PreparedExecution,
  SettlementResult,
} from "../executionRail"
import type { FinancialIntent } from "../intent"

function deferredRail(name: string): ExecutionRail {
  const disabled = (): never => {
    throw new Error(`${name} rail adapter is not enabled in this open-source build`)
  }
  return {
    name,
    prepare: disabled,
    execute: disabled,
    observe: disabled,
    reconcile: disabled,
  }
}

export const createArcExecutionRail = () => deferredRail("arc")
export const createSolanaExecutionRail = () => deferredRail("solana")
export const createStellarExecutionRail = () => deferredRail("stellar")
export const createStripeExecutionRail = () => deferredRail("stripe")

/** Stub for conformance registry — reports not enabled */
export function deferredRailDescriptor(name: string) {
  return { name, enabled: false, reason: "not enabled in this open-source build" }
}

export type {
  ExecutionRail,
  PreparedExecution,
  ExecutionSubmission,
  ExecutionObservation,
  SettlementResult,
  FinancialIntent,
  AuthorizationGrant,
}
