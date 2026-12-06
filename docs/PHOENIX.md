# PHOENIX / PALIMPSEST / constitutional admission
Executable local-only synthetic kernel V2, preserving V1 as a matched reference.

## PHOENIX
Three voting slots and up to two pre-warmed non-voting cells. No spare participates in the current request. Host independently reduces the typed observation and accepts only matching reply hashes. Two verified results commit; remaining votes, termination, spare activation and replenishment continue asynchronously **inside the running application**. Late results cannot change a resolved decision. Slots with outstanding work are not reused. Single-flight admission applies to state decisions; a new decision can start with two ready voters even while the previous third voter is hung. Lack of a ready quorum is explicit, not an implicit queue. Failed cells are replaced from a known-good spare pool; allocation is bounded to 3+reserve. Failure to start replenishment degrades capacity; no infinite retry. The bounded local audit distinguishes decisions, votes, failures and replenishment. Call drain before taking a final benchmark or stopping; close rejects active decisions. Worker threads share a process and are not a security boundary.

## PALIMPSEST
Optional local durable checkpoint store. Restores the bounded ring with replay verification. A single writer lock in an operator-owned directory prevents concurrent instances. An acknowledged durable commit first writes a candidate packet to an exclusive temporary file, fsyncs it, atomically renames it, and fsyncs the directory (POSIX local filesystem). In-memory state changes only afterward. Any persistence failure disables further decisions; never assume a failed acknowledgment means disk did not change. A crashed process may leave a lock; an operator must verify no writer remains and reconcile the last externally recorded anchor before removing it. No automated stale-lock stealing. Directory access and external anchors are trusted; hash chains alone do not detect total rewriting/rollback. Full-packet persistence is bounded but O(retained events); no production throughput or crash guarantee, network filesystem support, or replicated database. Store has no live customer data.

## Constitution / BABEL
Strict canonical synthetic observation schema, fixed authority false, resource limits, no arbitrary command interface, explicit freshness and unknown states. A telemetry status is never an authorization decision. This is a contract and admission boundary, not an authenticated production IAM system.

## Qualification
node --test kernel/phoenix.test.js; node kernel/phoenix-qualify.js; node kernel/phoenix-report.js phoenix.json.
Matched same-event/same-fault comparison against preserved V1, 100 warm and 30 single-cell faults (6 hangs), alternate fault order. V1 return includes repair; V2 return is early verified quorum, separate spare activation and full drain metrics. These are different completion semantics; report both. 12 ms activation target excludes detection and replenishment; no production SLO claims. Tests verify durability reopen, anchor mismatch, corruption rejection, exclusive writer, uncertain persistence, early commit during hang, concurrent admission, bounded pool and no-quorum.

## Next
Separate process watchdog, durable incident evidence, independent mutation qualification and client-side integration. Production remains blocked on private staging, reviewed contracts and independent security validation.
