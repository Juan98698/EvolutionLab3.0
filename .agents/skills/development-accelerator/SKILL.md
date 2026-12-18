---
name: development-accelerator
description: "Implementar funcionalidades y corregir errores con un flujo ágil y mantenible, usando el stack y las convenciones existentes. Activar cuando la tarea principal sea entregar un cambio de código funcional."
---

# Desarrollo de software

1. Identifica lenguaje, framework, comandos del proyecto y entrada habitual del flujo. Lee las convenciones y un ejemplo cercano. Define los criterios de aceptación, incluyendo el manejo de errores aplicable.
2. Elige el cambio más simple que cubra los criterios. Para tareas grandes, divide el trabajo en incrementos que se puedan verificar de forma independiente.
3. Reutiliza contratos y componentes existentes. Aplica el tipado del proyecto, separa responsabilidades y simplifica duplicaciones cuando hacerlo preserve el comportamiento y mejore la legibilidad.
4. Maneja entradas inválidas y fallos recuperables. Si el flujo permite reintentos, concurrencia o fallos parciales, comprueba la consistencia del estado y la compatibilidad con datos existentes.
5. Ejercita el recorrido normal y los errores relevantes. Ejecuta las comprobaciones del proyecto según el alcance. Añade una prueba si se solicita, si el proyecto la exige o si cubre una regresión específica.

Evita dependencias, abstracciones y cambios fuera del alcance sin una necesidad concreta. Usa composición donde simplifique el diseño.

**Verificación:** confirma cada criterio de aceptación desde la entrada habitual. Distingue resultados ejecutados de casos pendientes.

**Entrega:** comportamiento entregado, pruebas ejecutadas y decisiones que afecten a los usuarios o al código existente.
