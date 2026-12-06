# MAVERICK AEGIS — STRATEGIC COMMAND
> Independent, cinematic intelligence and resilience overlay for Maverick. Initial implementation uses **only synthetic data** and has **no production access**.

## What is implemented
- Responsive black-and-gold Mission Control with six interactive views: command overview, resilience laboratory, intelligence atlas, digital twin, governance, forensic black box.
- Deterministic local event model with eight fault scenarios.
- Two simulated independent approvals before bounded containment; a distinct verification step is required for recovery.
- Fail-closed NDA demonstration, tenant-boundary denial scenario, explicit database write-pause, and overlay independence.
- Stale-recovery-plan rejection, reproducible replay and JSON evidence export.
- Digital twin scenario-volume calculator (planning estimates only).
- 15 proposed intelligence engines clearly labeled as roadmap, not deployed.
- Dependency-free Node.js verification suite and GitHub Actions CI.

## Run
Open `index.html` in a browser. All assets are local. No API keys, server, database, or network required.

Run tests with `node --test tests.js` (Node 20+; CI uses Node 22).

## Security and limits
This project is **public** as currently configured on GitHub. Do not commit real broker data, deal coordinates, invitation keys, credentials, customer documents, or internal architecture secrets. Lab roles are UI controls, not real authenticated identities. The local journal is not immutable. There are no production integrations, real infrastructure probes or live benchmark claims.

## Production integration invariants
1. Core owns canonical identity, visibility, NDA, and write paths. No synchronous dependency on AEGIS.
2. Read projections must be tenant-scoped, policy-filtered, revocation-aware and freshness-labeled.
3. Event adapters require schema version, idempotency, source revision, observed and occurred timestamps, and replay/reconciliation.
4. All consequential writes require a separately authorized gateway with bounded scopes, expiring approvals, independent executor and postcondition verification.
5. AI output is never authorization evidence.
6. AEGIS fails safely and independently. Disable all experimental capabilities without affecting Maverick Core.

## Future milestones
- Real integration inventory and access contracts (requires Maverick repository access and review).
- Isolated read-only connector and redacted telemetry.
- Staging recovery drills, synthetic avatar browser automation and load baselines.
- Policy-aware graph and source provenance.
- Independently evaluated intelligence agents in shadow mode.

## Sovereign kernel and local Observatory (V2)
Requires Node 22. From repository root:
```sh
node observatory/server.js --demo
```
Open http://127.0.0.1:8765/observatory/ locally. The read-only loopback server runs actual trusted subprocess cells; `--thread` selects the thread backend. `--demo` runs a finite, explicitly synthetic sequence of observations, injected faults, no-quorum rejection and retries. Without it the runtime starts unobserved. The page polls actual state and clears current metrics if disconnected or paused. The original static Mission Control still works independently. No real client data, authentication, external endpoint, or production permissions. Do not expose this server beyond loopback.

Run all tests:
```sh
node --test tests.js assurance/*.test.js kernel/*.test.js observatory/*.test.js
```
See docs/PHOENIX.md, docs/HYPERVISOR.md and docs/OBSERVATORY.md for scope, measured evidence and limitations. Linux CI also builds the independent Rust qualification watchdog.

### Temporal Observatory and durable qualification
Use the retained-sequence selector in the Kernel Observatory to inspect verified historical state without changing the runtime. Optional Phoenix persistence:"wal" uses an incremental synchronized journal (see docs/PALIMPSEST.md). Experimental WebAssembly predicates and bounded scheduling are documented in docs/METABOLISM.md. CI publishes a fixed evidence manifest and an ephemeral demonstration verification key; independently trusted signing requires separate key custody. See docs/OBSERVATORY-V2.md.
