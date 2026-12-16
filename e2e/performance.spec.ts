import { test, expect, type Page, type BrowserContext, type TestInfo } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { athleteProfileLatencyMs, externalBarcodeLatencyMs, fixtureLatencyMs, performanceAthlete, performanceFood, performancePlan, performancePlanDay, performanceSharedFood, performanceTeamSize, prepareAuthenticatedPerformance, teamIndicatorsLatencyMs } from './support/performanceFixtures';
import { mockBarcodeCamera } from './support/barcodeCamera';

const profile = 'Pixel 5, CPU ×4, descarga 1,6 Mbps, latencia 150 ms';
const optionalAthleteModule = /\/(?:OnboardingModal|AthletePeriodizationDialog|periodizationEngine)-[^/]+\.js$/;

async function saveMetrics(testInfo: TestInfo, flow: string, metrics: object) {
  const path = testInfo.outputPath(`metricas-${flow}.json`);
  await writeFile(path, JSON.stringify({ profile, ...metrics }, null, 2) + '\n');
  await testInfo.attach(`metricas-${flow}`, { path, contentType: 'application/json' });
}

async function throttle(page: Page, context: BrowserContext) {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 100_000 });
}

async function observeStartup(page: Page) {
  await page.addInitScript(() => {
    const tasks: { startMs: number; durationMs: number }[] = [];
    Object.assign(window, { __startupTasks: tasks });
    if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          if (tasks.length < 40) tasks.push({ startMs: Math.round(entry.startTime), durationMs: Math.round(entry.duration) });
        }
      }).observe({ type: 'longtask', buffered: true });
    }
  });
}

async function startupTrace(page: Page) {
  return page.evaluate(() => {
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    const prefix = 'evolution:startup:';
    const phases = Object.fromEntries(performance.getEntriesByType('mark')
      .filter(entry => entry.name.startsWith(prefix))
      .map(entry => [entry.name.slice(prefix.length), Math.round(entry.startTime)]));
    const scripts = (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
      .filter(entry => /\/(?:index|vendor-react|vendor-supabase|vendor-sentry|sentrySdk|AthleteDashboard|TrainerDashboard|OnboardingModal|AthletePeriodizationDialog|periodizationEngine)-[^/]+\.js$/.test(entry.name))
      .map(entry => ({ file: new URL(entry.name).pathname.split('/').pop(), startMs: Math.round(entry.startTime), endMs: Math.round(entry.responseEnd) }));
    return {
      firstResponseMs: Math.round(navigation.responseStart), phases, scripts,
      longTasks: (window as unknown as { __startupTasks: { startMs: number; durationMs: number }[] }).__startupTasks,
    };
  });
}

test('Portada de producción: Android, CPU ×4 y red limitada', async ({ page, context }, testInfo) => {
  // Use the real production build, no mocked identities or fixture bundle.
  await context.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  await throttle(page, context);
  await page.addInitScript(() => {
    const metrics = { lcp: 0, cls: 0 };
    Object.assign(window, { __studioMetrics: metrics });
    new PerformanceObserver(list => { for (const entry of list.getEntries()) metrics.lcp = entry.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver(list => { for (const entry of list.getEntries()) { const shift = entry as PerformanceEntry & { hadRecentInput: boolean; value: number }; if (!shift.hadRecentInput) metrics.cls += shift.value; } }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'La próxima versión de ti empieza hoy.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(750);
  const result = await page.evaluate(() => ({
    ...(window as unknown as { __studioMetrics: { lcp: number; cls: number } }).__studioMetrics,
    domReady: (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).domContentLoadedEventEnd,
    bytes: performance.getEntriesByType('resource').reduce((sum, item) => sum + (item as PerformanceResourceTiming).transferSize, 0),
    width: document.documentElement.clientWidth, contentWidth: document.documentElement.scrollWidth,
  }));
  await saveMetrics(testInfo, 'acceso', result);
  console.log('Production mobile metrics:', JSON.stringify(result));
  expect(result.lcp).toBeGreaterThan(0);
  expect(result.lcp).toBeLessThan(6_000);
  expect(result.bytes).toBeLessThan(400_000);
  expect(result.cls).toBeLessThanOrEqual(0.1);
  expect(result.contentWidth).toBeLessThanOrEqual(result.width + 1);
});

async function openTeam(page: Page) {
  await page.goto('/trainer', { waitUntil: 'domcontentloaded' });
  const team = page.getByRole('region', { name: 'Tus atletas', exact: true });
  const athlete = team.getByRole('article', { name: `Atleta ${performanceAthlete.nombre}`, exact: true });
  await expect(team.getByRole('article', { name: /^Atleta Valeria Rendimiento/ })).toHaveCount(performanceTeamSize, { timeout: 18000 });
  await expect(athlete.getByRole('button', { name: 'Planificar', exact: true })).toBeVisible();
  return athlete;
}

async function openSupermarket(page: Page) {
  const athlete = await openTeam(page);
  await athlete.getByText('Seguimiento y herramientas', { exact: true }).click();
  await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
  const planner = page.getByRole('dialog', { name: `Plan nutricional de ${performanceAthlete.nombre}`, exact: true });
  await planner.getByRole('button', { name: /Agregar alimento/i }).first().click();
  const selector = page.getByRole('dialog', { name: /Agregar alimento a/ });
  await selector.getByRole('button', { name: /Supermercado/i }).click();
  return selector;
}

async function recordFlow(page: Page, testInfo: TestInfo, flow: string, startedAt: number, budgetMs: number, details = {}) {
  const result = await page.evaluate(start => {
    const resources = (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
      .filter(entry => entry.startTime >= start && new URL(entry.name).origin === location.origin);
    return {
      readyMs: Math.round(performance.now() - start),
      transferBytes: resources.reduce((sum, entry) => sum + entry.transferSize, 0),
    };
  }, startedAt);
  const metrics = { flow, profile, backend: 'Respuestas de prueba servidas en el navegador', fixtureLatencyMs, budgetMs, ...result, ...details };
  await saveMetrics(testInfo, flow, metrics);
  console.log('Production mobile metrics:', JSON.stringify(metrics));
  expect(result.readyMs, `Tiempo hasta que ${flow} esté disponible`).toBeLessThan(budgetMs);
}

test('Mi entrenamiento deja abrir la sesión en la primera visita y al volver', async ({ page, context, baseURL }, testInfo) => {
  if (!baseURL) throw new Error('La prueba requiere la URL de la vista previa.');
  await prepareAuthenticatedPerformance(context, page, baseURL, false, 'cliente');
  await throttle(page, context);
  await observeStartup(page);

  const startWorkout = page.getByRole('button', { name: /Entrenar ahora|Elegir entrenamiento/ });
  let planRequests = 0;
  const optionalRequests: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/rest/v1/planes') planRequests++;
    if (optionalAthleteModule.test(url.pathname)) optionalRequests.push(url.pathname);
  });
  const samples = [];
  for (const visit of ['sin plan local', 'con plan local']) {
    await page.goto('/', { waitUntil: 'commit' });
    await startWorkout.click({ trial: true, timeout: 18000 });
    const sample = await page.evaluate(ownerId => {
      const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const profile = resources.find(entry => new URL(entry.name).pathname === '/rest/v1/profiles'
        && new URL(entry.name).searchParams.get('id') === `eq.${ownerId}`);
      const plan = resources.find(entry => new URL(entry.name).pathname === '/rest/v1/planes'
        && new URL(entry.name).searchParams.get('select') === '*');
      const dashboard = resources.find(entry => /\/assets\/AthleteDashboard-[^/]+\.js$/.test(entry.name));
      const timing = (entry?: PerformanceResourceTiming) => entry && {
        startMs: Math.round(entry.startTime), endMs: Math.round(entry.responseEnd),
      };
      return { readyMs: Math.round(performance.now()), sessionProfile: timing(profile), dashboard: timing(dashboard), plan: timing(plan) };
    }, performanceAthlete.id);
    const trace = await startupTrace(page);
    samples.push({ visit, ...sample, trace });
    expect(trace.phases['athlete-ready']).toBeGreaterThan(trace.phases['session-resolved']);
    expect(sample.dashboard?.startMs).toBeLessThan(sample.sessionProfile?.endMs ?? 0);
    expect(sample.plan?.startMs).toBeLessThan(sample.sessionProfile?.endMs ?? 0);
    await expect.poll(() => page.evaluate(() => Boolean(localStorage.getItem('pwa_client_plan')))).toBe(true);
  }
  expect(optionalRequests).toEqual([]);
  await startWorkout.click();
  await expect(page.getByRole('heading', { name: '¿Qué entrenas hoy?' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Empezar Fuerza prueba de carga/ })).toBeEnabled();
  expect(planRequests).toBe(2);
  await saveMetrics(testInfo, 'entrenar-ahora', { athleteProfileLatencyMs, fixtureLatencyMs, samples });
  console.log('Athlete startup metrics:', JSON.stringify(samples));
});

test('El diagnóstico pendiente se abre a petición y permite entrenar de inmediato', async ({ page, context, baseURL }) => {
  if (!baseURL) throw new Error('La prueba requiere la URL de la vista previa.');
  await prepareAuthenticatedPerformance(context, page, baseURL, false, 'cliente');
  await throttle(page, context);
  await context.route(url => url.pathname === '/rest/v1/planes' && url.searchParams.has('cliente_id'), route => {
    if (route.request().method() !== 'GET') return route.fallback();
    return route.fulfill({
      json: [{
        ...performancePlan,
        datos_plan: { ...performancePlan.datos_plan, periodizationConfig: { enabled: true } },
      }],
      headers: { 'access-control-allow-origin': '*' },
    });
  });

  const optionalRequests: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (optionalAthleteModule.test(path)) optionalRequests.push(path);
  });
  await page.goto('/', { waitUntil: 'commit' });
  const startWorkout = page.getByRole('button', { name: /Entrenar ahora|Elegir entrenamiento/ });
  const open = page.getByRole('button', { name: 'Completar diagnóstico', exact: true });
  await expect(open).toBeVisible({ timeout: 18000 });
  await startWorkout.click({ trial: true });
  expect(optionalRequests).toEqual([]);

  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Diagnóstico inicial de fuerza', exact: true });
  await expect(dialog).toBeVisible({ timeout: 15000 });
  expect(optionalRequests.some(path => path.includes('/AthletePeriodizationDialog-'))).toBe(true);
  expect(optionalRequests.some(path => path.includes('/OnboardingModal-'))).toBe(false);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await startWorkout.click();
  await expect(page.getByRole('heading', { name: '¿Qué entrenas hoy?' })).toBeVisible();
});

test('Traza un arranque lento de Mi equipo mientras responde el perfil', async ({ page, context, baseURL }, testInfo) => {
  if (!baseURL) throw new Error('La prueba requiere la URL de la vista previa.');
  const profileDelayMs = 10_000;
  await prepareAuthenticatedPerformance(context, page, baseURL, false, 'entrenador', profileDelayMs);
  await throttle(page, context);
  await observeStartup(page);
  await page.goto('/', { waitUntil: 'commit' });
  const plan = page.getByRole('article', { name: `Atleta ${performanceAthlete.nombre}`, exact: true })
    .getByRole('button', { name: 'Planificar', exact: true });
  await plan.click({ trial: true, timeout: 22000 });
  const trace = await startupTrace(page);
  await saveMetrics(testInfo, 'inicio-lento', { profileDelayMs, ...trace });
  const phases = trace.phases;
  expect(phases['trainer-module']).toBeLessThan(phases['waiting-for-screen']);
  expect(phases['waiting-for-screen']).toBeLessThan(phases['profile-settled']);
  expect(phases['trainer-roster-request']).toBeLessThan(phases['profile-settled']);
  expect(phases['trainer-ready']).toBeGreaterThanOrEqual(phases['trainer-roster-settled']);
});

test.describe('Flujos autenticados del entrenador', () => {
  const authenticated = test.extend<{ slowTeamIndicators: boolean }>({ slowTeamIndicators: [false, { option: true }] });
  authenticated.beforeEach(async ({ context, page, baseURL, slowTeamIndicators }) => {
    if (!baseURL) throw new Error('La prueba de rendimiento requiere la URL de la vista previa local.');
    await prepareAuthenticatedPerformance(context, page, baseURL, slowTeamIndicators);
    await throttle(page, context);
  });

  authenticated.describe('Carga de Mi equipo', () => {
    authenticated.use({ slowTeamIndicators: true });

    authenticated('Mi equipo muestra los atletas vinculados y permite planificar', async ({ page }, testInfo) => {
      await observeStartup(page);
      await openTeam(page);
      const trace = await startupTrace(page);
      expect(trace.phases['trainer-ready']).toBeGreaterThan(trace.phases['session-resolved']);
      await recordFlow(page, testInfo, 'mi-equipo', 0, 12000, { teamIndicatorsLatencyMs, trace });
    });

    authenticated('Mi equipo solicita los atletas antes de montar el panel y reutiliza la lista', async ({ page }) => {
      let releaseDashboard!: () => void;
      const dashboardHold = new Promise<void>(resolve => { releaseDashboard = resolve; });
      await page.route('**/assets/TrainerDashboard-*.js', async route => {
        await dashboardHold;
        await route.fallback();
      });
      const isRoster = (href: string) => {
        const url = new URL(href);
        return url.pathname === '/rest/v1/profiles' && url.searchParams.has('entrenador_id');
      };
      let requests = 0;
      page.on('request', request => { if (request.method() === 'GET' && isRoster(request.url())) requests++; });

      try {
        await Promise.all([
          page.waitForResponse(response => response.ok() && response.request().method() === 'GET' && isRoster(response.url())),
          page.goto('/', { waitUntil: 'commit' }),
        ]);
        const phases = await page.evaluate(() => performance.getEntriesByType('mark').map(mark => mark.name));
        expect(phases).toContain('evolution:startup:trainer-roster-request');
        expect(phases).not.toContain('evolution:startup:trainer-module');
      } finally {
        releaseDashboard();
      }

      const team = page.getByRole('region', { name: 'Tus atletas', exact: true });
      const athlete = team.getByRole('article', { name: `Atleta ${performanceAthlete.nombre}`, exact: true });
      await athlete.getByRole('button', { name: 'Planificar', exact: true }).click({ trial: true });
      expect(requests).toBe(1);
    });
  });

  authenticated('Abrir una rutina guardada carga sus días y ejercicios', async ({ page }, testInfo) => {
    const athlete = await openTeam(page);
    let catalogRequests = 0;
    let historyRequests = 0;
    page.on('request', request => {
      if (request.method() !== 'GET') return;
      const url = new URL(request.url());
      if (url.pathname === '/rest/v1/ejercicios_globales') catalogRequests += 1;
      if (url.pathname === '/rest/v1/planes' && url.searchParams.has('creador_id')) historyRequests += 1;
    });
    const start = await page.evaluate(() => performance.now());
    await athlete.getByRole('button', { name: 'Planificar', exact: true }).click();
    await expect(page.getByRole('button', { name: `${performancePlanDay} 1`, exact: true })).toBeVisible({ timeout: 18000 });
    const firstExercise = page.getByRole('textbox', { name: 'Nombre del ejercicio 1', exact: true });
    await expect(firstExercise).toBeVisible();
    await expect(firstExercise).toHaveValue('Press de banca');
    await recordFlow(page, testInfo, 'abrir-rutina', start, 10000, { catalogRequests, historyRequests });
    expect({ catalogRequests, historyRequests }).toEqual({ catalogRequests: 0, historyRequests: 0 });

    await firstExercise.focus();
    await expect(page.getByRole('button').filter({ has: page.getByText('Press de banca', { exact: true }) })).toBeVisible();
    await firstExercise.fill('Elevación de prueba 7');
    const remoteSuggestion = page.getByRole('button').filter({ has: page.getByText('Elevación de prueba 7', { exact: true }) });
    await expect(remoteSuggestion).toBeVisible({ timeout: 15000 });
    await expect.poll(() => ({ catalogRequests, historyRequests })).toEqual({ catalogRequests: 1, historyRequests: 1 });
    await remoteSuggestion.click();
    await expect(page.getByText('Vinculado a: Elevación de prueba 7', { exact: true })).toBeVisible();

    await page.goBack();
    await athlete.getByRole('button', { name: 'Planificar', exact: true }).click();
    await expect(firstExercise).toHaveValue('Press de banca');
    await firstExercise.fill('Elevación de prueba 7');
    await expect(remoteSuggestion).toBeVisible();
    expect({ catalogRequests, historyRequests }).toEqual({ catalogRequests: 1, historyRequests: 1 });
  });

  authenticated('Buscar un código de barras muestra el producto y sus macros', async ({ page }, testInfo) => {
    const selector = await openSupermarket(page);

    await selector.getByRole('textbox', { name: 'Buscar producto en supermercado' }).fill(performanceFood.barcode);
    const start = await page.evaluate(() => performance.now());
    await selector.getByRole('button', { name: 'Buscar', exact: true }).click();
    const food = selector.getByRole('button', { name: new RegExp(`^${performanceFood.name}`) });
    await expect(food).toBeVisible({ timeout: 12000 });
    await expect(food).toContainText(`${performanceFood.calories} kcal`);
    await expect(food).toContainText('C: 10.5g');
    await recordFlow(page, testInfo, 'buscar-codigo-barras', start, 5000);
  });

  authenticated('Mide cámara, lectura y ficha verificada utilizable por separado', async ({ page }, testInfo) => {
    await mockBarcodeCamera(page, performanceSharedFood.barcode, true);
    const selector = await openSupermarket(page);
    await selector.getByRole('button', { name: 'Escanear código de barras', exact: true }).click();
    const camera = selector.getByRole('button', { name: 'Activar cámara', exact: true });
    let externalRequests = 0;
    page.on('request', request => { if (request.url().includes('/api/food-search?barcode=')) externalRequests++; });
    await camera.evaluate(button => {
      const capture = button.closest('section')!;
      const field = capture.querySelector('input')!;
      const video = capture.querySelector('video')!;
      const times = { click: 0, camera: 0, decoded: 0, ready: 0 };
      Object.assign(window, { __barcodeTimes: times });
      button.addEventListener('click', () => { times.click = performance.now(); }, { once: true, capture: true });
      video.addEventListener('loadeddata', () => { times.camera = performance.now(); }, { once: true });
      const observer = new MutationObserver(() => {
        if (!times.decoded && field.value) times.decoded = performance.now();
        if (Array.from(capture.querySelectorAll('button')).some(item => item.textContent === 'Usar producto' && !item.disabled)) {
          times.ready = performance.now();
          observer.disconnect();
        }
      });
      observer.observe(capture, { subtree: true, attributes: true, childList: true });
    });
    await camera.click();
    await expect(selector.getByRole('heading', { name: performanceSharedFood.name, exact: true })).toBeVisible({ timeout: 18000 });
    await expect(selector.getByText(`${performanceSharedFood.calories} kcal · P 3 g · C 10 g · G 2 g`)).toBeVisible();
    await expect(selector.getByText(`Porción del envase (${performanceSharedFood.serving} ml)`)).toBeVisible();
    await expect(selector.getByRole('button', { name: 'Usar producto', exact: true })).toBeEnabled();

    const times = await page.evaluate(() => (window as unknown as { __barcodeTimes: Record<string, number> }).__barcodeTimes);
    expect(times.camera).toBeGreaterThan(times.click);
    expect(times.decoded).toBeGreaterThanOrEqual(times.camera);
    expect(times.ready).toBeGreaterThan(times.decoded);
    const metrics = { cameraMs: Math.round(times.camera - times.click), decodeMs: Math.round(times.decoded - times.camera),
      productMs: Math.round(times.ready - times.decoded), totalMs: Math.round(times.ready - times.click),
      externalRequests, fixtureLatencyMs, externalBarcodeLatencyMs };
    await saveMetrics(testInfo, 'escanear-codigo-barras', metrics);
    console.log('Barcode scan metrics:', JSON.stringify(metrics));
    expect(externalRequests).toBe(0);
    expect(metrics.productMs).toBeLessThan(4000);
    await expect.poll(() => page.evaluate(() => performance.getEntriesByType('measure')
      .map(entry => entry.name).filter(name => name.startsWith('nutrition:barcode:')))).toEqual([
      'nutrition:barcode:camera', 'nutrition:barcode:decode', 'nutrition:barcode:product',
    ]);
  });
});
