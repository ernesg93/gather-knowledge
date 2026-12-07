# Bandeja local de ejemplo

Primera parte independiente de la bandeja acordada; sin publicación ni acceso a datos reales.

## Specs

- S1: «pues continuemos» sobre la propuesta aceptada: «mostrar capturas de ejemplo y sus estados, sin conectarla todavía a tu Drive».
- S2: «sin usar IA durante la captura»; los ejemplos no deben iniciar análisis ni guardar datos.
- S3: «agamoslo» sobre «Ver bandeja de ejemplo» en la pantalla inicial: «únicamente los cuatro ejemplos; no abriría tu biblioteca, no pediría credenciales y no permitiría guardar ni analizar nada».
- S4: «La captura sale de “Pendientes” cuando confirmás el resultado»; el original debe permanecer consultable desde el resultado. Esta regla es contexto de diseño; no implementar confirmación real en esta primera parte.

## Tasks

- T1 [S1-S3] Mostrar bandeja local de ejemplos y acceso sin cuenta, separados de vistas reales; ruta: worker; commit: a25e173 (verificación independiente pendiente). Risk: item 2 (límite de acceso) y item 3 (navegación compartida).

## Log

- L1: «pues continuemos».
- L2: «agamoslo» (aceptación del acceso «Ver bandeja de ejemplo» sin cuenta, biblioteca, guardado ni análisis).
- L3: Acceso local implementado en portada y pantalla de conexión sin usuario. Navegador aislado sin cuenta: abrir/cerrar, cuatro estados y ancho móvil verificados; recursos externos bloqueados. Lint y build principal aprobados. Verificación independiente pendiente: preparación previa rechaza enlaces en node_modules. Assess de revisión nativa no disponible: exige declarar archivos sin seguimiento; ninguna revisión se completó.
