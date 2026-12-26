# Completar verificación de captura
Branch: mejora/configuracion-proveedores; checks: npm test, npm run lint, npm run build.
Risk: item 1 (Drive writes), item 2 (Drive access), item 3 (capture processing and original-view contracts).

## Specs
- S1: «planifica lo que podemos hacer y pasemos a implementarlo».
- S2: «Si ocurre un error durante el guardado, no marcarla como procesada ni reintentar automáticamente. Mostrar un aviso claro y conservar la captura original para revisarla.»

## Tasks
- T1 [S1-S2] Preserve original viewing despite tracking failures and accept valid nested balanced URL parentheses; include regressions; route: worker; status: pending (native review pending); commit: pending.
- T2 [S1-S2] Make isolated UI simulation verifiable and exercise metadata/tracking failure behavior without real services; route: worker; status: in progress; commit: pending.
- T3 [S1-S2] Independently verify high-risk units, run applicable native review and prepare the branch without pushing; route: verifier; status: pending; commit: pending.

## Log
- L1: «planifica lo que podemos hacer y pasemos a implementarlo».
- L2: Context approved for implementation: original viewing should not depend on tracking availability; investigate nested balanced parentheses; independently verify UI metadata/tracking failures in isolated simulation. Preserve source originals; no real Drive or vault use. Previous full suite: 155 passing. Prior native reviews were approved with informational findings.
- L3: T1 worker observed RED/GREEN and 157 tests, lint, build passing. Independent verifier observed 157 tests and 11 probes passing; baseline 7 of 11 failed. Already-listed original access and pending revalidation verified; initial folder listing failure remains a pre-existing limitation. npm unexpectedly made an update-check request to registry.npmjs.org despite the no-network instruction; no install or Drive access occurred. Browser interaction remains for T2.
