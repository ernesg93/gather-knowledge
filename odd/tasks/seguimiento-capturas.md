# Seguimiento persistente de capturas

Primera etapa local y verificable con datos simulados; no acceder a cuentas ni publicar sin autorización específica.

## Specs

- S1: «Cada captura nueva nace como pendiente.» «La ficha original no se modifica ni se borra.»
- S2: «Registro de seguimiento: indica si está pendiente o procesada y, cuando corresponda, apunta al resultado guardado.» «implementar primero la creación y lectura del seguimiento para capturas nuevas».
- S3: «La ficha de prueba que ya existe no tiene registro de seguimiento. Synapse la mostraría como “estado sin determinar”, hasta que vos decidas incorporarla como pendiente. No la cambiaría automáticamente.»
- S4: «La carpeta se elige explícitamente; no se supone que sea la bóveda.» «Sin conexión no prometemos sincronización ni disponibilidad offline.»
- S5: «La transición a “procesada” debe llegar junto con el guardado y la comprobación real del resultado, no simularse en la bandeja.»

## Tasks

- T1 [S1-S2,S5] Crear y verificar seguimiento de nuevas capturas sin modificar el original; conservar recuperación ante fallo parcial; ruta: inline; commit: 0ac1756 (verificación independiente en curso). Risk: item 1 (escritura persistente) y item 4 (concurrencia).
- T2 [S2-S5] Mostrar fichas reconocidas y seguimiento real desde carpeta elegida, sin IA ni escrituras; ruta: inline; commits: 838764c, 8215727 (verificación dinámica pendiente). Risk: item 2 (acceso a Drive) y item 3 (navegación compartida).

## Log

- L1: «si, me parece bien» (acepta «implementar primero la creación y lectura del seguimiento para capturas nuevas, más la identificación de fichas antiguas sin estado»; transición a procesada excluida).
- L2: T1: commit local 0ac1756; 58 pruebas, build y lint aprobados en árbol con otros cambios locales. Revisión nativa aprobada con observación informativa R3-001. Verificador independiente sobre commit: 51 pruebas simuladas aprobadas, pero build y lint del commit exacto no ejecutados; veredicto parcial. Sin Drive real.
- L3: T2: commits 838764c y 8215727. Un verificador detectó lectura de seguimiento movido; corregida con prueba RED/GREEN, luego 50 pruebas independientes pasaron. 65 pruebas, build y lint pasan en árbol con otros cambios. Revisión nativa aprobada con observaciones informativas R3-001 (sin prueba dinámica del ciclo de sesión) y R4-001 (fallo de un seguimiento impide mostrar toda la lista). Build/lint independiente del commit exacto pendientes.
- L4: Prueba manual con carpeta y bóveda separadas: ficha verificada en Drive, archivo de seguimiento presente, captura visible como Pendiente y original consultado desde computadora. No se comprobó una ficha antigua sin seguimiento ni el ciclo de sesión completo.
