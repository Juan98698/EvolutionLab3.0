import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

it('aísla el consumo por atleta y fecha y conserva el resultado frente a reintentos', async () => {
  const db = new PGlite();
  const athlete = '11111111-1111-1111-1111-111111111111';
  const coach = '22222222-2222-2222-2222-222222222222';
  const otherCoach = '33333333-3333-3333-3333-333333333333';
  const portion = { nombre: 'Pan integral', cantidad: 2, unidad: 'Tajada', calorias: 120, proteina: 5, carbohidratos: 22, grasa: 2 };
  const snapshot = { comida: 'Desayuno', planeado: portion, referencia: portion,
    consumido: { ...portion, cantidad: 1, calorias: 60, proteina: 2.5, carbohidratos: 11, grasa: 1 } };
  const query = 'SELECT cliente_id, fecha::text, datos FROM public.registros_consumo_nutricional ORDER BY fecha';
  const save = "SELECT public.registrar_consumo_nutricional($1,$2,$3,$4,$5,$6)->'datos' AS datos";
  const payload = (date = '2025-12-08', data: typeof snapshot | null = snapshot, changedAt = '2025-12-08T03:00:00Z') =>
    [athlete, date, 'slot', data, changedAt, 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'];
  const first = payload();

  function asUser(id: string, statement: string, args: unknown[] = []) {
    return db.transaction(async transaction => {
      await transaction.exec('SET LOCAL ROLE authenticated');
      await transaction.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [id]);
      return transaction.query(statement, args);
    });
  }

  try {
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role BYPASSRLS;
      CREATE TABLE public.profiles(id uuid PRIMARY KEY, rol text NOT NULL, entrenador_id uuid);
      INSERT INTO public.profiles VALUES ('${athlete}', 'cliente', '${coach}'), ('${coach}', 'entrenador', null),
        ('${otherCoach}', 'entrenador', null);
      GRANT SELECT ON public.profiles TO authenticated;
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;
      $$;
      CREATE FUNCTION public.es_entrenador(id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
        SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = $1 AND p.rol = 'entrenador');
      $$;
    `);
    await db.exec(readFileSync('supabase/migrations/20261213180000_nutrition_intake_log.sql', 'utf8'));
    await db.exec(readFileSync('supabase/migrations/20261214120000_allow_explicit_zero_nutrition_intake.sql', 'utf8'));

    await expect(asUser(coach, save, first)).rejects.toMatchObject({ code: '42501' });
    await expect(asUser(athlete, save, payload(undefined, { ...snapshot, consumido: { ...portion, grasa: -2 } }))).rejects.toMatchObject({ code: '22023' });
    await asUser(athlete, save, first);
    await asUser(athlete, save, first);
    await asUser(athlete, save, payload('2025-12-15', snapshot, '2025-12-15T03:00:00Z'));
    expect((await asUser(athlete, query)).rows).toHaveLength(2);
    expect((await asUser(coach, query)).rows[0]).toMatchObject({ fecha: '2025-12-08', datos: snapshot });
    expect((await asUser(otherCoach, query)).rows).toEqual([]);

    const zero = { ...snapshot, consumido: { ...portion, cantidad: 0, calorias: 0, proteina: 0, carbohidratos: 0, grasa: 0 } };
    await expect(asUser(athlete, save, payload(undefined, { ...zero, referencia: zero.consumido })))
      .rejects.toMatchObject({ code: '22023' });
    await expect(asUser(athlete, save, payload(undefined, { ...zero, consumido: { ...zero.consumido, calorias: 1 } })))
      .rejects.toMatchObject({ code: '22023' });
    await asUser(athlete, save, payload(undefined, zero, '2025-12-08T03:10:00Z'));
    expect((await asUser(coach, query)).rows[0]).toMatchObject({ fecha: '2025-12-08', datos: zero });
    expect((await asUser(otherCoach, query)).rows).toEqual([]);

    const removal = payload(undefined, null, '2025-12-08T03:20:00Z');
    await asUser(athlete, save, removal);
    const lateRetry = await asUser(athlete, save, first);
    expect(lateRetry.rows).toEqual([{ datos: null }]);
    expect((await asUser(coach, query)).rows).toMatchObject([{ fecha: '2025-12-15', datos: snapshot }]);
    await db.query('UPDATE public.profiles SET entrenador_id = $1 WHERE id = $2', [otherCoach, athlete]);
    expect((await asUser(coach, query)).rows).toEqual([]);
    expect((await asUser(otherCoach, query)).rows).toHaveLength(1);
  } finally {
    await db.close();
  }
}, 15_000);
