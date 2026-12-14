import { createPortal } from 'react-dom';
import { useModalA11y } from '../../hooks/useModalA11y';
import { DELOAD_PENDING_LABEL, type AthletePlanNotice } from '../../hooks/useAthletePlan';

const decisionMessages = {
  approve: 'Tu entrenador aprobó y aplicó la descarga.',
  edit: 'Tu entrenador editó las series y aplicó la descarga.',
  keep: 'Tu entrenador mantuvo las series de tu plan.',
};

export function AthletePlanNoticeDialog({ notice, onClose }: {
  notice: AthletePlanNotice;
  onClose: () => void;
}) {
  const dialogRef = useModalA11y({ isOpen: true, onClose });
  const reviews = notice.kind === 'deload' ? notice.reviews : [];
  const title = notice.kind === 'update' ? 'Tu plan se ha actualizado'
    : reviews.length === 0 ? DELOAD_PENDING_LABEL
    : reviews.length > 1 ? 'Descargas revisadas'
    : reviews[0].decision === 'keep' ? 'Plan mantenido' : 'Descarga aplicada';

  return createPortal(
    <div style={{
      position: 'fixed', inset: 0, zIndex: 999999, background: 'rgba(0,0,0,.85)',
      display: 'grid', gridTemplateRows: 'minmax(0, 1fr)', placeItems: 'center', padding: '1rem',
    }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="athlete-plan-notice-title" tabIndex={-1} style={{
        boxSizing: 'border-box', width: 'min(100%, 26rem)', maxHeight: '100%', minHeight: 0, overflowY: 'auto',
        background: 'var(--theme-card-bg, #19221e)', border: '1px solid var(--theme-border, #657a70)',
        borderRadius: '1rem', color: 'var(--studio-text, #fff)', padding: '1.25rem',
        lineHeight: 1.5, overflowWrap: 'anywhere',
      }}>
        <h2 id="athlete-plan-notice-title" style={{ fontSize: '1.15rem', margin: '0 0 .75rem' }}>{title}</h2>
        {notice.kind === 'update' ? (
          <p>Consulta tu rutina para ver la prescripción vigente.</p>
        ) : (
          <>
            {reviews.map(review => (
              <div key={review.proposalId} style={{ marginBottom: '.75rem' }}>
                <strong>{decisionMessages[review.decision]}</strong>
                <p style={{ margin: '.25rem 0' }}>{review.reason}</p>
              </div>
            ))}
            {notice.pendingReasons.length > 0 && (
              <div>
                {reviews.length > 0 && <h3 style={{ fontSize: '1rem' }}>{DELOAD_PENDING_LABEL}</h3>}
                {notice.pendingReasons.map(reason => <p key={reason} style={{ margin: '.25rem 0' }}>{reason}</p>)}
                <p>Las series vigentes se conservan hasta que tu entrenador guarde la decisión.</p>
              </div>
            )}
          </>
        )}
        <button type="button" className="btn btn-primary" onClick={onClose} style={{ width: '100%', minHeight: '44px', marginTop: '.75rem' }}>
          Entendido
        </button>
      </div>
    </div>,
    document.body,
  );
}
