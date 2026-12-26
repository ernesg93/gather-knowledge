# Simulación aislada (experimental)

Esta entrada usa la aplicación de escritorio real con autenticación, selección de carpeta, bóveda y análisis ficticios. Los datos viven solamente en memoria y se reinician al recargar. No usar una cuenta o carpeta real. La prueba descrita abajo no reemplaza una prueba real de Drive.

Para una prueba controlada, iniciar `./node_modules/.bin/vite --config pruebas/simulacion-captura/vite.config.ts --host 127.0.0.1 --port 4175 --strictPort`. Antes de navegar a `http://127.0.0.1:4175/`, configurar el navegador para bloquear todas las solicitudes excepto las destinadas a `127.0.0.1:4175`. El `fetch` de la entrada también rechaza cualquier operación que no pertenezca a sus respuestas ficticias, pero no sustituye el bloqueo de red del navegador. Al terminar, detener el servidor.

La carpeta de ejemplo contiene una captura y un seguimiento pendiente. `?fail=save` provoca un fallo ficticio al escribir la fuente. El estado observable de prueba es `window.simulation`: incluye original, estado del seguimiento, escrituras de bóveda, número de actualizaciones del seguimiento y solicitudes de análisis. No incluye recuperación, reconciliación ni persistencia entre dispositivos.

La configuración no carga los archivos de entorno del proyecto y utiliza `/tmp/synapse-capture-vite-cache` para la caché de Vite. Esta entrada no se incluye en el build normal de producción.

## Evidencia de navegador

Se probaron manualmente dos contextos Playwright nuevos, con service workers bloqueados y una regla de red instalada antes de navegar que solo permitió `http://127.0.0.1:4175`. Una solicitud de control a `https://example.invalid` fue bloqueada por esa regla. No se usaron cuenta, Drive, bóveda ni proveedor de IA reales.

- Éxito: la interfaz mostró la ficha pendiente y su original, la envió a la cola, analizó y permitió editar el título. Antes de guardar, el seguimiento seguía pendiente y no había escrituras; el análisis recibió el original. Tras guardar, la fuente y `index.json` contenían el título editado, se escribieron también los metadatos `INDEX.md`, el seguimiento cambió a procesado una vez y el original siguió intacto y visible. La bandeja mostró «Procesada» sin botón para volver a encolarla.
- Fallo `?fail=save`: la primera escritura ficticia falló y se mostró el aviso de posibles archivos parciales. Tras 1,5 segundos había un intento de escritura, ninguna actualización de seguimiento y el original seguía intacto y visible como pendiente. Un segundo clic manual no añadió escrituras y mostró el aviso de intento previo.

La prueba no cubre guardados con páginas Wiki, fallo de metadatos o incertidumbre en la actualización del seguimiento en la interfaz; tampoco demuestra persistencia real, permisos, captura móvil ni recuperación entre dispositivos. La observación del número de intentos tras el fallo está limitada a esa espera y al segundo clic manual.
