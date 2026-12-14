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

## Aceites por volumen

La TCAC publica **900 kcal, 0 g de proteína, 0 g de carbohidratos y 100 g de grasa por 100 g** en sus filas D001 a D013. Para registrar en volumen, se multiplicó cada valor por 100 g por la densidad en g/ml. Se usaron densidades de referencia en estado líquido. Para densidades relativas se tomó el punto medio del intervalo y se aplicó la densidad del agua a la temperatura de referencia. Son estimaciones para alimentos genéricos y pueden variar con la formulación y la temperatura. [ICBF, TCAC 2018, filas D001 a D013](https://www.icbf.gov.co/system/files/tcac_web.pdf#page=63) · [NIST, densidad del agua](https://www.nist.gov/system/files/documents/2017/05/09/NISTIR_7383_2013-04-24_2015-01-14.pdf#page=14)

Las 21 fichas de «Aceites» y cinco aceites antes clasificados fuera de la categoría usan una base de 100 ml. El selector abre con 5 ml editables para los aceites culinarios, 10 ml para la ficha de oliva que ya identificaba esa medida y 1 ml para la ficha de aceite de hígado de bacalao como unidad de registro. Los carbohidratos son 0 g. La proteína es 0 g, salvo 0,1 g por 100 ml en el aceite de lino prensado según su referencia USDA.

| Aceite | Densidad de referencia (g/ml) | kcal por 100 ml | Grasa por 100 ml (g) | Composición por peso |
| --- | ---: | ---: | ---: | --- |
| Ajonjolí o sésamo | 0,918 | 826 | 91,8 | TCAC D001 |
| Algodón | 0,920 | 828 | 92,0 | TCAC D002 |
| Canola o colza | 0,915 | 824 | 91,5 | TCAC D003 |
| Cacahuate y maní | 0,914 | 823 | 91,4 | TCAC D007 |
| Coco y coco virgen | 0,913 | 814 | 90,5 | USDA 171412, referencia genérica |
| Germen de trigo | 0,930 | 817 | 92,5 | Nutricia |
| Girasol | 0,919 | 827 | 91,9 | TCAC D004 |
| Hígado de bacalao | 0,924 | 833 | 92,3 | Nutricia |
| Linaza o lino | 0,927 | 834 | 92,7 | TCAC D005 |
| Maíz | 0,924 | 832 | 92,4 | TCAC D006 |
| Nueces | 0,921 | 810 | 91,6 | Nutricia |
| Oliva, incluida la medida de 10 ml y extra virgen | 0,915 | 824 | 91,5 | TCAC D008, referencia genérica |
| Palma y palma africana | 0,893 | 804 | 89,3 | TCAC D009/D010 |
| Semilla de palma | 0,905 | 800 | 90,5 | Nutricia |
| Sacha inchi | 0,919 | 827 | 91,9 | TCAC D011 |
| Soya o soja | 0,920 | 828 | 92,0 | TCAC D012 |
| Mezcla vegetal | 0,920 | 828 | 92,0 | TCAC D013, densidad genérica de aceite vegetal |
| Aguacate | 0,912 | 806 | 91,2 | USDA SR28 04581 |
| Lino de primera prensada | 0,927 | 819 | 92,7 | USDA 167702 |
| Sésamo tostado | 0,918 | 812 | 91,8 | USDA 171016, referencia genérica |

Para coco y semilla de palma se usó la densidad a 40 °C y para palma a 50 °C, las temperaturas de referencia del Codex para estos aceites líquidos. Para maíz, oliva y la mezcla se usaron las referencias de FAO/INFOODS. El aceite de aguacate, lino y nueces se contrastó con las tablas del comité del Codex. [Codex, densidades de aceites vegetales](https://www.fao.org/4/y2774e/y2774e04.htm) · [FAO/INFOODS, aceites](https://www.fao.org/4/ap815e/ap815e.pdf#page=14) · [Codex, aguacate, lino y nuez](https://www.fao.org/fao-who-codexalimentarius/sh-proxy/en/?lnk=1&url=https%253A%252F%252Fworkspace.fao.org%252Fsites%252Fcodex%252FMeetings%252FCX-709-25%252FWD%252Ffo25_11e.pdf#page=8) · [Health Canada, densidades de bacalao y germen de trigo](https://webprod.hc-sc.gc.ca/nhpid-bdipsn/dbImages/Fixed_oil_Products_EN.pdf#page=46) · [Sacha inchi colombiano, densidad a 25 °C](https://agris.fao.org/search/es/records/685161a2aab9439e79fc83ff)

[Nutricia, tabla de grasas y aceites](https://www.acalvo.es/arxius/alimentacio/Composicion_de_los_alimentos-Nutricia.pdf#page=12) · [USDA, coco](https://fdc.nal.usda.gov/food-details/171412/nutrients) · [USDA, aguacate](https://www.ars.usda.gov/ARSUserFiles/80400535/Data/SR/SR28/reports/sr28fg04.pdf#page=179) · [USDA, lino prensado](https://fdc.nal.usda.gov/food-details/167702/nutrients) · [USDA, sésamo](https://fdc.nal.usda.gov/food-details/171016/nutrients)

### Revisión de coherencia del catálogo incluido en la app

Se revisaron 1.740 fichas del catálogo maestro y 238 fichas por código de barras incluidas en la app. Las 1.978 tenían cantidad base, unidad y cuatro cifras nutricionales numéricas. Ninguna ficha por gramos excedía su masa de referencia en más de un 5 % al sumar los tres macros. El contraste de energía con 4-4-9 se usó para localizar diferencias de más de 18 kcal y 40 % del mayor valor, excluyendo vinos y destilados. Es una revisión de coherencia. La verificación documental se hizo para los hallazgos de esta revisión, y no incluye todas las etiquetas ni las bibliotecas personales.

- La ficha histórica de atún en aceite de soya presentaba 290 kcal, 23,8 g de proteína y 8,2 g de grasa por 100 g. Las cifras difieren en 121 kcal de la energía estimada por esos macros. [Tabla original de atún](https://www.acalvo.es/arxius/alimentacio/Composicion_de_los_alimentos-Nutricia.pdf#page=10)
- La trufa quedó identificada como **trufa negra, cruda**. Se usaron 48 kcal, 6 g de proteína, 0,5 g de grasa y 9,1 g de carbohidratos totales por 100 g. Los carbohidratos totales reúnen 0,7 g disponibles y 8,4 g de fibra. [CREA, trufa negra](https://alimentinutrizione.it/tabelle-nutrizionali/006200)
- El guarapo de caña se mantuvo en 33 kcal por 100 g según la TCAC H009. El alcohol aporta energía adicional. [ICBF, bebidas](https://www.icbf.gov.co/system/files/tcac_web.pdf)
- Los ceros declarados del té Natri mangostino y los endulzantes Natri con sucralosa y stevia se confirmaron en sus etiquetas. Los dos endulzantes declaran carbohidratos que incluyen polialcoholes. [Té](https://d1tiendas.vtexassets.com/arquivos/ids/203097) · [Sucralosa](https://d1tiendas.vtexassets.com/arquivos/ids/203709) · [Stevia](https://d1tiendas.vtexassets.com/arquivos/ids/203705)
- El aceite de coco virgen Natri de 210 ml conserva las cifras de su etiqueta. Declara **90 kcal, 10 g de grasa y 0 g de proteína y carbohidratos por 10 ml**. [Etiqueta del envase](https://images.openfoodfacts.org/images/products/770/030/492/7098/nutrition_fr.5.full.jpg)
- Una consulta de solo lectura en producción encontró cero fichas en el catálogo compartido y una corrección del administrador con la base y los cuatro valores nutricionales completos.

### Atún escurrido en aceite de soya

La ficha `evo_food_0464` usa la presentación Chicken of the Sea **Chunk Light Tuna in Oil** de 5 oz. El fabricante confirma que lleva aceite de soya y declara una lata escurrida de **113 g** como porción. El catálogo usa esa porción como base. Los valores por 100 g se calculan a partir de la porción declarada y se redondean para mostrarlos. [Chicken of the Sea, ingredientes e información nutricional](https://chickenofthesea.com/products/tuna/chunk-light-tuna-in-oil/)

| Cantidad escurrida | kcal | Proteína (g) | Carbohidratos (g) | Grasa (g) |
| --- | ---: | ---: | ---: | ---: |
| 113 g, porción declarada | 140 | 23 | 0 | 5 |
| 100 g, equivalencia calculada | 124 | 20,4 | 0 | 4,4 |

La ficha identifica la marca y la presentación de referencia en la fuente. Se conserva el identificador del catálogo. El editor usa los valores registrados en las dietas existentes y aplica la ficha corregida a las nuevas selecciones. El 14 de diciembre, una consulta de solo lectura en producción no encontró dietas con este identificador ni con el nombre histórico. La reapertura se comprobó con dietas de prueba con y sin los valores base guardados.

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
