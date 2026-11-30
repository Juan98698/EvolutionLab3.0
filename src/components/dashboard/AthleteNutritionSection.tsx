import { Suspense, useRef, useState } from 'react';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import type { NutritionReportBrand } from '../../types/nutrition.types';
import { ErrorBoundary } from '../common/ErrorBoundary';

const AthleteNutritionCard = lazyWithRetry(() => import('./AthleteNutritionCard'));

export function AthleteNutritionSection({ clienteId, trainerProfile }: { clienteId: string; trainerProfile: NutritionReportBrand | null }) {
  const [opened, setOpened] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);

  return (
    <section ref={sectionRef} tabIndex={-1} aria-label="Plan nutricional" className="athlete-nutrition-section">
      {opened ? (
        <ErrorBoundary label="Plan de Nutrición">
          <Suspense fallback={<p role="status">Cargando plan nutricional…</p>}>
            <AthleteNutritionCard clienteId={clienteId} trainerProfile={trainerProfile} />
          </Suspense>
        </ErrorBoundary>
      ) : (
        <div className="athlete-nutrition-entry">
          <h2>Plan nutricional y macros</h2>
          <button
            className="studio-secondary"
            type="button"
            onClick={() => {
              sectionRef.current?.focus({ preventScroll: true });
              setOpened(true);
            }}
          >
            Ver nutrición
          </button>
        </div>
      )}
    </section>
  );
}
