import type { FoodItem } from '../types/nutrition.types';
import { normalizeFoodBarcode } from '../lib/foodBarcode';

type PackagedFoodLabel = Omit<FoodItem, 'id'> & {
  codigoBarras: string;
  cantidadPorcion: number;
  marca: string;
  fuente: string;
  labelSource?: string;
  barcodeSource?: string;
};

const colantaBarcodes = 'https://colanta.com/sabe-mas/wp-content/uploads/T%C3%89RMINOS-Y-CONDICIONES-Aniversario-Colanta-2023.pdf';
const colantaPowder = {
  marca: 'Colanta', grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 25, cantidadPorcion: 25,
  caloriasBase: 128, proteinaBase: 6.4, carbohidratosBase: 10, grasaBase: 6.9,
  fuente: 'Etiqueta del fabricante · 3 cucharadas (25 g)', barcodeSource: colantaBarcodes,
} as const;

// Keep each GTIN attached to the printed values for its own presentation. Sources are for auditing the transcription.
export const PACKAGED_FOOD_LABELS: readonly PackagedFoodLabel[] = [
  {
    codigoBarras: '7702129005227', nombre: 'Leche en polvo entera Colanta (sobre de 25 g)', ...colantaPowder,
    carbohidratosBase: 9.9, grasaBase: 7,
    labelSource: 'https://colanta.com/wp-content/uploads/Leche-en-polvo-entera-25-g-tabla-1.png',
  },
  {
    codigoBarras: '7702129005173', nombre: 'Leche en polvo entera Colanta (bolsa de 200 g)', ...colantaPowder,
    labelSource: 'https://colanta.com/wp-content/uploads/Leche-en-polvo-entera-200-g-tabla-1252-x-687-px-1-scaled.jpg',
  },
  {
    codigoBarras: '7702129005319', nombre: 'Leche en polvo entera Colanta (bolsa de 380 g)', ...colantaPowder,
    labelSource: 'https://colanta.com/wp-content/uploads/Leche-en-polvo-entera-380-g-tabla-1252-x-687-px-1-1-scaled.jpg',
  },
  {
    codigoBarras: '7702129005326', nombre: 'Leche en polvo entera Colanta (bolsa de 900 g)', ...colantaPowder,
    labelSource: 'https://colanta.com/wp-content/uploads/Leche-en-polvo-entera-900-g-tabla-1252-x-687-px-1-scaled.jpg',
  },
  {
    codigoBarras: '7702129004572', nombre: 'Leche en polvo descremada Slight Colanta (380 g)', marca: 'Colanta',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 25, cantidadPorcion: 25,
    caloriasBase: 88, proteinaBase: 9.1, carbohidratosBase: 13, grasaBase: 0,
    fuente: 'Etiqueta del fabricante · 4 cucharadas (25 g)', barcodeSource: colantaBarcodes,
    labelSource: 'https://colanta.com/wp-content/uploads/LECHE-EN-POLVO-SLIGHT-380-G-tabla-1252-x-687-px-1.jpg',
  },
  {
    codigoBarras: '7702129014250', nombre: 'Quesito Colanta al vacío (200 g)', marca: 'Colanta',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 30, cantidadPorcion: 30,
    caloriasBase: 83, proteinaBase: 5.3, carbohidratosBase: 0, grasaBase: 6.9,
    fuente: 'Etiqueta del fabricante · 1 tajada (30 g)', barcodeSource: colantaBarcodes,
    labelSource: 'https://colanta.com/wp-content/uploads/Quesito-Colanta-al-vacio-x200g.-Tabla-1252-x-687-1-scaled.jpg',
  },
  {
    codigoBarras: '7702129010511', nombre: 'Leche sabor fresa Frescolanta (caja de 200 ml)', marca: 'Colanta',
    grupo: 'Lácteos y Quesos', unidad: 'ml', cantidadBase: 200, cantidadPorcion: 200,
    caloriasBase: 162, proteinaBase: 6.7, carbohidratosBase: 20, grasaBase: 6.1,
    fuente: 'Etiqueta del fabricante', barcodeSource: colantaBarcodes,
    labelSource: 'https://colanta.com/wp-content/uploads/Frescolan-Fresa-200-mL-TABLA-1252-x-687-1.jpg',
  },
  {
    codigoBarras: '7702129010092', nombre: 'Leche sabor fresa Frescolanta (bolsa de 200 ml)', marca: 'Colanta',
    grupo: 'Lácteos y Quesos', unidad: 'ml', cantidadBase: 200, cantidadPorcion: 200,
    caloriasBase: 162, proteinaBase: 6.7, carbohidratosBase: 20, grasaBase: 6.1,
    fuente: 'Etiqueta del fabricante', barcodeSource: colantaBarcodes,
    labelSource: 'https://colanta.com/wp-content/uploads/PRODUCTO-TABLA-1252-x-687.jpg',
  },
  {
    codigoBarras: '7702129010504', nombre: 'Leche sabor chocolate Frescolanta (caja de 200 ml)', marca: 'Colanta',
    grupo: 'Lácteos y Quesos', unidad: 'ml', cantidadBase: 200, cantidadPorcion: 200,
    caloriasBase: 174, proteinaBase: 7.2, carbohidratosBase: 21, grasaBase: 6.8,
    fuente: 'Etiqueta del fabricante', barcodeSource: colantaBarcodes,
    labelSource: 'https://colanta.com/wp-content/uploads/Caja-chocolate-200-mL-TABLA-1252-x-687-1.jpg',
  },
  {
    codigoBarras: '7702129010085', nombre: 'Leche sabor chocolate Frescolanta (bolsa de 200 ml)', marca: 'Colanta',
    grupo: 'Lácteos y Quesos', unidad: 'ml', cantidadBase: 200, cantidadPorcion: 200,
    caloriasBase: 174, proteinaBase: 7.2, carbohidratosBase: 21, grasaBase: 6.8,
    fuente: 'Etiqueta del fabricante', barcodeSource: colantaBarcodes,
    labelSource: 'https://colanta.com/wp-content/uploads/Chocolate-200-mL-TABLA-1252-x-687-1.jpg',
  },
  {
    codigoBarras: '7700304582914', nombre: 'Queso crema Latti (200 g)', marca: 'Latti',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 15, cantidadPorcion: 15,
    caloriasBase: 32, proteinaBase: 0.4, carbohidratosBase: 1.4, grasaBase: 2.8,
    fuente: 'Etiqueta del envase · D1', labelSource: 'https://d1tiendas.vtexassets.com/arquivos/ids/199489',
    barcodeSource: 'https://d1tiendas.vtexassets.com/arquivos/ids/199487',
  },
  {
    codigoBarras: '7700304670031', nombre: 'Leche descremada deslactosada Latti (900 ml)', marca: 'Latti',
    grupo: 'Lácteos y Quesos', unidad: 'ml', cantidadBase: 200, cantidadPorcion: 200,
    caloriasBase: 68, proteinaBase: 6.2, carbohidratosBase: 10, grasaBase: 0.4,
    fuente: 'Etiqueta del envase · D1', labelSource: 'https://d1tiendas.vtexassets.com/arquivos/ids/207642',
    barcodeSource: 'https://d1tiendas.vtexassets.com/arquivos/ids/207641',
  },
  {
    codigoBarras: '7700304795437', nombre: 'Kumis clásico Latti (6 × 200 ml)', marca: 'Latti',
    grupo: 'Lácteos y Quesos', unidad: 'ml', cantidadBase: 150, cantidadPorcion: 150,
    caloriasBase: 99, proteinaBase: 4.5, carbohidratosBase: 15, grasaBase: 2.3,
    fuente: 'Etiqueta del envase · D1', labelSource: 'https://d1tiendas.vtexassets.com/arquivos/ids/199755',
  },
  {
    codigoBarras: '7700304935079', nombre: 'Leche súper cremosa Latti (900 ml)', marca: 'Latti',
    grupo: 'Lácteos y Quesos', unidad: 'ml', cantidadBase: 200, cantidadPorcion: 200,
    caloriasBase: 130, proteinaBase: 7.5, carbohidratosBase: 8.7, grasaBase: 7.2,
    fuente: 'Etiqueta del envase · D1', labelSource: 'https://d1tiendas.vtexassets.com/arquivos/ids/207590',
    barcodeSource: 'https://d1tiendas.vtexassets.com/arquivos/ids/207589',
  },
  {
    codigoBarras: '7700304667468', nombre: 'Crema de leche Latti (200 g)', marca: 'Latti',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 15, cantidadPorcion: 15,
    caloriasBase: 29, proteinaBase: 0.3, carbohidratosBase: 0.8, grasaBase: 2.7,
    fuente: 'Etiqueta del envase · D1', labelSource: 'https://d1tiendas.vtexassets.com/arquivos/ids/208423',
  },
  {
    codigoBarras: '7701101241042', nombre: 'Jamoneta Zenú (180 g)', marca: 'Zenú',
    grupo: 'Carnes y Aves', unidad: 'gr', cantidadBase: 50, cantidadPorcion: 50,
    caloriasBase: 89, proteinaBase: 7.2, carbohidratosBase: 3.2, grasaBase: 5.4,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/159211',
    barcodeSource: 'https://www.mercacentro.com/jamoneta-zenu-180-g/p',
  },
  {
    codigoBarras: '7701101361535', nombre: 'Palitos con salchicha Zenú (540 g)', marca: 'Zenú',
    grupo: 'Carnes y Aves', unidad: 'gr', cantidadBase: 54, cantidadPorcion: 54,
    caloriasBase: 185, proteinaBase: 4.1, carbohidratosBase: 15, grasaBase: 12,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/163097',
    barcodeSource: 'https://www.mercacentro.com/palitos-zenu-salchicha-x-540-g/p',
  },
  {
    codigoBarras: '7701101270332', nombre: 'Mortadela de pollo Zenú (450 g)', marca: 'Zenú',
    grupo: 'Carnes y Aves', unidad: 'gr', cantidadBase: 36, cantidadPorcion: 36,
    caloriasBase: 66, proteinaBase: 4.6, carbohidratosBase: 3.1, grasaBase: 4,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/166117',
    barcodeSource: 'https://www.mercacentro.com/mortadela-zenu-pollo-x-450-g/p',
  },
  {
    codigoBarras: '7701101247266', nombre: 'Salchicha Ranchera Zenú (480 g)', marca: 'Zenú',
    grupo: 'Carnes y Aves', unidad: 'gr', cantidadBase: 34, cantidadPorcion: 34,
    caloriasBase: 84, proteinaBase: 5.3, carbohidratosBase: 0.8, grasaBase: 6.7,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/166295',
    barcodeSource: 'https://www.mercacentro.com/salchicha-ranchera-zenu-x-480-g/p',
  },
  {
    codigoBarras: '7701101261088', nombre: 'Salchicha tradicional Zenú (450 g)', marca: 'Zenú',
    grupo: 'Carnes y Aves', unidad: 'gr', cantidadBase: 50, cantidadPorcion: 50,
    caloriasBase: 122, proteinaBase: 6.8, carbohidratosBase: 2.7, grasaBase: 9.4,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/165759',
    barcodeSource: 'https://www.mercacentro.com/salchicha-zenu-x-450-g/p',
  },
  {
    codigoBarras: '7702024059561', nombre: 'Milo Activ-Go Nestlé (caja de 180 ml)', marca: 'Nestlé',
    grupo: 'Lácteos y Quesos', unidad: 'ml', cantidadBase: 180, cantidadPorcion: 180,
    caloriasBase: 130, proteinaBase: 5.8, carbohidratosBase: 20, grasaBase: 3.3,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/160284',
    barcodeSource: 'https://www.mercacentro.com/milo-actigen-rtd-tetra-180-ml/p',
  },
  {
    codigoBarras: '7702001084999', nombre: 'Avena Finesse Alpina (vaso de 250 g)', marca: 'Alpina',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 250, cantidadPorcion: 250,
    caloriasBase: 103, proteinaBase: 7.3, carbohidratosBase: 16, grasaBase: 1,
    fuente: 'Etiqueta del fabricante', labelSource: 'https://alpina.com/avena-finesse-vaso-250-g',
  },
  {
    codigoBarras: '7702001086023', nombre: 'Bon Yurt Zucaritas Alpina (vaso de 170 g)', marca: 'Alpina',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 170, cantidadPorcion: 170,
    caloriasBase: 224, proteinaBase: 4.9, carbohidratosBase: 43, grasaBase: 3.9,
    fuente: 'Etiqueta del fabricante', labelSource: 'https://alpina.com/bon-yurt-zucaritas-170-g',
  },
  {
    codigoBarras: '7702001163878', nombre: 'Yogur griego natural Alpina (vaso de 150 g)', marca: 'Alpina',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 150, cantidadPorcion: 150,
    caloriasBase: 116, proteinaBase: 12, carbohidratosBase: 6.8, grasaBase: 4.4,
    fuente: 'Etiqueta del fabricante', labelSource: 'https://alpina.com/yogurt-griego-natural-150-g',
  },
  {
    codigoBarras: '7702001163892', nombre: 'Yogur griego natural Alpina (envase de 1.000 g)', marca: 'Alpina',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 150, cantidadPorcion: 150,
    caloriasBase: 116, proteinaBase: 12, carbohidratosBase: 6.8, grasaBase: 4.4,
    fuente: 'Etiqueta del fabricante', labelSource: 'https://alpina.com/yogurt-griego-natural-1000-g',
  },
  {
    codigoBarras: '7702024341338', nombre: 'Leche condensada La Lechera Nestlé (90 g)', marca: 'Nestlé',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 20, cantidadPorcion: 20,
    caloriasBase: 62, proteinaBase: 1.5, carbohidratosBase: 11, grasaBase: 1.3,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/166577',
    barcodeSource: 'https://www.mercacentro.com/leche-condensada-la-lechera-x-90-g-doy-pack/p',
  },
  {
    codigoBarras: '7702024964124', nombre: 'Leche condensada La Lechera Nestlé (600 g)', marca: 'Nestlé',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 20, cantidadPorcion: 20,
    caloriasBase: 62, proteinaBase: 1.5, carbohidratosBase: 11, grasaBase: 1.3,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/166724',
    barcodeSource: 'https://www.mercacentro.com/leche-condensada-la-lechera-doy-pack-x-600g/p',
  },
  {
    codigoBarras: '7702024033868', nombre: 'Crema de leche Nestlé (90 g)', marca: 'Nestlé',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 15, cantidadPorcion: 15,
    caloriasBase: 37, proteinaBase: 0.4, carbohidratosBase: 0.7, grasaBase: 3.7,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/165929',
    barcodeSource: 'https://www.mercacentro.com/crema-de-leche-nestle-doypack-90-g/p',
  },
  {
    codigoBarras: '7702024017769', nombre: 'Crema de leche Nestlé (186 g)', marca: 'Nestlé',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 15, cantidadPorcion: 15,
    caloriasBase: 37, proteinaBase: 0.4, carbohidratosBase: 0.7, grasaBase: 3.7,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/165902',
    barcodeSource: 'https://www.mercacentro.com/crema-de-leche-nestle-doypack-186-g/p',
  },
  {
    codigoBarras: '7702024238409', nombre: 'Milo Nutri-Fit Nestlé (caja de 180 ml)', marca: 'Nestlé',
    grupo: 'Lácteos y Quesos', unidad: 'ml', cantidadBase: 180, cantidadPorcion: 180,
    caloriasBase: 109, proteinaBase: 5.9, carbohidratosBase: 15, grasaBase: 3.2,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/160749',
    barcodeSource: 'https://www.mercacentro.com/milo-activ-go-rtd-180-ml-menos-azucar/p',
  },
  {
    codigoBarras: '7701101320105', nombre: 'Morcilla Zenú (500 g)', marca: 'Zenú',
    grupo: 'Carnes y Aves', unidad: 'gr', cantidadBase: 36, cantidadPorcion: 36,
    caloriasBase: 94, proteinaBase: 2.7, carbohidratosBase: 10, grasaBase: 4.8,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/165840',
    barcodeSource: 'https://www.mercacentro.com/morcilla-zenu-x-500-g/p',
  },
  {
    codigoBarras: '7701101261071', nombre: 'Salchicha tradicional Zenú (225 g)', marca: 'Zenú',
    grupo: 'Carnes y Aves', unidad: 'gr', cantidadBase: 50, cantidadPorcion: 50,
    caloriasBase: 122, proteinaBase: 6.8, carbohidratosBase: 2.7, grasaBase: 9.4,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/165762',
    barcodeSource: 'https://www.mercacentro.com/salchicha-zenu-x-225-g/p',
  },
  {
    codigoBarras: '7701101261491', nombre: 'Salchicha para perro caliente Zenú (480 g)', marca: 'Zenú',
    grupo: 'Carnes y Aves', unidad: 'gr', cantidadBase: 40, cantidadPorcion: 40,
    caloriasBase: 80, proteinaBase: 5.7, carbohidratosBase: 1.5, grasaBase: 5.8,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/165998',
    barcodeSource: 'https://www.mercacentro.com/salchicha-zenu-perro-caliente-x-480-g/p',
  },
  {
    codigoBarras: '7701101361023', nombre: 'Salchicha Ranchera Zenú (377 g)', marca: 'Zenú',
    grupo: 'Carnes y Aves', unidad: 'gr', cantidadBase: 34, cantidadPorcion: 34,
    caloriasBase: 83, proteinaBase: 5.2, carbohidratosBase: 0.8, grasaBase: 6.6,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/166912',
    barcodeSource: 'https://www.mercacentro.com/salchicha-ranchera-zenu-x-377-g/p',
  },
  {
    codigoBarras: '7701101357286', nombre: 'Salchichón tradicional Zenú (620 g)', marca: 'Zenú',
    grupo: 'Carnes y Aves', unidad: 'gr', cantidadBase: 50, cantidadPorcion: 50,
    caloriasBase: 95, proteinaBase: 5.7, carbohidratosBase: 2.8, grasaBase: 6.9,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/181793',
    barcodeSource: 'https://www.mercacentro.com/salchichon-zenu-tradicional-x-620-g/p',
  },
  {
    codigoBarras: '7702025148578', nombre: 'Galletas de ajonjolí Tosh (225 g)', marca: 'Tosh',
    grupo: 'Cereales y Tubérculos', unidad: 'gr', cantidadBase: 25, cantidadPorcion: 25,
    caloriasBase: 110, proteinaBase: 2.5, carbohidratosBase: 18, grasaBase: 3.5,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/169540',
    barcodeSource: 'https://www.mercacentro.com/galleta-tosh-fit-ajonjoli-x-225-g/p',
  },
  {
    codigoBarras: '7702025125524', nombre: 'Galletas de yogur y fresa Tosh (149 g)', marca: 'Tosh',
    grupo: 'Cereales y Tubérculos', unidad: 'gr', cantidadBase: 24.8, cantidadPorcion: 24.8,
    caloriasBase: 111, proteinaBase: 1.6, carbohidratosBase: 18, grasaBase: 4.5,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/168501',
    barcodeSource: 'https://www.mercacentro.com/galletas-tosh-yogur-fresa-paq-x-6und--149-g/p',
  },
  {
    codigoBarras: '7702025148363', nombre: 'Galletas Fusión de Cereales Tosh (388 g)', marca: 'Tosh',
    grupo: 'Cereales y Tubérculos', unidad: 'gr', cantidadBase: 25.5, cantidadPorcion: 25.5,
    caloriasBase: 112, proteinaBase: 2.3, carbohidratosBase: 19, grasaBase: 3.3,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/169531',
    barcodeSource: 'https://www.mercacentro.com/galleta-tosh-fusion-cereales-fit-2-tacos-x-388-g/p',
  },
  {
    codigoBarras: '7702025103362', nombre: 'Galletas de vainilla Tosh (144 g)', marca: 'Tosh',
    grupo: 'Cereales y Tubérculos', unidad: 'gr', cantidadBase: 24, cantidadPorcion: 24,
    caloriasBase: 101, proteinaBase: 2.1, carbohidratosBase: 18, grasaBase: 3.4,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/168288',
    barcodeSource: 'https://www.mercacentro.com/galletas-tosh-vainilla-x-6-paq-144-g/p',
  },
  {
    codigoBarras: '7702025148448', nombre: 'Galletas de miel Tosh (243 g)', marca: 'Tosh',
    grupo: 'Cereales y Tubérculos', unidad: 'gr', cantidadBase: 27, cantidadPorcion: 27,
    caloriasBase: 117, proteinaBase: 2.7, carbohidratosBase: 21, grasaBase: 2.7,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/169534',
    barcodeSource: 'https://www.mercacentro.com/galleta-tosh-miel--x-243-g/p',
  },
  {
    codigoBarras: '7702025140879', nombre: 'Galletas de miel Tosh (2 tacos, 418 g)', marca: 'Tosh',
    grupo: 'Cereales y Tubérculos', unidad: 'gr', cantidadBase: 27, cantidadPorcion: 27,
    caloriasBase: 117, proteinaBase: 2.7, carbohidratosBase: 21, grasaBase: 2.7,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/169172',
    barcodeSource: 'https://www.mercacentro.com/galletas-tosh-x-2-tacos-miel-418-g/p',
  },
  {
    codigoBarras: '7702007059649', nombre: 'Granola artesanal de avena y pasas Tosh (300 g)', marca: 'Tosh',
    grupo: 'Cereales y Tubérculos', unidad: 'gr', cantidadBase: 30, cantidadPorcion: 30,
    caloriasBase: 106, proteinaBase: 3, carbohidratosBase: 21, grasaBase: 2,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/160946',
    barcodeSource: 'https://www.mercacentro.com/granola-tosh-artesanal-avena-y-pasas-300-g/p',
  },
  {
    codigoBarras: '7702007045413', nombre: 'Granola de yogur y frutos del bosque Tosh (300 g)', marca: 'Tosh',
    grupo: 'Cereales y Tubérculos', unidad: 'gr', cantidadBase: 30, cantidadPorcion: 30,
    caloriasBase: 124, proteinaBase: 4.6, carbohidratosBase: 21, grasaBase: 2.7,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/161494',
    barcodeSource: 'https://www.mercacentro.com/granola-tosh-yogurt-300-g/p',
  },
  {
    codigoBarras: '7701101361634', nombre: 'Butifarra Zenú (450 g)', marca: 'Zenú',
    grupo: 'Carnes y Aves', unidad: 'gr', cantidadBase: 50, cantidadPorcion: 50,
    caloriasBase: 112, proteinaBase: 5.9, carbohidratosBase: 4.5, grasaBase: 8,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/167001',
    barcodeSource: 'https://www.mercacentro.com/butifarra-zenu-x-450-g/p',
  },
  {
    codigoBarras: '7701101280645', nombre: 'Jamón sánduche Zenú (450 g)', marca: 'Zenú',
    grupo: 'Carnes y Aves', unidad: 'gr', cantidadBase: 41, cantidadPorcion: 41,
    caloriasBase: 48, proteinaBase: 5.5, carbohidratosBase: 3.3, grasaBase: 1.4,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/166094',
    barcodeSource: 'https://www.mercacentro.com/jamon-sanduche-zenu-estandar-x-450g/p',
  },
  {
    codigoBarras: '7701101360774', nombre: 'Chorizo con ternera Zenú (440 g)', marca: 'Zenú',
    grupo: 'Carnes y Aves', unidad: 'gr', cantidadBase: 55, cantidadPorcion: 55,
    caloriasBase: 139, proteinaBase: 7.6, carbohidratosBase: 3.5, grasaBase: 11,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/166877',
    barcodeSource: 'https://www.mercacentro.com/chorizo-zenu-ternera-x-440-g/p',
  },
  {
    codigoBarras: '7702129045353', nombre: 'Yogur de mora Colanta (vaso de 200 g)', marca: 'Colanta',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 200, cantidadPorcion: 200,
    caloriasBase: 177, proteinaBase: 5.9, carbohidratosBase: 26, grasaBase: 5.7,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/165990',
    barcodeSource: 'https://www.mercacentro.com/yogurt-colanta-mora-x-200-g/p',
  },
  {
    codigoBarras: '7702024034605', nombre: 'Leche en polvo entera KLIM Clásica Nestlé (360 g, preparada)', marca: 'Nestlé',
    grupo: 'Lácteos y Quesos', unidad: 'ml', cantidadBase: 200, cantidadPorcion: 200,
    caloriasBase: 116, proteinaBase: 6, carbohidratosBase: 9, grasaBase: 6.2,
    fuente: 'Etiqueta del envase · 1 vaso preparado (200 ml)', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/166086',
    barcodeSource: 'https://www.mercacentro.com/leche-klim-entera-instantanea-fortificada-bolsa-360g/p',
  },
  {
    codigoBarras: '7702129015653', nombre: 'Queso para asar Colanta (500 g)', marca: 'Colanta',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 30, cantidadPorcion: 30,
    caloriasBase: 97, proteinaBase: 7.3, carbohidratosBase: 0.7, grasaBase: 7.2,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/166065',
    barcodeSource: 'https://www.mercacentro.com/queso-colanta-para-asar-500-g/p',
  },
  {
    codigoBarras: '7700304504916', nombre: 'Leche entera Latti (caja de 200 ml)', marca: 'Latti',
    grupo: 'Lácteos y Quesos', unidad: 'ml', cantidadBase: 200, cantidadPorcion: 200,
    caloriasBase: 118, proteinaBase: 6.8, carbohidratosBase: 8.7, grasaBase: 6.2,
    fuente: 'Etiqueta del envase · D1', labelSource: 'https://d1tiendas.vtexassets.com/arquivos/ids/201054',
    barcodeSource: 'https://d1tiendas.vtexassets.com/arquivos/ids/201055',
  },
  {
    codigoBarras: '7702001114054', nombre: 'Súper Leche Actilife Alpina (caja de 1.000 ml)', marca: 'Alpina',
    grupo: 'Lácteos y Quesos', unidad: 'ml', cantidadBase: 200, cantidadPorcion: 200,
    caloriasBase: 78, proteinaBase: 9.6, carbohidratosBase: 9.8, grasaBase: 0,
    fuente: 'Etiqueta del fabricante', labelSource: 'https://alpina.com/super-leche-actilife-caja-1000-ml',
  },
  {
    codigoBarras: '7702001169221', nombre: 'Kumis original Alpina (botella de 240 g)', marca: 'Alpina',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 240, cantidadPorcion: 240,
    caloriasBase: 218, proteinaBase: 7.4, carbohidratosBase: 31, grasaBase: 7.2,
    fuente: 'Etiqueta del fabricante', labelSource: 'https://alpina.com/kumis-original-botella-240-g',
  },
  {
    codigoBarras: '7702001162789', nombre: 'Avena de canela Alpina (bolsa de 200 g)', marca: 'Alpina',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 200, cantidadPorcion: 200,
    caloriasBase: 136, proteinaBase: 4, carbohidratosBase: 22, grasaBase: 3.6,
    fuente: 'Etiqueta del fabricante', labelSource: 'https://alpina.com/avena-canela-bolsa-200-g',
  },
  {
    codigoBarras: '7702129025911', nombre: 'Yogur griego natural Colanta (900 g)', marca: 'Colanta',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 150, cantidadPorcion: 150,
    caloriasBase: 139, proteinaBase: 11, carbohidratosBase: 11, grasaBase: 5.7,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/181175',
    barcodeSource: 'https://www.mercacentro.com/yogur-colanta-griego-natural-x-900-g/p',
  },
  {
    codigoBarras: '7702129020350', nombre: 'Queso mozzarella Colanta (250 g)', marca: 'Colanta',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 30, cantidadPorcion: 30,
    caloriasBase: 90, proteinaBase: 8.6, carbohidratosBase: 0.3, grasaBase: 6,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/165794',
  },
  {
    codigoBarras: '7701101246894', nombre: 'Salchichón Cerveroni Zenú (900 g)', marca: 'Zenú',
    grupo: 'Carnes y Aves', unidad: 'gr', cantidadBase: 50, cantidadPorcion: 50,
    caloriasBase: 118, proteinaBase: 6.1, carbohidratosBase: 4.3, grasaBase: 8.6,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/183409',
    barcodeSource: 'https://www.mercacentro.com/salchichon-zenu-cerveroni-x-900-g/p',
  },
  {
    codigoBarras: '7613033985584', nombre: 'Nestum 5 cereales Nestlé (200 g)', marca: 'Nestlé',
    grupo: 'Cereales y Tubérculos', unidad: 'gr', cantidadBase: 25, cantidadPorcion: 25,
    caloriasBase: 100, proteinaBase: 2, carbohidratosBase: 21, grasaBase: 1,
    fuente: 'Etiqueta del envase · 4 cucharadas (25 g)', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/160135',
    barcodeSource: 'https://www.mercacentro.com/nestum-5-cereales-hierro-200-g/p',
  },
  {
    codigoBarras: '7700304586578', nombre: 'Queso campesino Latti en bloque (350 g)', marca: 'Latti',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 30, cantidadPorcion: 30,
    caloriasBase: 74, proteinaBase: 5.8, carbohidratosBase: 0, grasaBase: 5.7,
    fuente: 'Etiqueta del envase · D1', labelSource: 'https://d1tiendas.vtexassets.com/arquivos/ids/202711',
  },
  {
    codigoBarras: '7700304579181', nombre: 'Queso mozzarella tajado Latti (250 g)', marca: 'Latti',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 33, cantidadPorcion: 33,
    caloriasBase: 99, proteinaBase: 8, carbohidratosBase: 1.2, grasaBase: 6.9,
    fuente: 'Etiqueta del envase · D1', labelSource: 'https://d1tiendas.vtexassets.com/arquivos/ids/207832',
  },
  {
    codigoBarras: '7700304165162', nombre: 'Queso parmesano Latti (100 g)', marca: 'Latti',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 18, cantidadPorcion: 18,
    caloriasBase: 66, proteinaBase: 5.9, carbohidratosBase: 0, grasaBase: 4.7,
    fuente: 'Etiqueta del envase · D1', labelSource: 'https://d1tiendas.vtexassets.com/arquivos/ids/207757',
  },
  {
    codigoBarras: '7702001163939', nombre: 'Yogur griego Alpina con fresa (vaso de 150 g)', marca: 'Alpina',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 150, cantidadPorcion: 150,
    caloriasBase: 131, proteinaBase: 11, carbohidratosBase: 13, grasaBase: 4.1,
    fuente: 'Etiqueta del fabricante', labelSource: 'https://alpina.com/media/catalog/product/g/r/griego_cama_de_fruta_fresa_150_g_7702001163939_img-3.png',
    barcodeSource: 'https://alpina.com/yogurt-griego-cama-de-fruta-fresa-150-g',
  },
  {
    codigoBarras: '7702001042012', nombre: 'Yogur original de fresa Alpina (vaso de 150 g)', marca: 'Alpina',
    grupo: 'Lácteos y Quesos', unidad: 'gr', cantidadBase: 150, cantidadPorcion: 150,
    caloriasBase: 122, proteinaBase: 3.8, carbohidratosBase: 20, grasaBase: 3.2,
    fuente: 'Etiqueta del fabricante', labelSource: 'https://alpina.com/media/catalog/product/y/o/yogurt_fresa_150g_posterior_800px_1.png',
    barcodeSource: 'https://alpina.com/yogurt-original-fresa-vaso-150-g',
  },
  {
    codigoBarras: '7702025140916', nombre: 'Galletas wafer de kiwi Tosh Zero (162 g)', marca: 'Tosh',
    grupo: 'Cereales y Tubérculos', unidad: 'gr', cantidadBase: 27, cantidadPorcion: 27,
    caloriasBase: 117, proteinaBase: 1.4, carbohidratosBase: 19, grasaBase: 5.7,
    fuente: 'Etiqueta del envase · Mercacentro', labelSource: 'https://mercacentro.vtexassets.com/arquivos/ids/168935',
    barcodeSource: 'https://www.mercacentro.com/galletas-tosh-wafer-x-6-paq-kiwi-162-g/p',
  },
  {
    // The photo supplied by the user declares protein as non-significant.
    codigoBarras: '7702354960315', nombre: 'VIVE 100%', marca: 'Vive 100', grupo: 'Bebidas y Varios',
    unidad: 'ml', cantidadBase: 100, cantidadPorcion: 240,
    caloriasBase: 20, proteinaBase: 0, carbohidratosBase: 5, grasaBase: 0,
    fuente: 'Etiqueta del envase · Proteína no significativa',
  },
];

export const VERIFIED_PACKAGED_FOODS = PACKAGED_FOOD_LABELS.flatMap(label => {
  const codigoBarras = normalizeFoodBarcode(label.codigoBarras);
  if (!codigoBarras) return [];
  return [{
    ...label,
    id: `label_${codigoBarras}`,
    codigoBarras,
    subgrupo: 'Etiquetas verificadas',
  } satisfies FoodItem];
});
