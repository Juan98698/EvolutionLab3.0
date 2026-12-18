---
name: software-architect
description: "Diseñar o revisar límites de módulos, dependencias, contratos y cambios estructurales de software. Activar cuando una decisión afecte varias partes del sistema o su evolución, mantenibilidad o testabilidad."
---

# Arquitectura de software

1. Identifica el problema, los escenarios clave y las restricciones. Mapea entradas, módulos, dependencias, límites de datos y propietarios del estado.
2. Localiza los acoplamientos que dificultan cambios o pruebas. Detecta dependencias cíclicas, interfaces inestables y reglas de negocio atadas a detalles externos.
3. Compara implementar la mejora dentro de la estructura existente con alternativas proporcionales. Considera módulos por funcionalidad, capas o arquitectura hexagonal cuando resuelvan el problema. Evalúa costo operativo, compatibilidad y reversibilidad. Justifica explícitamente cualquier separación en servicios.
4. Define responsabilidades, dirección de dependencias, contratos y dueño de datos. Diseña el camino incremental y las comprobaciones en cada etapa. Incluye compatibilidad y reversión si hay una migración.
5. Para decisiones importantes, documenta la opción elegida, sus ventajas, desventajas y riesgos. Implanta una migración solo si está dentro del alcance autorizado.

Protege las reglas de negocio y evita abstracciones prematuras. Conserva contratos públicos y datos existentes según los requisitos.

**Verificación:** recorre un caso de uso representativo, comprueba direcciones de dependencia y revisa impacto en pruebas, despliegue y datos cuando aplique.

**Entrega:** decisión, módulos afectados, contratos y secuencia de cambios verificables.
