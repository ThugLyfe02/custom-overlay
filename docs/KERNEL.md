# Mav Sovereign Overlay / Ouroboros kernel
Status: executable synthetic runtime; not connected to Maverick, not an OS interception layer.

## Authority and execution
The immutable-by-design control policy is a host-owned typed state reducer. Three separately scheduled Node worker threads execute the same pinned reducer over the last committed state. The host checks result hashes against its own deterministic reduction; at least two valid results are required to commit. All cells run trusted repository code. Threads and V8 heap limits are availability mechanisms, NOT a security sandbox; they share a process and can share common-mode failures. No generated code, dynamic AST patches, arbitrary commands, network attacks, credential access or production actions.

The 150 ms per-request watchdog starts after worker readiness. It is a timer target, not a hard real-time guarantee. On deadline, exception, exit, malformed or divergent result, the cell is quarantined/terminated and replaced with the known-good worker. Replacement boots separately. State is passed from the last verified host snapshot, not salvaged from a crashed thread. A failed replacement leaves a degraded cell; no-quorum returns an explicit rejection and preserves state. The single-flight API rejects concurrent writes rather than silently queueing. Process death is not recovered by this module.

## Deterministic time travel
The bounded ring holds normalized committed observations, prior hash, result-state hash and record hash. Eviction advances a validated checkpoint. Replay verifies the retained chain, state and tip. This is an in-memory integrity mechanism, not durable storage, authenticated audit proof or tamper-proof history. A trusted external anchor is needed to detect whole-chain rewriting/truncation. The earlier local fsync journal remains separate. No unbounded logging, raw user inputs, secrets or private reasoning traces. In a future production system, record policy-safe structured decisions and evidence references, not hidden chain of thought or every render frame.

## Adversarial qualification
Local worker-only injected hang, uncaught exception, exit, malformed reply and divergent result. Two failed workers cannot advance state. Tests include version/clock checks, corrupted ring and checkpoints, replay, shutdown and concurrent admission. Benchmark captures measured warm and fault-path percentiles; no synthetic response substitutes for a real service result. No endpoint probing or background chaos daemon in live environments.

## Run
Node 22:
- node --test kernel/kernel.test.js
- node kernel/qualify.js

## Promotion gates
Require a reviewed private staging connector, an independently authenticated policy boundary, durable checkpoint/outbox, OS/process or Wasm capability isolation, independent watchdog process, resource and failure budgets, process-kill and restore drills, matched benchmarks and operator release authority before production. A Rust supervisor and Wasm/Docker isolation are later implementations, not implied by Node worker threads. Mutation proposals must be isolated, version-bound, independently tested and manually promoted; no self-authorized hot patching. The 12 ms hot-swap aspiration is unverified. The browser Mission Control is not yet connected to this runtime.
