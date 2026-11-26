# Diseño Estudio Vivo

El usuario eligió la evolución Estudio Vivo: salvia y lima, mayor profundidad y una acción principal por contexto. Esta revisión está implementada en el código local; su publicación se verifica por separado. La entrega Estudio original queda documentada como antecedente.

## Sistema visual

| Uso | Color |
| --- | --- |
| Fondo | `#101916` |
| Superficies | `#192720` |
| Superficies elevadas | `#24372C` |
| Texto principal | `#F0F3E9` |
| Texto secundario | `#B1BFB5` |
| Separadores | `#33463B` |
| Acento y acción principal | `#C3E68A` |
| Texto sobre el acento | `#16220E` |
| Salvia | `#8FB9A1` |
| Avisos | `#E0B58D` |
| Errores y acciones destructivas | `#F0ABA5` |

Inter se sirve desde el paquete de la aplicación. Los tokens y la compatibilidad visual están en `src/styles/studio.css`, los componentes de Estudio Vivo en `studio-components.css` y las restricciones para pantallas y modales heredados en `studio-responsive.css`. La marca del entrenador y los documentos exportados conservan sus opciones de personalización, mientras la interfaz usa un sistema compartido.

## Implementado

- `StudioShell`: navegación por rol, barra lateral de escritorio, menú móvil, enlace para saltar al contenido y cierre de sesión con confirmación.
- Acceso, registro y recuperación con campos etiquetados; lógica extraída a `useAuthFlow`.
- Gestión de atletas mediante filas, búsqueda y herramientas secundarias desplegables.
- Paleta, tipografía y superficies compartidas en entrenamiento, historial, métricas, biblioteca, planificación, administración y nutrición.
- Calculadora 1RM dentro de las herramientas de la pantalla; llamada principal al entrenamiento en lima.
- Controles de nutrición y guardado adaptados a 320 px; diálogos con foco de teclado y Escape. Los diálogos apilados solo cierran el superior.
- Adaptaciones en 650 y 900 px, rejillas fluidas, controles táctiles, respeto a movimiento reducido y áreas seguras del dispositivo.
- Portada con composición orbital ligera y recorrido de tres pasos. En móvil, el formulario completo precede a la presentación; no se oculta contenido con un alto fijo.
- Cabecera visible en pantallas bajas y reinicio del desplazamiento al cambiar de ruta.
- Portada del plan y calculadora extraídas a componentes propios; recomendaciones acompañadas de un aviso de estimación.
- Marca compartida, navegación activa con salvia y acento lima, superficies elevadas y sombras contenidas en todos los roles.
- Próxima sesión y actividad semanal real del atleta; los detalles del plan continúan debajo. El contador utiliza identidades de sesiones, no filas de ejercicios, y no inventa metas semanales.
- Resumen y acceso al seguimiento del entrenador basados en los datos cargados; las herramientas secundarias siguen desplegables.
- Cambio de modo de autenticación con reinicio de scroll y foco en el título. El espacio para validación se reserva al empezar a editar, evitando huecos en el formulario inicial y desplazamientos durante un clic.
- Mensaje en español ante fallos de conexión del servicio de acceso, sin atribuirlos a una contraseña incorrecta.

## Validación de la entrega Estudio anterior

- TypeScript, ESLint y compilación de producción aprobados, con exclusión de identidades E2E.
- 73 casos de navegador aprobados en Chromium, WebKit de escritorio y WebKit móvil. Cubren acceso, registro, entrenador, atleta independiente y vinculado, administración, nutrición, seguimiento, configuración, biblioteca y entrenamiento activo.
- Anchos de 320, 390, 768 y 1440 px; pantallas bajas de 320×568, 390×667 y 1440×720. El modal de nutrición ya no tiene desbordamiento interno a 320 px.
- Ocho referencias visuales Estudio generadas y comparadas en Chromium. En WebKit se comprueban los flujos y el tamaño, sin comparar píxeles contra Chromium.
- Portada compilada tras la fusión bajo CPU ×4 y red limitada: LCP 3,06 segundos, CLS 0. Detalle y límites en `performance-mobile.json` y `finding-closure.md`.
- Revisión manual en navegador de la portada, salida con confirmación, calculadora en móvil y foco de diálogos.

## Capturas

Las capturas de la entrega original se guardan en `previews/studio-desktop.jpg` y `previews/studio-mobile.jpg`. Las referencias automáticas están en `e2e/visual-regression.spec.ts-snapshots/`. Las comprobaciones de Estudio Vivo se documentan en [su verificación](studio-vivo-verification.md).

Las referencias se separan en `linux/` y `win32/`. La comparación de Linux quedó aprobada en GitHub Actions con la misma imagen oficial usada para generar sus ocho capturas; la comparación de Windows también pasó sin regeneración. Evidencia en `ci-visual-verification.md`. Las comprobaciones del despliegue y los límites de la verificación están recogidos en `finding-closure.md`.
