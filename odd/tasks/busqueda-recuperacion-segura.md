# Búsqueda segura de recuperación
Branch: mejora/configuracion-proveedores; delivery: ask-on-risk; checks: npm test, npm run lint.
Risk: item 2 (Drive authorization and access); forecast: ~250 authored lines.

## Specs
- S1: «Conectar la búsqueda de solo lectura a una página de prueba aislada», «manteniendo separada la acción existente que puede crear un registro».
- S2: «La probaríamos primero con respuestas simuladas: un candidato válido, ninguno, varios y errores o búsqueda incompleta.»
- S3: «quisiera que seas capaz de relizar los pasos que sean posible y me avises si hace falta que yo realize alguna accion».

## Tasks
- T1 [S1-S3] Connect separate read-only search and verify with simulated responses; route: inline; status: done; commit: 4141322.
- T2 [S3] Prepare controlled real-read handoff; route: inline; status: done; commit: none.

## Log
- L1: «quisiera que seas capaz de relizar los pasos que sean posible y me avises si hace falta que yo realize alguna accion».
- L2: Existing `searchTestRecord` is in commit e2ae060, natively approved and independently verified; real account use remains a separate human action.
- L3: T1 RED: focused page test failed before search wiring. GREEN: focused tests, 135 total tests, lint and diff check passed. Independent verifier: S1-S3 pass, 9 focused tests and 3 probes (21 cases), no real Drive. Native review approved and acknowledged, review-e23e77532149b726.
- L4: T2 handoff: use the isolated test page, select the previously used test account and prueba2, choose only the separate read-only search button; preserve local storage and files. Real account access and execution wait for explicit human authorization; paginated, missing or ambiguous results remain uncertain.
