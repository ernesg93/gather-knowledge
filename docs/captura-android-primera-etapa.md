# Captura de enlaces desde Android: primera etapa

## Objetivo

Permitir que una persona comparta un enlace de YouTube desde Android, confirme que quedó guardado en la bandeja de su propia bóveda de Google Drive y lo encuentre pendiente al abrir Synapse Wiki en su computadora, sin usar IA durante la captura.

Esta es una especificación de diseño, no una descripción de una funcionalidad ya implementada. Complementa [la visión de biblioteca personal](vision-biblioteca-personal.md).

## Recorrido previsto

1. La persona comparte un enlace desde YouTube y selecciona Synapse Wiki en el menú Compartir de Android.
2. La aplicación presenta el enlace recibido y permite agregar una nota personal opcional, sin exigir una categoría ni analizar el contenido.
3. La persona confirma el guardado en su propia bóveda. Si no hay sesión válida o bóveda seleccionada, la aplicación debe indicarlo y permitir resolverlo antes de guardar.
4. La aplicación informa que la captura está guardada en Drive únicamente después de recibir confirmación del almacenamiento. Debe indicar qué se conservó y no sugerir que el video o su transcripción se guardaron si no ocurrió.
5. Al abrir la aplicación en la computadora, la persona puede encontrar la captura en una bandeja de entrada, pendiente de análisis.
6. El análisis posterior, si la persona lo inicia, no debe borrar ni consumir la captura original. Un resultado analizado de clasificación incierta pertenece al Semillero, no a la bandeja de capturas sin analizar.

## Bandeja de capturas pendientes en la computadora

La bandeja reúne las capturas confirmadas en la bóveda que aún requieren análisis o revisión. Es distinta del Semillero, que contiene resultados ya analizados cuya clasificación es incierta. Esta sección describe el comportamiento acordado, no una funcionalidad implementada.

Cada captura muestra el título recibido si existe, el enlace original, la nota opcional, la fecha y el estado de análisis. La persona puede abrir o copiar el enlace y elegir cuándo analizar. La interfaz debe indicar qué se conservó: guardar un enlace y una nota no significa guardar el video ni su transcripción.

| Estado de análisis | Significado y acción |
| --- | --- |
| Pendiente | Aún no se inició el análisis; la persona puede abrir el original o analizar. |
| Analizando | Hay un análisis en curso; la captura original se conserva. |
| Error de análisis | El análisis falló o se interrumpió; la captura sigue pendiente y puede intentarse nuevamente. |
| Lista para revisar | El resultado está disponible para revisión antes de guardarlo. |

El estado de guardado en Drive es independiente: un resultado incierto no debe presentarse como captura guardada y pendiente de análisis hasta que se confirme. Cancelar el análisis mantiene la captura en Pendientes.

Cuando la persona revisa y confirma el guardado del resultado, la captura deja de aparecer en Pendientes. El original permanece consultable desde el resultado guardado, también cuando este se envía al Semillero; no se borra ni se reemplaza con la síntesis. El mecanismo y la ubicación concretos de consulta del original quedan por definir.

## Requisitos del primer recorrido

- Conservar al menos el enlace compartido, la fecha de captura y la nota personal si se proporcionó.
- No requerir proveedor de IA ni iniciar análisis para capturar y guardar.
- Mantener separadas las bibliotecas y bandejas de cada persona.
- Distinguir el estado de guardado del estado de procesamiento: una captura confirmada puede estar pendiente de análisis.
- Conservar la captura confirmada si falla o se interrumpe un análisis posterior.
- Si el guardado falla, informar que no está confirmado; no mostrar una confirmación de Drive. Definir y comprobar cómo evitar perder lo ingresado durante la recuperación.
- No afirmar disponibilidad offline por el solo hecho de guardar un enlace en Drive. Un enlace no es una copia del video ni de su transcripción.
- Ofrecer una forma alternativa de introducir el enlace si la integración con Compartir no está disponible; el mecanismo concreto queda por definir.

## Alcance y límites

La primera etapa se centra en **un enlace de YouTube con conexión disponible**. Recibir y conservar archivos compartidos, guardar capturas sin conexión, obtener transcripciones y conservar copias offline de fuentes externas requieren diseño y verificación adicionales. No se descartan: están fuera de este primer recorrido, no de la visión general.

Se probó una PWA mínima con Web Share Target desde YouTube en un Redmi 15C con Chrome: el título y el enlace llegaron al prototipo publicado, y el enlace llegó en el campo `text`. La instalación tardó varias horas en aparecer; se desconoce la causa. Una prueba posterior con POST mostró el título y el enlace de un video en el mismo teléfono; no quedó confirmada la causa de las dificultades previas de instalación. Las pruebas no guardaron contenido en Drive ni demuestran compatibilidad general. El prototipo se encontró mediante «Más» en el menú Compartir de YouTube; ordenar o fijar el acceso se deja para el futuro. El alojamiento definitivo de la aplicación aún no está decidido.

## Preguntas técnicas abiertas

- Cómo identificar y validar un enlace compartido, incluyendo cuando Android lo entrega como texto.
- Cómo mantener la captura recibida mientras se resuelve una sesión vencida, se selecciona la bóveda o falla Drive, sin darla por confirmada prematuramente.
- Cómo representar y recuperar la bandeja en Drive sin confundirla con el Semillero ni duplicar capturas accidentalmente.
- Qué respuesta de Drive constituye la confirmación de guardado y cómo comprobar la recuperación desde la computadora.
- Qué permisos de Google y qué configuración de origen seguro y despliegue requiere el recorrido.
- Cómo conservar posteriormente el contenido de la fuente con la mayor fidelidad posible, dentro de las limitaciones técnicas y legales.

## Verificación prevista

Cuando exista una implementación, comprobar el recorrido real en Android y en la computadora: enlace y nota recibidos íntegramente, guardado confirmado en la bóveda correcta, ausencia de llamadas de análisis, lectura de la captura pendiente y conservación tras fallos o interrupciones. Verificar también que errores de sesión, permisos o red no se presenten como un guardado exitoso.

## Referencias

- [Web Share Target — Chrome for Developers](https://developer.chrome.com/docs/capabilities/web-apis/web-share-target)
- [share_target — MDN](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/share_target)
