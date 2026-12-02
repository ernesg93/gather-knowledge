# Diseño propuesto: identidad y confirmación de capturas

Este documento propone cómo conservar una captura de enlace de Android hasta que se confirme en la bóveda correcta. No describe una implementación existente. Complementa [la primera etapa](captura-android-primera-etapa.md) y [la investigación de Drive](investigacion-captura-android-drive.md).

## Objetivo

Cada captura debe tener una identidad estable antes del primer intento de guardado. La aplicación solo debe decir «guardada en Drive» cuando pueda verificar que el registro correcto existe en la bóveda elegida. El análisis posterior no debe borrar la captura.

## Identidad y contenido

- Asignar un identificador único a cada acto de captura antes de intentar guardarlo; conservarlo durante la recuperación o repetición del mismo intento.
- Guardar el identificador junto al enlace original, la fecha, la nota opcional y la identidad de la bóveda elegida. La URL no es la identidad: una persona puede querer capturar la misma fuente más de una vez.
- El identificador debe permitir buscar o reconocer el registro correspondiente en Drive. El formato concreto y la forma de consulta deben validarse con la API y permisos reales; un nombre de archivo por sí solo no garantiza unicidad en Drive.
- Una repetición debida a un resultado incierto debe intentar reconocer la misma captura, no generar otra identidad. No se promete prevención absoluta de duplicados hasta verificar el mecanismo y sus condiciones de concurrencia.

## Opción investigada: ID pregenerado de Drive

La [documentación de Google Drive](https://developers.google.com/workspace/drive/api/guides/create-file) permite solicitar un ID con [`files.generateIds`](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/generateIds) antes de crear un archivo y utilizarlo en la creación. Si el archivo se creó, una repetición con ese mismo ID devuelve `409 Conflict` en lugar de crear otro archivo con ese ID. Es una opción para investigar, no una garantía ya implementada o probada en esta aplicación.

Para una captura con conexión, se propone conservar el ID pregenerado junto con los datos pendientes antes de crear una ficha Markdown. Si la respuesta se pierde, se debe comprobar por ese ID que el archivo corresponde a la captura, su contenido y la bóveda esperada; un `409` por sí solo no confirma esos datos. Si no se puede comprobar, el resultado sigue siendo incierto. Un nuevo acto intencional de captura debe tener otra identidad, aunque repita la URL.

La generación requiere acceso a Drive; no resuelve la captura sin conexión ni la pérdida de datos locales pendientes. El método documenta `drive.file` entre sus permisos admitidos, pero deben comprobarse los permisos y la configuración reales. Hay restricciones para archivos nativos de Google Workspace y conversiones. También quedan por probar el tipo de ficha elegido, el acceso desde ambos dispositivos y los efectos de operaciones simultáneas o ediciones posteriores.

## Resultado de la prueba manual

Se realizó una prueba desde la computadora con una cuenta de Google y una carpeta de prueba separada. La página temporal obtuvo un ID pregenerado, creó una ficha Markdown y comprobó por lectura que coincidían el ID, nombre, tipo, carpeta y contenido. Una segunda creación con el mismo ID devolvió **HTTP 409 Conflict**. La ficha quedó en Drive; no se eliminó automáticamente.

Se realizó una segunda prueba con una ficha nueva en la misma carpeta: tras recibir un estado HTTP exitoso de creación, la página descartó el cuerpo de la respuesta y recuperó la ficha mediante el ID pregenerado. La verificación de ID, nombre, tipo, carpeta y contenido coincidió; una repetición de la creación devolvió **HTTP 409 Conflict**. La segunda ficha también quedó en Drive.

En una tercera prueba se guardó un pendiente ficticio en el navegador y se recuperó después de recargar. Tras volver a iniciar sesión y elegir la misma carpeta, se creó una ficha nueva con un ID pregenerado conservado localmente; después de descartar el cuerpo de la respuesta exitosa, se recargó de nuevo, se inició sesión, se eligió la misma carpeta y se verificaron por ID el nombre, tipo, carpeta y contenido. Tanto el pendiente local como la ficha quedaron conservados; no se guardó el token en el pendiente.

La persona usuaria también localizó las tres fichas de prueba en Google Drive desde Android y pudo leer sus contenidos. Esto comprueba su acceso mediante Google Drive en ese teléfono, no el acceso a la bandeja desde Synapse Wiki ni la sincronización offline.

Estos resultados confirman únicamente los recorridos con la cuenta, navegador y configuración usados, no una garantía general. La simulación descartó el cuerpo después de conocer el estado exitoso: no reprodujo una desconexión real ni la pérdida del estado HTTP. No se probó eliminación de datos del navegador, captura desde Android, acceso entre dispositivos desde Synapse Wiki, concurrencia ni operación offline. Durante el inicio de sesión y la selección de carpeta el navegador mostró avisos de políticas de ventana; no impidieron completar la primera prueba.

## Estados visibles

| Estado | Significado para la persona |
| --- | --- |
| Recibida | La aplicación recibió el enlace; aún no se confirmó su conservación en Drive. |
| Pendiente de guardar | Se está resolviendo la sesión, la bóveda o el guardado; no debe presentarse como confirmado. |
| Resultado incierto | No llegó una respuesta concluyente. La app debe comprobar si existe la captura antes de ofrecer otro intento. |
| Guardada en Drive | Drive confirmó el registro o una comprobación posterior verificó su identidad y contenido en la bóveda correcta. |
| Pendiente de análisis | Estado de procesamiento independiente: una captura guardada aún no se analizó. |

Un fallo explícito debe mostrarse sin borrar el contenido pendiente. La app debe explicar qué datos están conservados y dónde; recibir un enlace no implica disponer del video o de su transcripción offline.

## Protocolo propuesto

1. Recibir y validar el enlace, solicitar opcionalmente una nota y asignar una identidad estable.
2. Conservar temporalmente lo recibido mientras se comprueba la sesión y se elige la bóveda. Si el mecanismo local no puede garantizar recuperación tras cierre o fallo, informarlo y no declarar la captura confirmada.
3. Antes de escribir, asociar la captura con la cuenta y la bóveda elegidas. Si cambian durante el proceso, no guardar silenciosamente en otra bóveda.
4. Enviar el registro a la bandeja separada del Semillero. El almacenamiento y la consulta concretos quedan por diseñar y probar.
5. Si Drive confirma la escritura y se identifica el registro esperado en la bóveda correcta, informar «guardada en Drive».
6. Si la respuesta no permite saber qué ocurrió, conservar la identidad y los datos pendientes, comprobar Drive y distinguir entre registro encontrado, ausente y comprobación imposible. No afirmar éxito ni ausencia cuando no se pudo comprobar.
7. Al abrir la aplicación en la computadora, listar los registros pendientes de esa misma bóveda sin usar IA. Procesar uno posteriormente debe mantener la captura original y registrar su relación con el resultado.

La recuperación de enlaces y notas no confirmados y la disponibilidad offline requieren una solución de almacenamiento local con límites explícitos. La primera etapa presupone conexión; no se garantiza que un enlace capturado sin conexión sobreviva al cierre de la aplicación.

## Casos a verificar antes de considerar el recorrido fiable

| Caso | Resultado esperado |
| --- | --- |
| Guardado exitoso | La captura aparece una vez en la bóveda correcta y es visible desde la computadora, con enlace y nota íntegros. |
| Fallo antes de guardar | No aparece una confirmación falsa; los datos siguen disponibles para la recuperación según el mecanismo implementado. |
| Respuesta perdida después de guardar | La comprobación reconoce el registro existente o muestra incertidumbre; no declara una ausencia no comprobada. |
| Repetición del mismo intento | Se mantiene la identidad de captura; comprobar si el mecanismo evita duplicados bajo las condiciones soportadas. |
| Sesión vencida o cambio de cuenta/bóveda | No se escribe en una biblioteca distinta sin elección explícita y no se pierde silenciosamente el contenido recibido. |
| Dos sesiones o dispositivos | Verificar concurrencia y acceso a la misma bóveda; no asumir que una búsqueda seguida de creación es atómica. |
| Análisis posterior fallido o ambiguo | La captura confirmada sigue existiendo; un resultado incierto puede ir al Semillero sin sustituirla. |

## Prueba de acceso a la misma bóveda

En un entorno autorizado y con datos de prueba, iniciar sesión con la misma cuenta en Android y computadora, seleccionar la misma bóveda y comprobar creación, lectura y listado de un registro de prueba con los permisos existentes. Registrar también qué pasa tras cerrar sesión y al volver a seleccionar la bóveda. No usar ni modificar una biblioteca personal real sin autorización expresa; la prueba real requiere aplicación ejecutable, configuración OAuth y dispositivos disponibles.

## Decisiones aún abiertas

- Formato del registro, ubicación exacta e identidad compatible con Drive.
- Mecanismo seguro de recuperación ante resultado incierto y límites de concurrencia.
- Cómo se conserva el contenido temporal durante inicio de sesión o fallo, y qué garantías se pueden ofrecer.
- Alojamiento seguro de la PWA, permisos OAuth y acceso real entre dispositivos.
- Política de eliminación explícita y conservación a largo plazo de la fuente y sus derivados.
