import type { BrowserContext, Page, Route } from '@playwright/test';
import { loadEnv } from 'vite';

const supabaseUrl = loadEnv('production', process.cwd(), 'VITE_').VITE_SUPABASE_URL || 'https://placeholder-project.supabase.co';
const backend = new URL(supabaseUrl);
const trainer = {
  id: 'b4f9b53a-f82d-43ee-9862-0fa97303e6e5', nombre: 'Entrenador prueba de rendimiento', rol: 'entrenador',
  email: 'entrenador-rendimiento@example.test', onboarding_completado: true,
  suscripcion_plan: 'profesional', suscripcion_estado: 'activo', suscripcion_expira_at: '2099-01-01',
};
const athletes = Array.from({ length: 12 }, (_, index) => {
  const number = String(index + 1).padStart(2, '0');
  return {
    id: `5a62841c-cdf9-43d3-ba78-15daf6aebf${number}`, nombre: `Valeria Rendimiento ${number}`,
    email: `atleta-${number}@example.test`, rol: 'cliente', entrenador_id: trainer.id,
    modalidad: 'remoto', objetivo: 'Hipertrofia', vigencia_dias: 90, fecha_inicio: new Date().toISOString().slice(0, 10),
    onboarding_completado: true,
  };
});
export const performanceAthlete = athletes[0];
export const performanceTeamSize = athletes.length;
export const performancePlanDay = 'Fuerza prueba de carga';
export const performanceFood = { barcode: '00209876543219', name: 'Bebida de prueba de rendimiento', calories: 42 };
export const performanceSharedFood = { barcode: '7701234567897', name: 'Avena verificada', calories: 68, serving: 250 };
export const fixtureLatencyMs = 150;
export const externalBarcodeLatencyMs = 1_200;
export const teamIndicatorsLatencyMs = 1_250;
export const athleteProfileLatencyMs = 1_200;

export const performancePlan = {
  id: 'f45ccbf8-672e-483a-8d03-776053f04bf2', activo: true, cliente_id: performanceAthlete.id,
  creador_id: trainer.id,
  datos_plan: {
    portada: { userName: performanceAthlete.nombre, userGoal: 'Hipertrofia', trainerName: trainer.nombre },
    weekdayMapping: { '1': 0, '3': 1, '5': 2 },
    trainingDays: Array.from({ length: 3 }, (_, day) => ({
      id: `day-${day}`, name: `${performancePlanDay} ${day + 1}`,
      exercises: ['Press de banca', 'Remo en polea', 'Sentadilla', 'Peso muerto', 'Dominadas', 'Press militar'].map((nombre, index) => ({
        id: `exercise-${day}-${index}`, nombre, nombre_original: nombre, grupo_muscular: 'General', variables: {},
      })),
    })),
  },
};

const catalog = Array.from({ length: 160 }, (_, index) => ({
  id: `catalog-${index}`, nombre: `Elevación de prueba ${index + 1}`, grupo_muscular: 'Hombros',
  descripcion: 'Controla el movimiento durante el recorrido y mantén la técnica.'.repeat(4),
}));

function dataFor(url: URL, single: boolean): unknown {
  if (url.pathname === '/rest/v1/profiles') {
    const id = url.searchParams.get('id');
    if (!id) return athletes;
    const profile = id === `eq.${trainer.id}` ? trainer : athletes.find(athlete => id === `eq.${athlete.id}`);
    return single ? profile ?? null : profile ? [profile] : [];
  }
  if (url.pathname === '/rest/v1/planes') {
    if (url.searchParams.get('creador_id') === `eq.${trainer.id}`) {
      return athletes.map(() => ({ datos_plan: performancePlan.datos_plan }));
    }
    const client = url.searchParams.get('cliente_id');
    const rows = client?.includes(performanceAthlete.id) ? [performancePlan] : [];
    return single ? rows[0] ?? null : rows;
  }
  if (url.pathname === '/rest/v1/ejercicios_globales') return catalog;
  if (url.pathname === '/rest/v1/alimentos_compartidos' && url.searchParams.get('codigo_barras') === `eq.0${performanceSharedFood.barcode}`) {
    return [{ codigo_barras: `0${performanceSharedFood.barcode}`, nombre: performanceSharedFood.name, marca: '', grupo: 'Bebidas y Varios',
      unidad: 'ml', cantidad_base: 100, cantidad_porcion: performanceSharedFood.serving,
      calorias: performanceSharedFood.calories, proteina: 3, carbohidratos: 10, grasa: 2 }];
  }
  return single ? null : [];
}

async function fulfillFixture(route: Route, json: unknown, latencyMs = fixtureLatencyMs) {
  await new Promise(resolve => setTimeout(resolve, latencyMs));
  await route.fulfill({ json, headers: { 'access-control-allow-origin': '*', 'timing-allow-origin': '*' } });
}

export async function prepareAuthenticatedPerformance(context: BrowserContext, page: Page, baseURL: string, slowTeamIndicators = false, role: 'entrenador' | 'cliente' = 'entrenador', ownProfileLatencyMs = role === 'cliente' ? athleteProfileLatencyMs : fixtureLatencyMs) {
  const origin = new URL(baseURL).origin;
  const profile = role === 'cliente' ? performanceAthlete : trainer;
  await context.routeWebSocket('**/*', socket => socket.close());
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && url.pathname === '/api/food-search') {
      if (url.searchParams.get('barcode') === performanceSharedFood.barcode) {
        return fulfillFixture(route, { product: null }, externalBarcodeLatencyMs);
      }
      if (url.searchParams.get('barcode') !== performanceFood.barcode) return route.fulfill({ status: 404, json: {} });
      return fulfillFixture(route, { product: {
        code: performanceFood.barcode, product_name_es: performanceFood.name, brands: 'Prueba',
        nutrition_data_per: '100ml', product_quantity_unit: 'ml', serving_quantity: 250, serving_quantity_unit: 'ml',
        nutriments: { 'energy-kcal_100g': performanceFood.calories, proteins_100g: 0, carbohydrates_100g: 10.5, fat_100g: 0 },
      } });
    }
    if (url.origin === origin) return route.continue();
    if (url.origin !== backend.origin || !url.pathname.startsWith('/rest/v1/') || !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.abort();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: {
      'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, HEAD, OPTIONS',
      'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*',
    } });
    const single = request.headers().accept?.includes('vnd.pgrst.object') ?? false;
    const isTeamIndicator = url.searchParams.get('cliente_id')?.startsWith('in.');
    const isOwnProfile = url.pathname === '/rest/v1/profiles' && url.searchParams.get('id') === `eq.${profile.id}`;
    const latencyMs = isOwnProfile ? ownProfileLatencyMs : slowTeamIndicators && isTeamIndicator ? teamIndicatorsLatencyMs : fixtureLatencyMs;
    return fulfillFixture(route, dataFor(url, single), latencyMs);
  });

  await page.addInitScript(({ appOrigin, ref, profile, athleteId }) => {
    if (location.origin !== appOrigin) return;
    localStorage.setItem(`sb-${ref}-auth-token`, JSON.stringify({
      access_token: 'performance-session', refresh_token: 'performance-refresh',
      expires_at: 4_070_908_800, token_type: 'bearer', user: { id: profile.id, email: profile.email, aud: 'authenticated' },
    }));
    localStorage.setItem('pwa_user_profile', JSON.stringify(profile));
    localStorage.setItem('evolution_onboarded_v1', 'true');
    localStorage.setItem(`evolution_trainer_onboarded_v1_${profile.id}`, 'true');
    localStorage.setItem(`evolution_sandbox_guide_v1_${profile.id}`, 'true');
    localStorage.setItem(`evolution_guided_plan_v1_${athleteId}`, 'true');
    localStorage.setItem('pwa_install_dismissed', 'true');
    localStorage.setItem('evolab_sw_cleanup_v4.2', 'true');
  }, { appOrigin: origin, ref: backend.hostname.split('.')[0], profile, athleteId: performanceAthlete.id });
}
