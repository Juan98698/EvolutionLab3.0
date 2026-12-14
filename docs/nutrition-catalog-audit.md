# Revisión de fichas nutricionales

El 10 de diciembre de 2026, la consulta de producción encontró 16 fichas del catálogo base en dos dietas activas. El recuento fue por ficha y dieta, de modo que repetir un alimento durante la semana no aumentó su prioridad. La muestra refleja los planes activos al momento de la revisión.

## Referencias confirmadas por 100 g

| Alimento | Código TCAC | kcal | Proteína (g) | Carbohidratos totales (g) | Grasa (g) |
| --- | --- | ---: | ---: | ---: | ---: |
| Arroz blanco pulido cocido | A009 | 161 | 2,3 | 32,5 | 2,1 |
| Pechuga sin piel, asada sin sal | F086 | 164 | 29,7 | 0,2 | 4,9 |
| Plátano hartón maduro, cocido sin sal | B088 | 130 | 0,8 | 30,1 | 0,2 |
| Aguacate Hass | C001 | 221 | 1,3 | 13,5 | 16,4 |
| Papa sabanera con cáscara, cocida sin sal | B064 | 99 | 2,3 | 21,0 | 0,1 |
| Churrasco de res, asado sin sal | F104 | 175 | 33,2 | 0,4 | 4,5 |
| Arepa de maíz asada | A006 | 162 | 4,1 | 36,3 | 0,0 |

[ICBF, Tabla de Composición de Alimentos Colombianos 2018](https://www.icbf.gov.co/sites/default/files/tcac_web.pdf)

## Arepa de maíz mediana

La cartilla del ICBF y la FAO presenta una arepa asada en su menú de ejemplo y usa **52 g** como referencia para una unidad mediana de arepa redonda de maíz blanco. Ese peso corresponde a la medida casera de la cartilla. El peso de otras arepas puede variar con el tamaño y la preparación. [Mi plato, ejemplo de arepa asada](https://www.minambiente.gov.co/wp-content/uploads/2023/11/cartilla_mi_plato_un_arcoiris_divertido_de_sabores.pdf#page=14) · [Medida casera de la unidad mediana](https://www.minambiente.gov.co/wp-content/uploads/2023/11/cartilla_mi_plato_un_arcoiris_divertido_de_sabores.pdf#page=22)

La ficha `evo_food_1383` pasa a identificarse como arepa blanca asada mediana. Los carbohidratos son totales y la grasa es la que informa la fila A006. Para la unidad se aplicó el factor 0,52 a la composición por 100 g. [TCAC 2018, fila A006](https://www.icbf.gov.co/system/files/tcac_web.pdf#page=43)

| Cantidad | kcal | Proteína (g) | Carbohidratos totales (g) | Grasa (g) |
| --- | ---: | ---: | ---: | ---: |
| 100 g | 162 | 4,1 | 36,3 | 0,0 |
| 1 unidad de referencia (52 g) | 84 | 2,1 | 18,9 | 0,0 |

La ficha anterior registraba 160 kcal, 4 g de proteína, 33,8 g de carbohidratos y 1 g de grasa por unidad sin indicar su peso. El selector usa ahora la base por 100 g y permite alternar entre gramos y unidades. Las dietas que ya tenían porciones guardadas conservan su escala y sus valores históricos.

## Presentaciones verificadas por etiqueta

| Envase | Código de barras | Porción declarada | kcal | Proteína (g) | Carbohidratos (g) | Grasa (g) |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| Quesito Colanta al vacío, 200 g | 7702129014205 | 1 tajada (30 g) | 83 | 5,3 | 0 | 6,9 |
| Tostadas integrales Horneaditos, 150 g | 7700304243495 | 2 unidades (32 g) | 120 | 4,2 | 21 | 2,4 |
| Lomitos de atún en aceite vegetal Carlo Forte, 170 g | 7700304664917 | ¼ de taza (60 g) | 102 | 17 | 0,7 | 3,5 |
| Pan 100% integral Bimbo, 650 g | 7705326073365 | 1 rebanada (28 g) | 72 | 3,4 | 14 | 0,8 |
| Espagueti clásico Doria, 500 g | 7702085013021 | 80 g de pasta seca | 280 | 11 | 59 | 0 |

El código 7702129014250 identifica otra presentación de quesito. Las fichas antiguas de tostadas y atún quedaron por verificar y sus presentaciones comprobadas se incorporaron al catálogo por código de barras. [Colanta, códigos de las presentaciones](https://colanta.com/wp-content/uploads/Adenda-3-vasos-futboleros.pdf#page=4) · [Colanta, etiqueta](https://colanta.com/productos/quesito-colanta/) · [D1, etiqueta de las tostadas](https://d1tiendas.vtexassets.com/arquivos/ids/198867) · [D1, etiqueta del atún](https://d1tiendas.vtexassets.com/arquivos/ids/206360) · [D1, código del atún](https://d1tiendas.vtexassets.com/arquivos/ids/206361)

Las fichas anteriores de Bimbo y Doria carecían de código de barras. Quedaron por verificar para nuevas selecciones y las dietas guardadas conservan sus valores. Para Bimbo, la base de la ficha reproduce la rebanada impresa de 28 g. La columna impresa de 100 g indica 256 kcal, 12 g de proteína, 50 g de carbohidratos totales y 2,7 g de grasa. La app escala la rebanada, así que la cifra por 100 g puede diferir por el redondeo de cada columna. [Bimbo Colombia, etiqueta de 650 g](https://resuelveconbimbo-com-v2-assets.s3.amazonaws.com/s3fs-public/2024-03/RCB-PAN-100-INTEGRAL-650G.webp) · [Jumbo, código del pan](https://www.jumbocolombia.com/pan-integral-bimbo-x-650g/p) · [Open Food Facts, envase Doria de 500 g](https://world.openfoodfacts.org/product/7702085013021) · [Foto de la tabla Doria](https://images.openfoodfacts.org/images/products/770/208/501/3021/nutrition_es.13.full.jpg)

## Fichas pendientes de confirmar

- Huevos AA y AAA. Falta confirmar el peso comestible de la unidad de referencia.
- Espagueti Doria de 1 kg. La cifra de calorías en la foto tiene un reflejo y no se pudo corroborar la transcripción de Open Food Facts. [Foto del envase de 1 kg](https://images.openfoodfacts.org/images/products/770/208/501/9023/nutrition_es.10.full.jpg)
- Hígado de cerdo cocido o asado y maní salado. Falta una referencia que coincida con la preparación de la ficha.
- Salsa de tomate frito Receta y PASE quedaron por verificar. Tampoco se puede agregar la ficha que indica cinco cucharas de creatina sin equivalencia en gramos. Las fichas de agua, sal y creatina pura por gramos conservan sus ceros.

## Prioridad según el uso en dietas activas

La consulta del 13 de diciembre de 2026 encontró dos dietas activas con siete fichas del catálogo base. La **arepa de maíz mediana** aparecía en ambas y fue la primera ficha revisada entre las pendientes.

La pechuga de pollo, el arroz blanco, la papa sabanera, el plátano hartón y el aguacate Hass también aparecen en ambas dietas y tienen una referencia por 100 g en esta auditoría. El churrasco figura en una dieta y cuenta con su referencia por 100 g. El recuento se hizo una vez por ficha y plan activo.

El 14 de diciembre, una consulta de solo lectura en producción encontró 16 fichas en dos dietas activas. Las dos incluían el pan Bimbo y el espagueti Doria. No había reportes de catálogo ni registros con cantidad consumida positiva en los últimos 30 días. La prioridad proviene del uso en planes activos.

## Lectura de etiquetas fotografiadas

El 14 de diciembre se comparó el mismo lector de la app antes y después del cambio, en Chromium con perfil móvil y seis imágenes aportadas por el usuario. Se evaluaron 12 columnas. Cada una se contrastó con el envase en seis campos: cantidad de referencia, unidad, calorías, proteína, carbohidratos totales y grasa total. Se contaron por separado los ocho campos sin cifra declarada. Dos imágenes corresponden al mismo suplemento.

| Imagen | Campos impresos correctos antes | Campos impresos correctos después |
| --- | ---: | ---: |
| Suplemento, escaneo de documentos | 12/12 | 12/12 |
| Suplemento, foto del envase | 12/12 | 12/12 |
| Etiqueta verde deteriorada | 5/8 | 8/8 |
| Vive 100, botella completa | 8/10 | 8/10 |
| Tostadas multicereal Natri, captura del envase | 0/12 | 0/12 |
| Café, foto original | 8/10 | 8/10 |
| **Total** | **45/64** | **48/64** |

Las lecturas completas de los campos impresos pasaron de **2 a 3 de 6**. Los campos impresos en blanco bajaron de 18 a 16 y las cifras incorrectas cargadas bajaron de una a cero. Los ocho campos sin cifra declarada quedaron vacíos en ambas pruebas. Esta muestra describe las fotos probadas.

| Campo | Correctos antes | Correctos después |
| --- | ---: | ---: |
| Cantidad de referencia | 7/12 | 8/12 |
| Unidad | 7/12 | 8/12 |
| Calorías | 10/12 | 10/12 |
| Proteína | 4/6 | 4/6 |
| Carbohidratos totales | 9/12 | 10/12 |
| Grasa total | 8/10 | 8/10 |

La etiqueta deteriorada ahora carga 40 g y 36 g de carbohidratos por porción. Vive 100 mantiene una sugerencia de 240 ml que requiere confirmar en el envase. El café todavía requiere ingresar la porción de 12 g y ya no sugiere 200 ml a partir de las calorías. El lector no separó las columnas de Natri, incluso al recortar la tabla de esa captura. Estos tres casos requieren revisión manual.

### Segunda pasada sobre las seis fotos originales

Se mantuvo el mismo criterio de evaluación y se repitió la prueba en una compilación local con perfil móvil. Las fotos completas pasaron de **3 a 4 de 6**. Los campos impresos correctos subieron de **48 a 60 de 64**. Quedaron cuatro campos impresos en blanco y los ocho sin cifra declarada siguieron vacíos. Ninguna cifra cargada difirió del envase en esta muestra.

| Foto | Campos impresos correctos | Campos pendientes de lectura |
| --- | ---: | --- |
| Suplemento, escaneo de documentos | 12/12 | — |
| Suplemento, foto del envase | 12/12 | — |
| Etiqueta verde deteriorada | 8/8 | — |
| Vive 100, botella completa | 8/10 | Cantidad y unidad de la porción. La app muestra una ampliación para confirmar la sugerencia de 240 ml. |
| Tostadas multicereal Natri, captura del envase | 10/12 | Cantidad y unidad de la porción de 28 g. Reconoce las calorías y los tres macros de ambas columnas. |
| Café, foto original | 10/10 | — |

La etiqueta del café imprime 12 g para dos cucharadas. En Natri, la porción impresa equivale a cuatro tostadas (28 g). El lector deja estos 28 g para revisión y conserva las dos columnas con sus cifras impresas. Las sugerencias que requieren confirmación quedan fuera de los campos acertados.

### Lectura de porciones con reflejos o letra pequeña

La prueba local en Chrome con perfil de Android leyó los **64 campos impresos en las seis fotos originales**. Los ocho campos sin cifra declarada siguieron vacíos. Vive 100 cargó **240 ml** después de reconocer los mismos dígitos con dos contrastes y leer la unidad en la foto. Las cifras de ambas columnas confirmaron esa lectura. Natri cargó **28 g** por porción y **8,8 g de proteína por 100 g** tras revisar por separado los trazos de la unidad y el punto decimal.

Si el entrenador escanea primero uno de estos envases, puede completar un campo dudoso desde la etiqueta verificada del código exacto. La opción se habilita cuando ambas columnas de la foto concuerdan con la ficha. El catálogo conserva las cifras impresas de cada columna por separado. El formulario usa la columna que selecciona el entrenador.
