# Estudio Vivo — revisión del 26 de noviembre de 2026

La revisión aplica el diseño elegido al acceso, shell por rol, paneles, planificación, sesiones, biblioteca, historial, métricas, nutrición y administración mediante tokens compartidos. La implementación no modifica tarifas, permisos ni lógica de pagos. La paleta y los componentes se describen en [el sistema visual](studio-design.md).

## Acceso sin recortes

En móvil el formulario aparece antes de la presentación. Se conserva el flujo normal del documento, el zoom y las áreas seguras. Las pantallas bajas reducen espaciado, sin fijar una altura que recorte el formulario. Los mensajes de validación reservan espacio al comenzar a editar; el formulario inicial no muestra huecos vacíos.

Al cambiar entre acceso, registro y recuperación, el documento vuelve arriba y el título recibe foco sin provocar otro desplazamiento. La regresión comprueba la geometría real de campos y botón en el viewport inicial, no solo su existencia en la página.

## Datos y comportamiento

- El contador semanal usa los registros de sesiones disponibles, deduplica su identidad de operación y respeta fechas locales de lunes a domingo. No cuenta cada ejercicio como una sesión ni añade objetivos ficticios.
- La próxima sesión conserva los accesos a selección de día, ejercicios y entrenamiento activo. En un descanso ofrece elegir entrenamiento sin presentar ese día como programado.
- Los datos secundarios siguen disponibles en el plan y en los desplegables. El seguimiento del entrenador se basa en sus alertas cargadas.
- Los diálogos instalan sus controles de teclado antes de aparecer, incluido Escape en WebKit.

## Incidencia remota de Supabase

El 26 de noviembre se confirmó en el panel que el proyecto productivo `Evolution Lab` estaba pausado. Es distinto del clon `evolutionlab-restore-check` mencionado en los correos. Se utilizó **Resume project** sobre el proyecto productivo existente, sin importar respaldos, sustituir claves ni cambiar planes de facturación.

Después de reanudarlo, el panel mostró **Healthy**. La comprobación remota de solo lectura obtuvo HTTP 200 en `/auth/v1/health` y `/auth/v1/settings`, con correo y Google habilitados; el inicio OAuth recibió HTTP 302 hacia `accounts.google.com`. Esto comprueba disponibilidad y configuración; el acceso con la contraseña personal debe confirmarlo su propietario. El comprobante local excluido de Git registra cero escrituras en esta comprobación.

Los proyectos Free pueden pausarse por baja actividad. Para una disponibilidad sin pausas por inactividad, Supabase indica utilizar un plan de pago; esta revisión no contrata ni modifica la facturación. [Documentación de Supabase](https://supabase.com/docs/guides/platform/free-project-pausing).

## Verificación

Comprobaciones de la revisión local, antes de publicarla:

- TypeScript y ESLint: aprobados.
- Compilación de producción aprobada, incluida la comprobación de que el bundle excluye identidades y conmutadores de simulación E2E.
- Vitest: **97 archivos y 921 pruebas aprobados** en Linux, con un trabajador.
- Playwright completo: **85 pruebas aprobadas, sin reintentos**, con un trabajador, en Chromium, WebKit de escritorio y perfil de iPhone. Ocho comparaciones de píxeles de WebKit se omiten por configuración; sus recorridos funcionales y comprobaciones de tamaño sí se ejecutan.
- Regresión visual: ocho capturas por plataforma, generadas y después comparadas sin regeneración. Los cuatro escenarios de Chromium pasaron tanto en Windows como en Linux.
- El entorno Linux utiliza la misma imagen oficial de Playwright `v1.65.1-noble` fijada en CI. Se copió únicamente el código y se configuró un destino ficticio, sin credenciales privadas.
- Las esperas de carga inicial contemplan el guard de autenticación de seis segundos, la carga del plan y las importaciones en frío. Esperan controles reales; no añaden pausas fijas ni amplían los límites de geometría y de las interacciones posteriores.

La cobertura incluye anchos de 320, 390, 768 y 1440 px, acceso inicial a 320 × 568, 390 × 667 y 1024 × 600 sin desplazar la página, cambio de modo con foco y scroll correctos, salida con confirmación, entrenamiento activo, recuperación por código, nutrición, administración y herramientas del entrenador.

La portada compilada pasó la medición de laboratorio con viewport Pixel 5, CPU ×4, descarga de 1,6 Mbps y latencia de 150 ms: **LCP 3.080 ms, CLS 0, 225.233 bytes de recursos transferidos y ancho de contenido de 393 px para un viewport de 393 px**. Es una medición local del build, con destinos externos bloqueados; no representa latencia de Supabase, Vercel ni sesiones reales. Los valores y umbrales quedan en [el informe de rendimiento](studio-vivo-performance-mobile.json).

El build emite un aviso de tamaño para el módulo de PDF de nutrición, de 545 kB minificados y 56 kB con gzip, dentro de las herramientas de nutrición cargadas bajo demanda. No se añadieron dependencias.

Los cambios del diseño se entregan en el repositorio local. Su publicación en Vercel y una comprobación del despliegue son pasos posteriores; la reanudación de Supabase descrita arriba sí se ejecutó en producción.

## Capturas revisadas

Capturas del navegador con datos sintéticos del adaptador E2E, sin cuentas ni información de producción:

- [Panel del atleta en escritorio, 1440 × 900](previews/studio-vivo-athlete-desktop.jpg).
- [Panel del atleta en móvil, 390 × 844](previews/studio-vivo-athlete-mobile.jpg).
- [Acceso inicial en pantalla pequeña, 320 × 568](previews/studio-vivo-login-mobile.jpg). Campos y botón principal completos, sin desplazamiento previo.
