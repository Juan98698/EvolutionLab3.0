---
name: frontend-3d
description: "Diseñar o implementar escenas 3D, animaciones espaciales e interfaces inmersivas accesibles y adaptables. Activar cuando la profundidad, el movimiento o una interacción 3D aporten valor a la experiencia."
---

# Frontend 3D

1. Identifica la acción del usuario, las referencias visuales, el stack existente y los dispositivos objetivo. Define jerarquía tipográfica, profundidad y relación entre contenido HTML y escena.
2. Elige la técnica más simple. Usa CSS 3D para transformaciones ligeras o la solución WebGL del proyecto para cámaras, luces y geometría. Considera Three.js o React Three Fiber y Drei según el stack. Reutiliza las herramientas de animación presentes y reserva shaders propios para necesidades demostradas.
3. Conserva navegación, controles y contenido esencial en elementos accesibles. Implementa foco visible, teclado y toque según el flujo. Respeta `prefers-reduced-motion` y ofrece una alternativa funcional cuando WebGL falte, falle o pierda el contexto.
4. Carga modelos y texturas de forma diferida cuando estén fuera del flujo inicial. Controla resolución, detalle de geometría, materiales y trabajo por fotograma. Libera recursos gráficos sin propietarios al desmontar y evita bucles continuos en escenas estáticas.
5. Prueba vista móvil y escritorio, navegación por teclado, movimiento reducido, carga lenta y alternativa sin WebGL. Comprueba el rendimiento en los dispositivos disponibles y ajusta el detalle visual de acuerdo con los resultados.

Añade librerías solo cuando la interacción lo justifique. Mantén animaciones y microinteracciones al servicio de la acción del usuario.

**Verificación:** documenta interacción, accesibilidad, alternativa y rendimiento observados. Distingue simulación y dispositivo real.

**Entrega:** experiencia implementada, técnica elegida y cobertura de las pruebas visuales y funcionales.
