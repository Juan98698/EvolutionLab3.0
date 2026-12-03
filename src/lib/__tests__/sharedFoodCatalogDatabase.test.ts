import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

describe('Catálogo compartido de nutrición', () => {
  it('permite compartir entre entrenadores y aplica permisos y controles del lado de la base', async () => {
    const db = new PGlite();
    const firstCoach = '11111111-1111-1111-1111-111111111111';
    const secondCoach = '22222222-2222-2222-2222-222222222222';
    const athlete = '33333333-3333-3333-3333-333333333333';
    const insert = `INSERT INTO public.alimentos_compartidos
      (codigo_barras,nombre,marca,grupo,unidad,cantidad_base,calorias,proteina,carbohidratos,grasa)
      VALUES ($1, 'Butifarra','Zenú','Carnes y Aves','gr',50,80,3.5,0,$2) RETURNING codigo_barras`;
    async function asRole(role: 'authenticated' | 'anon', id: string, sql: string, args: unknown[] = []) {
      await db.exec(`BEGIN; SET LOCAL ROLE ${role};`);
      try {
        await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [id]);
        const result = await db.query(sql, args);
        await db.exec('COMMIT');
        return result;
      } catch (error) {
        await db.exec('ROLLBACK');
        throw error;
      }
    }
    try {
      await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
        CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO anon, authenticated;
        CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
        CREATE TABLE public.profiles(id uuid PRIMARY KEY, rol text);
        INSERT INTO public.profiles VALUES ('${firstCoach}','entrenador'), ('${secondCoach}','entrenador'), ('${athlete}','cliente');
        CREATE FUNCTION public.es_entrenador_o_admin(user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
          AS $$ SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = user_id AND rol IN ('entrenador','admin')) $$;`);
      await db.exec(readFileSync('supabase/migrations/20261201090000_shared_food_labels.sql', 'utf8'));
      const code = '07701101361344';
      expect((await asRole('authenticated', firstCoach, insert, [code, 5])).rows).toHaveLength(1);
      const rows = await asRole('authenticated', secondCoach, "SELECT nombre, cantidad_base, proteina, carbohidratos FROM public.alimentos_compartidos WHERE busqueda ILIKE '%zenu%'");
      expect(rows.rows).toEqual([{ nombre: 'Butifarra', cantidad_base: '50.000', proteina: '3.500', carbohidratos: '0.000' }]);
      await expect(asRole('authenticated', secondCoach, insert, [code, 5])).rejects.toMatchObject({ code: '23505' });
      await expect(asRole('authenticated', secondCoach, insert, ['07701101361345', 5])).rejects.toMatchObject({ code: '23514' });
      await expect(asRole('authenticated', secondCoach, insert, ['07701101270158', 72])).rejects.toMatchObject({ code: '23514' });
      await expect(asRole('authenticated', secondCoach, insert, ['07701101270158', null])).rejects.toMatchObject({ code: '23502' });
      await expect(asRole('authenticated', secondCoach, 'SELECT revisado_por FROM public.alimentos_compartidos')).rejects.toThrow(/permission denied/);
      await expect(asRole('authenticated', secondCoach, 'UPDATE public.alimentos_compartidos SET calorias=500')).rejects.toThrow(/permission denied/);
      expect((await asRole('authenticated', athlete, 'SELECT nombre FROM public.alimentos_compartidos')).rows).toHaveLength(0);
      await expect(asRole('authenticated', athlete, insert, ['07701101270158', 5])).rejects.toThrow(/row-level security/);
      await expect(asRole('anon', '', 'SELECT nombre FROM public.alimentos_compartidos')).rejects.toThrow(/permission denied/);

      await db.exec(`CREATE TABLE public.alimentos_personalizados (creador_id uuid, nombre text, unidad text);
        ALTER TABLE public.alimentos_personalizados ENABLE ROW LEVEL SECURITY;
        GRANT SELECT, INSERT ON public.alimentos_personalizados TO authenticated;
        CREATE POLICY own_foods ON public.alimentos_personalizados USING (creador_id = auth.uid());
        INSERT INTO public.alimentos_personalizados VALUES ('${firstCoach}', 'Alimento existente', 'u');`);
      await db.exec(readFileSync('supabase/migrations/20261201091000_personal_food_label_metadata.sql', 'utf8'));
      await db.exec(readFileSync('supabase/migrations/20261202180000_persist_prepared_food_portions.sql', 'utf8'));
      await db.exec(readFileSync('supabase/migrations/20261203120000_shared_food_serving_quantity.sql', 'utf8'));
      const beverage = `INSERT INTO public.alimentos_compartidos
        (codigo_barras,nombre,grupo,unidad,cantidad_base,cantidad_porcion,calorias,proteina,carbohidratos,grasa)
        VALUES ('07702354960315','Bebida de prueba','Bebidas y Varios','ml',100,$1,20,0,5,0)`;
      await expect(asRole('authenticated', firstCoach, beverage, [0])).rejects.toMatchObject({ code: '23514' });
      await asRole('authenticated', firstCoach, beverage, [240]);
      const serving = await asRole('authenticated', secondCoach,
        'SELECT unidad, cantidad_base, cantidad_porcion, carbohidratos FROM public.alimentos_compartidos WHERE codigo_barras = $1', ['07702354960315']);
      expect(serving.rows).toEqual([{ unidad: 'ml', cantidad_base: '100.000', cantidad_porcion: '240.000', carbohidratos: '5.000' }]);
      const prepared = `INSERT INTO public.alimentos_compartidos
        (codigo_barras,nombre,grupo,unidad,cantidad_base,calorias,proteina,carbohidratos,grasa,porcion_cucharas)
        VALUES ('00070847038764','Suplemento','Suplementación',$1,33,122,26,1.8,1.2,$2)`;
      await expect(asRole('authenticated', firstCoach, prepared, ['ml', 1])).rejects.toMatchObject({ code: '23514' });
      await expect(asRole('authenticated', firstCoach, prepared, ['gr', 0])).rejects.toMatchObject({ code: '23514' });
      await asRole('authenticated', firstCoach, prepared, ['gr', 1]);
      const preparedRead = 'SELECT unidad,cantidad_base,calorias,proteina,carbohidratos,grasa,porcion_cucharas FROM public.alimentos_compartidos WHERE nombre = $1';
      expect((await asRole('authenticated', secondCoach, preparedRead, ['Suplemento'])).rows).toEqual([{
        unidad: 'gr', cantidad_base: '33.000', calorias: '122.000', proteina: '26.000', carbohidratos: '1.800', grasa: '1.200',
        porcion_cucharas: '1.000',
      }]);
      const complete = `UPDATE public.alimentos_compartidos SET porcion_cucharas = 1
        WHERE codigo_barras = $1 RETURNING porcion_cucharas`;
      expect((await asRole('authenticated', secondCoach, complete, [code])).rows).toHaveLength(0);
      expect((await asRole('authenticated', firstCoach, complete, [code])).rows).toEqual([{ porcion_cucharas: '1.000' }]);
      expect((await asRole('authenticated', firstCoach, complete, [code])).rows).toHaveLength(0);
      await expect(asRole('authenticated', firstCoach, 'UPDATE public.alimentos_compartidos SET calorias=500')).rejects.toThrow(/permission denied/);

      const savePersonalFood = `INSERT INTO public.alimentos_personalizados
        (creador_id,nombre,unidad,marca,codigo_barras,cantidad_porcion) VALUES ($1, 'Butifarra','gr','Zenú',$2,$3)`;
      await asRole('authenticated', firstCoach, savePersonalFood, [firstCoach, code, 50]);
      await expect(asRole('authenticated', firstCoach, savePersonalFood, [firstCoach, code, 0])).rejects.toMatchObject({ code: '23514' });
      const readPersonalFoods = 'SELECT nombre, cantidad_porcion FROM public.alimentos_personalizados ORDER BY nombre';
      expect((await asRole('authenticated', firstCoach, readPersonalFoods)).rows).toEqual([
        { nombre: 'Alimento existente', cantidad_porcion: null },
        { nombre: 'Butifarra', cantidad_porcion: '50' },
      ]);
      expect((await asRole('authenticated', secondCoach, readPersonalFoods)).rows).toHaveLength(0);
    } finally { await db.close(); }
  }, 30_000);
});
