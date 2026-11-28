# Modo inmersivo — 27 de noviembre de 2026

La fila anterior dividía una pantalla pequeña entre número de serie, dos grupos de botones e inputs y confirmación. Los controles fijos dejaban el peso con un ancho mínimo de 20 px y recortaban valores como `82.5`.

## Implementación

- `SessionSeriesRow` concentra la presentación y el ajuste de peso y repeticiones. La finalización de series, temporizadores, súper series y persistencia continúan coordinados por `ActiveSession`.
- En pantallas pequeñas, los valores ocupan todo el ancho de su grupo y los botones de ajuste pasan debajo. Las etiquetas se repiten por serie; en escritorio se conserva la alineación de columnas.
- Valores numéricos de 20 px con cifras tabulares, controles táctiles de al menos 44 × 44 px y unidades KG/LBS separadas de la tabla. Los valores completados conservan contraste y legibilidad.
- El teclado decimal acepta coma y normaliza el valor antes del ajuste o guardado. Las conversiones mantienen el peso canónico en kilogramos.
- La sesión activa aprovecha la pantalla sin la navegación general. Su botón Salir conserva la confirmación de pérdida de progreso y devuelve al dashboard. El diálogo tiene nombre accesible, foco, Escape y restauración del foco.
- El documento mantiene su desplazamiento normal y las áreas seguras. No se usan alturas fijas para recortar la sesión.

## Comprobaciones

- TypeScript y ESLint aprobados.
- 59 pruebas unitarias aprobadas en cinco archivos: sesión activa, captura y conversión de peso, súper series y ejercicios funcionales.
- 12 pruebas Playwright aprobadas, sin reintentos, en Chromium, WebKit de escritorio y perfil de iPhone. Anchos de 320, 390, 480 y 1280 px.
- Los E2E comparan el espacio disponible del input con el ancho del texto, comprueban controles de al menos 44 × 44 px y ausencia de desbordamiento horizontal. Cubren `82.5`, `1234.5 kg`, `2721.6 lbs`, repeticiones de tres dígitos, series completadas, cambio de unidad y salida con teclado.
- Build de producción aprobado y comprobación de exclusión de identidades E2E aprobada. Persiste el aviso de tamaño del módulo PDF de nutrición cargado bajo demanda.
- Revisión manual en el navegador a 390 × 844 px; [captura con datos sintéticos](previews/immersive-session-mobile.jpg).

Las alternativas del logo se presentan por separado para elegir la identidad antes de implementarla. Esta corrección se entrega en el repositorio; su publicación requiere el push y el despliegue correspondiente.
