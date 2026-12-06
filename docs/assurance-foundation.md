# Assurance foundation — local staging only
The Node projection implements strict event envelopes, tenant-scoped queries, monotonic subject versions, terminal revocation, deduplication, evidence-linked candidate scoring and abstention. Source IDs are illustrative labels, not verified independent sources. Tenant identifiers must come from a trusted server-side authorization boundary before deployment; this library is not that boundary.

The single-writer local journal fsyncs each accepted record before updating the projection. Recovery validates a hash chain and refuses partial tails. It is not an authenticated ledger, does not prevent truncation or rewriting by an attacker, and requires exclusive external ownership of the file. Replay and append are O(n); no production throughput claim. Never use real customer data here. No network listener or live adapter is included.

Run node --test tests.js assurance/projection.test.js and node assurance/qualify.js. The latter executes 2,000 deterministic synthetic fault lifecycles with explicit denial and replay assertions. These are model checks, not browser load tests or infrastructure recovery drills.
