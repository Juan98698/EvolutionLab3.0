# Identidad Órbita — 27 de noviembre de 2026

La identidad elegida utiliza dos órbitas, un núcleo geométrico y un satélite en lima y salvia. El archivo maestro es `public/brand/orbita.svg`. `StudioBrand` lo comparte en acceso, registro, recuperación, navegación de escritorio y cabecera móvil de los tres roles.

El símbolo ocupa 28 × 28 px en escritorio y 24 × 24 px en móvil, sin deformarse. Es decorativo dentro del enlace cuyo nombre accesible continúa siendo evolutionlab. El espacio se reserva antes de cargar la imagen.

El favicon utiliza SVG con alternativa PNG; se incluyen el acceso directo de Apple, iconos PWA de 192 y 512 px, variante maskable de 512 px con espacio seguro y badge monocromo de notificaciones de 96 px. Los iconos antiguos también se regeneran para los enlaces existentes. Las marcas personalizadas de los entrenadores conservan su identidad.

Los PNG se generan desde el mismo SVG con `scripts/generate-brand-icons.mjs`. Para regenerarlos: instalar `@resvg/resvg-js@2.6.2` en `scratch/brand-tools` con el comando del encabezado del script y ejecutarlo desde la raíz. La herramienta queda fuera de las dependencias de la aplicación.

## Validación

- TypeScript, ESLint y build de producción aprobados; exclusión de identidades E2E comprobada.
- 13 pruebas de navegador aprobadas sin reintentos: nueve casos de marca en Chromium, WebKit de escritorio y perfil de iPhone a 320, 390 y 1280 px, y cuatro escenarios de regresión visual en Chromium. Las ocho comparaciones de píxeles de WebKit se omiten según la configuración existente.
- Los casos comprueban acceso, atleta, entrenador y administración: SVG cargado, proporciones, nombre accesible y ausencia de desbordamiento horizontal.
- Nueve pruebas de la API de notificaciones aprobadas. Las dimensiones y los archivos del manifest compilado se verificaron.
- Revisión manual de la interfaz móvil y del icono maskable. [Captura con datos sintéticos](previews/orbita-mobile.jpg).

La publicación de esta revisión requiere el push y el despliegue en Vercel. Los sistemas operativos pueden actualizar los iconos de accesos directos instalados en un momento posterior al despliegue.
