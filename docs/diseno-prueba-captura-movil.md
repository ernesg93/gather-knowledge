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

## Bandeja local de capturas compartidas

Cada contenido compartido se agrega automáticamente a `share-android-queue` bajo el bloqueo local existente. La bandeja muestra el contenido original y la nota, también después de recargar; la nota de la captura recién recibida se guarda con el botón de su sección. Ante un fallo local se mantiene visible lo recibido y se puede reintentar. Sin bloqueo seguro no se modifica la bandeja. El almacenamiento depende del navegador y dispositivo y no es una copia en Drive. Antes de agregar una posible coincidencia, la bandeja la muestra y permite guardar otra vez o cancelar sin perder el contenido ni la nota. Compara identificadores reconocibles de YouTube y algunos formatos inequívocos de publicaciones de Facebook e Instagram; en YouTube señala si cambia el inicio. Para páginas web compara la dirección y permite diferencias limitadas a parámetros de campaña conocidos, sin descartar otros parámetros. Enlaces cortos o formatos ambiguos quedan sin determinar y no se consultan por internet. El enlace original se conserva intacto. El envío de la bandeja es manual, previa selección y confirmación de cuenta y carpeta, y procesa las capturas secuencialmente. Cada captura conserva su contenido y nota y muestra si está verificada en Drive, todavía no enviada, incierta o con error confirmado. Las verificadas no se vuelven a enviar; las inciertas conservan su identidad y se comprueban sin recrearlas automáticamente. Un conflicto o una cuenta o carpeta distinta se muestra como error y conserva la captura. El bloqueo local compartido protege la bandeja durante el envío; no protege otros dispositivos ni cambios externos. El borrador anterior y su identidad de recuperación permanecen separados y no se migran. El flujo se ha probado con respuestas simuladas, no con Drive ni Android reales.

## Seguimiento del borrador anterior: implementación local en prueba

Los borradores con seguimiento se distinguen de los anteriores y reservan dos IDs antes de enviar: uno para la ficha original y otro para un seguimiento separado en la misma carpeta elegida. El seguimiento contiene el ID de la ficha y el estado `pending`. Solo se confirma el guardado cuando se comprueban ambos archivos por ID, carpeta y contenido. Si una escritura o lectura queda incierta, se conserva el intento local y se comprueba antes de reintentar; un `404` no demuestra ausencia. Los borradores antiguos no se convierten automáticamente y sus fichas no permiten inferir un estado.

Este flujo se verifica con respuestas simuladas; todavía no se ha validado en Drive real. En la aplicación principal, la vista de capturas de prueba permite elegir explícitamente una carpeta y consultar fichas reconocidas: solo muestra «Pendiente» cuando encuentra un seguimiento coincidente, y «Estado sin determinar» si no puede identificar un seguimiento válido. La ficha original se lee al solicitarla. La vista no modifica archivos ni inicia análisis; no se implementó ninguna transición a procesada.

## Módulo de Drive e integración local

`pruebas/share-android/drive.js` exporta `saveToDrive({ token, account, folder, draft, storage, locks, fetch })`. El llamador debe obtener en memoria el token y la identidad estable de la misma sesión Google, pedir selección explícita de carpeta (`{ id, name }`), advertir los permisos solicitados y entregar el borrador exacto leído del registro `share-android-draft`, `localStorage`, `navigator.locks` y `fetch`. La identidad y la selección son responsabilidad del llamador: el módulo no autentica ni abre el selector.

Bajo el bloqueo del borrador, el módulo guarda en ese mismo registro el ID pregenerado, la identidad, el ID de carpeta y el contenido esperado antes de crear. No guarda el token. Luego comprueba por ID metadatos y contenido; devuelve `{ status: 'verified', id }` únicamente si coinciden. `mismatch` indica otra cuenta o carpeta, `stale` un borrador distinto al almacenado, `conflict` datos distintos, `retryable` un 404 inconcluso en la lectura previa y `uncertain` otras imposibilidades de confirmar. Para recuperar, volver a llamar con el borrador almacenado y la misma cuenta y carpeta: primero lee por ID. Un 404 inconcluso permite ofrecer por separado un reintento explícito con el mismo ID; solo tras confirmarlo se vuelve a validar y leer bajo el bloqueo antes de una eventual creación. Una lectura fallida o un 409 no prueban ausencia ni éxito.

La interfaz conecta el módulo mediante Firebase con persistencia en memoria y el selector de carpetas existente. Antes de iniciar sesión muestra los permisos; solicita una carpeta explícita y confirmación antes de crear. Al recuperar un intento requiere la misma cuenta y carpeta y primero verifica; un 404 permite ofrecer un reintento separado con confirmación humana. Cuando el registro contiene identidad de recuperación (`drive`), bloquea la edición de nota y el descarte, conserva el pendiente ante otra captura, que se agrega por separado a la bandeja local, y muestra el resultado como incierto. También comprueba el registro bajo el bloqueo antes de modificarlo, incluso si otra pestaña inició el intento. El módulo no protege contra borrado del almacenamiento, dispositivos distintos ni modificaciones externas.

La ruta de desarrollo es `/pruebas/share-android/` en el servidor Vite del proyecto. Desde la raíz, `npm run build:share-android` compila el prototipo y sus imports de Firebase y TypeScript en `pruebas/share-android/dist/`, separada del build principal. El comando reemplaza el contenido de esa salida generada; no guardar allí trabajo propio. Firebase Hosting está configurado para servir solamente esa carpeta, no las fuentes ni las pruebas. El build no publica ni accede a ninguna cuenta. No se validaron OAuth, Picker, Android ni el hosting desplegado; no hay autorización para cuentas reales o despliegue.

### Finalización local explícita

Tras seleccionar la misma cuenta y carpeta, «Finalizar captura anterior verificada» pide confirmación y vuelve a comprobar bajo el bloqueo la ficha y el seguimiento pendiente. Solo si ambos coinciden y el borrador sigue intacto elimina el borrador local; no escribe en Drive ni marca la captura como procesada. Un intento antiguo sin identidad de seguimiento no puede finalizarse por esta vía. Los errores, conflictos o cambios conservan el borrador. Las comprobaciones no impiden cambios externos posteriores ni protegen frente a la pérdida del almacenamiento local.

## Propuesta pendiente: reintento explícito con el mismo ID

El recorrido descrito a continuación está implementado para pruebas locales simuladas; no se ha validado con Drive real ni en Android. El objetivo es dar una salida humana a un intento incierto sin generar otro ID ni tratar un `404` como prueba de ausencia.

1. Conservar en el mismo pendiente la identidad de captura, el ID de Drive pregenerado, la identidad estable de la cuenta, el ID de carpeta y el contenido exacto esperado, antes de cualquier creación. El token permanece solo en memoria. El pendiente depende del almacenamiento de ese navegador y dispositivo: borrarlo, perderlo o que falle su escritura puede impedir la recuperación. Si no se puede persistir y releer lo necesario, no enviar la creación.
2. Tras iniciar sesión, la persona debe seleccionar explícitamente la misma cuenta y carpeta de prueba. Bajo el mismo bloqueo del borrador usado por la interfaz y el módulo, releer el pendiente y comprobar que sigue intacto y que cuenta, carpeta y contenido coinciden con el intento. Si falta o está corrupto, cambió el borrador, no coincide la cuenta o carpeta, o no se puede adquirir el bloqueo, detenerse sin escribir ni generar otro ID. Pedir recuperar la selección correcta o resolver el problema; no sustituir silenciosamente el intento. Mantener bloqueados la edición y el descarte mientras exista identidad de recuperación.
3. Antes de ofrecer el reintento, consultar por el ID conservado metadatos y contenido. Si coinciden ID, nombre esperado, tipo Markdown, carpeta única, estado no eliminado y contenido exacto, confirmar la ficha sin crear otra. Si se encuentra algo distinto, detenerse y mostrar el conflicto sin sobrescribir ni declarar éxito. Si la lectura devuelve `404`, informar que **no demuestra ausencia**: podría existir sin ser accesible en ese contexto. Otros errores de lectura, permisos, sesión o red tampoco demuestran ausencia; resolverlos antes de ofrecer reintento. No interpretar una lectura parcial como coincidencia.
4. Tras un `404` inconcluso, ofrecer a la persona una acción separada «Reintentar con el mismo ID», explicando la incertidumbre, la cuenta y carpeta seleccionadas y que se enviará de nuevo el mismo contenido. No reintentar automáticamente. Si cancela, conservar el pendiente sin escribir. Si confirma, volver a validar bajo el bloqueo el pendiente, cuenta y carpeta y efectuar la comprobación previa; si ahora coincide, confirmar sin crear; si aparece un conflicto u otro error, detenerse. Si sigue devolviendo `404`, enviar explícitamente la misma creación con el ID, carpeta y contenido conservados, sin generar uno nuevo. El bloqueo debe cubrir validación, comprobación, posible envío y verificación posterior; su alcance y comportamiento ante pestañas o procesos terminados necesitan pruebas y no protegen otros dispositivos ni cambios externos.
5. Tras cualquier respuesta de creación, incluso éxito o `409 Conflict`, consultar nuevamente por ese ID y comprobar todos los metadatos y el contenido. Solo una coincidencia completa permite declarar «guardada en Drive». Un `409` no confirma identidad, ubicación ni contenido; una respuesta perdida, error de red, permisos, `404`, lectura incompleta o contenido distinto mantiene el intento sin confirmar y conservado. Mostrar conflicto si se observan datos distintos y, en los demás casos, resultado incierto con orientación para revisar sesión y carpeta. No borrar ni regenerar el intento por error. Una comprobación posterior tampoco garantiza que otro actor no cambie la ficha después.

El ID pregenerado y el `409` se observaron en las pruebas manuales acotadas descritas en el [diseño de confirmación](diseno-confirmacion-capturas.md); allí también se recuperó un pendiente tras recarga. El flujo y el alcance del bloqueo se probaron con respuestas simuladas; no se simuló una pérdida real de respuesta HTTP ni se validó la concurrencia real del reintento. Que reutilizar el ID limite duplicados en este contexto es una hipótesis a validar para permisos, tipo de archivo y condiciones reales; no se promete unicidad global ni seguridad ante operaciones simultáneas. La propuesta no accede a cuentas ni autoriza una prueba real.

### Pruebas necesarias antes de implementarlo como recorrido fiable

- Con datos simulados, verificar conservación y relectura del intento antes de enviar, ausencia de token en persistencia, fallo de almacenamiento y recarga; el rechazo no debe borrar ni alterar pendiente ni ID.
- Verificar que cuenta, carpeta, contenido o borrador distintos, pendiente corrupto y bloqueo no disponible impiden escribir; probar la coordinación de edición, descarte y guardado en pestañas que comparten el bloqueo, sin extrapolar a dispositivos distintos.
- Verificar lectura previa coincidente sin creación; `404` sin afirmación de ausencia; errores de red, sesión y permisos sin reintento; metadatos o contenido distintos sin sobrescritura. Comprobar cancelación y confirmación humanas y que no haya reintento automático.
- Tras confirmación, comprobar nueva validación y lectura previa, y que solo un `404` inconcluso permite enviar la creación con exactamente el ID, carpeta y contenido conservados. Cubrir cambios entre la primera lectura y la confirmación.
- Simular éxito, respuesta perdida, error y `409`, seguidos de lecturas coincidentes, fallidas o contradictorias: solo la coincidencia completa confirma; todas las demás conservan el intento. Probar también lectura parcial, archivo eliminado o movido y cambio externo durante la verificación.
- Con autorización específica posterior y datos ficticios, validar permisos, tipo de ficha, acceso y el recorrido real en Android y computadora, incluyendo desconexión real y condiciones concurrentes delimitadas. Registrar límites observados sin guardar tokens ni datos privados.

## Decisiones técnicas pendientes

- Formato de ficha y carpeta de bandeja, separados del Semillero; cómo evitar depender de un índice compartido propenso a sobrescrituras.
- Almacenamiento local, retención y manejo de pestañas o dispositivos concurrentes; mecanismos y límites de recuperación.
- Configuración OAuth y origen HTTPS de prueba, permisos mínimos y flujo de autenticación en Android.
- Diseño del Share Target POST, registro y alcance del service worker, y comportamiento seguro si no intercepta la solicitud.
- Cómo listar pendientes en la aplicación de computadora, sin invocar IA y sin alterar capturas.
