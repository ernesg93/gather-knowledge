# Pantalla aislada de recuperación simulada
Branch: mejora/configuracion-proveedores; delivery: ask-on-risk; runner: npm test.
Risk: item 2 (must prevent real Google access); forecast: approximately 250 lines.

## Specs
- S1: «hagamoslo» (approval of the preceding isolated test page proposal).
- S2: «hagamoslo» (approval of the proposal to test first with simulated Drive).
- S3: «hagamoslo» (approval of the proposal to defer real-account connection and Drive writes).

## Tasks
- T1 [S1-S3] Implement isolated simulated page and tests; route: worker, context backstop; status: done; commit: a574add.
- T2 [S1-S3] Independently verify and review; route: verifier, risk item 2; status: done; commit: a574add.

## Log
- L1: «hagamoslo».
- L2: Proposal approved: isolated page for fictional record creation and recheck after reload; no real account or Drive writes in this stage, no main app integration.
- L3: Worker reports RED (2 failures), GREEN npm test 102 passing, npm run lint passing. Independent verifier passed S1-S3 and 6 independent probes.
- L4: Parent browser test in isolated context: lost response showed uncertain, reload and recheck verified same simulated record; no Drive requests observed. Vite's development WebSocket was blocked by the page's connect-src none CSP (one console error); simulator remained functional. Parent npm test 102 passed, npm run lint and git diff --check passed. Local server stopped.
- L5: Native review of a574add approved and acknowledged, lineage review-c73a04fa8bd11ec0; nonblocking advisories R3-001 and R4-001 report that denied localStorage can leave the action disabled until reload. Follow-up not included in this candidate.
