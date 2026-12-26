# Completar verificación de captura
Branch: mejora/configuracion-proveedores; checks: npm test, npm run lint, npm run build.
Risk: item 1 (Drive writes), item 2 (Drive access), item 3 (capture processing and original-view contracts).

## Specs
- S1: «planifica lo que podemos hacer y pasemos a implementarlo».
- S2: «Si ocurre un error durante el guardado, no marcarla como procesada ni reintentar automáticamente. Mostrar un aviso claro y conservar la captura original para revisarla.»

## Tasks
- T1 [S1-S2] Preserve original viewing despite tracking failures and accept valid nested balanced URL parentheses; include regressions; route: worker; status: done; commit: 54e1cc0, f377e60.
- T2 [S1-S2] Make isolated UI simulation verifiable and exercise metadata/tracking failure behavior without real services; route: worker; status: done; commit: c36a4fb.
- T3 [S1-S2] Independently verify high-risk units, run applicable native review and prepare the branch without pushing; route: verifier; status: done; commit: none (evidence recorded below).

## Log
- L1: «planifica lo que podemos hacer y pasemos a implementarlo».
- L2: Context approved for implementation: original viewing should not depend on tracking availability; investigate nested balanced parentheses; independently verify UI metadata/tracking failures in isolated simulation. Preserve source originals; no real Drive or vault use. Previous full suite: 155 passing. Prior native reviews were approved with informational findings.
- L3: T1 worker observed RED/GREEN and 157 tests, lint, build passing. Independent verifier observed 157 tests and 11 probes passing; baseline 7 of 11 failed. Already-listed original access and pending revalidation verified; initial folder listing failure remains a pre-existing limitation. npm unexpectedly made an update-check request to registry.npmjs.org despite the no-network instruction; no install or Drive access occurred.
- L4: Native review found the T1 parser rejected previously accepted query URLs containing an opening parenthesis. RED/GREEN observed; correction committed as f377e60 and native review approved. T1 commits 54e1cc0 and f377e60.
- L5: T2 simulation adds metadata and tracking failure modes plus per-run cache isolation. Manual browser checks with external traffic and service workers blocked observed success, metadata failure, rejected tracking and uncertain tracking; original retained and no further attempts for 1.5 seconds. Already-listed original remained viewable after tracking failure. No real accounts, Drive or vault used.
- L6: T2 independent verifier passed 162 tests, lint, six isolated Chromium scenarios, three integration probes and baseline comparison of two legacy cases. Browser blocked external network and service workers. Independent build was not run because Vite writes under linked dependencies; the parent build passed. Native reviews approved T1 lineage review-0721ec867fc7132c after bounded correction and T2 lineage review-151c67f7921583ec. No push. Limits: initial inbox listing can fail when tracking is unreadable; retry observation covers 1.5 seconds; real Drive/mobile, Wiki-page saves and an uncertain update that actually applied were not verified.
