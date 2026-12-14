import React, { useState, useEffect, Suspense, useRef, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useSupabase } from '../../context/SupabaseContext';
import { usePaymentReturn } from '../../hooks/usePaymentReturn';
import { supabase } from '../../lib/supabaseClient';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { Profile, ValoracionAntropometrica } from '../../types/database.types';
import Toast from '../common/Toast';

import { useTrainerClients } from '../../hooks/trainer/useTrainerClients';
import { useModalA11y } from '../../hooks/useModalA11y';
import { useOnline } from '../../hooks/useOnline';
import { ErrorBoundary } from '../common/ErrorBoundary';
import { useTrainerAudits } from '../../hooks/trainer/useTrainerAudits';
import { useTrainerSubscription } from '../../hooks/trainer/useTrainerSubscription';
import { useConfirm } from '../../context/ConfirmDialogContext';

import TrainerClientsTab from './tabs/TrainerClientsTab';
import { clearLegacyNutritionSession } from '../../lib/nutritionDraftStore';
import { listNutritionWork, NUTRITION_WORK_EVENT } from '../../lib/nutritionOfflineStore';
import { completeStartup } from '../../lib/startupPerformance';

// Lazy Loaded Modals
const RegisterClientModal = lazyWithRetry(() => import('./modals/RegisterClientModal'));
const RegisterSessionModal = lazyWithRetry(() => import('./modals/RegisterSessionModal'));
const EvolutionModal = lazyWithRetry(() => import('./modals/EvolutionModal'));
const RMCalculatorModal = lazyWithRetry(() => import('../common/RMCalculatorModal'));
const AnthropometryModal = lazyWithRetry(() => import('./modals/AnthropometryModal'));
const NutritionPlannerModal = lazyWithRetry(() => import('../nutrition/NutritionPlannerModal'));
const TrainerNutritionIntakeModal = lazyWithRetry(() => import('../nutrition/TrainerNutritionIntakeModal')
  .then(module => ({ default: module.TrainerNutritionIntakeModal })));
const TrainerAlertsHub = lazyWithRetry(() => import('./TrainerAlertsHub'));
const TrainerAuditsTab = lazyWithRetry(() => import('./tabs/TrainerAuditsTab'));
const OnboardingModal = lazyWithRetry(() => import('../common/OnboardingModal'));

export const TrainerDashboard: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { profile, signOut, refreshProfile } = useSupabase();
  const online = useOnline();
  const confirm = useConfirm();

  const [toastState, setToastState] = useState<{ visible: boolean; message: string; type: 'success' | 'error' | 'info' }>({
    visible: false,
    message: '',
    type: 'success',
  });

  const showToast = useCallback((msg: string, type: 'success' | 'error' | 'info') => {
    setToastState({ visible: true, message: msg, type });
    // Ocultar toast automáticamente
    setTimeout(() => {
      setToastState(prev => ({ ...prev, visible: false }));
    }, 3000);
  }, []);

  // Hooks
  const { trainerSubscription, setTrainerSubscription } = useTrainerSubscription(profile, refreshProfile, showToast);
  
  const {
    clientes, setClientes, loading, searchQuery, setSearchQuery, filteredClientes: baseFilteredClientes,
    clientesLogros, clientesRachas, loadingIndicators, fetchClientes
  } = useTrainerClients(profile, showToast, setTrainerSubscription);
  useEffect(() => {
    if (!loading) completeStartup('trainer');
  }, [loading]);

  const [activeSubTab, setActiveSubTab] = useState<'atletas' | 'auditoria'>(() =>
    new URLSearchParams(location.search).get('view') === 'auditoria' ? 'auditoria' : 'atletas',
  );
  useEffect(() => { setActiveSubTab(new URLSearchParams(location.search).get('view') === 'auditoria' ? 'auditoria' : 'atletas'); }, [location.search]);

  const {
    actividades, alertasClientes, loadingAuditoria, hasLoadedAudit, fetchAuditoria, mostRecentSessionIds,
    availableExercisesForFilter, filasFiltradasProgresion, selectedAnalysisClient, setSelectedAnalysisClient,
    selectedAnalysisExercise, setSelectedAnalysisExercise, auditViewMode, setAuditViewMode,
    expandedActividades, setExpandedActividades
  } = useTrainerAudits(profile, showToast, activeSubTab === 'auditoria');

  const [filterModalidad, setFilterModalidad] = useState<string>('all');
  const [athleteToFocus, setAthleteToFocus] = useState<string | null>(null);
  // null keeps the tool unmounted until first use; false preserves its form when closed.
  const [registerOpen, setRegisterOpen] = useState<boolean | null>(null);
  const [updatingVigenciaId, setUpdatingVigenciaId] = useState<string | null>(null);
  
  const [isEvolutionModalOpen, setIsEvolutionModalOpen] = useState<boolean | null>(null);
  const [evolutionTarget, setEvolutionTarget] = useState<{ athlete: Profile; exercise?: string } | null>(null);

  const [isRegisterSessionModalOpen, setIsRegisterSessionModalOpen] = useState<boolean | null>(null);
  const [selectedAthleteForSession, setSelectedAthleteForSession] = useState<Profile | null>(null);

  const [is1RMModalOpen, setIs1RMModalOpen] = useState<boolean | null>(null);

  const [isAnthropometryModalOpen, setIsAnthropometryModalOpen] = useState<boolean>(false);
  const [selectedAthleteForAnthropometry, setSelectedAthleteForAnthropometry] = useState<Profile | null>(null);

  const [nutritionEditor, setNutritionEditor] = useState<{
    athlete: Profile;
    valuation: ValoracionAntropometrica | null;
  } | null>(null);
  const nutritionRequest = useRef(0);
  const [nutritionWork, setNutritionWork] = useState<Awaited<ReturnType<typeof listNutritionWork>>>([]);
  const [intakeAthlete, setIntakeAthlete] = useState<Profile | null>(null);

  useEffect(() => {
    let stopped = false;
    const refresh = () => {
      if (!profile?.id) return;
      void listNutritionWork(profile.id).then(entries => { if (!stopped) setNutritionWork(entries); });
    };
    setNutritionWork([]);
    refresh();
    window.addEventListener(NUTRITION_WORK_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      stopped = true;
      window.removeEventListener(NUTRITION_WORK_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [profile?.id]);

  useEffect(() => { clearLegacyNutritionSession(); }, []);

  const isPaidTrainer = Boolean(
    (trainerSubscription?.plan && trainerSubscription.plan !== 'free') ||
    (profile?.suscripcion_plan && profile.suscripcion_plan !== 'free')
  );

  const handleOpenAnthropometryModal = (atleta: Profile) => {
    if (!isPaidTrainer) {
      showToast('🔒 La valoración antropométrica y macros es una funcionalidad exclusiva para entrenadores con membresía de pago. ¡Actualiza tu plan para desbloquearla!', 'info');
      return;
    }
    setSelectedAthleteForAnthropometry(atleta);
    setIsAnthropometryModalOpen(true);
  };

  const handleOpenNutritionModal = async (atleta: Profile, valuation?: ValoracionAntropometrica | null) => {
    if (!isPaidTrainer) {
      showToast('🔒 La planificación de nutrición y dieta es una funcionalidad exclusiva para entrenadores con membresía de pago. ¡Actualiza tu plan para desbloquearla!', 'info');
      return;
    }
    const request = ++nutritionRequest.current;
    let resolvedValuation = valuation ?? null;
    if (!resolvedValuation && navigator.onLine) {
      try {
        const { data, error } = await supabase
          .from('valoraciones_antropometricas')
          .select('*')
          .eq('cliente_id', atleta.id)
          .order('fecha', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (data && !error) resolvedValuation = data as ValoracionAntropometrica;
      } catch (error) {
        console.error('Error al cargar valoración para nutrición:', error);
      }
    }
    if (request === nutritionRequest.current) setNutritionEditor({ athlete: atleta, valuation: resolvedValuation });
  };

  const [showOnboarding, setShowOnboarding] = useState<boolean>(false);
  const [showAlertsHub, setShowAlertsHub] = useState(false);
  const [showPlanInfoModal, setShowPlanInfoModal] = useState<boolean>(false);
  const planInfoDialogRef = useModalA11y<HTMLDivElement>({
    isOpen: showPlanInfoModal,
    onClose: () => setShowPlanInfoModal(false),
  });
  const [showWelcomeGuide, setShowWelcomeGuide] = useState<boolean>(false);
  const [highlightSandbox, setHighlightSandbox] = useState<boolean>(false);


  useEffect(() => {
    void fetchClientes();
  }, [fetchClientes]);

  useEffect(() => {
    if (activeSubTab === 'auditoria') void fetchAuditoria();
  }, [activeSubTab, fetchAuditoria]);

  usePaymentReturn(showToast, {
    success: 'Tu membresía ha sido renovada/actualizada.',
    cancel: 'Pago cancelado.',
  });


  useEffect(() => {
    if (profile?.id) {
      const isOnboarded = localStorage.getItem(`evolution_trainer_onboarded_v1_${profile.id}`);
      if (!isOnboarded && online) {
        setShowOnboarding(true);
      } else if (isOnboarded) {
        const hasSeenSandboxGuide = localStorage.getItem(`evolution_sandbox_guide_v1_${profile.id}`);
        if (!hasSeenSandboxGuide) {
          setShowWelcomeGuide(true);
          setHighlightSandbox(true);
        }
      }
    }
  }, [profile, online]);



  const handleLogout = async () => {
    if (!(await confirm('¿Seguro que deseas cerrar la sesión?', { title: 'Cerrar sesión', confirmText: 'Cerrar sesión' }))) {
      return;
    }
    try {
      await signOut();
      navigate('/login');
    } catch (error) {
      console.error('Error closing session:', error);
    }
  };

  const handleVigenciaLocalChange = (atletaId: string, value: string) => {
    const num = parseInt(value, 10);
    if (isNaN(num)) return;
    setClientes((prev) => prev.map((c) => (c.id === atletaId ? { ...c, vigencia_dias: num } : c)));
  };

  const handleVigenciaSave = async (atletaId: string, newVigencia: number) => {
    setUpdatingVigenciaId(atletaId);
    try {
      const { error } = await supabase.from('profiles').update({ vigencia_dias: newVigencia }).eq('id', atletaId);
      if (error) throw error;
      showToast('✅ Vigencia de atleta actualizada.', 'success');

      // Notificar al atleta en tiempo real para que refresque su perfil y vigencia sin recargar
      const channel = supabase.channel('plan-updates:' + atletaId);
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          channel.send({
            type: 'broadcast',
            event: 'plan-updated',
            payload: { message: 'Se ha actualizado la vigencia de tu plan.' }
          });
          setTimeout(() => { supabase.removeChannel(channel); }, 1000);
        }
      });
    } catch (err: any) {
      showToast('Error: ' + err.message, 'error');
    } finally {
      setUpdatingVigenciaId(null);
    }
  };

  const handleOpenEvolutionModal = (atleta: Profile, exercise?: string) => {
    setEvolutionTarget({ athlete: atleta, exercise });
    setIsEvolutionModalOpen(true);
  };

  const handleOpenAlertAthlete = (athleteId: string) => {
    setShowAlertsHub(false);
    setActiveSubTab('atletas');
    setSearchQuery('');
    setFilterModalidad('all');
    setAthleteToFocus(athleteId);
    if (!loading && !clientes.some(athlete => athlete.id === athleteId)) void fetchClientes(true);
  };

  const handleAlertAthleteFocused = useCallback((found: boolean) => {
    setAthleteToFocus(null);
    if (!found) showToast('El atleta no está disponible en tu equipo.', 'info');
  }, [showToast]);

  const handleOpenAlertExercise = (athleteId: string, athleteName: string, exercise: string) => {
    const athlete = clientes.find(client => client.id === athleteId)
      ?? { id: athleteId, nombre: athleteName, email: '', rol: 'cliente' };
    setShowAlertsHub(false);
    handleOpenEvolutionModal(athlete, exercise);
  };

  const handleOpenRegisterSessionModal = (atleta: Profile) => {
    setSelectedAthleteForSession(atleta);
    setIsRegisterSessionModalOpen(true);
  };

  const refreshLoadedAudit = (force: boolean) => {
    if (hasLoadedAudit || activeSubTab === 'auditoria') void fetchAuditoria(force);
  };

  const finalFilteredClientes = baseFilteredClientes.filter(c => {
    if (filterModalidad === 'all') return true;
    return c.modalidad === filterModalidad;
  });

  if (!profile) return null;

  const attentionCount = Object.values(alertasClientes).filter(alerts => alerts.length > 0).length;
  const attentionAthlete = clientes.find(client => alertasClientes[client.id]?.length > 0);

  return (
    <div style={{ background: 'transparent', minHeight: '100vh', color: 'white', paddingBottom: '60px' }}>
      {toastState.visible && (
        <Toast
          message={toastState.message}
          type={toastState.type}
          visible={toastState.visible}
        />
      )}

      {showOnboarding && (
        <ErrorBoundary label="Bienvenida del entrenador">
          <Suspense fallback={<p role="status">Cargando bienvenida…</p>}>
            <OnboardingModal
              rol="entrenador"
              trainerId={profile.id}
              onClose={() => {
                setShowOnboarding(false);
                setShowWelcomeGuide(true);
                setHighlightSandbox(true);
              }}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      <div className="studio-page-heading">
        <div><p className="studio-eyebrow">{profile.marca?.nombre_display || profile.nombre}</p><h1>Tu equipo se mueve.</h1><p>Un siguiente paso para cada atleta.</p></div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <button type="button" className="btn btn-ghost" aria-haspopup="dialog" onClick={() => setShowAlertsHub(true)}>Alertas del equipo</button>
          <button type="button" className="btn btn-ghost" onClick={() => setIs1RMModalOpen(true)}>Calculadora 1RM</button>
          <button type="button" className="btn btn-ghost studio-standalone-signout" onClick={handleLogout}>Salir</button>
        </div>
      </div>
      <div className="studio-summary">
        <div><span>Atletas vinculados</span><strong>{loading ? '—' : clientes.length}</strong></div>
        <div><span>Sesiones recientes</span><strong>{hasLoadedAudit ? actividades.length : '—'}</strong></div>
        <div><span>Seguimientos disponibles</span><strong>{hasLoadedAudit ? attentionCount : '—'}</strong></div>
      </div>
      <section className={`studio-attention${attentionCount ? ' studio-attention--pending' : ''}`} aria-labelledby="studio-attention-title">
        <span className="studio-attention-mark" aria-hidden="true">↗</span>
        <div><h2 id="studio-attention-title">{attentionCount ? `${attentionCount} ${attentionCount === 1 ? 'atleta con seguimiento disponible' : 'atletas con seguimiento disponible'}` : 'Cada atleta, un siguiente paso.'}</h2><p>{attentionAthlete ? `Empieza por revisar el seguimiento de ${attentionAthlete.nombre}.` : 'Consulta las sesiones de tu equipo y acompaña su progreso.'}</p></div>
        <button type="button" className="studio-text-button" onClick={() => setActiveSubTab('auditoria')}>Revisar seguimiento <span aria-hidden="true">→</span></button>
      </section>
      <div className="studio-tabs" aria-label="Vistas del equipo"><button onClick={() => setActiveSubTab('atletas')} aria-pressed={activeSubTab === 'atletas'}>Atletas</button><button onClick={() => setActiveSubTab('auditoria')} aria-pressed={activeSubTab === 'auditoria'}>Auditoría / Sesiones</button></div>
      {/* Banner de Suscripción Sutil del Entrenador */}
      <div style={{
        background: 'rgba(255, 255, 255, 0.02)',
        borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
        borderTop: '1px solid rgba(255, 255, 255, 0.02)',
        padding: '6px 20px',
        textAlign: 'center',
        fontSize: '12px',
        fontFamily: "'Inter', sans-serif",
        fontWeight: 600,
        letterSpacing: '0',
        color: '#a4b0a8',
        textTransform: 'none',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        gap: '6px',
        marginBottom: '20px'
      }}>
        <span style={{
          display: 'inline-block',
          width: '6px',
          height: '6px',
          borderRadius: '50%',
          background: trainerSubscription?.estado === 'activo' ? 'var(--theme-primary)' : 'var(--color-danger)'
        }} />
        <span>
          Plan {
            trainerSubscription?.plan === 'free' ? 'Gratuito' :
            trainerSubscription?.plan === 'iniciacion' ? 'Iniciación' :
            trainerSubscription?.plan === 'intermedio' ? 'Intermedio' :
            trainerSubscription?.plan === 'profesional' ? 'Profesional' : 'Gratuito'
          }
        </span>
        <button
          onClick={() => setShowPlanInfoModal(true)}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--theme-primary)',
            fontSize: '12px',
            cursor: 'pointer',
            padding: '2px 4px',
            display: 'inline-flex',
            alignItems: 'center',
            fontWeight: 'bold'
          }}
          title="Ver detalles del plan de entrenador"
        >
          ⓘ
        </button>
      </div>

      {/* Modal de Información del Plan del Entrenador */}
      {showPlanInfoModal && (
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- backdrop de modal: cierra al hacer click afuera (conveniencia de mouse); el diálogo de abajo ya tiene cierre con Escape y foco atrapado vía useModalA11y
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          background: 'rgba(0, 0, 0, 0.8)',
          backdropFilter: 'none',
          WebkitBackdropFilter: 'none',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 9999,
          padding: '20px'
        }} onClick={() => setShowPlanInfoModal(false)}>
          {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events -- ya tiene role="dialog" + Escape/foco atrapado vía useModalA11y; este onClick solo evita que el click se propague al backdrop */}
          <div
            ref={planInfoDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="trainer-plan-info-title"
            tabIndex={-1}
            style={{
            background: 'var(--theme-card-bg, #1a211e)',
            border: '1px solid var(--theme-border, rgba(255, 255, 255, 0.1))',
            borderRadius: '20px',
            padding: '24px',
            maxWidth: '420px',
            width: '100%',
            boxShadow: 'none',
            position: 'relative',
            color: 'white',
            fontFamily: "'Inter', sans-serif",
            textAlign: 'left'
          }} onClick={(e) => e.stopPropagation()}>
            <button
              onClick={() => setShowPlanInfoModal(false)}
              style={{
                position: 'absolute',
                top: '15px',
                right: '15px',
                background: 'none',
                border: 'none',
                color: '#a4b0a8',
                fontSize: '18px',
                cursor: 'pointer'
              }}
            >
              ✕
            </button>
            <h3 id="trainer-plan-info-title" style={{ fontSize: '13px', color: 'var(--theme-primary, #91b6a1)', letterSpacing: '0', textTransform: 'none', marginBottom: '16px', marginTop: 0 }}>
              Detalles de Suscripción Coach
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px', color: 'rgba(255,255,255,0.7)', marginBottom: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid rgba(255,255,255,0.06)', paddingBottom: '6px' }}>
                <span>Plan actual:</span>
                <strong style={{ color: 'var(--theme-primary)', textTransform: 'none' }}>
                  {trainerSubscription?.plan || 'Gratuito'}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid rgba(255,255,255,0.06)', paddingBottom: '6px' }}>
                <span>Estado:</span>
                <strong style={{ color: trainerSubscription?.estado === 'activo' ? 'var(--color-success)' : 'var(--color-danger)', textTransform: 'none' }}>
                  {trainerSubscription?.estado || 'Activo'}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Expira el:</span>
                <strong>
                  {trainerSubscription?.expira_at
                    ? new Date(trainerSubscription.expira_at).toLocaleDateString('es-ES')
                    : 'Nunca (Plan Gratuito)'
                  }
                </strong>
              </div>
            </div>
            
            <div style={{ background: 'rgba(145, 182, 161, 0.05)', border: '1px solid rgba(145, 182, 161, 0.15)', borderRadius: '12px', padding: '12px', marginBottom: '20px', fontSize: '12px', color: 'rgba(255,255,255,0.85)' }}>
              {trainerSubscription?.plan === 'free' ? (
                <span>El Plan Gratuito te permite gestionar hasta 2 atletas activos simultáneamente. Actualiza para atletas ilimitados.</span>
              ) : (
                <span>¡Gracias por ser miembro Premium! Tu plan incluye atletas y auditorías ilimitadas.</span>
              )}
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                onClick={() => setShowPlanInfoModal(false)}
                className="btn btn-ghost"
                style={{ flex: 1, padding: '10px', borderRadius: '10px', fontSize: '12px', border: '1px solid rgba(255,255,255,0.1)', background: 'transparent', color: 'white', cursor: 'pointer' }}
              >
                Cerrar
              </button>
              {trainerSubscription?.plan === 'free' && (
                <button
                  onClick={() => {
                    setShowPlanInfoModal(false);
                    navigate('/trainer/config');
                  }}
                  className="btn btn-primary"
                  style={{ flex: 1, padding: '10px', borderRadius: '10px', fontSize: '12px', background: 'var(--studio-accent)', color: 'var(--studio-bg)', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px' }}
                >
                  Ver Planes
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
        
        {showAlertsHub && (
          <ErrorBoundary label="Central de Alertas">
            <Suspense fallback={<p role="status">Cargando alertas…</p>}>
              <TrainerAlertsHub
                visible
                onClose={() => setShowAlertsHub(false)}
                onOpenAthlete={handleOpenAlertAthlete}
                onOpenExercise={handleOpenAlertExercise}
              />
            </Suspense>
          </ErrorBoundary>
        )}

        <details className="studio-details" open={highlightSandbox || undefined}>
          <summary>Mi entrenamiento personal</summary>
          <p>Organiza tu propio programa y registra tus sesiones.</p>
          <button className="btn btn-primary" onClick={() => navigate(`/trainer/plan/${profile.id}`)}>Planificar Mi Rutina</button>
          <button className="btn" onClick={() => navigate('/dashboard')}>Entrar a Entrenar</button>
        </details>
        <details className="studio-details">
          <summary>Nuestra filosofía de entrenamiento</summary>
          <p>{profile.marca?.eslogan || 'Entrenamiento con intención, progreso medible y recuperación planificada.'}</p>
          {profile.filosofia?.map(pillar => <div key={pillar.id}><h3>{pillar.titulo}</h3><p>{pillar.descripcion}</p></div>)}
        </details>

        {activeSubTab === 'atletas' ? (
          <ErrorBoundary label="Tab Atletas">
            {!!nutritionWork.length && <section className="studio-details" aria-label="Dietas guardadas en este dispositivo">
              <h2>Dietas guardadas en este dispositivo</h2>
              <ul>{nutritionWork.map(entry => (
                <li key={entry.athleteId}>
                  <button type="button" className="btn btn-ghost" onClick={() => {
                    const athlete = clientes.find(item => item.id === entry.athleteId)
                      || { id: entry.athleteId, nombre: entry.athleteName, rol: 'cliente', email: '' };
                    void handleOpenNutritionModal(athlete);
                  }}>Abrir dieta de {entry.athleteName}</button>
                  {' · '}{entry.pending ? 'Pendiente de sincronizar' : 'Borrador local'}
                </li>
              ))}</ul>
            </section>}
            <TrainerClientsTab
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              filterModalidad={filterModalidad}
              setFilterModalidad={setFilterModalidad}
              setRegisterOpen={setRegisterOpen}
              loading={loading}
              filteredClientes={finalFilteredClientes}
              athleteToFocus={athleteToFocus}
              onAthleteFocused={handleAlertAthleteFocused}
              updatingVigenciaId={updatingVigenciaId}
              handleVigenciaLocalChange={handleVigenciaLocalChange}
              handleVigenciaSave={handleVigenciaSave}
              clientesRachas={clientesRachas}
              clientesLogros={clientesLogros}
              loadingIndicators={loadingIndicators}
              navigate={navigate}
              handleOpenRegisterSessionModal={handleOpenRegisterSessionModal}
              handleOpenEvolutionModal={handleOpenEvolutionModal}
              handleOpenAnthropometryModal={handleOpenAnthropometryModal}
              handleOpenNutritionModal={handleOpenNutritionModal}
              handleOpenNutritionIntake={setIntakeAthlete}
              trainerSubscription={trainerSubscription}
              trainerProfile={profile}
              showToast={showToast}
            />
          </ErrorBoundary>
        ) : (
          <ErrorBoundary label="Tab Auditoría">
            <Suspense fallback={<p role="status">Cargando auditoría…</p>}>
              <TrainerAuditsTab
                actividades={actividades}
                alertasClientes={alertasClientes}
                loadingAuditoria={loadingAuditoria}
                fetchAuditoria={fetchAuditoria}
                mostRecentSessionIds={mostRecentSessionIds}
                availableExercisesForFilter={availableExercisesForFilter}
                filasFiltradasProgresion={filasFiltradasProgresion}
                selectedAnalysisClient={selectedAnalysisClient}
                setSelectedAnalysisClient={setSelectedAnalysisClient}
                selectedAnalysisExercise={selectedAnalysisExercise}
                setSelectedAnalysisExercise={setSelectedAnalysisExercise}
                auditViewMode={auditViewMode}
                setAuditViewMode={setAuditViewMode}
                expandedActividades={expandedActividades}
                setExpandedActividades={setExpandedActividades}
                clientes={clientes}
              />
            </Suspense>
          </ErrorBoundary>
        )}
      </div>

      <ErrorBoundary label="Herramientas del entrenador">
        <Suspense fallback={<p role="status">Cargando herramienta…</p>}>
          {registerOpen !== null && (
            <RegisterClientModal
              isOpen={registerOpen}
              onClose={() => setRegisterOpen(false)}
              profile={profile}
              fetchClientes={fetchClientes}
              showToast={showToast}
              clientes={clientes}
            />
          )}

          {isRegisterSessionModalOpen !== null && (
            <RegisterSessionModal
              isOpen={isRegisterSessionModalOpen}
              onClose={() => setIsRegisterSessionModalOpen(false)}
              selectedAthleteForSession={selectedAthleteForSession}
              showToast={showToast}
              fetchAuditoria={refreshLoadedAudit}
            />
          )}

          {isEvolutionModalOpen !== null && evolutionTarget && (
            <EvolutionModal
              isOpen={isEvolutionModalOpen}
              onClose={() => setIsEvolutionModalOpen(false)}
              selectedAthleteForEvolution={evolutionTarget.athlete}
              initialExercise={evolutionTarget.exercise}
              trainerSubscription={trainerSubscription}
              profile={profile}
              showToast={showToast}
            />
          )}

          {is1RMModalOpen !== null && (
            <RMCalculatorModal
              isOpen={is1RMModalOpen}
              onClose={() => setIs1RMModalOpen(false)}
              showToast={showToast}
            />
          )}

          {isAnthropometryModalOpen && selectedAthleteForAnthropometry && (
            <AnthropometryModal
              isOpen={isAnthropometryModalOpen}
              onClose={() => setIsAnthropometryModalOpen(false)}
              atleta={selectedAthleteForAnthropometry}
              trainerProfile={profile}
              showToast={showToast}
              onOpenNutritionPlan={(atleta, valuation) => {
                setIsAnthropometryModalOpen(false);
                handleOpenNutritionModal(atleta, valuation);
              }}
            />
          )}

          {intakeAthlete && <TrainerNutritionIntakeModal key={intakeAthlete.id} athleteId={intakeAthlete.id}
            athleteName={intakeAthlete.nombre} onClose={() => setIntakeAthlete(null)} />}

          {nutritionEditor && (
            <NutritionPlannerModal
              key={nutritionEditor.athlete.id}
              isOpen
              onClose={() => setNutritionEditor(null)}
              atleta={nutritionEditor.athlete}
              initialValuation={nutritionEditor.valuation}
              trainerProfile={profile}
              showToast={showToast}
            />
          )}
        </Suspense>
      </ErrorBoundary>

      {/* Sandbox Guide Modal */}
      {showWelcomeGuide && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(5, 8, 16, 0.85)', backdropFilter: 'none',
          zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px',
          fontFamily: "'Inter', sans-serif"
        }}>
          <div style={{
            background: 'linear-gradient(135deg, #0e172a 0%, #121716 100%)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            boxShadow: 'none',
            borderRadius: '20px', maxWidth: '460px', width: '100%', padding: '30px',
            color: 'white', textAlign: 'center', position: 'relative'
          }}>
            <div style={{ fontSize: '48px', marginBottom: '16px' }}>🧪</div>
            <h2 style={{ fontSize: '20px', fontWeight: 800, margin: '0 0 10px 0', background: 'linear-gradient(to right, #91b6a1, #4facfe)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
              ¡Tu Plan de Práctica está Listo!
            </h2>
            <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.7)', lineHeight: 1.6, margin: '0 0 20px 0' }}>
              Hemos configurado un plan sandbox llamado <strong>🧪 Plan de práctica</strong>. En él pre-cargamos marcas científicas de 1RM ficticias para que puedas experimentar la prescripción del robot inteligente 🤖 de inmediato.
            </p>
            <div style={{ background: 'rgba(255, 255, 255, 0.03)', border: '1px solid rgba(255, 255, 255, 0.06)', borderRadius: '12px', padding: '14px 16px', marginBottom: '24px', textAlign: 'left' }}>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '12px', color: 'rgba(255, 255, 255, 0.8)' }}>
                <span style={{ fontSize: '14px' }}>👉</span>
                <span>
                  Baja a la sección <strong>"MI ENTRENAMIENTO PERSONAL"</strong> abajo en el dashboard y pulsa el botón <strong>"Planificar Mi Rutina"</strong>. Encontrarás las acciones dentro de Mi entrenamiento personal.
                </span>
              </div>
            </div>
            <button
              onClick={() => {
                setShowWelcomeGuide(false);
                if (profile?.id) {
                  localStorage.setItem(`evolution_sandbox_guide_v1_${profile.id}`, 'true');
                }
                // Scroll suave a la tarjeta de entrenamiento personal
                setTimeout(() => {
                  window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
                }, 100);
              }}
              style={{
                width: '100%', background: 'linear-gradient(135deg, #91b6a1 0%, #4facfe 100%)',
                color: '#000', border: 'none', borderRadius: '10px', padding: '12px',
                fontSize: '13px', fontWeight: 800, cursor: 'pointer',
                boxShadow: 'none', transition: 'transform 0.2s'
              }}
            >
              Comenzar a explorar 🚀
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default TrainerDashboard;
