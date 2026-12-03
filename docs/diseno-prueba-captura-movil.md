# Diseño: prueba controlada de captura móvil a Drive

## Objetivo y límites

Diseñar una prueba Android → carpeta de prueba en Drive → comprobación en la computadora, usando un enlace público de ejemplo y sin IA. Es una propuesta: **el recorrido completo aún no está implementado ni validado**. Complementa [la primera etapa](captura-android-primera-etapa.md) y [el diseño de confirmación](diseno-confirmacion-capturas.md).

La cuenta elegida por la persona usuaria puede ser su cuenta habitual, pero se utilizará una carpeta de prueba separada de su biblioteca. La prueba no borrará archivos de Drive automáticamente. No publicar ni ampliar permisos sin una decisión explícita.

## Recorrido propuesto

1. Compartir un enlace público de ejemplo desde YouTube hacia la PWA instalada. Recibir título y texto; el enlace puede venir dentro de `text`.
2. Mostrar lo recibido y permitir una nota opcional. La captura aún no está guardada en Drive ni clasificada.
3. Conservar un pendiente local de prueba antes de iniciar sesión o cambiar de pantalla, con una identidad estable. Informar sus límites: puede perderse si se borra el almacenamiento del sitio, y no equivale a una copia en Drive.
4. Iniciar sesión con Google y pedir selección explícita de la carpeta de prueba. Asociar el pendiente a la cuenta y carpeta elegidas; si cambian, detenerse y pedir una elección explícita. No guardar el token junto al pendiente.
5. Pregenerar un ID de Drive, conservarlo con el pendiente antes de enviar la creación y crear una ficha Markdown de prueba. No enviar la captura a una IA ni modificar el Semillero.
6. Confirmar el guardado solo cuando Drive confirme el archivo esperado y se hayan comprobado identidad, carpeta y contenido. Si se pierde la respuesta o no se puede comprobar, mostrar resultado incierto y conservar el ID para la recuperación; no generar otro ID para el mismo intento.
7. En la computadora, usar la misma cuenta para comprobar que la ficha está en la carpeta de prueba y contiene el enlace y la nota. Una prueba posterior deberá verificar que aparece en una bandeja de Synapse Wiki; verla en Google Drive no demuestra que esa bandeja exista.

## Recepción y privacidad

El primer prototipo recibió datos con GET en la URL; una versión posterior usó **POST**, procesado por el service worker según la [documentación de Chrome](https://developer.chrome.com/docs/capabilities/web-apis/web-share-target), y mostró en Android el título y enlace compartidos. Si el service worker no intercepta la solicitud, el servidor podría recibir su cuerpo. La prueba integrada aún no está publicada ni verificada en Android.

POST no garantiza privacidad por sí solo: hay que revisar almacenamiento local, scripts del mismo origen, red y hosting. Usar solo contenido público o ficticio durante la prueba. No prometer funcionamiento sin conexión: la primera etapa presupone conectividad y la persistencia local puede fallar o ser eliminada por el navegador.

## Estados y fallos

| Estado | Mensaje y comportamiento esperado |
| --- | --- |
| Recibida, no guardada | Mostrar contenido y advertir que todavía no está confirmado en Drive. |
| Pendiente local | Indicar que depende del navegador y dispositivo; no mostrar «guardada en Drive». |
| Cuenta o carpeta no coinciden | No escribir en otra biblioteca silenciosamente; pedir que se revise la selección. |
| Creación incierta | Conservar el ID y comprobar por él; una lectura fallida no demuestra ausencia y un `409` por sí solo no demuestra contenido correcto. |
| Guardada en Drive | Confirmar solo después de las comprobaciones; indicar qué se guardó y qué no, sin afirmar que el video o la transcripción estén disponibles offline. |

## Comprobaciones previstas

- Recepción de enlace dentro de `text` y nota opcional íntegros, sin credenciales en la URL ni llamada de análisis.
- Recarga o sesión vencida: pendiente conservado cuando el navegador lo permita, sin guardar el token; ninguna confirmación falsa si no puede conservarse.
- Cuenta o carpeta distintas: ninguna escritura silenciosa en la ubicación incorrecta.
- Creación confirmada, respuesta incierta y fallo de lectura: verificar que no se inventa éxito ni ausencia y que se conserva la identidad del intento.
- Consultar desde la computadora la ficha correcta en la carpeta de prueba. Comprobar por separado el futuro listado en Synapse Wiki.
- Una ejecución manual controlada no demuestra seguridad, compatibilidad general, persistencia absoluta ni comportamiento concurrente entre dispositivos.

## Módulo de Drive e integración local

`pruebas/share-android/drive.js` exporta `saveToDrive({ token, account, folder, draft, storage, locks, fetch })`. El llamador debe obtener en memoria el token y la identidad estable de la misma sesión Google, pedir selección explícita de carpeta (`{ id, name }`), advertir los permisos solicitados y entregar el borrador exacto leído del registro `share-android-draft`, `localStorage`, `navigator.locks` y `fetch`. La identidad y la selección son responsabilidad del llamador: el módulo no autentica ni abre el selector.

Bajo el bloqueo del borrador, el módulo guarda en ese mismo registro el ID pregenerado, la identidad, el ID de carpeta y el contenido esperado antes de crear. No guarda el token. Luego comprueba por ID metadatos y contenido; devuelve `{ status: 'verified', id }` únicamente si coinciden. `mismatch` indica otra cuenta o carpeta, `stale` un borrador distinto al almacenado y `uncertain` cualquier otra imposibilidad de confirmar. Para recuperar, volver a llamar con el borrador almacenado y la misma cuenta y carpeta: con ID existente solo lee, nunca vuelve a crear. Una lectura fallida o un 409 no prueban ausencia ni éxito.

La interfaz conecta el módulo mediante Firebase con persistencia en memoria y el selector de carpetas existente. Antes de iniciar sesión muestra los permisos; solicita una carpeta explícita y confirmación antes de crear. Al recuperar un intento requiere la misma cuenta y carpeta y solo verifica. Cuando el registro contiene identidad de recuperación (`drive`), bloquea la edición de nota y el descarte, conserva el pendiente ante otra captura y muestra el resultado como incierto. También comprueba el registro bajo el bloqueo antes de modificarlo, incluso si otra pestaña inició el intento. El módulo no protege contra borrado del almacenamiento, dispositivos distintos ni modificaciones externas.

La ruta de desarrollo es `/pruebas/share-android/` en el servidor Vite del proyecto. Desde la raíz, `npm run build:share-android` compila el prototipo y sus imports de Firebase y TypeScript en `pruebas/share-android/dist/`, separada del build principal. El comando reemplaza el contenido de esa salida generada; no guardar allí trabajo propio. Firebase Hosting está configurado para servir solamente esa carpeta, no las fuentes ni las pruebas. El build no publica ni accede a ninguna cuenta. No se validaron OAuth, Picker, Android ni el hosting desplegado; no hay autorización para cuentas reales o despliegue.

## Decisiones técnicas pendientes

- Formato de ficha y carpeta de bandeja, separados del Semillero; cómo evitar depender de un índice compartido propenso a sobrescrituras.
- Almacenamiento local, retención y manejo de pestañas o dispositivos concurrentes; mecanismos y límites de recuperación.
- Configuración OAuth y origen HTTPS de prueba, permisos mínimos y flujo de autenticación en Android.
- Diseño del Share Target POST, registro y alcance del service worker, y comportamiento seguro si no intercepta la solicitud.
- Cómo listar pendientes en la aplicación de computadora, sin invocar IA y sin alterar capturas.
