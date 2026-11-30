import { useCallback, useRef, useState } from 'react';
import type { EjercicioGlobal } from '../../../types/database.types';
import { normalizeMuscleGroup } from '../../../lib/planEditing';
import { supabase } from '../../../lib/supabaseClient';

export function useQuickStartCatalog(onError: () => void) {
  const [catalog, setCatalog] = useState<EjercicioGlobal[]>([]);
  const [loading, setLoading] = useState(false);
  const request = useRef<Promise<EjercicioGlobal[]> | null>(null);

  const loadCatalog = useCallback(() => {
    if (!request.current) {
      setLoading(true);
      request.current = (async () => {
        try {
          const { data, error } = await supabase.from('ejercicios_globales')
            .select('id,nombre,grupo_muscular,imagen_url,descripcion').order('grupo_muscular');
          if (error) throw error;
          const exercises = (data || []).map(exercise => ({
            ...exercise,
            grupo_muscular: normalizeMuscleGroup(exercise.grupo_muscular),
          }));
          setCatalog(exercises);
          return exercises;
        } catch (error) {
          request.current = null;
          console.error('Error al cargar ejercicios globales:', error);
          onError();
          return [];
        } finally {
          setLoading(false);
        }
      })();
    }
    return request.current;
  }, [onError]);

  return { catalog, loading, loadCatalog };
}
