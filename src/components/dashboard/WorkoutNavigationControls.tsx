interface Props {
  isFirst: boolean;
  isLast: boolean;
  saving: boolean;
  finishDisabled: boolean;
  onPrevious: () => void;
  onNext: () => void;
  onFinish: () => void;
}

export function WorkoutNavigationControls({ isFirst, isLast, saving, finishDisabled, onPrevious, onNext, onFinish }: Props) {
  return (
    <div className="active-session-bottom-nav">
      <button type="button" className="active-session-nav-btn" onClick={onPrevious} disabled={isFirst} aria-label="Ejercicio anterior">
        ← Anterior
      </button>
      {isLast ? (
        <button type="button" className="active-session-finish-btn" onClick={onFinish} disabled={finishDisabled}>
          {saving ? 'Guardando...' : '✅ Finalizar sesión'}
        </button>
      ) : (
        <button type="button" className="active-session-nav-btn primary" onClick={onNext} aria-label="Siguiente ejercicio">
          Siguiente →
        </button>
      )}
    </div>
  );
}
