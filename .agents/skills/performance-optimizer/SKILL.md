---
name: performance-optimizer
description: "Medir y optimizar el rendimiento de aplicaciones web, servidores o bases de datos. Activar ante latencia, lentitud, consumo alto de recursos, regresiones o solicitudes de optimización verificable."
---

# Optimización de rendimiento

1. Define el escenario, la carga, el entorno y la métrica. Captura una línea base repetible con las herramientas del proyecto. Registra condiciones de caché, red, dispositivo o concurrencia según corresponda.
2. Aísla el cuello de botella. En web, revisa LCP, INP, CLS, carga inicial, bundles, red, renderizado e hidratación según el síntoma. Distingue mediciones de laboratorio y datos de campo. En backend, revisa latencia, consultas, índices, concurrencia, memoria y complejidad algorítmica.
3. Ajusta primero la causa respaldada por evidencia. Evalúa división y carga diferida del código, imágenes, fuentes, renderizados o cálculos repetidos. Para backend, revisa planes de consulta, costes de índices, caché, procesamiento asíncrono y vida útil de recursos según el perfil.
4. Repite la medición con la misma carga y condiciones. Ejecuta varias corridas cuando haya variación. Comprueba que el cambio preserve resultados y que el coste en otras métricas sea aceptable.
5. Cuando falte instrumentación, especifica la hipótesis, evidencia disponible y medición pendiente.

Preserva frescura, invalidación y aislamiento de datos al cambiar cachés. Afirma mejoras cuantitativas solo con mediciones comparables.

**Verificación:** registra línea base, resultado posterior, entorno y comprobaciones de regresión.

**Entrega:** causa identificada, cambio y métricas antes y después. Marca como potencial cualquier mejora pendiente de medir.
