import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

it('guarda reportes de entrenadores y reserva su lectura y revisión a los administradores', async () => {
  const db = new PGlite();
  const coach = '11111111-1111-1111-1111-111111111111';
  const anotherCoach = '22222222-2222-2222-2222-222222222222';
  const athlete = '33333333-3333-3333-3333-333333333333';
  const admin = '44444444-4444-4444-4444-444444444444';
  const insert = `INSERT INTO public.reportes_alimentos (alimento_id,tipo,detalle,ficha)
    VALUES ('evo_food_1143',$1,$2,$3)`;
  const select = 'SELECT id,tipo,detalle,ficha,revisado FROM public.reportes_alimentos ORDER BY tipo';
  const snapshot = JSON.stringify({ nombre: 'Salsa de tomate frito Receta', unidad: 'gr', cantidadBase: 100, caloriasBase: 0 });
  const details = ['macros', 'Falta la tabla nutricional.', snapshot];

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
      CREATE TABLE public.profiles(id uuid PRIMARY KEY, rol text NOT NULL);
      INSERT INTO public.profiles VALUES ('${coach}', 'entrenador'), ('${anotherCoach}', 'entrenador'),
        ('${athlete}', 'cliente'), ('${admin}', 'admin');
      CREATE SCHEMA auth;
      GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;
      $$;
      CREATE FUNCTION public.es_admin(id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
        SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = $1 AND p.rol = 'admin');
      $$;
      CREATE FUNCTION public.es_entrenador_o_admin(id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
        SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = $1 AND p.rol IN ('admin','entrenador'));
      $$;
    `);
    await db.exec(readFileSync('supabase/migrations/20261210180000_food_catalog_reports.sql', 'utf8'));

    await expect(asUser(athlete, insert, details)).rejects.toMatchObject({ code: '42501' });
    await expect(asUser(coach, insert, ['otro', '', snapshot])).rejects.toMatchObject({ code: '23514' });
    await expect(asUser(coach, insert, ['macros', '', '{}'])).rejects.toMatchObject({ code: '23514' });
    await asUser(coach, insert, details);
    await expect(asUser(coach, insert, details)).rejects.toMatchObject({ code: '23505' });
    await asUser(coach, insert, ['unidad', '', snapshot]);
    await asUser(anotherCoach, insert, details);

    for (const user of [coach, anotherCoach, athlete]) {
      expect((await asUser(user, select)).rows).toHaveLength(0);
      expect((await asUser(user, 'UPDATE public.reportes_alimentos SET revisado = true RETURNING id')).rows).toHaveLength(0);
    }
    await expect(asUser(coach, 'INSERT INTO public.reportes_alimentos (autor_id) VALUES ($1)', [admin])).rejects.toMatchObject({ code: '42501' });
    expect((await asUser(admin, select)).rows).toHaveLength(3);
    const update = "UPDATE public.reportes_alimentos SET revisado = true WHERE tipo = 'macros' RETURNING revisado";
    expect((await asUser(admin, update)).rows).toEqual([{ revisado: true }, { revisado: true }]);
    await asUser(coach, insert, details);
    await expect(asUser(admin, "UPDATE public.reportes_alimentos SET detalle='editado'")).rejects.toMatchObject({ code: '42501' });

    await db.exec(readFileSync('supabase/migrations/20261201090000_shared_food_labels.sql', 'utf8'));
    await db.exec(readFileSync('supabase/migrations/20261211120000_food_catalog_corrections.sql', 'utf8'));
    const save = 'SELECT public.guardar_correccion_alimento($1, $2, $3)';
    const current = 'SELECT clave, unidad, cantidad_porcion, calorias, version FROM public.correcciones_alimentos ORDER BY clave';
    const values = { grupo: 'Bebidas y Varios', unidad: 'gr', cantidad_base: 100, cantidad_porcion: 30,
      unidades_porcion: null, cucharas_porcion: null, calorias: 84, proteina: 1.5, carbohidratos: 11, grasa: 3.8 };
    const pending = (await asUser(admin, 'SELECT id FROM public.reportes_alimentos WHERE NOT revisado AND tipo = $1', ['macros'])).rows[0] as { id: string };
    const secondReport = (await asUser(admin, 'SELECT id FROM public.reportes_alimentos WHERE tipo = $1', ['unidad'])).rows[0] as { id: string };

    await expect(asUser(coach, save, [pending.id, 0, values])).rejects.toMatchObject({ code: '42501' });
    await expect(asUser(admin, save, [pending.id, 0, { ...values, grasa: -1 }])).rejects.toMatchObject({ code: '23514' });
    expect((await asUser(admin, 'SELECT revisado FROM public.reportes_alimentos WHERE id = $1', [pending.id])).rows)
      .toEqual([{ revisado: false }]);
    await asUser(admin, save, [pending.id, 0, values]);
    expect((await asUser(admin, 'SELECT revisado FROM public.reportes_alimentos WHERE id = $1', [pending.id])).rows)
      .toEqual([{ revisado: true }]);
    expect((await asUser(anotherCoach, current)).rows).toEqual([
      { clave: 'evo_food_1143', unidad: 'gr', cantidad_porcion: '30.000', calorias: '84.000', version: 1 },
    ]);
    expect((await asUser(athlete, current)).rows).toEqual([]);
    await expect(asUser(admin, save, [secondReport.id, 0, values])).rejects.toMatchObject({ code: '40001' });
    expect((await asUser(admin, 'SELECT revisado FROM public.reportes_alimentos WHERE id = $1', [secondReport.id])).rows)
      .toEqual([{ revisado: false }]);
    await asUser(admin, save, [secondReport.id, 1, { ...values, unidad: 'ml', cantidad_porcion: 25, calorias: 80 }]);
    expect((await asUser(coach, current)).rows).toEqual([
      { clave: 'evo_food_1143', unidad: 'ml', cantidad_porcion: '25.000', calorias: '80.000', version: 2 },
    ]);

    await asUser(coach, "INSERT INTO public.reportes_alimentos(alimento_id,tipo,ficha) VALUES ('off_7702354960315','porcion',$1)", [snapshot]);
    const barcodeReport = (await asUser(admin, "SELECT id FROM public.reportes_alimentos WHERE alimento_id = 'off_7702354960315'")).rows[0] as { id: string };
    await asUser(admin, save, [barcodeReport.id, 0, { ...values, unidad: 'ml', cantidad_porcion: 240 }]);
    expect((await asUser(anotherCoach, current)).rows).toContainEqual(
      { clave: '07702354960315', unidad: 'ml', cantidad_porcion: '240.000', calorias: '84.000', version: 1 },
    );
    await expect(asUser(coach, 'UPDATE public.correcciones_alimentos SET calorias = 0')).rejects.toMatchObject({ code: '42501' });
  } finally {
    await db.close();
  }
}, 30_000);
