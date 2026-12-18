---
name: unit-test-engineer
description: "Crear, revisar y ejecutar pruebas unitarias de lógica crítica, casos límite, errores y regresiones. Activar cuando la tarea principal sea verificar comportamiento mediante pruebas automatizadas mantenibles."
---

# Ingeniería de pruebas unitarias

1. Detecta el framework, comandos y convenciones de las pruebas existentes. Reutiliza la infraestructura disponible, por ejemplo Vitest, Jest, React Testing Library, Node Test Runner, Pytest, JUnit o NUnit según el proyecto.
2. Identifica el contrato observable y prioriza reglas de negocio, caso correcto, límites, errores y regresiones pertinentes. Define resultado esperado y usa entradas que distingan comportamientos.
3. Implementa cada prueba con preparar, actuar y comprobar. Mantén estado independiente y controla tiempo, aleatoriedad o I/O cuando sean necesarios. Usa mocks en fronteras externas y comprueba resultados observables.
4. Para regresiones, comprueba que la prueba detecta el defecto sin la corrección cuando sea seguro hacerlo. Ejecuta la prueba dirigida y la suite pertinente. Si falla, distingue un defecto del producto, una expectativa incorrecta o una limitación del entorno.
5. Ajusta expectativas al contrato y corrige solo defectos confirmados dentro del alcance. Repite la verificación e informa los resultados.

Evita pruebas triviales orientadas a cobertura, dependencias del orden y afirmaciones sobre detalles internos sin valor para el contrato. Mantén el comportamiento de producción si la expectativa está equivocada.

**Verificación:** comprueba que cada prueba expresa el comportamiento previsto y registra los comandos, resultados y bloqueos observados.

**Entrega:** escenarios cubiertos, resultado de las pruebas y casos que quedaron sin verificar.
