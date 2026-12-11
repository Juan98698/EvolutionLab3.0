import { test, expect, type Page, type BrowserContext, type TestInfo } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { fixtureLatencyMs, performanceAthlete, performanceFood, performancePlanDay, performanceTeamSize, prepareAuthenticatedPerformance, teamIndicatorsLatencyMs } from './support/performanceFixtures';

const profile = 'Pixel 5, CPU ×4, descarga 1,6 Mbps, latencia 150 ms';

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
      await openTeam(page);
      await recordFlow(page, testInfo, 'mi-equipo', 0, 12000, { teamIndicatorsLatencyMs });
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
    const athlete = await openTeam(page);
    await athlete.getByText('Seguimiento y herramientas', { exact: true }).click();
    await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
    const planner = page.getByRole('dialog', { name: `Plan nutricional de ${performanceAthlete.nombre}`, exact: true });
    await planner.getByRole('button', { name: /Agregar alimento/i }).first().click();
    const selector = page.getByRole('dialog', { name: /Agregar alimento a/ });
    await selector.getByRole('button', { name: /Supermercado/i }).click();

    await selector.getByRole('textbox', { name: 'Buscar producto en supermercado' }).fill(performanceFood.barcode);
    const start = await page.evaluate(() => performance.now());
    await selector.getByRole('button', { name: 'Buscar', exact: true }).click();
    const food = selector.getByRole('button', { name: new RegExp(`^${performanceFood.name}`) });
    await expect(food).toBeVisible({ timeout: 12000 });
    await expect(food).toContainText(`${performanceFood.calories} kcal`);
    await expect(food).toContainText('C: 10.5g');
    await recordFlow(page, testInfo, 'buscar-codigo-barras', start, 5000);
  });
});
