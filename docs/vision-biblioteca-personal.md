# Visión: biblioteca personal de conocimiento

Este documento conserva las intenciones y decisiones conversadas para Synapse Wiki. Es una guía de producto, no una descripción de funcionalidades ya implementadas. Las propuestas y preguntas abiertas no son compromisos de implementación.

## Propósito

Ayudar a una persona a conservar y reencontrar conocimientos descubiertos en videos, artículos, archivos y notas. La aplicación organiza fuentes en una wiki que permite volver a la evidencia original, explorar relaciones y consultar el conocimiento tanto personalmente como con agentes de IA. También puede preparar material para estudiar en NotebookLM/Gemini Notebook.

El problema de partida es encontrar contenido interesante desde el teléfono y, tiempo después, recordar una idea sin saber en qué video o página apareció. La captura no debe exigir decidir de inmediato en qué cuaderno o tema guardar la fuente.

## Decisiones acordadas

- Cada persona tendrá una biblioteca completamente separada: su propia bóveda, fuentes y configuración. Compartir la aplicación no implica compartir las bibliotecas.
- La biblioteca debe ser portable: Markdown y fuentes accesibles para personas y herramientas, no encerrados exclusivamente en la aplicación. Google Drive es el almacenamiento inicial previsto; una copia local accesible permitiría usar Obsidian y agentes.
- La captura desde el teléfono puede quedar pendiente hasta abrir la aplicación en la computadora. No es necesario ejecutar IA durante la captura.
- La bandeja de capturas pendientes debe estar separada del Semillero: este aloja resultados **ya analizados** cuya asociación temática no está clara.
- Una captura confirmada como guardada no debe perderse por analizarla, clasificarla, cerrar la aplicación o sufrir un fallo. El procesamiento no debe consumirla ni borrarla automáticamente.
- Dentro de las posibilidades técnicas y legales, se debe conservar una copia lo más fiel posible de la fuente para consultarla offline, incluso usando IA local. Un enlace por sí solo no equivale a conservar el contenido.
- Debe ser posible consultar las fuentes y la wiki tanto por una persona como por una IA. La síntesis no debe confundirse con el original.

## Recorrido previsto

```text
Teléfono: capturar enlace o archivo
    ↓
Bandeja de entrada: pendiente de análisis
    ↓
Computadora: procesar con el proveedor elegido
    ├── Tema claro → fuentes organizadas y wiki
    └── Tema incierto → Semillero
    ↓
Consultar wiki y fuentes desde la aplicación, Obsidian o un agente
```

Este recorrido es una intención de diseño. Aún hay que comprobar qué pasos soporta la aplicación actual y cómo sincronizarlos entre dispositivos.

## Conservación y consulta

Una fuente puede tener varias representaciones, según lo que sea posible obtener:

| Representación | Propósito |
| --- | --- |
| Original recibido o copia obtenida | Conservar la evidencia con la mayor fidelidad posible, sin sobrescribirla al generar resúmenes. |
| Texto extraído o transcripción | Facilitar la lectura, la búsqueda y la consulta por IA; puede omitir información visual o contener errores. |
| Ficha de fuente | Identificar origen, metadatos, contenido conservado, limitaciones y vínculos con la wiki. |
| Páginas de la wiki | Sintetizar y relacionar conocimiento, manteniendo trazabilidad hacia las fuentes. |

La disponibilidad offline depende tanto de haber conservado el contenido como de tener una copia local accesible en el dispositivo. Guardar solo un enlace no garantiza que el contenido siga disponible. Videos, páginas web y otros materiales pueden tener limitaciones de acceso, tamaño, derechos o condiciones de uso.

La aplicación no debería confirmar una captura como guardada antes de que el almacenamiento correspondiente la haya aceptado. Si el análisis falla o se interrumpe, la captura confirmada debe seguir disponible. La eliminación, en caso de ofrecerse, debe ser explícita y dejar claro qué se borra.

## Privacidad y proveedores

Cada persona elige su proveedor. Guardar archivos en su propio Drive no implica que el contenido permanezca exclusivamente allí: al usar un modelo remoto, el contenido enviado puede ser procesado por ese proveedor. Una configuración local no debe pasar a la nube mediante un respaldo sin que esto sea comprensible y se decida explícitamente.

Las credenciales deben mantenerse separadas del contenido portable de la biblioteca. Su almacenamiento y protección dependen de dónde se ejecute la aplicación y están pendientes de diseño. Una suscripción a una herramienta de IA no garantiza acceso desde otra aplicación.

## Abierto para investigar

- Inventariar qué conserva actualmente la aplicación por tipo de fuente: enlace, artículo, YouTube, PDF, documento, imagen y texto; distinguir original, extracción, metadatos y límites offline.
- Diseñar la captura móvil y la sincronización de la bandeja hacia la computadora, incluidos archivos adjuntos y fallos. No está decidido el mecanismo ni se ha confirmado la integración con el menú Compartir del teléfono.
- Definir cómo registrar el procesamiento y enlazar la captura conservada con sus resultados, sin pérdida ni duplicación accidental.
- Comprobar la compatibilidad de lectura y edición con Obsidian y agentes, incluidos conflictos de sincronización e índices desactualizados.
- Decidir la forma de distribución: aplicación web compartida, instancia local por persona o programa de escritorio. Una interfaz en navegador también puede ejecutarse localmente.
- Diseñar credenciales y aislamiento acordes con la distribución elegida; revisar acceso a rutas y URLs de proveedores antes de una exposición compartida.
- Definir sincronización y copias de seguridad: una copia sincronizada no sustituye por sí sola una estrategia de recuperación.
- Evaluar la exportación a NotebookLM/Gemini Notebook. La API oficial consultada se describía como vista previa pública; verificar sus condiciones y disponibilidad antes de depender de ella.

## Referencias aportadas

- [LLM Wiki de Andrej Karpathy](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f)
- [obsidian-llm-wiki](https://github.com/GD4AI/obsidian-llm-wiki/blob/main/docs/README_ES.md)
- [karpathy-llm-wiki de Astro-Han](https://github.com/Astro-Han/karpathy-llm-wiki)
- [Ayuda de Obsidian](https://obsidian.md/help/)
- [API de Gemini Notebook](https://developers.google.com/notebook/docs)
- [Ayuda de Gemini Notebook](https://support.google.com/gemininotebook/?hl=en#topic=16164070)
- [Guía de NotebookLM](https://artificialcorner.com/p/notebooklm-basics)
- [Gentle Shell](https://github.com/Gentleman-Programming/gentle-shell)
