# Recovery record prototype

## Página local simulada

Desde la raíz del proyecto, inicia el servidor de desarrollo documentado con `HOST=127.0.0.1 npm run dev` y abre `http://127.0.0.1:3000/pruebas/registro-recuperacion/`. Usa únicamente contenido ficticio: no hay inicio de sesión, credenciales ni acceso a Google; el adaptador de Drive es una simulación local. No está integrada en la aplicación.

Pulsa «Crear o comprobar el mismo registro» para crear y verificar. Para probar una respuesta perdida, marca la casilla antes de crear: el resultado es incierto hasta comprobar de nuevo, incluso tras recargar. Ambos estados se guardan en el almacenamiento local del navegador; borrar los datos del sitio elimina la simulación. La página usa la clave `recovery-record` del prototipo en el mismo origen, por lo que debe usarse en un perfil de navegador de prueba sin datos importantes. Usa una sola pestaña y un dispositivo a la vez. El contenido queda fijado al crear el intento; para iniciar otro experimento, borra los datos del sitio de ese perfil de prueba.

`recoverRecord` accepts injected storage and fetch functions, a non-secret account identifier, a Drive folder ID, a token held only in memory, and the exact future record content supplied by its caller. It stores the pregenerated ID, account identifier, folder and expected content locally before creation, then verifies the Drive file before returning `verified`. The caller must supply the identifier for the signed-in account; a missing or different identifier fails closed before any network request. An existing local record is only verified, never recreated after a 404 or an uncertain response. The prototype does not modify a vault or mark captures processed.

Processing must be serialized on **one device at a time** by the caller. This prototype does not provide automatic protection against simultaneous devices. It is isolated from the application and has only fake Drive tests; do not use real accounts or data with it.
