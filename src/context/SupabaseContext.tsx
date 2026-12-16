import React, { createContext, useContext, useEffect, useState, useRef } from 'react';
import { User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabaseClient';
import { activateSessionCache } from '../lib/sessionCache';
import { bindPlanSnapshot } from '../lib/planCache';
import { Profile } from '../types/database.types';
import { clearPasswordRecovery } from '../lib/passwordRecovery';
import { rememberWorkoutOwner } from '../lib/workoutDraft';
import { markStartup } from '../lib/startupPerformance';
import { clearTrainerRosterPreload, preloadTrainerRoster } from '../lib/trainerRosterQuery';

interface SupabaseContextType {
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  isAuthenticated: boolean;
  isTrainer: boolean;
  isAdmin: boolean;
  isSoloClient: boolean;
  needsRoleSelection: boolean;
  completeRoleSelection: (
    rol: 'cliente' | 'entrenador',
    trainerData?: { whatsapp?: string; instagram?: string; nombre?: string }
  ) => Promise<void>;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const SupabaseContext = createContext<SupabaseContextType | undefined>(undefined);

export const SupabaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(() => {
    // Inicialización síncrona del perfil desde caché para arranque instantáneo sin parpadeo
    try {
      const cached = localStorage.getItem('pwa_user_profile');
      if (cached) return JSON.parse(cached) as Profile;
    } catch (e) {
      console.error('Error al restaurar perfil en caché de inicio:', e);
    }
    return null;
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [needsRoleSelection, setNeedsRoleSelection] = useState<boolean>(false);

  // Ref para evitar doble inicialización de la sesión por la carrera entre initSession y onAuthStateChange
  const initDone = useRef(false);
  const activeUserRef = useRef<string | null>(null);
  const confirmedInitialProfile = useRef(false);

  const bindAccount = (id: string | null) => {
    if (activeUserRef.current !== id) {
      confirmedInitialProfile.current = false;
      clearTrainerRosterPreload();
      setProfile(null);
      setNeedsRoleSelection(false);
      // Unscoped legacy plan data must not cross an account boundary.
      try {
        bindPlanSnapshot(id);
        const cached = localStorage.getItem('pwa_user_profile');
        if (!navigator.onLine && id && cached) {
          const cachedProfile = JSON.parse(cached) as Profile;
          if (cachedProfile.id === id) {
            setProfile(cachedProfile);
            setNeedsRoleSelection(cachedProfile.onboarding_completado === false);
          }
        }
      } catch { /* Authenticated routes can still load their profile from Supabase. */ }
    }
    activeUserRef.current = id;
    void activateSessionCache(id);
  };

  // Transición de opacidad suave de la PWA al inicializar la sesión.
  // Depende también de `user`: signOut() y el evento SIGNED_OUT quitan la clase para
  // reiniciar la animación, y como `loading` ya no vuelve a cambiar, antes nunca se
  // reponía. Resultado: todos los `.stagger-N` (opacity:0 hasta que exista la clase)
  // quedaban invisibles —login tras cerrar sesión, dashboard tras volver a entrar—
  // hasta recargar la página.
  useEffect(() => {
    if (!loading) {
      document.body.classList.add('auth-ready');
    }
  }, [loading, user]);

  // Reinicia la animación de entrada (stagger) sin dejar el body sin `auth-ready`.
  // Antes se quitaba la clase y se esperaba que el useEffect de arriba la repusiera,
  // pero si `user` ya era null (logout manual seguido del evento SIGNED_OUT, o
  // sesión expirada al abrir la app) no hay re-render y la clase no volvía nunca.
  const restartEntryAnimation = () => {
    document.body.classList.remove('auth-ready');
    requestAnimationFrame(() => document.body.classList.add('auth-ready'));
  };

  const fetchProfile = async (userId: string, _currentUser?: User | null): Promise<Profile | null> => {
    markStartup('profile-request');
    const path = window.location.pathname;
    const canPreloadRoster = !confirmedInitialProfile.current && navigator.onLine &&
      (path === '/' || path === '/trainer' || path === '/trainer/');
    let rosterStarted = false;
    let confirmedTrainer = false;
    if (canPreloadRoster) {
      try {
        const cached: Profile | null = JSON.parse(localStorage.getItem('pwa_user_profile') ?? 'null');
        if (cached?.id === userId && cached.rol === 'entrenador' && cached.onboarding_completado !== false) {
          // La sesión ya pertenece a esta cuenta. RLS valida la consulta y la ruta todavía espera el perfil.
          preloadTrainerRoster(userId);
          rosterStarted = true;
        }
      } catch { /* El perfil confirmado puede iniciar la consulta después. */ }
    }
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (error) throw error;

      if (activeUserRef.current !== userId) return null;
      if (data) {
        const profileData = data as Profile;
        confirmedTrainer = profileData.id === userId && profileData.rol === 'entrenador' &&
          profileData.onboarding_completado !== false;
        confirmedInitialProfile.current = true;
        setProfile(profileData);
        localStorage.setItem('pwa_user_profile', JSON.stringify(data));

        // onboarding_completado es un flag dedicado (migración 20260821_fix_onboarding_completado_flag.sql)
        // que el trigger handle_new_user() marca en false SOLO cuando el perfil se creó sin
        // un 'rol' explícito en raw_user_meta_data (el caso de OAuth). El registro manual
        // siempre manda 'rol', así que nunca lo dispara. No depende de suscripcion_plan,
        // que tiene DEFAULT 'free' a nivel de columna y por eso nunca sirvió como señal.
        setNeedsRoleSelection(profileData.onboarding_completado === false);

        return profileData;
      } else {
        setProfile(null);
        return null;
      }
    } catch (err) {
      console.error('Error al obtener perfil de Supabase:', err);
      // En caso de error de red, intentar usar perfil cacheado
      try {
        const cached = localStorage.getItem('pwa_user_profile');
        if (cached) {
          const cachedProfile = JSON.parse(cached) as Profile;
          if (cachedProfile.id === userId && activeUserRef.current === userId) {
            setProfile(cachedProfile);
            return cachedProfile;
          }
        }
      } catch {}
      return null;
    } finally {
      markStartup('profile-settled');
      if (activeUserRef.current === userId && canPreloadRoster) {
        if (confirmedTrainer && !rosterStarted) preloadTrainerRoster(userId);
        if (!confirmedTrainer && rosterStarted) clearTrainerRosterPreload();
      }
    }
  };

  const completeRoleSelection = async (
    rol: 'cliente' | 'entrenador',
    trainerData?: { whatsapp?: string; instagram?: string; nombre?: string }
  ) => {
    const targetUser = user || (await supabase.auth.getUser()).data?.user;
    if (!targetUser) throw new Error('No hay usuario autenticado');

    const displayName =
      trainerData?.nombre?.trim() ||
      targetUser.user_metadata?.full_name ||
      targetUser.user_metadata?.name ||
      profile?.nombre ||
      targetUser.email?.split('@')[0] ||
      'Atleta';

    const whatsapp = trainerData?.whatsapp?.trim() || '';
    const instagram = trainerData?.instagram?.trim() || '';

    // NOTA IMPORTANTE: no existe una vía alternativa viable a esta RPC.
    // Las políticas RLS de 'profiles' solo permiten UPDATE cuando
    // es_entrenador(auth.uid()) es verdadero (ver supabase_setup.sql y
    // supabase_migration_v9.sql) — ni siquiera para el propio perfil. Un
    // 'cliente' recién creado por OAuth (que es exactamente a quien esta
    // función atiende) nunca cumple esa condición, así que un UPDATE
    // directo desde el cliente jamás puede tener éxito para él.
    //
    // Antes había un "fallback" que intentaba ese UPDATE directo y, si no
    // conseguía persistir nada, igual armaba un perfil "exitoso" solo en
    // memoria/localStorage. Como RLS no lanza excepción al bloquear un
    // UPDATE (devuelve 0 filas afectadas en silencio, no un error), ese
    // fallback nunca podía detectar el fallo: el atleta veía el modal
    // cerrarse como si hubiera terminado, mientras la fila real en la
    // base de datos no cambiaba — hasta el próximo refresh, donde
    // reaparecía el modal sin explicación. Por eso se removió: es mejor
    // mostrar el error real y dejar reintentar que fingir un éxito que
    // no existe.
    let updatedProfile: Profile | null = null;
    try {
      const { data, error } = await supabase.rpc('complete_role_selection', {
        p_rol: rol,
        p_nombre: displayName,
        p_whatsapp: whatsapp,
        p_instagram: instagram
      });

      if (error) throw error;
      if (!data) throw new Error('La operación no devolvió un perfil actualizado.');

      updatedProfile = data as Profile;
    } catch (rpcErr: any) {
      console.error('Error al completar la selección de rol vía RPC:', rpcErr);
      throw new Error(
        'No se pudo guardar tu rol. Revisa tu conexión e intenta nuevamente en unos segundos.'
      );
    }

    setProfile(updatedProfile);
    localStorage.setItem('pwa_user_profile', JSON.stringify(updatedProfile));
    setNeedsRoleSelection(false);
  };

  const refreshProfile = async () => {
    if (user) {
      await fetchProfile(user.id, user);
    }
  };

  const signOut = async () => {
    clearPasswordRecovery();
    rememberWorkoutOwner(null);
    // 1. Limpieza de estado local y almacenamiento instantánea (0ms)
    // Esto previene que la interfaz se congele esperando la red
    bindAccount(null);
    setUser(null);
    setProfile(null);
    setNeedsRoleSelection(false);
    restartEntryAnimation();

    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('sb-') || key.includes('auth') || key.includes('pwa_'))) {
          localStorage.removeItem(key);
        }
      }
      sessionStorage.clear();
    } catch {}

    // 2. Ejecutar la invalidación de token en Supabase de forma asíncrona sin bloquear la UI
    supabase.auth.signOut().catch((err) => {
      console.error('Error silencioso en signOut de Supabase:', err);
    });
  };

  useEffect(() => {
    // Timeout de seguridad: si la inicialización tarda más de 6 segundos, forzar fin del loading
    // Esto previene el spinner infinito en caso de red lenta o token expirado
    const safetyTimeout = setTimeout(() => {
      markStartup('session-timeout');
      console.warn('⚠️ Timeout de inicialización alcanzado (6s). Finalizando carga...');
      setLoading(false);
    }, 6000);

    // Suscribirse a cambios en el estado de autenticación PRIMERO
    // Supabase emite un evento INITIAL_SESSION inmediatamente al suscribirse
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        clearTimeout(safetyTimeout);
        console.log(`Supabase Auth Evento: ${event}`);

        if (event === 'INITIAL_SESSION') {
          // Este es el primer evento - equivale a lo que antes hacía initSession()
          if (initDone.current) return; // Protección contra doble ejecución
          initDone.current = true;
          markStartup('session-resolved');

          if (session) {
            bindAccount(session.user.id);
            rememberWorkoutOwner(session.user.id);
            setUser(session.user);
            // Cargar el perfil en segundo plano de inmediato.
            fetchProfile(session.user.id, session.user);
          } else {
            bindAccount(null);
            if (navigator.onLine) rememberWorkoutOwner(null);
            setUser(null);
            // No borrar profile cacheado aquí; podría ser útil para UX offline
          }
          setLoading(false);
          return;
        }

        // Eventos posteriores (SIGNED_IN, SIGNED_OUT, TOKEN_REFRESHED, etc.)
        if (session) {
          bindAccount(session.user.id);
          rememberWorkoutOwner(session.user.id);
          setUser(session.user);
          // fetchProfile en segundo plano sin bloquear
          fetchProfile(session.user.id, session.user);
        } else {
          bindAccount(null);
          setUser(null);
          setProfile(null);
          setNeedsRoleSelection(false);
          if (event === 'SIGNED_OUT') {
            rememberWorkoutOwner(null);
            restartEntryAnimation();
          }
          try {
            localStorage.removeItem('pwa_user_profile');
          } catch {}
        }
        setLoading(false);
      }
    );

    return () => {
      clearTimeout(safetyTimeout);
      subscription.unsubscribe();
    };
  }, []);

  const isAuthenticated = !!user;
  const isTrainer = profile?.rol === 'entrenador';
  const isAdmin = profile?.rol === 'admin';
  const isSoloClient = profile?.rol === 'cliente' && !profile?.entrenador_id;

  return (
    <SupabaseContext.Provider
      value={{
        user,
        profile,
        loading,
        isAuthenticated,
        isTrainer,
        isAdmin,
        isSoloClient,
        needsRoleSelection,
        completeRoleSelection,
        refreshProfile,
        signOut
      }}
    >
      {children}
    </SupabaseContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useSupabase = () => {
  const context = useContext(SupabaseContext);
  if (context === undefined) {
    throw new Error('useSupabase debe usarse dentro de un SupabaseProvider');
  }
  return context;
};
