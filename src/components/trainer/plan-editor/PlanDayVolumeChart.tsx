import { useMemo } from 'react';
import type { ChartOptions } from 'chart.js';
import {
  Chart as ChartJS,
  RadialLinearScale,
  ArcElement,
  Tooltip as ChartTooltipPlugin,
  Legend as ChartLegendPlugin,
  PointElement as ChartPointElement,
  LineElement as ChartLineElement,
  Filler as ChartFiller,
} from 'chart.js';
import { Radar } from 'react-chartjs-2';
import { isFunctionalExercise } from '../../../lib/exerciseUtils';
import type { TrainingDay } from '../../../types/database.types';
import { normalizeMuscleGroup } from '../../../lib/planEditing';
import { parsePlanQuantity } from './planEditorFormatting';

ChartJS.register(RadialLinearScale, ArcElement, ChartTooltipPlugin, ChartLegendPlugin, ChartPointElement, ChartLineElement, ChartFiller);

export default function PlanDayVolumeChart({ day: { exercises } }: { day: TrainingDay }) {
  const activeDayVolumeData = useMemo(() => {
    const volumeMap: Record<string, number> = {
      'Pecho': 0,
      'Espalda': 0,
      'Cuádriceps': 0,
      'Isquiosurales': 0,
      'Hombros': 0,
      'Bíceps': 0,
      'Tríceps': 0,
      'Core': 0,
      'Glúteos': 0,
      'Pantorrillas': 0,
      'Cardio': 0
    };

    for (const exercise of exercises) {
      if (isFunctionalExercise(exercise)) continue;
      const group = normalizeMuscleGroup(exercise.grupo_muscular);
      if (volumeMap[group] !== undefined) {
        const series = exercise.variables?.['series de trabajo'] || exercise.variables?.series;
        volumeMap[group] += parsePlanQuantity(series);
      }
    }

    return volumeMap;
  }, [exercises]);

  const totalActiveDayVolume = useMemo(() => {
    return Object.values(activeDayVolumeData).reduce((sum, val) => sum + val, 0);
  }, [activeDayVolumeData]);

  const volumeSummaryStats = useMemo(() => {
    const maxVal = Math.max(...Object.values(activeDayVolumeData), 1);
    const list = Object.entries(activeDayVolumeData)
      .filter(([_, val]) => val > 0)
      .sort((a, b) => b[1] - a[1]);
    return { list, maxVal };
  }, [activeDayVolumeData]);

  // Configurar datos del Radar Chart
  const radarChartData = useMemo(() => {
    const labels = Object.keys(activeDayVolumeData);
    const data = Object.values(activeDayVolumeData);

    return {
      labels,
      datasets: [
        {
          label: 'Series Efectivas',
          data,
          backgroundColor: 'rgba(255, 126, 46, 0.2)', // Naranja traslúcido
          borderColor: '#ff7e2e',                     // Naranja
          borderWidth: 2,
          pointBackgroundColor: '#ff7e2e',
          pointBorderColor: '#fff',
          pointHoverBackgroundColor: '#fff',
          pointHoverBorderColor: '#ff7e2e',
        }
      ]
    };
  }, [activeDayVolumeData]);

  // Opciones del Radar Chart
  const radarChartOptions = useMemo<ChartOptions<'radar'>>(() => ({
    responsive: true,
    maintainAspectRatio: false,
    scales: {
      r: {
        angleLines: {
          color: 'rgba(255, 255, 255, 0.1)',
        },
        grid: {
          color: 'rgba(255, 255, 255, 0.08)',
        },
        pointLabels: {
          color: 'rgba(255, 255, 255, 0.7)',
          font: {
            family: "'Inter', sans-serif",
            size: 10,
          },
        },
        ticks: {
          color: '#a4b0a8',
          backdropColor: 'transparent',
          font: {
            size: 9,
          },
          stepSize: 2,
        },
        suggestedMin: 0,
        suggestedMax: 10,
      },
    },
    plugins: {
      legend: {
        display: false,
      },
      tooltip: {
        backgroundColor: '#1a211e',
        titleColor: '#ff7e2e',
        bodyColor: '#fff',
        borderColor: 'rgba(255, 255, 255, 0.1)',
        borderWidth: 1,
        titleFont: {
          family: "'Inter', sans-serif",
          weight: 'bold',
        },
        bodyFont: {
          family: 'inherit',
        },
        callbacks: {
          label: context => ` ${context.raw} series efectivas`,
        },
      },
    },
  }), []);


  return (
    <div style={{
      background: 'rgba(255, 255, 255, 0.02)',
      border: '1px solid rgba(255, 255, 255, 0.06)',
      borderRadius: '16px',
      padding: '20px',
      marginBottom: '20px',
      backdropFilter: 'none',
      WebkitBackdropFilter: 'none',
      boxShadow: 'none',
      animation: 'fadeIn 0.25s ease'
    }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: '24px' }}>
        {/* Gráfico Radar */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '260px', background: 'rgba(0,0,0,0.15)', borderRadius: '12px', padding: '12px', border: '1px solid rgba(255, 255, 255, 0.04)' }}>
          {totalActiveDayVolume > 0 ? (
            <div style={{ position: 'relative', width: '100%', height: '250px' }}>
              <Radar data={radarChartData} options={radarChartOptions} />
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: '20px', color: '#a4b0a8' }}>
              <div style={{ fontSize: '28px', marginBottom: '8px' }}>📊</div>
              <div style={{ fontSize: '12px', fontFamily: "'Inter', sans-serif", fontWeight: 700, color: 'var(--theme-primary)', letterSpacing: '0' }}>SIN VOLUMEN PROGRAMADO</div>
              <p style={{ fontSize: '12px', margin: '6px 0 0 0', color: 'rgba(255,255,255,0.25)', lineHeight: '1.4' }}>
                Asigna grupos musculares y series de trabajo a tus ejercicios para ver la distribución de volumen en tiempo real.
              </p>
            </div>
          )}
        </div>

        {/* Resumen Detallado */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', justifyContent: 'center' }}>
          <div>
            <h4 style={{ margin: 0, fontSize: '12px', fontFamily: "'Inter', sans-serif", color: 'var(--theme-primary)', letterSpacing: '0', fontWeight: 700 }}>
              DISTRIBUCIÓN DE VOLUMEN POR GRUPO MUSCULAR
            </h4>
            <div style={{ fontSize: '12px', color: '#a4b0a8', marginTop: '2px' }}>
              Basado en {totalActiveDayVolume} series de trabajo totales en este día.
            </div>
          </div>

          {volumeSummaryStats.list.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '180px', overflowY: 'auto', paddingRight: '6px' }}>
              {volumeSummaryStats.list.map(([gm, val]) => {
                const percentage = (val / volumeSummaryStats.maxVal) * 100;
                return (
                  <div key={gm} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                      <span style={{ fontWeight: 600, color: 'rgba(255,255,255,0.85)' }}>{gm}</span>
                      <span style={{ fontFamily: "'Inter', sans-serif", fontWeight: 700, color: '#ff7e2e' }}>{val} series</span>
                    </div>
                    <div style={{ width: '100%', height: '6px', background: 'rgba(255,255,255,0.06)', borderRadius: '3px', overflow: 'hidden' }}>
                      <div style={{ width: `${percentage}%`, height: '100%', background: 'linear-gradient(90deg, #ff7e2e, #ff9a52)', borderRadius: '3px' }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p style={{ fontSize: '12px', color: '#a4b0a8', margin: 0, lineHeight: '1.4' }}>
              No hay series efectivas asignadas a ningún grupo muscular. Por favor, especifica el grupo muscular y el número de series en las tarjetas de los ejercicios de abajo.
            </p>
          )}

          <div style={{ marginTop: '6px', padding: '10px 12px', background: 'rgba(255,126,46,0.05)', border: '1px solid rgba(255,126,46,0.15)', borderRadius: '10px', display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
            <span style={{ fontSize: '14px', color: '#ff7e2e', lineHeight: 1 }}>💡</span>
            <div style={{ fontSize: '12px', color: '#a4b0a8', lineHeight: '1.4' }}>
              <strong>Consejo científico:</strong> Un volumen balanceado previene asimetrías de fuerza y postura. Procura emparejar el volumen de empuje vertical/horizontal con tracciones similares para hombros sanos.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
