# Preparación de prueba controlada en Drive
Branch: mejora/configuracion-proveedores; delivery: ask-on-risk; checks: npm test, npm run lint.
Risk: item 2 (authentication and Drive access), item 1 (real file writes); forecast: approximately 400 lines.

## Specs
- S1: «hagamoslo» (approval of the separate controlled test page proposed immediately before this request).
- S2: «hagamoslo» (prepare and simulate first; connecting the account and writing in real Drive is a separate step).

## Tasks
- T1 [S1-S2] Prepare isolated real-Drive test page and simulated tests; route: worker, context backstop; status: partial (historical behavioral RED not observed); commit: 0fbaf7c.
- T2 [S1-S2] Independently verify, assess and review; route: verifier, risk items 1 and 2; status: done; commit: 0fbaf7c.

## Log
- L1: «hagamoslo».
- L2: Approved proposal: separate test page, Google login, explicit test folder, one fictional recovery record, recheck after reload, simulated lost response; no main app integration, no real Drive action in this stage, no automatic deletion. Simulate permission denial, lost response and conflicting record before any real account use.
- L3: Worker returned partial: npm test 106 and lint passed, but RED did not reach behavioral assertions. No real Drive used. Independent verifier observed 106 tests, lint and six simulated probes pass, including same-origin concurrency; historical behavioral RED remains unverified. Actual Firebase login, Picker and Drive behavior are untested.
- L4: Parent npm test 106 passed, lint and git diff --check passed. Commit 0fbaf7c native review approved and acknowledged, lineage review-10ef46c4703aede4. No real Drive use or browser OAuth verification in scope.
