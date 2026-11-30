import { useEffect, useState } from 'react';
import type { WorkoutRest } from '../../lib/workoutDraft';
import { playRestTimerEndAlert } from '../../lib/workoutRestAlerts';

export function WorkoutRestTimer({ rest, onDismiss }: { rest: WorkoutRest; onDismiss: () => void }) {
  const [now, setNow] = useState(Date.now);
  const restSecondsLeft = Math.max(0, Math.ceil((rest.endsAt - now) / 1000));
  const restPct = Math.min(100, (restSecondsLeft / rest.seconds) * 100);

  useEffect(() => {
    const tick = () => {
      const time = Date.now();
      if (time >= rest.endsAt) {
        clearInterval(interval);
        document.removeEventListener('visibilitychange', tick);
        onDismiss();
        playRestTimerEndAlert(rest.type);
      } else {
        setNow(time);
      }
    };
    const interval = setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [rest, onDismiss]);

  const isTransition = rest.type === 'transition';
  const isRound = rest.type === 'round';

  let timerLabel = '⏱ Descanso';
  if (isTransition) {
    timerLabel = '🔄 Cambia ahora';
  } else if (isRound) {
    timerLabel = '⏱ Descanso de ronda';
  }

  // Con menos de 5s no da tiempo real de leer el botón antes de que
  // el timer termine solo — mejor no mostrarlo que mostrar algo que
  // no alcanza a usarse (solo color + etiqueta bastan aquí).
  const showSkipButton = !isTransition || rest.seconds >= 5;

  return (
    <div
      className="active-session-rest-timer"
      style={
        isTransition
          ? {
              background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.22) 0%, rgba(217, 119, 6, 0.28) 100%)',
              border: '1.5px solid #f59e0b',
              boxShadow: 'none',
            }
          : isRound
          ? {
              background: 'linear-gradient(135deg, rgba(145, 182, 161, 0.16) 0%, rgba(59, 130, 246, 0.22) 100%)',
              border: '1.5px solid rgba(145, 182, 161, 0.5)',
              boxShadow: 'none',
            }
          : undefined
      }
    >
      <div className="active-session-rest-track">
        <div
          className="active-session-rest-fill"
          style={{
            width: `${restPct}%`,
            ...(isTransition
              ? {
                  background: 'linear-gradient(90deg, #f59e0b, #fbbf24)',
                  boxShadow: 'none',
                  transition: 'width 0.2s linear',
                }
              : isRound
              ? {
                  background: 'linear-gradient(90deg, #91b6a1, #3b82f6)',
                  boxShadow: 'none',
                }
              : {}),
          }}
        />
      </div>
      <span
        className="active-session-rest-label"
        style={
          isTransition
            ? { color: '#fbbf24', textShadow: 'none' }
            : isRound
            ? { color: '#91b6a1', textShadow: 'none' }
            : undefined
        }
      >
        {timerLabel}: {Math.floor(restSecondsLeft / 60)}:{String(restSecondsLeft % 60).padStart(2, '0')}
      </span>
      {showSkipButton && (
        <button
          className="active-session-rest-skip"
          style={
            isTransition
              ? {
                  background: '#fbbf24',
                  color: '#1a211e',
                  border: '1px solid #f59e0b',
                  fontWeight: 900,
                  boxShadow: 'none',
                }
              : isRound
              ? {
                  background: 'rgba(145, 182, 161, 0.18)',
                  color: '#91b6a1',
                  border: '1px solid rgba(145, 182, 161, 0.5)',
                }
              : undefined
          }
          onClick={onDismiss}
        >
          {isTransition ? 'Ya estoy listo →' : 'Saltar'}
        </button>
      )}
    </div>
  );
}
