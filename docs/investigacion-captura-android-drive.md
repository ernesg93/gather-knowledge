# Investigación: captura desde Android y bandeja en Drive

Esta investigación contrasta el proyecto con documentación oficial. Es una lectura estática: no se ejecutó la aplicación ni se probaron Android, permisos OAuth o sincronización entre dispositivos. Complementa [la especificación de la primera etapa](captura-android-primera-etapa.md).

## Conclusión

Una PWA instalada es una candidata para recibir enlaces desde el menú Compartir de Android. El proyecto ya tiene operaciones de autenticación y escritura en Drive, pero aún no tiene recepción como share target ni una bandeja persistente separada del Semillero. La viabilidad completa depende de probar instalación, acceso a la bóveda, sesiones y guardado entre dispositivos.

## Qué existe en el proyecto

| Tema | Evidencia observada |
| --- | --- |
| Inicio de sesión | `src/services/firebaseAuth.ts:13` solicita `drive.file` y `drive.metadata.readonly`; el token de acceso se conserva en memoria. |
| Bóveda | `src/services/googleDrive.ts:350` inspecciona una carpeta; también hay selección con Google Picker (`:806`) y búsqueda de índices existentes (`:540`). |
| Dos dispositivos | Las preferencias de bóvedas recientes se guardan en el almacenamiento local de cada dispositivo (`src/services/vaultPreferences.ts:21`). Otro dispositivo necesita descubrir o seleccionar la bóveda y disponer de los permisos necesarios. La búsqueda automática es limitada, por lo que no garantiza encontrarla. |
| Operaciones Drive | Hay funciones para listar y crear carpetas, leer y escribir texto y subir binarios (`src/services/googleDrive.ts:54`, `:129`, `:161`, `:217`). |
| Índice | `index.json` registra el estado de la wiki; el modelo actual no define una bandeja de entrada independiente (`src/types.ts:166`). |
| Cola actual | La cola de captura vive en estado React (`src/App.tsx:240`); no se identificó persistencia duradera antes del análisis. |
| PWA | No se identificaron manifiesto PWA, `share_target` ni service worker en el proyecto inspeccionado. |

El Semillero existente recibe resultados analizados de clasificación incierta; no debe reutilizarse como bandeja de capturas sin analizar.

## Permisos y acceso a Drive

Según [Google Drive API](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), `drive.file` permite crear archivos y acceder a archivos específicos creados, abiertos o compartidos con la aplicación; no concede acceso general al contenido de todo Drive. Google Picker puede facilitar la selección de archivos que el usuario comparte con la app. `drive.metadata.readonly`, que el proyecto también solicita, tiene otro alcance: lectura de metadatos y está clasificado por Google como restringido. No se debe describir el conjunto actual de permisos como limitado únicamente a `drive.file`.

Queda por probar con la configuración OAuth real si una bóveda creada o elegida en un dispositivo puede seleccionarse y utilizarse desde otro, incluidos sus archivos y carpetas. No se debe ampliar permisos sin evaluar antes la necesidad y las consecuencias para privacidad y verificación de la aplicación.

## Recepción desde Android

La [documentación de Chrome](https://developer.chrome.com/docs/capabilities/web-apis/web-share-target) describe que una PWA instalada puede registrarse como destino de contenido compartido mediante `share_target` en su manifiesto. Las URLs compartidas en Android pueden llegar en el campo de texto, no necesariamente en el campo URL: hay que validar lo recibido.

La documentación muestra GET para recibir datos básicos y POST para operaciones que cambian datos o reciben archivos. En el caso POST descrito, un service worker puede interceptar y procesar la petición; la pantalla por sí sola no lee su cuerpo. Esto no decide todavía el diseño de Synapse Wiki: hay que contrastar el flujo elegido con la captura, confirmación explícita y seguridad requeridas. La integración debe probarse en el dispositivo y navegador concretos.

La PWA necesita una dirección y condiciones de instalación adecuadas. Una app ejecutada solo como `localhost` en la computadora no queda automáticamente accesible desde el teléfono; el alojamiento o acceso seguro sigue sin decidirse.

## Guardado, sesión y fallos

Se propone distinguir **recibida en el teléfono**, **pendiente de guardar en Drive** y **guardada en Drive**. Solo una respuesta confirmada de Drive permite anunciar ese último estado. Si la sesión venció, la persona cambió de bóveda o falla la red, la captura no debe darse por guardada ni desaparecer silenciosamente.

Hay dos problemas diferentes que necesitan diseño y pruebas:

1. Si se cierra la app o se inicia sesión después de compartir, cómo conservar el enlace y la nota mientras siguen pendientes.
2. Si Drive guardó la captura pero se perdió la respuesta, cómo comprobar el resultado antes de reintentar para evitar una pérdida o una duplicación accidental.

El almacenamiento del navegador podría ayudar con pendientes locales, pero no es una garantía absoluta: [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) explica que, por defecto, puede ser eliminado por el navegador bajo ciertas condiciones; el almacenamiento persistente debe solicitarse y puede no concederse. Tampoco equivale a una confirmación de Drive ni a una copia de seguridad.

## Concurrencia y siguiente comprobación

El proyecto actual actualiza `index.json` y archivos de Drive; no se identificó control de versiones o reconciliación de ediciones concurrentes en las rutas examinadas. Una sobrescritura entre dispositivos es un riesgo a comprobar, no una pérdida observada. La bandeja nueva debe diseñarse para no depender de una actualización insegura del índice compartido.

Antes de implementar, definir y verificar:

- La identidad de una captura y el modo de comprobar si ya se guardó tras una respuesta incierta.
- Cómo se selecciona la misma bóveda en Android y computadora con los permisos actuales.
- Cómo se mantiene el contenido recibido durante un inicio de sesión o un fallo, sin prometer durabilidad que no existe.
- El origen seguro y alojamiento de la PWA; compatibilidad real con Android y el navegador elegido.
- Cómo se lista la bandeja sin IA y sin mezclarla con el Semillero.

La primera etapa documentada requiere conexión. Una cola offline, archivos compartidos y conservación offline de fuentes completas requieren trabajo posterior y no se consideran resueltos.
