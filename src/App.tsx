import React from 'react';
import { StudioShell } from './components/common/StudioShell';
import { RouteScrollReset } from './components/common/RouteScrollReset';
import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom';
import { useSupabase } from './context/SupabaseContext';
import ProtectedRoute from './components/auth/ProtectedRoute';
import { PWAInstallBanner } from './components/common/PWAInstallBanner';
import { InAppBrowserBanner } from './components/common/InAppBrowserBanner';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { BootSplash } from './components/common/BootSplash';
import { lazyWithRetry } from './lib/lazyWithRetry';
import { ConfirmDialogProvider } from './context/ConfirmDialogContext';
import RoleSelectionModal from './components/auth/RoleSelectionModal';
import { WorkoutResume } from './components/dashboard/WorkoutResume';
import { readOfflineWorkout, readWorkoutDraft, watchWorkoutDraft } from './lib/workoutDraft';
import { preloadAthletePlan } from './lib/athletePlanQuery';
import { markStartup } from './lib/startupPerformance';
import { useOnline } from './hooks/useOnline';
// Lazy-loaded: AthleteDashboard, Historial y Analytics importan chart.js (~204 KB).
// Al cargarlos bajo demanda se elimina ese peso del bundle principal (index.js),
// que bajó de 1,042 KB → ~650 KB. Antes estaban estáticos por error — todos los
// usuarios descargaban chart.js aunque nunca abrieran el historial ni las métricas.
// El acceso Estudio se carga bajo demanda al visitar una ruta de autenticación.
const Login            = lazyWithRetry(() => import('./components/auth/Login'));
let athleteDashboardRequest: Promise<typeof import('./components/dashboard/AthleteDashboard')> | undefined;
const loadAthleteDashboard = () => {
  markStartup('athlete-module-request');
  athleteDashboardRequest ??= import('./components/dashboard/AthleteDashboard').then(module => {
    markStartup('athlete-module');
    return module;
  }).catch(error => {
    athleteDashboardRequest = undefined;
    throw error;
  });
  return athleteDashboardRequest;
};
const AthleteDashboard = lazyWithRetry(loadAthleteDashboard);
const Historial        = lazyWithRetry(() => import('./components/dashboard/Historial'));
const Analytics        = lazyWithRetry(() => import('./components/metrics/Analytics'));

const loadTrainerDashboard = () => {
  markStartup('trainer-module-request');
  return import('./components/trainer/TrainerDashboard').then(module => {
    markStartup('trainer-module');
    return module;
  });
};
const TrainerDashboard = lazyWithRetry(loadTrainerDashboard);
const PlanPlanner = lazyWithRetry(() => import('./components/trainer/PlanPlanner'));
const ConfigRules = lazyWithRetry(() => import('./components/trainer/ConfigRules'));
const AdminDashboard = lazyWithRetry(() => import('./components/admin/AdminDashboard'));
const TrainerBranding = lazyWithRetry(() => import('./components/trainer/TrainerBranding'));
const QuickStartPlanner = lazyWithRetry(() => import('./components/dashboard/QuickStartPlanner'));
const SoloConfigRules = lazyWithRetry(() => import('./components/dashboard/SoloConfigRules'));
const ExerciseLibrary = lazyWithRetry(() => import('./components/dashboard/ExerciseLibrary'));
const SessionPreview  = lazyWithRetry(() => import('./components/dashboard/SessionPreview'));
const ActiveSession   = lazyWithRetry(() => import('./components/dashboard/ActiveSession'));
const SessionComplete = lazyWithRetry(() => import('./components/dashboard/SessionComplete'));

function LoginEntry() {
  const { isAuthenticated } = useSupabase();
  const online = useOnline();
  const draft = !online && !isAuthenticated ? readOfflineWorkout() : null;
  return draft ? <WorkoutResume draft={draft} /> : <Login />;
}

const LoadingFallback = () => (
  <div style={{
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: '100vh',
    background: 'var(--studio-bg)',
    color: 'var(--studio-text)',
    fontFamily: 'var(--studio-font)'
  }}>
    <div style={{
      width: '40px',
      height: '40px',
      border: '3px solid rgba(255, 255, 255, 0.05)',
      borderTopColor: 'var(--studio-accent)',
      borderRadius: '50%',
      animation: 'spinner 1s linear infinite',
      marginBottom: '15px'
    }} />
    <span style={{ fontSize: '13px', color: 'var(--studio-muted)' }}>Cargando Evolution Lab…</span>
    <style>{`
      @keyframes spinner {
        to { transform: rotate(360deg); }
      }
    `}</style>
  </div>
);

const HomeDispatcher = () => {
  const { isAuthenticated, profile, loading, needsRoleSelection } = useSupabase();
  const online = useOnline();
  const offlineDraft = !online && !isAuthenticated ? readOfflineWorkout() : null;
  if (offlineDraft) return <WorkoutResume draft={offlineDraft} />;
  if (loading || needsRoleSelection) return <BootSplash />; // ProtectedRoute y RoleSelectionModal se encargan

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  // La sesión puede estar disponible antes de que se cargue el perfil del usuario.
  if (!profile) return <BootSplash />;
  if (profile.rol === 'admin') return <Navigate to="/admin" replace />;
  return profile.rol === 'entrenador' ? <Navigate to="/trainer" replace /> : <Navigate to="/dashboard" replace />;
};

/**
 * Combina ProtectedRoute (control de acceso por rol) con un ErrorBoundary
 * por página. Si una página se rompe en render, el usuario ve un fallback
 * contextual con opción de reintentar — no se lleva puesta toda la SPA.
 */
const ProtectedPage: React.FC<{
  allowedRoles: ('admin' | 'entrenador' | 'cliente')[];
  label: string;
  children: React.ReactNode;
}> = ({ allowedRoles, label, children }) => (
  <ProtectedRoute allowedRoles={allowedRoles}>
    <StudioShell><ErrorBoundary label={label}>{children}</ErrorBoundary></StudioShell>
  </ProtectedRoute>
);

function ActiveWorkoutPage() {
  const { user, profile } = useSupabase();
  const { dayIndex } = useParams();
  const selectedDay = Number(dayIndex);
  const offlineDraft = !user ? readOfflineWorkout() : null;
  const ownerId = user?.id ?? offlineDraft?.ownerId;
  if (offlineDraft) {
    return <ErrorBoundary label="Entrenamiento sin conexión">
      <ActiveSession key={`${offlineDraft.ownerId}:${selectedDay}`} ownerId={offlineDraft.ownerId} dayIndex={selectedDay} offlineOnly />
    </ErrorBoundary>;
  }
  return (
    <ProtectedPage allowedRoles={['cliente', 'entrenador']} label="Sesión Activa">
      {ownerId && Number.isInteger(selectedDay) && selectedDay >= 0
        ? <ActiveSession key={`${ownerId}:${selectedDay}`} ownerId={ownerId} dayIndex={selectedDay} guided={Boolean(profile?.entrenador_id)} />
        : <Navigate to="/dashboard" replace />}
    </ProtectedPage>
  );
}

function AthleteHome() {
  const { user } = useSupabase();
  const [, refresh] = React.useReducer((value: number) => value + 1, 0);
  const ownerId = user?.id;
  React.useEffect(() => ownerId ? watchWorkoutDraft(ownerId, refresh) : undefined, [ownerId]);
  const draft = readWorkoutDraft(ownerId);
  return (
    <>
      {draft && <WorkoutResume draft={draft} />}
      <AthleteDashboard hasWorkoutDraft={!!draft} />
    </>
  );
}

export const App: React.FC = () => {
  const { isAuthenticated, needsRoleSelection, user } = useSupabase();
  const ownerId = user?.id;

  React.useEffect(() => {
    const path = window.location.pathname.replace(/\/$/, '') || '/';
    // El módulo es público. En la ruta explícita puede descargarse mientras se verifica la sesión.
    if (path === '/dashboard') void loadAthleteDashboard().catch(() => {});
    if (!ownerId || !['/', '/dashboard', '/trainer'].includes(path)) return;
    try {
      const previous = JSON.parse(localStorage.getItem('pwa_user_profile') ?? 'null');
      if (previous?.id !== ownerId || previous.onboarding_completado === false) return;
      // The saved role is a preload hint. The existing route checks still control access.
      if (previous.rol === 'cliente' && path !== '/trainer') {
        if (path === '/') void loadAthleteDashboard().catch(() => {});
        if (navigator.onLine) preloadAthletePlan(ownerId);
      } else if (previous.rol === 'entrenador' && path !== '/dashboard') {
        void loadTrainerDashboard().catch(() => {});
      }
    } catch { /* The regular route still loads if the local profile is unreadable. */ }
  }, [ownerId]);

  React.useEffect(() => {
    const handleContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'IMG' ||
         target.tagName === 'VIDEO' ||
         target.classList.contains('protected-media') ||
         target.closest('.protected-media-container') ||
         target.closest('.active-session-image-modal-content') ||
         target.closest('.active-session-image-frame') ||
         target.closest('.active-session-guide-thumbnail-container') ||
         target.closest('.library-exercise-card') ||
         target.closest('.exercise-card'))
      ) {
        e.preventDefault();
      }
    };

    const handleDragStart = (e: DragEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'IMG' ||
         target.tagName === 'VIDEO' ||
         target.classList.contains('protected-media') ||
         target.closest('.protected-media-container') ||
         target.closest('.active-session-image-modal-content') ||
         target.closest('.active-session-image-frame') ||
         target.closest('.active-session-guide-thumbnail-container') ||
         target.closest('.library-exercise-card'))
      ) {
        e.preventDefault();
      }
    };

    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('dragstart', handleDragStart);

    return () => {
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('dragstart', handleDragStart);
    };
  }, []);

  return (
    <ConfirmDialogProvider>
      <BrowserRouter>
        <RouteScrollReset />
        <React.Suspense fallback={<LoadingFallback />}>
          <Routes>
          {/* Rutas Públicas */}
          <Route path="/login" element={<LoginEntry />} />

          {/* Despachador de Inicio Automático (Maneja el ruteo por roles en la raíz) */}
          <Route path="/" element={<HomeDispatcher />} />

          {/* Rutas Protegidas de Atleta (Rol: cliente o entrenador) */}
          <Route
            path="/dashboard"
            element={
              <ProtectedPage allowedRoles={['cliente', 'entrenador']} label="Dashboard del Atleta">
                <AthleteHome />
              </ProtectedPage>
            }
          />
          <Route
            path="/historial"
            element={
              <ProtectedPage allowedRoles={['cliente', 'entrenador']} label="Historial">
                <Historial />
              </ProtectedPage>
            }
          />
          <Route
            path="/analytics"
            element={
              <ProtectedPage allowedRoles={['cliente', 'entrenador']} label="Analytics">
                <Analytics />
              </ProtectedPage>
            }
          />
          <Route
            path="/biblioteca"
            element={
              <ProtectedPage allowedRoles={['cliente', 'entrenador']} label="Biblioteca de Ejercicios">
                <ExerciseLibrary />
              </ProtectedPage>
            }
          />

          {/* Rutas de Cliente Independiente (Solo Lifter) */}
          <Route
            path="/solo/planner"
            element={
              <ProtectedPage allowedRoles={['cliente']} label="Planificador Solo">
                <QuickStartPlanner />
              </ProtectedPage>
            }
          />
          <Route
            path="/solo/config"
            element={
              <ProtectedPage allowedRoles={['cliente']} label="Configuración Solo">
                <SoloConfigRules />
              </ProtectedPage>
            }
          />

          {/* ── Athlete Session Flow (full-screen, no navbar) ── */}
          <Route
            path="/session/preview"
            element={
              <ProtectedPage allowedRoles={['cliente', 'entrenador']} label="Vista Previa de Sesión">
                <SessionPreview />
              </ProtectedPage>
            }
          />
          <Route
            path="/session/active/:dayIndex"
            element={<ActiveWorkoutPage />}
          />
          <Route
            path="/session/complete"
            element={
              <ProtectedPage allowedRoles={['cliente', 'entrenador']} label="Sesión Completa">
                <SessionComplete />
              </ProtectedPage>
            }
          />

          {/* Rutas Protegidas de Entrenador (Rol: entrenador) */}
          <Route
            path="/trainer"
            element={
              <ProtectedPage allowedRoles={['entrenador']} label="Dashboard del Entrenador">
                <TrainerDashboard />
              </ProtectedPage>
            }
          />
          <Route
            path="/trainer/plan/:clienteId"
            element={
              <ProtectedPage allowedRoles={['entrenador']} label="Planificador de Rutina">
                <PlanPlanner />
              </ProtectedPage>
            }
          />
          <Route
            path="/trainer/config"
            element={
              <ProtectedPage allowedRoles={['entrenador']} label="Configuración de Reglas">
                <ConfigRules />
              </ProtectedPage>
            }
          />
          <Route
            path="/trainer/branding"
            element={
              <ProtectedPage allowedRoles={['entrenador']} label="Branding del Entrenador">
                <TrainerBranding />
              </ProtectedPage>
            }
          />

          {/* Ruta Protegida de Administrador (Rol: admin) */}
          <Route
            path="/admin"
            element={
              <ProtectedPage allowedRoles={['admin']} label="Dashboard de Administrador">
                <AdminDashboard />
              </ProtectedPage>
            }
          />

          {/* Redirección por defecto para cualquier ruta no mapeada */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </React.Suspense>
      {isAuthenticated && needsRoleSelection && <RoleSelectionModal />}
      <InAppBrowserBanner />
      <PWAInstallBanner />
    </BrowserRouter>
    </ConfirmDialogProvider>
  );
};

export default App;
