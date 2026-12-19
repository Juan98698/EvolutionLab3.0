import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { expect, it } from 'vitest';

const entrypoint = resolve('supabase/bootstrap/rebuild.sql');

it('reconstruye el esquema de aplicación y ejecuta todos los SQL de migración', async () => {
  const db = new PGlite();

  try {
    // Contratos mínimos de los servicios gestionados que usa el SQL histórico.
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth;
      CREATE SCHEMA storage;
      GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;

      CREATE TABLE auth.users (
        id uuid PRIMARY KEY,
        email text NOT NULL,
        raw_user_meta_data jsonb NOT NULL DEFAULT '{}',
        raw_app_meta_data jsonb NOT NULL DEFAULT '{}'
      );
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('request.jwt.claim.role', true), '')
      $$;

      CREATE TABLE storage.objects (bucket_id text, name text);
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      CREATE FUNCTION storage.foldername(path text) RETURNS text[]
      LANGUAGE sql IMMUTABLE AS $$
        SELECT parts[1:cardinality(parts) - 1]
        FROM (SELECT string_to_array(path, '/') AS parts) AS segments
      $$;
    `);

    const includes = readFileSync(entrypoint, 'utf8')
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => line.length > 0 && !line.startsWith('--'))
      .map(line => {
        const include = /^\\ir ([\w./-]+\.sql)$/.exec(line);
        if (!include) throw new Error(`Directiva SQL inesperada en el arranque: ${line}`);
        return include[1];
      });

    const datedMigrations = readdirSync('supabase/migrations')
      .filter(name => name.endsWith('.sql'))
      .sort();
    expect(datedMigrations.length).toBeGreaterThan(0);
    expect(includes.filter(path => path.startsWith('../migrations/')).map(path => basename(path)))
      .toEqual(datedMigrations);

    for (const path of includes) {
      try {
        const sql = readFileSync(resolve(dirname(entrypoint), path), 'utf8');
        await db.exec(sql);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`No se pudo aplicar ${path}: ${message}`);
      }
    }

    const { rows: tables } = await db.query<{ relname: string; relrowsecurity: boolean }>(`
      SELECT c.relname::text AS relname, c.relrowsecurity
      FROM pg_class AS c
      JOIN pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
      ORDER BY c.relname
    `);
    expect(tables).toEqual(expect.arrayContaining([
      'alimentos_compartidos',
      'alimentos_personalizados',
      'coach_invitations',
      'correcciones_alimentos',
      'data_integrity_alerts',
      'dias_plan',
      'ejercicios_alias',
      'ejercicios_globales',
      'ejercicios_plan',
      'gamificacion',
      'payment_ledger',
      'planes',
      'planes_nutricionales',
      'plantillas_entrenador',
      'plantillas_nutricionales',
      'profiles',
      'push_subscriptions',
      'recetas_nutricionales',
      'registros_consumo_nutricional',
      'reportes_alimentos',
      'sesiones_ejercicios',
      'sesiones_historial',
      'suscripciones',
      'sync_health_reports',
      'valoraciones_antropometricas',
    ].map(relname => ({ relname, relrowsecurity: true }))));
    expect(tables.filter(table => !table.relrowsecurity)).toEqual([]);

    const userId = '00000000-0000-4000-8000-000000000001';
    await db.query(
      'INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3::jsonb)',
      [userId, 'atleta@example.test', JSON.stringify({ nombre: 'Atleta de prueba' })],
    );
    const { rows: profiles } = await db.query(
      'SELECT nombre, rol, modalidad FROM public.profiles WHERE id = $1',
      [userId],
    );
    expect(profiles).toEqual([{ nombre: 'Atleta de prueba', rol: 'cliente', modalidad: 'remoto' }]);


    const adminId = '00000000-0000-4000-8000-000000000010';
    const createdAdminId = '00000000-0000-4000-8000-000000000011';
    const coachId = '00000000-0000-4000-8000-000000000012';
    const athleteId = '00000000-0000-4000-8000-000000000013';
    const secondAthleteId = '00000000-0000-4000-8000-000000000014';
    await db.query('INSERT INTO auth.users (id, email) VALUES ($1, $2)', [adminId, 'admin-inicial@example.test']);
    await db.query("UPDATE public.profiles SET rol = 'admin' WHERE id = $1", [adminId]);

    // Auth inserts the user first and then stores admin app metadata before commit.
    const staffCreate = (id: string, actorId: string, actorRole: string, metadata: Record<string, unknown>) =>
      db.transaction(async tx => {
        await tx.query(
          'INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3::jsonb)',
          [id, `${metadata.rol}-${id.slice(-2)}@example.test`, JSON.stringify({ staff_profile: { modalidad: 'remoto', ...metadata } })],
        );
        await tx.query(
          'UPDATE auth.users SET raw_app_meta_data = $2::jsonb WHERE id = $1',
          [id, JSON.stringify({ staff_provisioning: { actor_id: actorId, actor_role: actorRole } })],
        );
      });

    const { rows: privileges } = await db.query(`
      SELECT
        has_function_privilege('authenticated', 'public.check_staff_user_creation(uuid,text,uuid,text)', 'EXECUTE') AS authenticated,
        has_function_privilege('anon', 'public.check_staff_user_creation(uuid,text,uuid,text)', 'EXECUTE') AS anon,
        has_function_privilege('service_role', 'public.check_staff_user_creation(uuid,text,uuid,text)', 'EXECUTE') AS service
    `);
    expect(privileges).toEqual([{ authenticated: false, anon: false, service: true }]);

    await staffCreate(createdAdminId, adminId, 'admin', { nombre: 'Admin nuevo', rol: 'admin', vigencia_dias: 120 });
    await staffCreate(coachId, adminId, 'admin', {
      nombre: 'Entrenador nuevo', rol: 'entrenador', vigencia_dias: 90,
      marca: { nombre_display: 'Entrenador nuevo', whatsapp: '+573001234567' },
    });
    const athleteMetadata = {
      nombre: 'Atleta presencial', rol: 'cliente', objetivo: 'Fuerza',
      vigencia_dias: 30, modalidad: 'presencial', sexo: 'femenino',
    };
    await staffCreate(athleteId, coachId, 'entrenador', athleteMetadata);

    const { rows: provisioned } = await db.query(`
      SELECT nombre, rol, vigencia_dias, entrenador_id, modalidad, sexo, marca, objetivo, onboarding_completado
      FROM public.profiles WHERE id IN ($1, $2, $3) ORDER BY id
    `, [createdAdminId, coachId, athleteId]);
    expect(provisioned).toMatchObject([
      { nombre: 'Admin nuevo', rol: 'admin', vigencia_dias: 120, onboarding_completado: true },
      { rol: 'entrenador', vigencia_dias: 90, marca: { nombre_display: 'Entrenador nuevo', whatsapp: '+573001234567' } },
      { rol: 'cliente', entrenador_id: coachId, modalidad: 'presencial', sexo: 'femenino', objetivo: 'Fuerza' },
    ]);

    await expect(staffCreate(secondAthleteId, coachId, 'entrenador', athleteMetadata)).rejects.toThrow(/límite de atletas/);
    expect((await db.query('SELECT id FROM auth.users WHERE id = $1', [secondAthleteId])).rows).toEqual([]);


    await staffCreate(secondAthleteId, coachId, 'entrenador', { ...athleteMetadata, modalidad: 'remoto' });
    await db.query('UPDATE public.profiles SET modalidad = NULL WHERE id = $1', [secondAthleteId]);
    const { rows: capacity } = await db.query(`
      SELECT public.check_staff_user_creation($1, 'entrenador', $1, 'remoto') AS status
    `, [coachId]);
    expect(capacity).toEqual([{ status: 'trainer_unavailable' }]);


    const { rows: quotaPrivileges } = await db.query(`
      SELECT
        has_function_privilege('service_role', 'public.reserve_food_label_request(uuid,text,integer,integer)', 'EXECUTE') AS server,
        has_function_privilege('anon', 'public.reserve_food_label_request(uuid,text,integer,integer)', 'EXECUTE') AS anon,
        has_function_privilege('authenticated', 'public.reserve_food_label_request(uuid,text,integer,integer)', 'EXECUTE') AS authenticated
    `);
    expect(quotaPrivileges).toEqual([{ server: true, anon: false, authenticated: false }]);

    const reserve = async (accountId: string, model: string, budget: number, accountLimit = 30) => {
      const { rows } = await db.query<{ status: string }>(
        'SELECT public.reserve_food_label_request($1, $2, $3, $4) AS status',
        [accountId, model, budget, accountLimit],
      );
      return rows[0].status;
    };
    await db.exec('SET ROLE service_role');
    expect(await reserve(userId, 'flash', 2, 1)).toBe('allowed');
    expect(await reserve(userId, 'flash', 2, 1)).toBe('account_limit');
    expect(await reserve(coachId, 'flash', 2)).toBe('allowed');
    expect(await reserve(athleteId, 'flash', 2)).toBe('model_limit');
    expect(await reserve(athleteId, 'flash', 60, 1)).toBe('allowed');

    expect(await reserve(userId, 'hydrogen', 0)).toBe('model_limit');
    expect(await reserve(coachId, 'hydrogen', 1)).toBe('allowed');
    expect(await reserve(userId, 'hydrogen', 1)).toBe('model_limit');

    for (let index = 0; index < 10; index += 1) {
      expect(await reserve(adminId, 'flash', 60)).toBe('allowed');
    }
    expect(await reserve(adminId, 'flash', 60)).toBe('account_limit');
    await db.exec('RESET ROLE');
    await db.query(`
      UPDATE food_label_internal.account_quota
      SET quota_day = quota_day - 1, recent_requests = ARRAY[now() - interval '2 minutes']
      WHERE account_id = $1
    `, [adminId]);
    expect(await reserve(adminId, 'flash', 60, 1)).toBe('allowed');

    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [userId]);
    await db.exec('SET ROLE authenticated');
    await db.query(
      'SELECT public.record_training_session($1, $2, $3::jsonb)',
      [userId, 'rebuild-session', JSON.stringify({
        fecha: '2026-12-18',
        ejercicios: [{
          nombre_ejercicio: 'Sentadilla',
          series_reps: [8],
          descanso: 60,
          feedback_estimulo: 'good',
          feedback_recuperacion: 'recovered',
        }],
      })],
    );
    const { rows: exercises } = await db.query(
      'SELECT feedback_estimulo, feedback_recuperacion FROM public.sesiones_ejercicios',
    );
    expect(exercises).toEqual([{ feedback_estimulo: 'good', feedback_recuperacion: 'recovered' }]);

    const porcion = {
      nombre: 'Arroz', unidad: 'g', cantidad: 100, calorias: 130, proteina: 2.5,
      carbohidratos: 28, grasa: 0.3,
    };
    const datos = {
      comida: 'almuerzo',
      planeado: porcion,
      referencia: porcion,
      consumido: { ...porcion, cantidad: 0, calorias: 0, proteina: 0, carbohidratos: 0, grasa: 0 },
    };
    await db.query(
      'SELECT public.registrar_consumo_nutricional($1, current_date, $2, $3::jsonb, now(), $4)',
      [userId, 'rebuild-arroz', JSON.stringify(datos), '00000000-0000-4000-8000-000000000002'],
    );
    const { rows: intake } = await db.query(
      "SELECT (datos->'consumido'->>'cantidad')::integer AS cantidad FROM public.registros_consumo_nutricional",
    );
    expect(intake).toEqual([{ cantidad: 0 }]);
  } finally {
    await db.close();
  }
}, 30_000);
