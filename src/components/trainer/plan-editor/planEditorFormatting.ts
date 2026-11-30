export const normalizeMuscleGroup = (g: string | undefined | null): string => {
  if (!g) return '';
  const norm = g.toLowerCase().trim();
  if (norm.includes('pecho') || norm.includes('chest')) return 'Pecho';
  if (norm.includes('espalda') || norm.includes('back')) return 'Espalda';
  if (norm.includes('femoral') || norm.includes('isquio') || norm.includes('isquiotibiales') || norm.includes('isquiosurles') || norm.includes('isquiosurales')) return 'Isquiosurales';
  if (norm.includes('cuad') || norm.includes('cuádriceps') || norm.includes('cuadriceps')) return 'Cuádriceps';
  if (norm.includes('glute') || norm.includes('glúteo') || norm.includes('gluteo') || norm.includes('glúteos') || norm.includes('gluteos')) return 'Glúteos';
  if (norm.includes('hombro') || norm.includes('shoulder')) return 'Hombros';
  if (norm.includes('biceps') || norm.includes('bíceps')) return 'Bíceps';
  if (norm.includes('triceps') || norm.includes('tríceps')) return 'Tríceps';
  if (norm.includes('pantorrilla') || norm.includes('pantorrillas') || norm.includes('gemelo') || norm.includes('gemelos')) return 'Pantorrillas';
  if (norm.includes('core') || norm.includes('abdomen') || norm.includes('abs') || norm.includes('abdominales')) return 'Core';
  if (norm.includes('cardio') || norm.includes('aeróbico') || norm.includes('aerobico')) return 'Cardio';

  // Fallback: capitalizar primera letra
  return g.charAt(0).toUpperCase() + g.slice(1).toLowerCase();
};

export const parsePlanQuantity = (seriesStr: string | undefined): number => {
  if (!seriesStr) return 0;
  const cleanStr = seriesStr.trim();
  if (!cleanStr) return 0;
  const rangeMatch = cleanStr.match(/^(\d+)\s*-\s*(\d+)$/);
  if (rangeMatch) {
    const min = parseInt(rangeMatch[1], 10);
    const max = parseInt(rangeMatch[2], 10);
    return (min + max) / 2;
  }
  const singleMatch = cleanStr.match(/^(\d+)/);
  if (singleMatch) {
    return parseInt(singleMatch[1], 10);
  }
  return 0;
};
