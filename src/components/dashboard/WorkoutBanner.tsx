import React, { useMemo } from 'react';
import { TrainingDay } from '../../types/database.types';
import { StudioRings } from '../common/StudioArtwork';

interface WorkoutBannerProps {
  /** Mapeo de días de la semana (0=Dom..6=Sáb) a índice del día de entrenamiento (-1 = descanso) */
  weekdayMapping: Record<string, number>;
  /** Lista de días de entrenamiento con sus ejercicios */
  trainingDays: TrainingDay[];
  /** Fecha de inicio del plan (ISO string YYYY-MM-DD) */
  startDate?: string;
  /** Callback cuando el atleta hace clic en "Ver ejercicios" */
  onScrollToDay?: (dayIndex: number) => void;
  onStartSession?: () => void;
}

const DIAS_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/**
 * Banner inteligente "Tu entrenamiento de hoy".
 * 
 * Determina automáticamente si hoy es un día de entrenamiento o de descanso
 * usando el weekdayMapping del plan, muestra el nombre del día y el ciclo actual.
 */
export const WorkoutBanner: React.FC<WorkoutBannerProps> = ({
  weekdayMapping,
  trainingDays,
  startDate,
  onScrollToDay,
  onStartSession,
}) => {
  const bannerData = useMemo(() => {
    // Verificar si hay algún día configurado de forma segura
    const hasConfig = weekdayMapping ? Object.values(weekdayMapping).some(v => Number(v) !== -1) : false;
    if (!trainingDays.length) return null;

    const hoy = new Date();
    const diaSemana = hoy.getDay();
    const diaIndex = !hasConfig ? 0 : (weekdayMapping && weekdayMapping[String(diaSemana)] !== undefined) ? Number(weekdayMapping[String(diaSemana)]) : -1;

    // Formatear la fecha de hoy
    const hoyStr = hoy.toLocaleDateString('es-ES', {
      weekday: 'long',
      day: 'numeric',
      month: 'long'
    });

    // Calcular semana del ciclo
    let cicloStr = '';
    if (startDate) {
      const start = new Date(startDate + 'T00:00:00');
      if (!isNaN(start.getTime())) {
        const diffDays = Math.floor((hoy.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
        if (diffDays >= 0) {
          const semana = Math.floor(diffDays / 7) + 1;
          cicloStr = `Semana ${semana} · ${diffDays + 1} días desde el inicio`;
        }
      }
    }

    // Obtener nombre del día
    const getDayName = (idx: number): string => {
      if (trainingDays && trainingDays[idx]) return trainingDays[idx].name;
      return `Día ${idx + 1}`;
    };

    if (diaIndex === -1) {
      // Día de descanso — buscar próximo entrenamiento
      let nextInfo = '';
      for (let i = 1; i <= 7; i++) {
        const nextDow = (diaSemana + i) % 7;
        const nextIdx = (weekdayMapping && weekdayMapping[String(nextDow)] !== undefined) ? Number(weekdayMapping[String(nextDow)]) : -1;
        if (nextIdx !== -1) {
          const nextName = getDayName(nextIdx);
          const nextDia = DIAS_SEMANA[nextDow];
          nextInfo = `Próximo: ${nextName} (${nextDia})`;
          break;
        }
      }

      return {
        hasConfig,
        isRestDay: true,
        hoyStr,
        cicloStr,
        nextInfo,
        dayName: '',
        diaIndex: -1
      };
    }

    return {
      hasConfig,
      isRestDay: false,
      hoyStr,
      cicloStr,
      nextInfo: '',
      dayName: getDayName(diaIndex),
      diaIndex
    };
  }, [weekdayMapping, trainingDays, startDate]);

  if (!bannerData) return null;

  const exerciseCount = trainingDays[bannerData.diaIndex]?.exercises?.length || 0;
  return (
    <section className={`today-banner studio-session-hero${bannerData.isRestDay ? ' rest-day' : ''}`} aria-labelledby="studio-next-session-title">
      <StudioRings />
      <div className="studio-session-content">
        <p className="studio-eyebrow">{bannerData.isRestDay ? 'Recupera para seguir avanzando' : bannerData.hasConfig ? 'Tu entrenamiento de hoy' : 'Tu próxima sesión'}</p>
        <h2 id="studio-next-session-title">{bannerData.isRestDay ? 'Hoy también cuenta descansar.' : bannerData.dayName}</h2>
        <p className="studio-session-meta">{bannerData.isRestDay ? bannerData.nextInfo || 'Retoma tu plan cuando estés listo.' : `${exerciseCount} ${exerciseCount === 1 ? 'ejercicio' : 'ejercicios'} · A tu ritmo`}</p>
        {bannerData.cicloStr && <p className="studio-session-cycle">{bannerData.cicloStr}</p>}
        <div className="studio-session-actions">
          {onStartSession && <button id="start-session-btn" className="studio-primary studio-session-cta" type="button" onClick={onStartSession}>
            {bannerData.isRestDay ? 'Elegir entrenamiento' : 'Entrenar ahora'} <span aria-hidden="true">↗</span>
          </button>}
          {!bannerData.isRestDay && onScrollToDay && <button className="studio-text-button" type="button" onClick={() => onScrollToDay(bannerData.diaIndex)}>Ver ejercicios <span aria-hidden="true">→</span></button>}
        </div>
        <p className="studio-session-date">{bannerData.hoyStr}</p>
      </div>
    </section>
  );
};

export default WorkoutBanner;
