# Procesar una captura pendiente
Branch: mejora/configuracion-proveedores; delivery: ask-on-risk; checks: npm test, npm run lint, npm run build.
Risk: item 1 (Drive writes), item 2 (Drive permissions), item 3 (existing save path); forecast: >400 authored lines; preserve existing uncommitted recovery-candidates test.

## Specs
- S1: «Capturar y guardar enlaces en Drive desde el celular.» «Ver pendientes en la computadora.»
- S2: «Procesar una captura a la vez, revisar el resultado y guardarlo.»
- S3: «Si ocurre un error durante el guardado, no marcarla como procesada ni reintentar automáticamente. Mostrar un aviso claro y conservar la captura original para revisarla.»
- S4: «Dejaría para una versión posterior la búsqueda asistida de registros perdidos, la reconciliación automática de fuente/Wiki/índice y la recuperación entre dispositivos.»
- S5: «quisiera que seas capaz de relizar los pasos que sean posible y me avises si hace falta que yo realize alguna accion».
- S6: «Preparar una simulación aislada»; «Añadir lo necesario para probar la interfaz con datos ficticios, sin usar tu cuenta ni tu bóveda.»

## Tasks
- T1 [S1-S4, S6] Implement and verify isolated simulated single-capture desktop processing, review/save, tracking and failure warning; route: worker; status: blocked (independent UI verification remains unavailable); commit: pending.
- T2 [S1-S5] Verify high-risk change independently and review native candidate; route: verifier; status: blocked (independent UI verification remains unavailable); commit: pending.
- T3 [S1-S5] Prepare controlled test handoff without real account or vault operations; route: inline; status: pending; commit: none.

## Log
- L1: «quisiera que seas capaz de relizar los pasos que sean posible y me avises si hace falta que yo realize alguna accion».
- L2: Existing mobile prototype and desktop read-only inbox exist; desktop analysis/save exists separately. Advanced recovery explicitly deferred. Real Drive and vault testing requires separate human action.
- L3: Partial work: processed-state reading, simulated tracking transition, save-completion signal and pending capture queue bridge; tracking is now connected after confirmed save. Mixed inbox batches rejected after a safety finding. Parent checks: 154 tests, lint, build and diff check passed. Independent verifier ran lint but zero behavioral tests and did not verify S1-S3. Full public UI path and confirmation remain unverified: no existing fake authenticated desktop UI flow. One diagnostic test extracts implementation source and is not public-interface proof. Native assessment unavailable for untracked candidate; no review completed. No real Drive used. Preserve pre-existing recovery-candidates.test.js change.
- L4: User selected «Preparar una simulación aislada»: «Añadir lo necesario para probar la interfaz con datos ficticios, sin usar tu cuenta ni tu bóveda.»
- L5: Added isolated simulation under pruebas/simulacion-captura/. Worker manually exercised successful save and first-write failure in browser, with external traffic and service workers blocked; original retained, failure stayed pending without automatic retry during 1.5 seconds. 154 tests, lint and build passed. Mobile capture, real Drive, Wiki pages and metadata/tracking failures were not verified. Parent stopped local server and confirmed it no longer responds. Native assessment could not establish candidate scope due to untracked files. Independent verification remains pending.
- L6: Independent verifier on isolated baseline ea310eb35be98ec19d55f231951db1af6a7f9812 executed zero checks: preparer linked node_modules absent from candidate despite explicit no-link constraint. It noted fixed /tmp Vite cache is outside verifier scratch. S4 supported by scope inspection; S1-S3 and S6 not independently verified. No independent retry. Current workspace review also includes pre-existing recovery-candidates.test.js.
- L7: Staged task-only files in isolated worktree /tmp/capture-verify-kxxmcx, excluding recovery-candidates.test.js. Native review approved and acknowledged lineage review-7e1a45ce3a980707, with four informational findings about original-read gating, unrelated tracking failures, source-extraction tests and missing UI failure coverage. Independent verification remained unavailable at that time.
- L8: Independent verification later used the supported preparer to link existing dependencies without modifying them. It found a valid single URL ending in balanced parentheses was rejected; a correction and regression test were added. The bounded independent recheck reproduced baseline failure and passed all 8 checks on the corrected candidate. Parent checks passed 155 tests, lint and build. Independent public UI and metadata/tracking failure behavior remain unverified because the documented simulation writes outside the verifier scratch constraints. No real Drive, accounts or vault used.
