# OBSERVATORY V2 / evidence qualification

The local loopback Observatory now includes a retained-sequence reconstruction panel. Its exact-path GET endpoint verifies the entire current ring packet and reconstructs a requested retained sequence. It returns historical observations, sequence, state digest and chain tip; never grants authority or changes the runtime. Invalid and evicted sequences fail explicitly. UI keeps historical evidence separate from current freshness and clears it on disconnection, pause, selection changes or eviction. The existing read-only origin/host/asset boundary applies. Browser requests are bounded and stale responses are discarded.

CI executes real installed Chrome via a local DevTools connection with an isolated temporary profile, synthetic test server only. It tests desktop and mobile horizontal overflow, live state, historical selection, pause/resume, disconnected-state clearing, and uncaught browser exceptions. Screenshots are qualification artifacts. These are targeted checks, not full accessibility or visual-baseline certification. Chrome's OS sandbox is disabled for this disposable CI process only; never run untrusted content in it.

A fixed-file qualification manifest binds the exact checked-out commit and Actions run to SHA-256 digests and sizes of all qualification reports, screenshots, provenance and engineering ledger. Ed25519 signing is domain-separated. Verification requires an externally supplied trusted public key and expected commit/run; it rejects missing, changed, symlinked or substituted files and unknown manifest layouts. CI uses an ephemeral key solely to exercise signing and verification, publishes the corresponding public key, and never claims independent release approval. An operator can use a separately held private key with the sign command, and verify using a separately pinned public key. A bundled ephemeral key is not an independent trust root.

Examples (from repo root with complete extracted evidence):
- node assurance/manifest-cli.js sign /path/to/evidence <commit-sha> <run-id> /secure/signing-key.pem
- node assurance/manifest-cli.js verify /path/to/evidence <commit-sha> <run-id> /secure/pinned-public.pem

No private keys, real customer data, production connections or release authority are included.
