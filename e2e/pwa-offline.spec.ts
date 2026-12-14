import { expect, test, type Locator, type Page } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { readWorkoutDraft } from '../src/lib/workoutDraft';
import type { NutritionPlan } from '../src/types/nutrition.types';
import type { IntakeRecord } from '../src/lib/nutritionIntake';

const press = 'Press de banca';
const row = 'Remo con mancuerna';
async function storedWorkout(page: Page) {
  const stored = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage)
    .filter(([key]) => key.startsWith('evolution:workout-draft:'))));
  return readWorkoutDraft('test-client-id', { getItem: key => stored[key] ?? null });
}

type WorkoutTouch = { frameMs: number; writtenBytes: number; writeMs: number };
type MeasuredWindow = Window & { workoutTouch?: Promise<WorkoutTouch> };

async function measureWorkoutTouch(page: Page, button: Locator, target: { selector: string; content: string }, mobile: boolean) {
  await page.evaluate(({ selector, content }) => {
    (window as MeasuredWindow).workoutTouch = new Promise(resolve => {
      document.addEventListener('click', event => {
        const original = Storage.prototype.setItem;
        const written: string[] = [];
        let writeMs = 0;
        Storage.prototype.setItem = function (key, value) {
          const start = performance.now();
          original.call(this, key, value);
          if (key.includes('evolution:workout-draft:')) {
            writeMs += performance.now() - start;
            written.push(value);
          }
        };
        function checkFrame() {
          const element = document.querySelector(selector);
          const value = element instanceof HTMLInputElement ? element.value : element?.textContent?.trim();
          if (value !== content) {
            requestAnimationFrame(checkFrame);
            return;
          }
          const frameMs = performance.now() - event.timeStamp;
          Storage.prototype.setItem = original;
          const writtenBytes = written.reduce((total, value) => total + new TextEncoder().encode(value).length, 0);
          resolve({ frameMs, writtenBytes, writeMs });
        }
        requestAnimationFrame(checkFrame);
      }, { capture: true, once: true });
    });
  }, target);
  if (mobile) await button.tap(); else await button.click();
  return await page.evaluate(() => (window as MeasuredWindow).workoutTouch!);
}

test('Mide el primer fotograma tras cada toque del modo inmersivo sin red', async ({ page, context, isMobile }, testInfo) => {
  if (isMobile) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }
  await page.addInitScript(({ press, row }) => {
    localStorage.setItem('pwa_push_prompt_dismissed_test-client-id', 'true');
    localStorage.setItem('e2e:superset-plan', JSON.stringify({
      portada: { userName: 'Juan Perez', startDate: new Date().toISOString().slice(0, 10), planVigenciaPlan: '28' },
      trainingDays: [{ id: 'day-one', name: 'Fuerza', exercises: Array.from({ length: 18 }, (_, index) => ({
        id: `exercise-${index}`, nombre: [press, row][index] ?? `Estación de fuerza ${index + 1}`, grupo_muscular: 'Espalda',
        description: 'Controla el movimiento y conserva la técnica durante toda la serie. '.repeat(6),
        variables: { 'series de trabajo': index < 2 ? '8' : '4', repeticiones: '10', peso: '20' },
        ...(index < 2 && { block_id: 'block-one', block_rest: 90, transition_rest: 0 }),
      })) }],
    }));
  }, { press, row });
  await page.goto('/dashboard?preview=coached');
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toMatch(/\/sw\.js$/);
  await page.getByRole('button', { name: 'Entrenar ahora', exact: true }).click();
  await page.getByRole('button', { name: 'Empezar Fuerza' }).click();
  const pressHeading = page.getByRole('heading', { name: press, exact: true });
  await expect(pressHeading).toBeVisible();
  const headingSelector = await pressHeading.evaluate(heading => heading.tagName.toLowerCase() + '.' + heading.classList[0]);
  await context.setOffline(true);

  const samples: Record<'peso' | 'completarSerie' | 'siguienteEjercicio', WorkoutTouch[]> = {
    peso: [], completarSerie: [], siguienteEjercicio: [],
  };
  for (let series = 1; series <= 5; series++) {
    const weightSelector = `input[aria-label="Peso serie ${series}"]`;
    const existingWeight = Number(await page.locator(weightSelector).inputValue());
    samples.peso.push(await measureWorkoutTouch(page, page.getByRole('button', { name: `Aumentar peso serie ${series}`, exact: true }),
      { selector: weightSelector, content: String(existingWeight + 2.5) }, isMobile));
    const complete = page.getByRole('button', { name: `Marcar serie ${series} como completada`, exact: true });
    samples.completarSerie.push(await measureWorkoutTouch(page, complete, { selector: headingSelector, content: row }, isMobile));
    await complete.click();
    await expect(pressHeading).toBeVisible();
  }
  for (let index = 0; index < 5; index++) {
    samples.siguienteEjercicio.push(await measureWorkoutTouch(page, page.getByRole('button', { name: 'Siguiente ejercicio', exact: true }),
      { selector: headingSelector, content: row }, isMobile));
    await page.getByRole('button', { name: 'Ejercicio anterior', exact: true }).click();
    await expect(pressHeading).toBeVisible();
  }

  const report = { project: testInfo.project.name, cpuThrottling: isMobile ? 4 : 1, exercises: 18, samples };
  const output = testInfo.outputPath('metricas-modo-inmersivo.json');
  await writeFile(output, JSON.stringify(report, null, 2));
  await testInfo.attach('metricas-modo-inmersivo', { path: output, contentType: 'application/json' });
  console.log('Workout touch metrics:', JSON.stringify(report));
});

async function loadWorkoutDashboard(page: Page) {
  await page.addInitScript(({ press, row }) => {
    localStorage.setItem('pwa_push_prompt_dismissed_test-client-id', 'true');
    localStorage.setItem('e2e:superset-plan', JSON.stringify({
      portada: { userName: 'Juan Perez', startDate: new Date().toISOString().slice(0, 10), planVigenciaPlan: '28' },
      trainingDays: [{
        id: 'day-one', name: 'Fuerza',
        exercises: [press, row].map((nombre, index) => ({
          id: `exercise-${index}`, nombre, grupo_muscular: 'Espalda',
          variables: { 'series de trabajo': '2', repeticiones: '10', peso: '20' },
          block_id: 'block-one', block_rest: 90, transition_rest: 0,
        })),
      }],
    }));
  }, { press, row });

  await page.goto('/dashboard?preview=coached');
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toMatch(/\/sw\.js$/);
}

async function startWorkout(page: Page) {
  await page.getByRole('button', { name: 'Entrenar ahora', exact: true }).click();
  await page.getByRole('button', { name: 'Empezar Fuerza' }).click();
  await expect(page.getByRole('heading', { name: press, exact: true })).toBeVisible();
}

async function completeFirstRound(page: Page) {
  await page.getByRole('textbox', { name: 'Peso serie 1', exact: true }).fill('82.5');
  await page.getByRole('textbox', { name: 'Reps serie 1', exact: true }).fill('8');
  await page.getByRole('button', { name: 'Marcar serie 1 como completada', exact: true }).click();
  await expect(page.getByRole('heading', { name: row, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Marcar serie 1 como completada', exact: true }).click();
  await expect(page.getByText(/Descanso de ronda/)).toBeVisible();
  const rest = (await storedWorkout(page))?.rest;
  expect(rest).toMatchObject({ type: 'round', seconds: 90 });
  return rest;
}

async function cachedPaths(page: Page, prefix: string) {
  return page.evaluate(async (prefix) => {
    const names = (await caches.keys()).filter(name => name.startsWith(prefix));
    const entries = await Promise.all(names.map(async name => (await caches.open(name)).keys()));
    return entries.flat().map(request => new URL(request.url).pathname);
  }, prefix);
}

test('La PWA instala lo necesario para iniciar y reabrir una superserie sin red', async ({ page, context }) => {
  await loadWorkoutDashboard(page);
  const startup = await page.evaluate(() => Object.fromEntries(performance.getEntriesByType('mark').map(entry => [entry.name, entry.startTime])));
  expect(startup['evolution:startup:athlete-ready']).toBeGreaterThan(0);
  expect(startup['evolution:startup:pwa-registration']).toBeGreaterThanOrEqual(startup['evolution:startup:athlete-ready']);
  const precached = await cachedPaths(page, 'workbox-precache');
  expect(precached.some(path => /\/ActiveSession-.*\.js$/.test(path))).toBe(true);
  expect(precached.filter(path => /\/(?:OnboardingModal|AthletePeriodizationDialog|NutritionPlannerModal|foodCatalog|PlanPlanner|AdminDashboard|foodBarcodeCamera|foodLabelOcr|jspdf)[.-]/.test(path))).toEqual([]);

  await context.setOffline(true);
  await startWorkout(page);
  await page.getByRole('button', { name: 'Súper Serie Activa' }).click();
  await expect(page.getByRole('dialog', { name: 'Entrenar en Súper Serie' })).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar configuración de superseries' }).click();
  const rest = await completeFirstRound(page);

  // Simulate the auth session being unavailable on cold start, with the workout intact.
  await page.evaluate(() => localStorage.removeItem('pwa_user_profile'));
  await page.close();

  const reopened = await context.newPage();
  const navigation = await reopened.goto('/');
  expect(navigation?.fromServiceWorker()).toBe(true);
  expect(await reopened.evaluate(() => navigator.onLine)).toBe(false);
  const canReachNetwork = await reopened.evaluate(() => fetch('/api/e2e-offline-probe', { cache: 'no-store' }).then(() => true, () => false));
  expect(canReachNetwork).toBe(false);
  await reopened.getByRole('link', { name: 'Continuar entrenamiento', exact: true }).click();
  await expect(reopened.getByRole('heading', { name: press, exact: true })).toBeVisible();
  await expect(reopened.getByRole('list', { name: 'Orden de ejercicios del bloque' }).getByRole('listitem'))
    .toHaveText([new RegExp(press), new RegExp(row)]);
  await expect(reopened.getByRole('group', { name: 'Serie 2', exact: true })).toHaveAttribute('data-next-set', 'true');
  await expect(reopened.getByRole('textbox', { name: 'Peso serie 1', exact: true })).toHaveValue('82.5');
  await expect(reopened.getByRole('textbox', { name: 'Reps serie 1', exact: true })).toHaveValue('8');
  await expect(reopened.getByText(/Descanso de ronda/)).toBeVisible();
  expect((await storedWorkout(reopened))?.rest).toEqual(rest);
  await reopened.getByRole('button', { name: 'Marcar serie 2 como completada', exact: true }).click();
  await expect(reopened.getByRole('heading', { name: row, exact: true })).toBeVisible();
});

test('La PWA se actualiza al salir del entrenamiento y conserva el borrador para continuar sin red', async ({ page, context, request }) => {
  const deployment = (tab: Page) => tab.locator('meta[name="evolution-deployment"]');
  await loadWorkoutDashboard(page);
  await expect(deployment(page)).toHaveAttribute('content', 'e2e-release-one');
  await startWorkout(page);
  await context.setOffline(true);
  const rest = await completeFirstRound(page);

  try {
    await page.evaluate(() => navigator.serviceWorker.addEventListener('controllerchange', () => {
      sessionStorage.setItem('e2e:worker-updated', '1');
    }, { once: true }));
    expect((await request.post('/api/e2e-release')).status()).toBe(204);
    await context.setOffline(false);
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('e2e:worker-updated'))).toBe('1');
    await expect(deployment(page)).toHaveAttribute('content', 'e2e-release-one');
    await expect(page.getByText(/Descanso de ronda/)).toBeVisible();

    await page.getByRole('button', { name: 'Salir de la sesión' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Salir', exact: true }).click();
    await expect(deployment(page)).toHaveAttribute('content', 'e2e-release-two');
    await context.setOffline(true);
    await page.close();

    const reopened = await context.newPage();
    expect((await reopened.goto('/'))?.fromServiceWorker()).toBe(true);
    await expect(deployment(reopened)).toHaveAttribute('content', 'e2e-release-two');
    await reopened.getByRole('link', { name: 'Continuar entrenamiento', exact: true }).click();
    await expect(reopened.getByRole('heading', { name: press, exact: true })).toBeVisible();
    await expect(reopened.getByRole('group', { name: 'Serie 2', exact: true })).toHaveAttribute('data-next-set', 'true');
    await expect(reopened.getByRole('textbox', { name: 'Peso serie 1', exact: true })).toHaveValue('82.5');
    await expect(reopened.getByRole('textbox', { name: 'Reps serie 1', exact: true })).toHaveValue('8');
    await expect(reopened.getByText(/Descanso de ronda/)).toBeVisible();
    expect((await storedWorkout(reopened))?.rest).toEqual(rest);
  } finally {
    await request.delete('/api/e2e-release');
  }
});

test('La cantidad real y el consumo cero reabren sin red y se sincronizan sin editar la dieta', async ({ page, context }) => {
  let record: IntakeRecord | undefined;
  let planWrites = 0;
  const plan = {
    id: 'intake-plan', cliente_id: 'test-client-id', entrenador_id: 'test-trainer-id', activo: true,
    modo: 'diario_unico', nombre: 'Plan del atleta', target_calorias: 2000, target_proteina_g: 150,
    target_carbohidratos_g: 200, target_grasa_g: 60,
    datos_plan: { modo: 'diario_unico', days: {
      todos: { id: 'every-day', diaSemana: 'todos', nombre: 'Todos los días', meals: [
        { id: 'meal', nombre: 'Desayuno', orden: 1, foods: [{
          id: 'food', foodId: 'tostada', nombre: 'Tostadas integrales', grupo: 'Cereales y Tubérculos',
          cantidad: 4, cantidadBase: 4, unidad: 'u', calorias: 120, proteina: 4, carbohidratos: 22, grasa: 2,
        }] },
      ] },
    } },
  } satisfies NutritionPlan;

  await context.addInitScript(() => {
    localStorage.setItem('e2e:nutrition-offline', '1');
    localStorage.setItem('e2e:nutrition-plan-persistence', '1');
    localStorage.setItem('e2e:nutrition-intake', '1');
  });
  await context.route('**/rest/v1/planes_nutricionales*', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: [plan] });
    planWrites++;
    return route.fulfill({ status: 409, json: {} });
  });
  await context.route('**/rest/v1/registros_consumo_nutricional*', route => route.fulfill({ json: record ? [record] : [] }));
  await context.route('**/rest/v1/rpc/registrar_consumo_nutricional', route => {
    const args = route.request().postDataJSON();
    record = { cliente_id: args.p_cliente_id, fecha: args.p_fecha, clave: args.p_clave,
      datos: args.p_datos, modificado_at: args.p_modificado_at, operacion: args.p_operacion };
    return route.fulfill({ json: record });
  });

  const journal = (tab: Page) => tab.getByRole('region', { name: 'Consumo registrado', exact: true });
  const open = async (tab: Page) => {
    await tab.getByRole('button', { name: 'Ver nutrición', exact: true }).press('Enter');
    await expect(journal(tab)).toBeVisible();
  };
  await loadWorkoutDashboard(page);
  await open(page);
  await expect(page.getByRole('region', { name: 'Planeado' })).toContainText('120 kcal');
  await expect.poll(async () => (await cachedPaths(page, 'on-demand-chunks-cache'))
    .some(path => /\/AthleteNutritionCard-.*\.js$/.test(path))).toBe(true);

  await context.setOffline(true);
  await page.getByRole('button', { name: 'Registrar consumo de Tostadas integrales' }).click();
  const entry = page.getByRole('dialog', { name: 'Registrar consumo', exact: true });
  await expect(entry).toBeInViewport({ ratio: 1 });
  await entry.getByLabel('Cantidad consumida (u)').fill('2');
  await entry.getByRole('button', { name: 'Guardar consumo' }).click();
  await expect(journal(page)).toContainText('Desayuno · 2 u');
  await expect(journal(page)).toContainText('Pendiente de sincronizar');
  expect(record).toBeUndefined();
  await page.close();

  const reopened = await context.newPage();
  const response = await reopened.goto('/dashboard?preview=coached', { waitUntil: 'domcontentloaded' });
  expect(response?.fromServiceWorker()).toBe(true);
  expect(await reopened.evaluate(() => navigator.onLine)).toBe(false);
  await open(reopened);
  await expect(journal(reopened)).toContainText('60 kcal');
  await expect(journal(reopened)).toContainText('Pendiente de sincronizar');
  await context.setOffline(false);
  await expect(journal(reopened)).not.toContainText('Pendiente de sincronizar');
  expect(record).toMatchObject({ cliente_id: 'test-client-id', datos: {
    consumido: { cantidad: 2, unidad: 'u', calorias: 60 }, planeado: { cantidad: 4, calorias: 120 },
  } });

  await context.setOffline(true);
  await journal(reopened).getByRole('button', { name: 'Editar consumo de Tostadas integrales' }).click();
  const edit = reopened.getByRole('dialog', { name: 'Editar consumo', exact: true });
  await edit.getByLabel('Cantidad consumida (u)').fill('');
  const save = edit.getByRole('button', { name: 'Guardar consumo' });
  await expect(save).toBeDisabled();
  await edit.getByRole('button', { name: 'No consumí este alimento' }).click();
  await expect(edit.getByLabel('Cantidad consumida (u)')).toHaveValue('0');
  await save.click();
  await expect(journal(reopened)).toContainText('Consumo cero');
  await expect(journal(reopened)).toContainText('Pendiente de sincronizar');
  expect(record).toMatchObject({ datos: { consumido: { cantidad: 2 } } });
  await reopened.close();

  const again = await context.newPage();
  expect((await again.goto('/dashboard?preview=coached', { waitUntil: 'domcontentloaded' }))?.fromServiceWorker()).toBe(true);
  await open(again);
  await expect(journal(again)).toContainText('Consumo cero');
  await expect(journal(again)).not.toContainText('Sin consumo registrado');
  await context.setOffline(false);
  await expect(journal(again)).not.toContainText('Pendiente de sincronizar');
  await expect.poll(() => record?.datos?.consumido).toMatchObject({ cantidad: 0, calorias: 0, proteina: 0, carbohidratos: 0, grasa: 0 });
  expect(planWrites).toBe(0);
});

test('Una dieta pendiente reabre sin red y conserva los cambios de dos dispositivos', async ({ browser, context, page }) => {
  const origin = 'http://127.0.0.1:5186';
  const initial = {
    id: 'diet-1', cliente_id: 'athlete-valeria', entrenador_id: 'test-trainer-id', activo: true, modo: 'semanal',
    nombre: 'Dieta de prueba', target_calorias: 2000, target_proteina_g: 150, target_carbohidratos_g: 200, target_grasa_g: 60,
    updated_at: '2026-12-10T12:00:00.000Z',
    datos_plan: { modo: 'semanal', days: {
      lunes: { id: 'day-mon', diaSemana: 'lunes', nombre: 'Lunes', meals: [
        { id: 'meal-breakfast', nombre: 'Desayuno', horario: '08:00', orden: 1, foods: [] },
        { id: 'meal-lunch', nombre: 'Almuerzo', horario: '12:00', orden: 2, foods: [] },
      ] },
    } },
  } satisfies NutritionPlan;
  let remote: NutritionPlan = initial;
  let version = 0;
  const configure = async (device: typeof context) => {
    await device.addInitScript(() => {
      localStorage.setItem('e2e:nutrition-offline', '1');
      localStorage.setItem('e2e:nutrition-plan-persistence', '1');
    });
    await device.route('**/rest/v1/planes_nutricionales*', async route => {
      const request = route.request();
      if (request.method() === 'GET') return route.fulfill({ json: [remote] });
      expect(request.method()).toBe('PATCH');
      const expected = new URL(request.url()).searchParams.get('updated_at');
      if (expected !== 'eq.' + remote.updated_at) return route.fulfill({ json: [] });
      remote = { ...remote, ...request.postDataJSON(), updated_at: new Date(Date.UTC(2026, 11, 10, 12, 0, ++version)).toISOString() };
      return route.fulfill({ json: [remote] });
    });
  };
  const diet = (device: typeof page) => device.getByRole('dialog', { name: 'Plan nutricional de Valeria R.' });
  const meal = (device: typeof page, index: number) => diet(device).getByTitle('Haz clic para cambiar el nombre de la comida').nth(index);
  const save = (device: typeof page) => diet(device).getByRole('button', { name: /guardar plan$/i }).click();
  const open = async (device: typeof page) => {
    await device.goto(origin + '/trainer?preview=trainer');
    await expect.poll(() => device.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(origin + '/sw.js');
    const athlete = device.getByRole('article', { name: 'Atleta Valeria R.' });
    await athlete.getByText('Seguimiento y herramientas').click();
    await athlete.getByRole('button', { name: 'Nutrición', exact: true }).click();
    await expect(diet(device).getByText('Sincronizado con la nube', { exact: true })).toBeVisible();
  };

  await configure(context);
  const secondary = await browser.newContext();
  try {
    await configure(secondary);
    const other = await secondary.newPage();
    await open(page);
    await expect.poll(async () => (await cachedPaths(page, 'on-demand-chunks-cache'))
      .some(path => /\/NutritionPlannerModal-.*\.js$/.test(path))).toBe(true);
    await open(other);

    await context.setOffline(true);
    await meal(page, 0).fill('Desayuno del celular');
    await save(page);
    await expect(diet(page).getByText(/Guardado en este dispositivo · Pendiente/)).toBeVisible();
    await page.close();

    await meal(other, 1).fill('Almuerzo del computador');
    await save(other);
    await expect(diet(other).getByText('Sincronizado con la nube', { exact: true })).toBeVisible();
    expect(remote.datos_plan.days.lunes.meals.map(item => item.nombre)).toEqual(['Desayuno', 'Almuerzo del computador']);

    const reopened = await context.newPage();
    const response = await reopened.goto(origin + '/trainer?preview=trainer');
    expect(response?.fromServiceWorker()).toBe(true);
    expect(await reopened.evaluate(() => navigator.onLine)).toBe(false);
    await reopened.getByRole('button', { name: 'Abrir dieta de Valeria R.' }).click();
    await expect(diet(reopened).getByText(/Guardado en este dispositivo · Pendiente/)).toBeVisible();
    await expect(meal(reopened, 0)).toHaveValue('Desayuno del celular');
    const planner = diet(reopened);
    await planner.getByRole('button', { name: 'Herramientas' }).click();
    await planner.getByTitle('Guardar esta dieta completa como plantilla reusable').click();
    await expect(reopened.getByPlaceholder('Ej. Definición 2.000 kcal - 4 Comidas')).toBeVisible();
    await reopened.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await planner.getByRole('button', { name: /Vista Previa PDF|👁️ PDF/i }).click();
    await expect(planner.locator('#nutrition-pdf-preview')).toBeVisible();
    await planner.getByRole('button', { name: /Modo Editor|✏️ Editor/i }).click();
    await expect(meal(reopened, 0)).toHaveValue('Desayuno del celular');
    await context.setOffline(false);
    await expect(diet(reopened).getByText('Sincronizado con la nube', { exact: true })).toBeVisible();
    await expect(meal(reopened, 1)).toHaveValue('Almuerzo del computador');
    expect(remote.datos_plan.days.lunes.meals.map(item => item.nombre))
      .toEqual(['Desayuno del celular', 'Almuerzo del computador']);

    await open(other);
    await expect(meal(other, 0)).toHaveValue('Desayuno del celular');
    await context.setOffline(true);
    await meal(reopened, 0).fill('Desayuno local en conflicto');
    await save(reopened);
    await meal(other, 0).fill('Desayuno de la nube en conflicto');
    await save(other);
    await expect(diet(other).getByText('Sincronizado con la nube', { exact: true })).toBeVisible();
    await context.setOffline(false);
    const review = diet(reopened).getByRole('region', { name: 'Revisar cambios de la dieta' });
    await expect(review.getByText('Desayuno local en conflicto', { exact: true })).toBeVisible();
    await expect(review.getByText('Desayuno de la nube en conflicto', { exact: true })).toBeVisible();
    expect(remote.datos_plan.days.lunes.meals[0].nombre).toBe('Desayuno de la nube en conflicto');
    await review.getByRole('radio', { name: /En la nube/ }).check();
    await review.getByRole('button', { name: 'Confirmar y sincronizar' }).click();
    await expect(diet(reopened).getByText('Sincronizado con la nube', { exact: true })).toBeVisible();
    await expect(meal(reopened, 0)).toHaveValue('Desayuno de la nube en conflicto');
    await expect(meal(reopened, 1)).toHaveValue('Almuerzo del computador');
  } finally {
    await secondary.close();
  }
});
