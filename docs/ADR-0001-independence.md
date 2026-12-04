# Architecture Decision Record 0001 — AEGIS independence
Status: proposed / initial synthetic implementation

## Context
Maverick Core serves brokers, tenants and restricted deal visibility. Adding a large experimental intelligence layer directly to core transaction paths increases correlated-failure, security and latency risk.

## Decision
Deploy AEGIS as an independent bounded control and intelligence plane. Start with **zero production mutation privileges**. The synthetic lab is an executable design specification rather than proof that production infrastructure exists or is resilient.

## Data flow
Core-owned transactional outbox where supported -> reconciled, versioned, deduplicated event consumer -> per-tenant and classification-aware read projections -> analysis engines -> human-reviewed recommendations. Consequential administrative actions travel through an independent typed authorization gateway, not generic AI tool execution.

## Minimal event envelope
event_id, schema_version, source, tenant_scope, aggregate_id, aggregate_version, occurred_at, observed_at, classification, correlation_id, integrity_digest, payload_reference.

Never include unredacted NDA material, secrets or restricted coordinates in a broad telemetry stream.

## Non-negotiables
- Core remains operational when AEGIS, AI inference, map provider or observability is down; failure of a canonical security or persistence service must fail closed where required.
- Read-only by default; no direct database writes to Maverick Core.
- Authorization rechecked at query and disclosure time.
- Revocations invalidate cached derived data. Cached permissions are not permanent.
- Rate limits, queues, bulkheads and circuit breakers prevent intelligence from exhausting core resources.
- Recovery plans are scoped, expiring, idempotent, independently approved and verified. Separate operation from observation.
- No claims of 100% uptime, certified compliance, or production qualification until independently measured.
- Synthetic event journal is not a real tamper-evident audit system.

## Qualification before any live adapter
Negative authorization and cross-tenant cases; NDA revocation race; duplicate/out-of-order delivery; data loss and backup restore drills; fault injection; latency comparisons; accessibility review; authn/authz review; verified kill-switch; version-bound rollback; evidence tied to commit and config.
