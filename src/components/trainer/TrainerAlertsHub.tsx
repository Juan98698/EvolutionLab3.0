import React, { useState, useEffect, useId, useMemo } from 'react';
import { useSupabase } from '../../context/SupabaseContext';
import { useModalA11y } from '../../hooks/useModalA11y';
import { fetchTrainerAlerts } from '../../lib/trainerAlerts';
import type { ClientAlert } from '../../lib/trainerAlerts';

const sessionDate = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeZone: 'UTC' });

interface TrainerAlertsHubProps {
  visible: boolean;
  onClose: () => void;
}

const ALERT_PRIORITY: Record<string, number> = {
  error: 0,
  warning: 1,
  success: 2,
  info: 3,
};

const ALERT_COLORS: Record<string, { bg: string; border: string; text: string; icon: string }> = {
  error: { bg: 'rgba(239, 68, 68, 0.1)', border: 'rgba(239, 68, 68, 0.25)', text: '#f87171', icon: '🔴' },
  warning: { bg: 'rgba(245, 158, 11, 0.1)', border: 'rgba(245, 158, 11, 0.25)', text: '#fbbf24', icon: '🟡' },
  success: { bg: 'rgba(16, 185, 129, 0.1)', border: 'rgba(16, 185, 129, 0.25)', text: '#34d399', icon: '🟢' },
  info: { bg: 'rgba(99, 102, 241, 0.1)', border: 'rgba(99, 102, 241, 0.25)', text: '#a5b4fc', icon: '🔵' },
};

export const TrainerAlertsHub: React.FC<TrainerAlertsHubProps> = ({ visible, onClose }) => {
  const { user } = useSupabase();
  const trainerId = user?.id;
  const titleId = useId();
  const dialogRef = useModalA11y({ isOpen: visible, onClose, preventScroll: true });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [clientAlerts, setClientAlerts] = useState<ClientAlert[]>([]);
  const [filterType, setFilterType] = useState<'todos' | 'criticos' | 'inactivos' | 'positivos'>('todos');

  useEffect(() => {
    if (!visible || !trainerId) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(false);
    setClientAlerts([]);

    const load = async () => {
      try {
        const alerts = await fetchTrainerAlerts(trainerId, controller.signal);
        if (controller.signal.aborted) return;
        alerts.sort((a, b) => {
          const aCritical = a.alertas.filter(n => n.tipo === 'error' || n.tipo === 'warning').length;
          const bCritical = b.alertas.filter(n => n.tipo === 'error' || n.tipo === 'warning').length;
          return bCritical - aCritical || b.diasInactivo - a.diasInactivo;
        });
        setClientAlerts(alerts);
      } catch (err) {
        if (controller.signal.aborted) return;
        console.error('Error al cargar alertas:', err);
        setLoadError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    void load();
    return () => controller.abort();
  }, [visible, trainerId]);

  const filteredAlerts = useMemo(() => {
    switch (filterType) {
      case 'criticos':
        return clientAlerts.filter(
          (c) => c.alertas.some((a) => a.tipo === 'error' || a.tipo === 'warning') || c.diasInactivo > 14
        );
      case 'inactivos':
        return clientAlerts.filter((c) => c.diasInactivo > 7 || c.totalSesiones === 0);
      case 'positivos':
        return clientAlerts.filter((c) => c.alertas.some((a) => a.tipo === 'success'));
      default:
        return clientAlerts;
    }
  }, [clientAlerts, filterType]);

  const stats = useMemo(() => {
    const criticos = clientAlerts.filter(
      (c) => c.alertas.some((a) => a.tipo === 'error' || a.tipo === 'warning')
    ).length;
    const inactivos = clientAlerts.filter((c) => c.diasInactivo > 7).length;
    const enRacha = clientAlerts.filter((c) => c.alertas.some((a) => a.tipo === 'success')).length;
    return { criticos, inactivos, enRacha, total: clientAlerts.length };
  }, [clientAlerts]);

  if (!visible) return null;

  return (
    <div
      className="modal-overlay modal-overlay-enter open"
      style={{
        display: 'flex', justifyContent: 'center', alignItems: 'flex-start',
        zIndex: 99999, backdropFilter: 'none', paddingTop: '40px',
      }}
    >
      <div
        className="modal-box modal-enter"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{
          maxWidth: '700px', width: '95%', maxHeight: '85vh',
          overflowY: 'auto', border: '1px solid var(--theme-border)',
          boxShadow: 'none',
          background: 'var(--theme-card-bg)',
          backdropFilter: 'none', WebkitBackdropFilter: 'none',
          borderRadius: '18px', padding: '0',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '20px 24px', borderBottom: '1px solid var(--theme-border)',
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            position: 'sticky', top: 0, background: 'var(--theme-card-bg)', zIndex: 1,
            backdropFilter: 'none', WebkitBackdropFilter: 'none',
            borderRadius: '18px 18px 0 0',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px', height: '36px', borderRadius: '10px',
                background: 'linear-gradient(135deg, #ef4444, #f97316)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                boxShadow: 'none',
              }}
            >
              <span style={{ fontSize: '18px' }}>📊</span>
            </div>
            <div>
              <h3 id={titleId} style={{ margin: 0, fontFamily: "'Inter', sans-serif", fontSize: '13px', fontWeight: 800, letterSpacing: '0', color: 'white' }}>
                HUB DE ALERTAS
              </h3>
              <div style={{ fontSize: '12px', color: '#a4b0a8', marginTop: '1px' }}>
                Estado de sobrecarga de todos tus atletas
              </div>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cerrar alertas del equipo"
            onClick={onClose}
            style={{
              background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.1)',
              borderRadius: '8px', color: '#a4b0a8', padding: '6px 10px',
              cursor: 'pointer', fontSize: '14px',
            }}
          >
            ✕
          </button>
        </div>

        {/* Stats Summary */}
        <div style={{ padding: '16px 24px', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
          {[
            { label: 'Total', value: stats.total, color: '#a4b0a8', bg: 'rgba(148,163,184,0.08)' },
            { label: 'Cr\u00edticos', value: stats.criticos, color: '#f87171', bg: 'rgba(239,68,68,0.08)' },
            { label: 'Inactivos', value: stats.inactivos, color: '#fbbf24', bg: 'rgba(245,158,11,0.08)' },
            { label: 'En racha', value: stats.enRacha, color: '#34d399', bg: 'rgba(16,185,129,0.08)' },
          ].map((s) => (
            <div
              key={s.label}
              style={{
                background: s.bg, borderRadius: '10px', padding: '12px', textAlign: 'center',
                border: `1px solid ${s.color}20`,
              }}
            >
              <div style={{ fontSize: '20px', fontWeight: 800, fontFamily: "'Inter', sans-serif", color: s.color }}>
                {s.value}
              </div>
              <div style={{ fontSize: '12px', color: '#a4b0a8', fontWeight: 600, letterSpacing: '0', marginTop: '2px' }}>
                {s.label}
              </div>
            </div>
          ))}
        </div>

        {/* Filter Tabs */}
        <div style={{ padding: '0 24px 12px', display: 'flex', gap: '4px', background: 'transparent' }}>
          {([
            { key: 'todos' as const, label: 'Todos' },
            { key: 'criticos' as const, label: 'Cr\u00edticos' },
            { key: 'inactivos' as const, label: 'Inactivos' },
            { key: 'positivos' as const, label: 'En racha' },
          ]).map((f) => (
            <button
              key={f.key}
              onClick={() => setFilterType(f.key)}
              style={{
                fontSize: '12px', padding: '6px 12px', borderRadius: '6px',
                border: 'none', cursor: 'pointer', fontFamily: "'Inter', sans-serif",
                fontWeight: filterType === f.key ? 700 : 500,
                background: filterType === f.key ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.03)',
                color: filterType === f.key ? 'white' : '#a4b0a8',
                transition: 'all 0.2s',
              }}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div style={{ padding: '0 24px 24px' }}>
          {loading ? (
            <div style={{ textAlign: 'center', padding: '40px', color: '#a4b0a8', fontFamily: "'Inter', sans-serif", fontSize: '12px' }}>
              Analizando atletas...
            </div>
          ) : loadError ? (
            <div role="alert" style={{ textAlign: 'center', padding: '40px', color: '#fca5a5', fontSize: '12px' }}>
              No se pudo consultar la actividad. Vuelve a abrir las alertas para reintentar.
            </div>
          ) : filteredAlerts.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px', color: '#a4b0a8', fontSize: '12px' }}>
              No hay alertas con el filtro actual.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {filteredAlerts.map((client) => {
                const criticalCount = client.alertas.filter((a) => a.tipo === 'error' || a.tipo === 'warning').length;
                const positiveCount = client.alertas.filter((a) => a.tipo === 'success').length;
                const isInactive = client.diasInactivo > 7;
                const latest = client.ultimaSesion;

                return (
                  <div
                    key={client.clienteId}
                    style={{
                      background: 'var(--theme-card-bg)',
                      border: `1px solid ${criticalCount > 0 ? 'rgba(239, 68, 68, 0.35)' : isInactive ? 'rgba(245, 158, 11, 0.3)' : 'var(--theme-border)'}`,
                      borderRadius: '12px', padding: '16px', transition: 'all 0.2s',
                      backdropFilter: 'none', WebkitBackdropFilter: 'none',
                    }}
                  >
                    {/* Client header */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: client.alertas.length > 0 ? '10px' : '0' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div
                          style={{
                            width: '28px', height: '28px', borderRadius: '50%',
                            background: criticalCount > 0 ? 'rgba(239,68,68,0.15)' : positiveCount > 0 ? 'rgba(16,185,129,0.15)' : 'rgba(148,163,184,0.1)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            fontSize: '12px', fontWeight: 700,
                            color: criticalCount > 0 ? '#f87171' : positiveCount > 0 ? '#34d399' : '#a4b0a8',
                            border: `1px solid ${criticalCount > 0 ? 'rgba(239,68,68,0.3)' : positiveCount > 0 ? 'rgba(16,185,129,0.3)' : 'rgba(148,163,184,0.15)'}`,
                          }}
                        >
                          {client.clienteNombre.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <div style={{ fontSize: '12px', fontWeight: 700, color: 'white' }}>{client.clienteNombre}</div>
                          <div style={{ fontSize: '12px', color: '#a4b0a8', marginTop: '1px' }}>
                            {!latest
                              ? 'Sin sesiones registradas'
                              : <>
                                {client.totalSesiones} {client.totalSesiones === 1 ? 'sesión' : 'sesiones'} · {client.diasInactivo === 0 ? 'Activo hoy' : `Hace ${client.diasInactivo}d`}
                                {' · Última sesión: '}
                                <time dateTime={latest}>{sessionDate.format(new Date(latest))}</time>
                              </>}
                          </div>
                        </div>
                      </div>

                      {/* Status badges */}
                      <div style={{ display: 'flex', gap: '4px' }}>
                        {criticalCount > 0 && (
                          <span style={{ fontSize: '12px', padding: '3px 8px', borderRadius: '10px', background: 'rgba(239,68,68,0.12)', color: '#f87171', fontWeight: 700 }}>
                            {criticalCount} alerta{criticalCount > 1 ? 's' : ''}
                          </span>
                        )}
                        {isInactive && (
                          <span style={{ fontSize: '12px', padding: '3px 8px', borderRadius: '10px', background: 'rgba(245,158,11,0.12)', color: '#fbbf24', fontWeight: 700 }}>
                            Inactivo
                          </span>
                        )}
                        {positiveCount > 0 && !criticalCount && (
                          <span style={{ fontSize: '12px', padding: '3px 8px', borderRadius: '10px', background: 'rgba(16,185,129,0.12)', color: '#34d399', fontWeight: 700 }}>
                            En racha
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Alert details (top 3) */}
                    {client.alertas.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {client.alertas
                          .slice()
                          .sort((a, b) => (ALERT_PRIORITY[a.tipo] ?? 3) - (ALERT_PRIORITY[b.tipo] ?? 3))
                          .slice(0, 3)
                          .map((alerta, i) => {
                            const style = ALERT_COLORS[alerta.tipo] || ALERT_COLORS.info;
                            return (
                              <div
                                key={`${alerta.id}-${i}`}
                                style={{
                                  display: 'flex', alignItems: 'center', gap: '8px',
                                  padding: '6px 10px', borderRadius: '8px',
                                  background: style.bg, fontSize: '12px',
                                }}
                              >
                                <span style={{ fontSize: '12px' }}>{style.icon}</span>
                                <span style={{ color: style.text, fontWeight: 600 }}>{alerta.ejercicio}:</span>
                                <span style={{ color: '#a4b0a8', flex: 1 }}>{alerta.mensaje.substring(0, 80)}{alerta.mensaje.length > 80 ? '...' : ''}</span>
                              </div>
                            );
                          })}
                        {client.alertas.length > 3 && (
                          <div style={{ fontSize: '12px', color: '#a4b0a8', textAlign: 'right', paddingRight: '10px' }}>
                            +{client.alertas.length - 3} alertas m{'\u00e1'}s
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default TrainerAlertsHub;
