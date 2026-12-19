# Evolution Lab 3.0

PWA de entrenamiento y nutrición para atletas y entrenadores: planes periodizados,
registro de sesiones offline-first, progresión automática, antropometría,
planes nutricionales con PDF y suscripciones con MercadoPago.

**Stack:** React 18 + TypeScript + Vite, Supabase (Auth + Postgres + RLS),
funciones serverless de Vercel (`api/`), Sentry, Vitest y Playwright.

Requiere Node 22.12 o superior. La interfaz utiliza el diseño Estudio responsive.

Consultar [arquitectura y migraciones](docs/implementation-foundation.md), [cierre de hallazgos](docs/finding-closure.md) y [diseño Estudio](docs/studio-design.md) antes de desplegar. Las migraciones no se ejecutan automáticamente.

Aplica `supabase/migrations/20261219003000_provision_staff_users.sql` antes de habilitar el alta de usuarios desde Administración y el panel del entrenador. El endpoint usa la política de confirmación por correo de Supabase Auth.

## Puesta en marcha

```bash
npm ci
cp .env.example .env.local   # o crea .env.local con las variables de abajo
npm run dev
```

| Script | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo de Vite |
| `npm run build` | `tsc` + build de producción en `dist/` |
| `npm run lint` | ESLint con 0 warnings permitidos |
| `npm run typecheck` | Tipos del frontend y de las API |
| `npm run test:run` | Suite unitarias y PostgreSQL |
| `npm run test:performance` | Portada compilada bajo CPU y red limitadas |
| `npm run test:e2e` | Tests E2E y de regresión visual con Playwright |
| `npm run build:analyze` | Build + reporte de tamaño de bundles en `dist/stats.html` |

## Variables de entorno

**Frontend** (prefijo `VITE_`, quedan públicas en el bundle):

| Variable | Uso |
|---|---|
| `VITE_SUPABASE_URL` | URL del proyecto de Supabase |
| `VITE_SUPABASE_ANON_KEY` | Clave anónima de Supabase |
| `VITE_VAPID_PUBLIC_KEY` | Clave pública para notificaciones push |
| `VITE_SENTRY_DSN` | Opcional: reporte de errores en Sentry (sin ella solo se registra en consola) |
| `VITE_NUTRITION_LABEL_AI` | Usa Gemini al tomar una foto de la tabla nutricional si vale `true` |

**Servidor** (`api/`, configurarlas en Vercel; nunca en el frontend):

| Variable | Uso |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Webhook de pagos, push y altas de usuarios desde los paneles (solo servidor) |
| `MERCADOPAGO_ACCESS_TOKEN` | Crear preferencias y consultar pagos |
| `MERCADOPAGO_WEBHOOK_SECRET` | Validar la firma `x-signature` del webhook (obligatoria) |
| `MERCADOPAGO_WEBHOOK_URL` | Opcional: URL del webhook si no es `https://<host>/api/mercadopago-webhook` |
| `MERCADOPAGO_SANDBOX` / `MERCADOPAGO_TEST_BUYER_EMAIL` | Opcional: modo pruebas |
| `APP_PRODUCTION_ORIGIN` | Dominio de producción (p. ej. `https://evolutionlab.fit`). Es a donde MercadoPago devuelve al usuario |
| `EXTRA_ALLOWED_ORIGINS` | Opcional: otros dominios permitidos, separados por coma |
| `VAPID_PRIVATE_KEY` | Clave privada para enviar notificaciones push |
| `GEMINI_API_KEY` | Clave de la API de Gemini para el lector de tablas nutricionales |
| `GEMINI_NUTRITION_AUTO_ACCEPT` | Con `true`, una lectura validada permite guardar directamente |
| `GEMINI_NUTRITION_ACCOUNT_DAILY_LIMIT` | Máximo de fotos al día por cuenta (30 de forma predeterminada) |
| `GEMINI_NUTRITION_FLASH_DAILY_BUDGET` | Presupuesto compartido de solicitudes diarias a Flash-Lite (400 de forma predeterminada) |
| `GEMINI_NUTRITION_HYDROGEN_DAILY_BUDGET` | Presupuesto compartido de solicitudes diarias a Hydrogen (15 de forma predeterminada) |

Para probar el lector de tablas, configura `VITE_NUTRITION_LABEL_AI=true` y la clave del servidor en `.env.local` o en un entorno de Vercel. Compara los resultados con lo impreso en las etiquetas de la auditoría y en fotos nuevas de celular. Registra cuántas fichas quedan completas y cuántas lecturas aceptadas tienen algún error. Luego habilita `GEMINI_NUTRITION_AUTO_ACCEPT` para el guardado directo. El lector local se usa si la API no está disponible.

El navegador localiza y recorta la tabla antes de solicitar la lectura a Gemini. Ambas vistas que recibe la API salen de ese recorte. Si el navegador no puede localizarlo, Supermercado intenta leer la foto en el dispositivo y Crear permite volver a tomarla o ingresar los valores a mano.

Crear y Supermercado usan `gemini-3.5-flash-lite` para la primera lectura. Si la lectura queda incompleta o necesita confirmación, el servidor consulta `gemini-4-hydrogen`.

Aplica `supabase/migrations/20261219150000_food_label_gemini_quota.sql` antes de desplegar el lector. Postgres reserva cada solicitud antes de llamar a Gemini y mantiene el límite de 10 fotos por cuenta por minuto. Los presupuestos son límites de la app y se reinician a medianoche en la zona del Pacífico. Usa `0` en el presupuesto de un modelo para suspender sus llamadas. Con Flash-Lite sin cupo se usa el lector local. Si Hydrogen está indisponible o agota su presupuesto, se conservan las cifras legibles de Flash-Lite para revisión manual. Para medir las fotos, registra el tiempo de lectura y consulta `X-Food-Label-Hydrogen` en la respuesta.

## Estructura

```
api/                 Funciones serverless (pagos, push, búsqueda de alimentos)
  _lib/              Utilidades compartidas (auth, planes y precios)
public/              Estáticos, service worker de push y boot-guard.js
src/components/      UI por área: auth, dashboard, trainer, nutrition, admin…
src/lib/             Lógica de dominio: sesiones offline, periodización, nutrición…
src/context/         Contextos de React (sesión de Supabase, diálogos)
supabase/migrations/ Migraciones de base de datos (fechadas)
e2e/                 Tests de Playwright y capturas de referencia
```

## Base de datos

Las migraciones nuevas van en `supabase/migrations/` con prefijo de fecha
(`YYYYMMDD_descripcion.sql`). Los `supabase_*.sql` de la raíz son el historial
anterior (setup inicial y migraciones v2–v15) y se conservan como referencia.

### Reconstrucción del esquema de aplicación para pruebas

`supabase/bootstrap/rebuild.sql` ordena el setup original, los SQL históricos
necesarios y todos los archivos de `supabase/migrations/`. La secuencia incluye
las definiciones de aplicación recuperadas del catálogo de PostgreSQL para
plantillas de entrenador, alias de ejercicios y columnas de entrenamiento.
`20260930_nutrition_templates_and_recipes.sql` incorpora el SQL histórico v15.

La suite de CI ejecuta este orden sobre PostgreSQL embebido con Auth y Storage
simulados. Comprueba las tablas del esquema público y su RLS, el alta de un
perfil, el registro de una sesión y un consumo explícito de cero.

```bash
npm run test:run -- src/lib/__tests__/databaseBootstrap.test.ts
```

En una instancia nueva y desechable de Supabase local, con Auth y Storage
inicializados, usa la URL de base de datos local que devuelve `supabase status`:

```bash
psql "$LOCAL_DB_URL" -v ON_ERROR_STOP=1 -f supabase/bootstrap/rebuild.sql
```

Cada archivo de migración conserva sus límites de transacción. Si el arranque
falla, corrige el SQL y vuelve a empezar con otra base de pruebas vacía.
Los datos de clientes, archivos de Storage y configuración gestionada de
Supabase quedan fuera de la reconstrucción. Añade cada nueva migración
fechada al final de la secuencia para que CI la verifique.

## CI

`.github/workflows/ci.yml` corre en cada push y PR a `main`: `tsc`, lint,
tests unitarios, build y, después, Playwright dentro de la imagen oficial
`mcr.microsoft.com/playwright:v1.65.1-noble`. Los runners usan Ubuntu 24.04.
Las referencias visuales se separan por sistema en
`e2e/visual-regression.spec.ts-snapshots/linux/` y `win32/`;
las de Linux se generan con esa misma imagen (ver `update-snapshots.yml`).
Antes de aceptar referencias nuevas, revisa las capturas y vuelve a ejecutar
la suite sin `--update-snapshots`. La actualización de capturas es manual;
el CI normal solo compara y conserva la tolerancia existente. El commit del bot
de capturas no inicia otro workflow: ejecuta manualmente **CI → Run workflow**
sobre esa rama antes de integrarla.

Los informes de auditoría de junio de 2026 son históricos; el estado de esta entrega está en `docs/finding-closure.md`.
