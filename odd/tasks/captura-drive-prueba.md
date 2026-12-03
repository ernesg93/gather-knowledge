# Captura Android a Drive: prueba controlada

Alcance: prototipo de prueba; sin publicar ni acceder a cuentas sin autorización.

## Specs

- S1: «Recibir el enlace desde Android y mostrarlo junto a una nota opcional.»
- S2: «Conservarlo temporalmente mientras iniciás sesión y elegís una **carpeta de prueba** en Drive.»
- S3: «Guardar allí una ficha, sin IA, y confirmar el éxito solo después de verificarla.»
- S4: «Abrir Drive en la computadora y comprobar que la ficha llegó completa.»
- S5: «Antes de probar con tu cuenta, te avisaré qué acceso solicita y no escribiré fuera de la carpeta de prueba.»

## Tasks

- T1 [S1-S2] Recepción y pendiente local; ruta: worker; commits: 95e828d, 98b0e2f; verificado.
- T2 [S2-S3,S5] Sesión, selección explícita y verificación de ficha de prueba; ruta: worker; commit: pendiente.
- T3 [S4-S5] Preparar y verificar recorrido local; prueba real sujeta a autorización; ruta: parent; commit: pendiente.

## Log

- L1: «avancemos» (aceptación del recorrido propuesto inmediatamente antes).
- L2: T1: 12 pruebas enfocadas aprobadas; verificación independiente y revisión nativa aprobada tras corregir pérdida de contenido cuando falla la plantilla. Android y Drive pendientes.
