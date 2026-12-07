# Finalizar captura verificada

Resolver el bloqueo del borrador con verificación segura y pruebas simuladas; no usar Drive real durante el desarrollo.

## Specs

- S1: «finalizar la captura anterior solo después de volver a comprobar la ficha y su seguimiento».
- S2: «Si la comprobación es incierta o el borrador cambió, debe conservarlo intacto».
- S3: «Finalizar el borrador local no marcaría la captura como procesada: en Drive seguiría pendiente».
- S4: «evite duplicados».

## Tasks

- T1 [S1-S4] Implementar finalización explícita segura y pruebas simuladas; ruta: worker; commit: 769d2ac (verificación independiente pendiente). Risk: item 1 (datos locales) e item 4 (concurrencia).
- T2 [S1-S4] Verificar independientemente y revisar la unidad; ruta: verify; commit: pendiente. Risk: item 1 y item 4.

## Log

- L1: «hagamoslo» (acepta implementar la salida segura propuesta tras reproducir el bloqueo).
- L2: Implementación local sin commit; pruebas del autor RED/GREEN. 69 pruebas, lint y build Android pasaron en árbol vivo. Verificador independiente no ejecutó pruebas: preparación aislada falló; no se aprobó. Evaluación de revisión nativa no disponible: archivos sin seguimiento requieren declaración explícita. No se publicó ni se accedió a Drive real. El borrador existente pertenece al origen de la vista previa anterior: una URL nueva no comparte su almacenamiento.
