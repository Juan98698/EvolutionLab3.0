import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { expect, it } from 'vitest';

const entrypoint = resolve('supabase/bootstrap/legacy-core.sql');

it('reconstruye el esquema histórico desde una base de pruebas vacía', async () => {
  const db = new PGlite();

  try {
    // Contratos mínimos de los servicios gestionados que usa el SQL histórico.
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth;
      CREATE SCHEMA storage;

      CREATE TABLE auth.users (
        id uuid PRIMARY KEY,
        email text NOT NULL,
        raw_user_meta_data jsonb NOT NULL DEFAULT '{}'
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
      .filter(line => line.length > 0 && !line.startsWith('--'));

    expect(includes.length).toBeGreaterThan(0);
    for (const line of includes) {
      const include = /^\\ir (\.\.\/\.\.\/supabase_[a-z0-9_]+\.sql)$/.exec(line);
      if (!include) throw new Error(`Directiva SQL inesperada en el arranque histórico: ${line}`);

      try {
        const sql = readFileSync(resolve(dirname(entrypoint), include[1]), 'utf8');
        await db.exec(sql);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`No se pudo aplicar ${include[1]}: ${message}`);
      }
    }

    const { rows: tables } = await db.query<{ relname: string; relrowsecurity: boolean }>(`
      SELECT c.relname::text AS relname, c.relrowsecurity
      FROM pg_class AS c
      JOIN pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
      ORDER BY c.relname
    `);
    expect(tables).toEqual([
      'data_integrity_alerts',
      'dias_plan',
      'ejercicios_globales',
      'ejercicios_plan',
      'gamificacion',
      'planes',
      'profiles',
      'push_subscriptions',
      'sesiones_ejercicios',
      'sesiones_historial',
      'suscripciones',
      'sync_health_reports',
      'valoraciones_antropometricas',
    ].map(relname => ({ relname, relrowsecurity: true })));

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
  } finally {
    await db.close();
  }
}, 30_000);
