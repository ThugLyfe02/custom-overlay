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
