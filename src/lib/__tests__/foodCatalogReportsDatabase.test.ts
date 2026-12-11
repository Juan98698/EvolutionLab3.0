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

    await db.exec(`
      ALTER TABLE public.profiles ADD COLUMN nombre text;
      UPDATE public.profiles SET nombre = 'Ana' WHERE id = '${coach}';
      CREATE TABLE public.alimentos_personalizados (
        id uuid PRIMARY KEY, creador_id uuid REFERENCES public.profiles, nombre text, marca text, grupo text,
        unidad text, codigo_barras text, cantidad_base numeric, cantidad_porcion numeric, porcion_cucharas numeric,
        calorias numeric, proteina numeric, carbohidratos numeric, grasa numeric
      );
      INSERT INTO public.alimentos_personalizados VALUES
        ('55555555-5555-4555-8555-555555555555','${coach}','Whey Protien',null,'Mis Alimentos','gr',null,100,33,1,370,78.8,5.5,3.6);
    `);
    await db.exec(readFileSync('supabase/migrations/20261212120000_edit_food_catalog_entries.sql', 'utf8'));
    const personalId = 'personal_55555555-5555-4555-8555-555555555555';
    const privateReport = 'INSERT INTO public.reportes_alimentos(alimento_id,tipo,ficha) VALUES ($1,\'nombre\',$2)';
    await asUser(coach, privateReport, [personalId, JSON.stringify({ nombre: 'Whey Protien' })]);
    await asUser(anotherCoach, privateReport, [personalId, JSON.stringify({ nombre: 'Otro' })]);
    const reports = (await asUser(admin, 'SELECT id, autor_id FROM public.reportes_alimentos WHERE alimento_id = $1', [personalId])).rows as {id: string; autor_id: string}[];
    const privateValues = { ...values, nombre: 'Whey Protein', marca: 'Prescience', grupo: 'Suplementación' };
    await expect(asUser(admin, save, [reports.find(row => row.autor_id === anotherCoach)!.id, 0, privateValues]))
      .rejects.toMatchObject({ code: '22023' });
    await asUser(admin, save, [reports.find(row => row.autor_id === coach)!.id, 0, privateValues]);

    const personalRows = 'SELECT nombre, propietario_id, version FROM public.correcciones_alimentos WHERE propietario_id IS NOT NULL';
    expect((await asUser(coach, personalRows)).rows).toEqual([{ nombre: 'Whey Protein', propietario_id: coach, version: 1 }]);
    expect((await asUser(anotherCoach, personalRows)).rows).toEqual([]);
    const search = 'SELECT * FROM public.buscar_alimentos_personales_admin($1, 0)';
    await expect(asUser(coach, search, ['Whey'])).rejects.toMatchObject({ code: '42501' });
    expect((await asUser(admin, search, ['Whey Protein'])).rows).toEqual([expect.objectContaining({
      alimento: expect.objectContaining({ nombre: 'Whey Protein', esPersonalizado: true }), propietario_id: coach, propietario_nombre: 'Ana',
    })]);

    const edit = 'SELECT public.editar_ficha_alimento($1, $2, $3, $4)';
    await expect(asUser(coach, edit, [personalId, coach, 1, privateValues])).rejects.toMatchObject({ code: '42501' });
    await expect(asUser(admin, edit, [personalId, anotherCoach, 1, privateValues])).rejects.toMatchObject({ code: '22023' });
    await expect(asUser(admin, edit, [personalId, coach, 0, privateValues])).rejects.toMatchObject({ code: '40001' });
    await asUser(admin, edit, [personalId, coach, 1, { ...privateValues, nombre: 'Proteína de suero' }]);
    expect((await asUser(coach, personalRows)).rows).toEqual([{ nombre: 'Proteína de suero', propietario_id: coach, version: 2 }]);
    await asUser(admin, edit, ['evo_food_1189', null, 0, { ...values, nombre: 'Sal de mesa', marca: null }]);
    expect((await asUser(anotherCoach, 'SELECT nombre FROM public.correcciones_alimentos WHERE clave = $1', ['evo_food_1189'])).rows)
      .toEqual([{ nombre: 'Sal de mesa' }]);
  } finally {
    await db.close();
  }
}, 30_000);
