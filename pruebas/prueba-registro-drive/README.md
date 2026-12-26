# Prueba aislada de recuperación en Drive

Esta página está preparada para una prueba real posterior, que requiere autorización separada. Durante el desarrollo usá solamente las pruebas simuladas; no conectes una cuenta ni escribas en Drive.

Para la prueba autorizada, desde la raíz usá `HOST=127.0.0.1 npm run dev` y abrí `http://127.0.0.1:3000/pruebas/prueba-registro-drive/`. Elegí una sola cuenta y carpeta de prueba separada. La confirmación muestra cuenta, nombre e ID de destino antes de crear o comprobar el registro ficticio fijo. Ningún archivo se elimina automáticamente ni se modifica una bóveda.

El token vive solo en memoria; al recargar hay que reconectar la misma cuenta y elegir la misma carpeta. El ID generado, cuenta, carpeta y contenido esperado se conservan en la clave local `prueba-registro-drive-record`: no borres los datos del sitio, pues perderías la identidad para comprobar el intento. Un resultado incierto no confirma creación ni ausencia; volvé a comprobar sin crear un duplicado. La opción de simulación descarta deliberadamente una respuesta exitosa de creación y lo informa, pero el registro sigue pendiente de verificación; tras recargar, desmarcala y comprobá el mismo registro. Un conflicto, error o resultado desconocido queda incierto.

El botón «Buscar registro ficticio (solo lectura)» usa `searchTestRecord` por separado de la acción de creación. Busca nombres de registros ficticios en la carpeta seleccionada y verifica metadatos y contenido de un único candidato. Una página adicional, búsqueda incompleta, error, ausencia o múltiples candidatos produce incertidumbre; no crea archivos. Solo se probó con respuestas simuladas y no identifica capturas reales.

Usá un único dispositivo a la vez. Web Locks serializa las operaciones de esta página en el mismo origen, no entre dispositivos o perfiles; si no está disponible, falla sin escribir. No hay integración con la aplicación principal. Las pruebas inyectan login, selector, red y almacenamiento simulados.
