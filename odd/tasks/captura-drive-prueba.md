# Captura Android a Drive: prueba controlada

Alcance: prototipo de prueba; sin publicar ni acceder a cuentas sin autorización.

## Specs

- S1: «Recibir el enlace desde Android y mostrarlo junto a una nota opcional.»
- S2: «Conservarlo temporalmente mientras iniciás sesión y elegís una **carpeta de prueba** en Drive.»
- S3: «Guardar allí una ficha, sin IA, y confirmar el éxito solo después de verificarla.»
- S4: «Abrir Drive en la computadora y comprobar que la ficha llegó completa.»
- S5: «Antes de probar con tu cuenta, te avisaré qué acceso solicita y no escribiré fuera de la carpeta de prueba.»
- S6: «Crear build dedicado (recomendado)» — «Agregar `npm run build:share-android` con salida aislada; no publicar todavía.»
- S7: «Diseñar reintento explícito con el mismo ID» — «Conservar el intento y verificar cuidadosamente; sin dar por ausente una ficha por un 404.»; «implementar el reintento con el mismo ID».

## Tasks

- T1 [S1-S2] Recepción y pendiente local; ruta: worker; commits: 95e828d, 98b0e2f; verificado.
- T2 [S2-S3,S5] Sesión, selección explícita y verificación de ficha de prueba; ruta: worker; commit: 04c84e0; verificado con datos simulados.
- T3 [S4-S6] Preparar build aislado y verificar recorrido local; prueba real sujeta a autorización; ruta: worker; commit: 2264f33; verificación independiente pendiente.
- T4 [S2-S3,S7] Implementar reintento explícito con el mismo ID; diseño: 96e4438; ruta: worker; commit: 2b4c36a; verificado con datos simulados.

## Log

- L1: «avancemos» (aceptación del recorrido propuesto inmediatamente antes).
- L2: T1: 12 pruebas enfocadas aprobadas; verificación independiente y revisión nativa aprobada tras corregir pérdida de contenido cuando falla la plantilla. Android y Drive pendientes.
- L3: T2: 40 pruebas simuladas aprobadas, navegador local verificado, lint y build principal aprobados; revisión nativa aprobada con observación no bloqueante: un intento de creación rechazado puede quedar sin salida en la interfaz. OAuth, Drive reales y empaquetado del prototipo pendientes.
- L4: «Crear build dedicado (recomendado)»; «Diseñar reintento explícito con el mismo ID».
- L5: T3: build dedicado, lint, build principal y 42 pruebas aprobados; revisión nativa aprobada. Verificación independiente bloqueada: preparador rechaza enlaces de node_modules. No se probó cuenta real ni se publicó.
- L6: T4: propuesta documental preparada; no se implementó reintento ni se asumió que 404 pruebe ausencia.
- L7: «avancemos» (aceptación de implementar el reintento con el mismo ID, localmente y sin acceder a la cuenta ni publicar).
- L8: T4: 54 pruebas, lint y ambos builds aprobados; verificación independiente y revisión nativa aprobadas. El recorrido con Drive y Android reales no se probó.
