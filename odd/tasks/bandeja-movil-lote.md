# Bandeja móvil y envío por lotes

Primera etapa de captura en teléfono y envío manual a Drive; preservar capturas y evitar confirmaciones falsas.

## Specs

- S1: «Acumularlos automáticamente»; «Cada enlace compartido se agrega a una bandeja local sin finalizar el anterior.»
- S2: «Avisar y dejar elegir»; «Mostrar que ya existe y permitir guardarlo otra vez si querés.»
- S3: «YouTube, Facebook, Instagram y artículos web»; «si, que se avise» (mismo video de YouTube desde otro minuto). «Reconocer el mismo video por su identificador, incluso si cambia el formato del enlace.» «Detectar coincidencias cuando podamos identificar de forma inequívoca la misma publicación.» «Los enlaces cortos o ambiguos quedan sin determinar.» «Detectar coincidencias solo para formatos de publicación que podamos identificar con seguridad.» «comparar la dirección y, como posible coincidencia, contemplar diferencias limitadas a parámetros de campaña conocidos.» «Conservaríamos el enlace original intacto»; «vos elegís si guardarlo de nuevo»; «No seguiríamos enlaces cortos por internet automáticamente».
- S4: «acumular localmente y enviar el lote manualmente a Drive como primera etapa».
- S5: «Verificada en Drive: se marca como guardada; no vuelve a enviarse en el próximo intento.» «Todavía no enviada: permanece pendiente en el teléfono.» «Resultado incierto: conserva su identidad de envío y se muestra aparte.» «Error confirmado: permanece pendiente».
- S6: «Mantener el borrador antiguo y su identidad de recuperación sin borrarlos ni migrarlos automáticamente.» «Conservar cada enlace original y la nota asociada.»
- S7: «envío secuencial»; «Una falla no debe presentar todo el lote como guardado.»

## Tasks

- T1 [S1,S6] Proteger borrador anterior y acumular capturas localmente; ruta: worker; commit: 6d15947 (verificación independiente y revisión nativa aprobadas). Risk: item 1 (datos locales), item 4 (concurrencia).
- T2 [S2,S3,S6] Advertir posibles duplicados y conservar elección y original; ruta: worker; commits: 7f5dc03, 6c14ccb (verificación independiente y revisión nativa aprobadas). Risk: item 1 (datos locales).
- T3 [S4,S5,S7] Enviar lote secuencial y recuperar cada resultado; ruta: worker; commit: f912122 (verificación independiente y revisión nativa aprobadas). Risk: item 1 (datos y Drive), item 4 (concurrencia).
- T4 [S1-S7] Verificar integración y límites; ruta: verify; commits: f912122, 5d79fed (verificación simulada; sin Android ni Drive real). Risk: item 1 y item 4.
- T5 [S1,S4-S7] Evitar pérdida de capturas entrantes durante espera de red del lote; ruta: worker; commit: 5d79fed (verificación independiente y revisión nativa aprobadas). Risk: item 1 y item 4.
- T6 [S3,S6] Comparar tiempos equivalentes de YouTube sin afirmar diferencias inexistentes; ruta: worker; commits: 4949727, 9e91c4e (verificación independiente y revisión nativa aprobadas). Risk: item 3 (comparador compartido).

## Log

- L1: «si, me parece bien» (acepta convertir el plan técnico en tareas y empezar por la protección del borrador existente y la cola local).
- L2: T1: 73 pruebas, lint y build Android aprobados en árbol vivo; verificador independiente S1 y S6 aprobó 13 pruebas simuladas, con RED de baseline. Sin Drive real ni Android real. Duplicados y lote no implementados en T1.
- L3: T2: pruebas enfocadas, suite, lint y build pasan. Verificador independiente estableció RED y encontró tres casos fallidos; corregidos con pruebas RED/GREEN del autor. La revalidación independiente no se ejecutó porque desapareció el archivo temporal de probes. Revisión nativa aprobada con observación informativa sobre formatos equivalentes de tiempos YouTube. Sin Drive real ni Android real.
- L4: T3: commit f912122; 87 pruebas, lint y build aprobados. Verificador independiente pasó ocho pruebas simuladas, incluyendo recuperación exitosa con el mismo ID; revisión nativa aprobada con avisos informativos. El bloqueo de toda la cola durante red puede impedir guardar una captura si se cierra su página mientras espera. No probado en Android ni Drive real.
- L5: Verificador de integración reprodujo incumplimiento S1: captura entrante espera bloqueo durante red y se pierde al cerrar su página; cuatro pruebas integradas adicionales pasaron. «continuamos?» autoriza continuar con el objetivo.
- L6: T5: commit 5d79fed, pruebas enfocadas, suite, lint y build aprobados; revisión nativa aprobada. Revalidación independiente no ejecutada: desaparecieron los probes temporales originales. No probado en Android o Drive real.
- L7: «seguimos?»; revisión nativa T2 observó aviso de diferencia para tiempos equivalentes como t=60 y t=1m, o ausencia y t=0.
- L8: T2: recuperados probes originales con SHA-256 verificado; 39/39 pasaron en 6c14ccb. T5/T4: probes originales recuperados; soporte de bloqueos corregido para nombres independientes conservando aserciones: baseline RED, 5d79fed GREEN, integración 4/4. T6: 4949727 y 9e91c4e; 37/37 pruebas independientes, revisión nativa aprobada. Suite final 92/92, lint y build Android aprobados en árbol vivo. En ese momento no se había probado en Android ni Drive real ni publicado.
- L9: Prueba manual posterior informada por la persona: demo instalada en Android; varios enlaces acumulados, aviso al repetir uno y nota agregada después de guardar una captura. Tras iniciar sesión y elegir carpeta de prueba, el lote terminó y las fichas correspondientes, incluida la nota, aparecieron en Drive.
- L10: En otra captura, se activó modo avión durante el envío; al restablecer conexión, la app mostró «Resultado incierto» y la ficha ya estaba en Drive. La app indicó «la captura tiene un envio protegido: no se modifico su nota». Al usar «enviar o comprobar lote», mostró «Lote terminado» y luego «verificada en drive»; la persona confirmó que se mantuvo una sola ficha y que contenía el enlace correcto. Este caso no demuestra todos los fallos de conexión ni concurrencia entre dispositivos.
