---
name: token-efficiency
description: "Reducir lecturas, contexto y operaciones redundantes en tareas de desarrollo con alcance definido o repositorios grandes. Activar cuando se pida ahorrar tokens, enfocar una investigación o limitar un cambio."
---

# Eficiencia de contexto

1. Fija el resultado esperado, el alcance y la verificación mínima que demuestra el cambio.
2. Consulta las instrucciones aplicables. Ubica puntos de entrada, usos y pruebas con búsquedas acotadas por ruta o símbolo. Lee los fragmentos necesarios y el contexto de sus contratos.
3. Reutiliza resultados y código ya disponibles. Agrupa consultas independientes cuando ayude. Amplía la inspección cuando falte evidencia, haya efectos indirectos o lo exija una prueba.
4. Haz el cambio mínimo correcto. Ejecuta primero las verificaciones centradas en el comportamiento afectado y amplíalas según el riesgo y las reglas del proyecto.
5. Si el trabajo se prolonga, conserva un resumen breve del objetivo, decisiones, archivos y comprobaciones pendientes.

Evita repetir búsquedas sin evidencia nueva, regenerar código funcional o producir archivos sin una necesidad concreta. Mantén las comprobaciones de corrección, seguridad, compatibilidad y mantenibilidad. Reporta un ahorro de tokens solo si hay una medición comparable.

**Verificación:** relaciona cada cambio con un requisito y confirma el flujo afectado desde su entrada habitual.

**Entrega:** cambio, comprobaciones ejecutadas y pendientes relevantes.
