<div align="center">

<a href="https://railguard-site.vercel.app">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/wordmark-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme/wordmark-light.svg">
    <img alt="Railguard" src="docs/assets/readme/wordmark-light.svg" height="64">
  </picture>
</a>

### AI agents can spend money. Railguard makes sure they spend it right.

Open-source guardrails between an AI agent and the wallet or payment API it controls.

[**Site**](https://railguard-site.vercel.app) · [**Demo**](https://railguard-site.vercel.app/demo) · [**Proof**](https://railguard-site.vercel.app/proof) · [**Docs**](docs/README.md) · [**Video**](https://youtu.be/L-Gss08bzR0)

[![PR Checks](https://github.com/prasanthkuna/railguard-gateway/actions/workflows/pr-checks.yml/badge.svg?branch=main)](https://github.com/prasanthkuna/railguard-gateway/actions/workflows/pr-checks.yml)
[![Testnet Evidence](https://github.com/prasanthkuna/railguard-gateway/actions/workflows/testnet-evidence.yml/badge.svg?branch=main)](https://github.com/prasanthkuna/railguard-gateway/actions/workflows/testnet-evidence.yml)
[![Proofs verified](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fprasanthkuna%2Frailguard-gateway%2Fmain%2F.github%2Fbadges%2Fproofs.json)](#proofs)
[![License: Apache-2.0](https://img.shields.io/github/license/prasanthkuna/railguard-gateway?color=5CF2B2)](LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/prasanthkuna/railguard-gateway/main?color=5CF2B2)](https://github.com/prasanthkuna/railguard-gateway/commits/main)

<br>

<a href="https://railguard-site.vercel.app/demo">
  <img src="docs/assets/readme/demo.gif" alt="Railguard blocks a payment to an unknown wallet before signing, stops a retry after a timeout, and lets an allowed payment through" width="880">
</a>

</div>

<a id="reviewer-quick-tour"></a>

## 🎯 Reviewer Quick Tour

For senior/staff payments-backend engineers reviewing this codebase:

1. **Problem & State Machine** → [`docs/STATE_MACHINE.md`](docs/STATE_MACHINE.md) — Why UNKNOWN ≠ FAILED, and how reconciliation resolves uncertain states
2. **PostgreSQL Concurrency & Locking** → [`apps/api/postgres-concurrency.integration.test.ts`](apps/api/postgres-concurrency.integration.test.ts) + [`apps/api/migrations/`](apps/api/migrations/) — Exactly-once execution under 100 parallel claims, budget reservation, `pg_advisory_xact_lock`
3. **One-Command Docker Demo** → [`docker-compose.yml`](docker-compose.yml) — Full stack with Postgres, API, migrations, and authorize → reserve → UNKNOWN → reconcile demo (run: `docker compose up`)
4. **Real Tests** → PostgreSQL integration ([`apps/api/postgres-concurrency.integration.test.ts`](apps/api/postgres-concurrency.integration.test.ts)) + LLM guardrails ([`packages/kernel/src/llm-guardrails.test.ts`](packages/kernel/src/llm-guardrails.test.ts)) — Production-grade concurrency chaos and AI agent spend validation
5. **Live Testnet Proofs** → [On-chain evidence](#proofs) — 7 testnets, committed transaction hashes, CI-verified settlement

**API Spec:** [`docs/api/openapi.yaml`](docs/api/openapi.yaml) | **Observability:** Structured JSON logs, OpenTelemetry tracing, Prometheus `/metrics` endpoint

<a id="start-here"></a>

## Why Railguard

An agent with a wallet will eventually retry a payment that already went through, overspend a shared
budget, or send money to the wrong address. Railguard sits in front of the wallet and does three things
on every payment: **check** it before signing, **watch** it after sending, and **prove** the result
from chain facts.

> **Status:** `v0.1.0-alpha`. Testnet reference implementation. Not ready for mainnet funds.

## What it stops

- **Paying twice.** Every payment gets one id before it leaves. After a timeout the state is `UNKNOWN`,
  not failed, so Railguard checks the chain before anything is sent again.
- **Going over budget.** Money is reserved before it is sent. Two agents sharing 100 USDC cannot both
  spend 80.
- **Wrong recipient.** Approval is bound to recipient, asset, amount and network. If any field changes,
  Railguard blocks it before the wallet is asked to sign.

<a id="lifecycle"></a>

## How it works

```mermaid
flowchart LR
  A([Agent asks to pay]) --> C{"<b>1 · Check</b><br/>policy, allow list,<br/>budget reserved"}
  C -- blocked --> X["Refused with a reason<br/>wallet never signs"]
  C -- allowed --> W["<b>2 · Watch</b><br/>sent once with one id<br/>timeout = UNKNOWN"]
  W --> P["<b>3 · Prove</b><br/>matched on chain<br/>signed receipt"]
  classDef ok fill:#0d1115,stroke:#5CF2B2,color:#F2F5F7
  classDef bad fill:#0d1115,stroke:#ff6b6b,color:#F2F5F7
  class C,W,P ok
  class X bad
```

A signature or a broadcast is not proof. A payment is only final after Railguard matches it against
the chain (or the payment provider) and writes a receipt. More detail:
[ARCHITECTURE.md](docs/ARCHITECTURE.md) and [STATE_MACHINE.md](docs/STATE_MACHINE.md).

<a id="quick-start"></a>

## Quickstart

Needs [Bun](https://bun.sh) 1.3 or newer.

```bash
git clone https://github.com/prasanthkuna/railguard-gateway.git
cd railguard-gateway
bun install

# full unit suite, no keys needed
bun run test

# lost response -> retry blocked -> exactly one transfer
bun test packages/kernel/src/adapters/airwallex

# verify a live Base Sepolia USDC transfer from chain facts
bun run testnet-evidence

# the site, on http://localhost:3001
bun run dev:site
```

Running the full API locally needs the [Encore CLI](https://encore.dev/docs/install): `encore run`
(see [INTEGRATION.md](docs/INTEGRATION.md)).

<a id="verified-rails"></a>

## Proofs

Every row is built from a file in [`evidence/`](evidence) by
[`scripts/readme-proofs.ts`](scripts/readme-proofs.ts). Click through to check it yourself on the explorer.

<!-- PROOFS:START -->
<!-- Generated by scripts/readme-proofs.ts from evidence/. Do not edit by hand. -->

| Chain / rail | What was proven | Status | Tx / explorer | Date |
| --- | --- | --- | --- | --- |
| [Arbitrum Sepolia](https://railguard-site.vercel.app/proof/arbitrum-sepolia) | 0.01 USDC external-wallet transfer matched on chain | ✅ Settlement verified | [`0x243e…608d`](https://sepolia.arbiscan.io/tx/0x243ec1e8eb6a992a85a035af11edd5ff70d78e3b84e7eb6c78ab5badc409608d) | 2026-09-30 |
| [Arbitrum Sepolia](https://github.com/prasanthkuna/railguard-gateway/tree/main/evidence/arbitrum-sepolia-hook) | 3 Railguard hook contracts deployed, source verified on Arbiscan and Sourcify | ✅ Source verified | [`0x7568…965E`](https://sepolia.arbiscan.io/address/0x756829c3ab0eB02b22fe4D7C9E35252A9738965E#code) | 2026-10-23 |
| [Stellar Soroban](https://railguard-site.vercel.app/proof/stellar-testnet) | Policy contract paid 1.25 USDC once, rejected 5 bad calls (replay, wrong recipient, overspend) | ✅ CONFIRMED | [`2e8c13…8353`](https://stellar.expert/explorer/testnet/tx/2e8c13fab4feb88a451ec617dc9c5a129a600e7e6dc62c1868d67336702f8353) | 2026-10-23 |
| [Stellar testnet](https://railguard-site.vercel.app/proof/stellar-testnet) | 1 XLM payment confirmed from Horizon facts | ✅ CONFIRMED | [`3dc322…e437`](https://stellar.expert/explorer/testnet/tx/3dc3225844f711f9f96ead65690d224b7ccfd616d1da5387df6bfc63bfb8e437) | 2026-10-04 |
| [Monad testnet](https://railguard-site.vercel.app/proof/monad-testnet) | 1 USDC transfer matched from receipt logs | ✅ CONFIRMED | [`0x1cbd…aab2`](https://testnet.monadvision.com/tx/0x1cbd46100de39c60d88d8d7ee7a1dc66cf2c9c16956ebb403b69c1751b98aab2) | 2026-10-04 |
| [Metal testnet](https://railguard-site.vercel.app/proof/metal-testnet) | 3 agents under on-chain limits: over-cap buy refused, duplicate payout blocked | ✅ CONFIRMED | [`0x9139…b875`](https://testnet.metalntwx.com/tx/0x9139ec9ee4ca8462e6aa5898171ec14ec3376a24d5fd9a0c707846835b4bb875) | 2026-10-23 |
| [Airwallex sandbox](https://prebroadcast.vercel.app/incidents) | Create response lost, 1 retry blocked, exactly 1 transfer (fake money) | ✅ CONFIRMED | [`chaos-live.json`](https://github.com/prasanthkuna/railguard-gateway/blob/main/evidence/airwallex-sandbox/chaos-live.json) | 2026-10-22 |
| Base Sepolia | Reference execution path via CDP (no committed transaction evidence yet) | [![Testnet Evidence](https://github.com/prasanthkuna/railguard-gateway/actions/workflows/testnet-evidence.yml/badge.svg?branch=main)](https://github.com/prasanthkuna/railguard-gateway/actions/workflows/testnet-evidence.yml) | latest run | live |

<sub>7 of 7 committed proofs verified from files in [`evidence/`](evidence). Regenerated by [readme-proofs](.github/workflows/readme-proofs.yml).</sub>
<!-- PROOFS:END -->

Public proof pages: [railguard-site.vercel.app/proof](https://railguard-site.vercel.app/proof). They
separate what Railguard executed from what it independently verified.

## Use it

**SDK**

```ts
import { RailguardClient, check, createClientFromEnv } from "@railguard/sdk"

const client = new RailguardClient(createClientFromEnv())
const result = await check(client, intent) // "ALLOW" or "DENY", with a reason and budget reservation
if (result.decision === "DENY") throw new Error("Blocked by Railguard")
```

**CLI** `bun run railguard --help` (`scan`, `protect`, `status`, `receipts`).
**MCP** `bun run railguard:mcp` for Cursor, Claude and other agent tools.
Setup for all three: [INTEGRATION.md](docs/INTEGRATION.md).

## Repo layout

```text
apps/api         Gateway API (Encore): authorize, reserve, execute, reconcile, receipts
apps/site        Public site and proof pages (Next.js)
apps/operator    Signed-in operator console
packages/        kernel, policy, settlement, reconciliation, sdk, cli, mcp, adapters
contracts/       EVM hook contracts and the Soroban policy contract
evidence/        Committed proof files behind the table above
labs/            Live labs (Metal Kit 11, failure suite)
docs/            Architecture, integration guides, judge paths
```

## Docs

| | |
| --- | --- |
| [Architecture](docs/ARCHITECTURE.md) | Runtime and payment lifecycle |
| [State machine](docs/STATE_MACHINE.md) · [Invariants](docs/INVARIANTS.md) | The rules that keep money safe |
| [Integration](docs/INTEGRATION.md) | SDK, CLI, MCP and rails |
| [Components](docs/COMPONENTS.md) | What lives where |
| [Judge paths](docs/JUDGE_PATHS.md) | Step-by-step reviewer walkthroughs |
| [ecosystems.yaml](docs/ecosystems.yaml) | Machine-readable list of supported rails |

## Related repositories

- [railguard-protocol](https://github.com/prasanthkuna/railguard-protocol): core, SignGate and contracts
- [agent-payment-failure-lab](https://github.com/prasanthkuna/agent-payment-failure-lab): Failure Lab and Failure Atlas
- [x402-guard](https://github.com/prasanthkuna/x402-guard): x402 policy adapter

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md), then run
`bun run lint && bun run test` before opening a PR.

## Security

Please report vulnerabilities privately to **prasanthkuna@gmail.com**, not in public issues. See
[SECURITY.md](SECURITY.md).

## License

[Apache-2.0](LICENSE). Copyright 2026 Prasanth Kuna.

---

<div align="center">

Built by **Prasanth Kuna** ·
[About](https://railguard-site.vercel.app/about) ·
[LinkedIn](https://www.linkedin.com/in/prasanth-kuna-1463631b3) ·
[X](https://x.com/prasanth_kuna)

</div>
