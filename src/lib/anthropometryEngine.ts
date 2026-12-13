/**
 * anthropometryEngine.ts
 *
 * Motor científico para valoraciones antropométricas, composición corporal (4 masas),
 * Somatotipo de Heath-Carter (Endomorfia, Mesomorfia, Ectomorfia), gasto calórico basal/total,
 * prescripción de macronutrientes y clasificaciones normativas (OMS, ACE).
 */

import {
  ValoracionAntropometrica,
  PlieguesCutaneos,
  PerimetrosCorporales,
  DiametrosOseos,
  SomatotipoResult,
  MacroDistribution,
} from '../types/database.types';

// ---------------------------------------------------------------------------
// 1. Clasificación IMC (Organización Mundial de la Salud - OMS)
// ---------------------------------------------------------------------------

export interface IMCClassification {
  imc: number;
  categoria: string;
  rangoStr: string;
}

export function calculateBMI(pesoKg: number, estaturaCm: number): IMCClassification {
  if (pesoKg <= 0 || estaturaCm <= 0) {
    return { imc: 0, categoria: 'No determinado', rangoStr: 'N/A' };
  }
  const estaturaM = estaturaCm / 100;
  const imc = Math.round((pesoKg / (estaturaM * estaturaM)) * 10) / 10;

  let categoria = 'Normal';
  let rangoStr = '18.5 – 24.9 kg/m²';

  if (imc < 18.5) {
    categoria = 'Bajo peso';
    rangoStr = '< 18.5 kg/m²';
  } else if (imc >= 18.5 && imc <= 24.9) {
    categoria = 'Normal';
    rangoStr = '18.5 – 24.9 kg/m²';
  } else if (imc >= 25.0 && imc <= 29.9) {
    categoria = 'Sobrepeso';
    rangoStr = '25.0 – 29.9 kg/m²';
  } else if (imc >= 30.0 && imc <= 34.9) {
    categoria = 'Obesidad grado I';
    rangoStr = '30.0 – 34.9 kg/m²';
  } else if (imc >= 35.0 && imc <= 39.9) {
    categoria = 'Obesidad grado II';
    rangoStr = '35.0 – 39.9 kg/m²';
  } else {
    categoria = 'Obesidad grado III';
    rangoStr = '≥ 40.0 kg/m²';
  }

  return { imc, categoria, rangoStr };
}

// ---------------------------------------------------------------------------
// 1.5. Clasificación de Riesgo Cardiometabólico y Salud Visceral (ALAD / IDF / ATP III)
// ---------------------------------------------------------------------------

export interface CardiometabolicRiskResult {
  cintura: number;
  cinturaRegistrada: boolean;
  whtr: number;
  whtrAlerta: boolean;
  icc: number | null;
  categoria: 'Óptimo / Bajo Riesgo' | 'Riesgo Elevado (ALAD / IDF / WHtR)' | 'Riesgo Muy Elevado (ATP III / OMS)' | 'No determinado (Sin datos de cintura)';
  nivelRiesgo: 'bajo' | 'moderado' | 'alto' | 'indeterminado';
  whtrCategoria: 'Óptimo (< 0.50)' | 'Elevado (≥ 0.50)' | 'No determinado';
  iccCategoria: 'Androide / Manzana (Alto Riesgo)' | 'Ginoide / Periférico (Riesgo Bajo)' | 'No determinado';
  rangoStr: string;
  diagnosticoText: string;
}

export function calculateCardiometabolicRisk(
  cinturaCm: number | undefined | null,
  caderaCm: number | undefined | null,
  estaturaCm: number | undefined | null,
  genero: string = 'masculino',
  nombreAtleta: string = 'Atleta',
  metodo: string = 'ISAK'
): CardiometabolicRiskResult {
  const isFemale = (genero || '').toLowerCase() === 'femenino';
  const cintura = Math.max(0, Math.round((cinturaCm || 0) * 10) / 10);
  const estatura = Math.max(0, Math.round((estaturaCm || 0) * 10) / 10);
  const cadera = (caderaCm != null && caderaCm > 0) ? Math.round(caderaCm * 10) / 10 : null;

  if (!cintura || cintura <= 0) {
    return {
      cintura: 0,
      cinturaRegistrada: false,
      whtr: 0,
      whtrAlerta: false,
      icc: null,
      categoria: 'No determinado (Sin datos de cintura)',
      nivelRiesgo: 'indeterminado',
      whtrCategoria: 'No determinado',
      iccCategoria: 'No determinado',
      rangoStr: 'Sin registrar',
      diagnosticoText: `${nombreAtleta}, no se ha registrado el perímetro de cintura en esta valoración antropométrica. Por favor incluye la medida de cintura para calcular los marcadores de riesgo cardiometabólico y salud visceral (ALAD/IDF y NCEP-ATP III).`,
    };
  }

  const whtr = (cintura > 0 && estatura > 0) ? Math.round((cintura / estatura) * 100) / 100 : 0;
  const whtrAlerta = whtr >= 0.50;
  const whtrCategoria = whtrAlerta ? 'Elevado (≥ 0.50)' : 'Óptimo (< 0.50)';

  let icc: number | null = null;
  let iccCategoria: 'Androide / Manzana (Alto Riesgo)' | 'Ginoide / Periférico (Riesgo Bajo)' | 'No determinado' = 'No determinado';

  if (cadera && cadera > 0 && cintura > 0) {
    icc = Math.round((cintura / cadera) * 100) / 100;
    const iccThreshold = isFemale ? 0.85 : 0.90;
    iccCategoria = icc > iccThreshold ? 'Androide / Manzana (Alto Riesgo)' : 'Ginoide / Periférico (Riesgo Bajo)';
  }

  const limitElevado = isFemale ? 80 : 90;
  const limitMuyElevado = isFemale ? 88 : 102;

  let categoria: 'Óptimo / Bajo Riesgo' | 'Riesgo Elevado (ALAD / IDF / WHtR)' | 'Riesgo Muy Elevado (ATP III / OMS)';
  let nivelRiesgo: 'bajo' | 'moderado' | 'alto';
  let rangoStr: string;

  if (cintura >= limitMuyElevado) {
    categoria = 'Riesgo Muy Elevado (ATP III / OMS)';
    nivelRiesgo = 'alto';
    rangoStr = isFemale ? '≥ 88.0 cm (ATP III / OMS)' : '≥ 102.0 cm (ATP III / OMS)';
  } else if (cintura >= limitElevado || whtrAlerta) {
    categoria = 'Riesgo Elevado (ALAD / IDF / WHtR)';
    nivelRiesgo = 'moderado';
    rangoStr = isFemale ? '80.0 – 87.9 cm (ALAD/IDF) o WHtR ≥ 0.50' : '90.0 – 101.9 cm (ALAD/IDF) o WHtR ≥ 0.50';
  } else {
    categoria = 'Óptimo / Bajo Riesgo';
    nivelRiesgo = 'bajo';
    rangoStr = isFemale ? '< 80.0 cm' : '< 90.0 cm';
  }

  const metodoLabel = (metodo || 'ISAK').toUpperCase();
  let diagnosticoText = '';

  if (nivelRiesgo === 'alto') {
    diagnosticoText = `${nombreAtleta}, tu perímetro de cintura registrado de ${cintura} cm te ubica en el rango de RIESGO MUY ELEVADO según los estándares internacionales NCEP-ATP III / OMS. En población hispana, este volumen abdominal refleja una acumulación masiva de grasa visceral intraabdominal con alto riesgo cardiometabólico. Independientemente del % de grasa subcutánea estimado por el método ${metodoLabel}, se prioriza la reducción de masa adiposa central mediante déficit calórico y ejercicio de fuerza.`;
  } else if (nivelRiesgo === 'moderado') {
    if (whtrAlerta && cintura < limitElevado) {
      diagnosticoText = `${nombreAtleta}, aunque tu cintura absoluta en cm (${cintura} cm) se encuentra por debajo del umbral estándar, tu Índice Cintura/Estatura (WHtR = ${whtr}) supera el límite de seguridad de 0.50. Debido a la menor capacidad de expansión subcutánea en nuestra población, este valor indica alerta temprana de grasa visceral. Se recomienda monitorear la composición corporal de forma periódica.`;
    } else {
      diagnosticoText = `${nombreAtleta}, tu perímetro de cintura de ${cintura} cm (WHtR = ${whtr}) te sitúa en RIESGO ELEVADO bajo los consensos latinoamericanos ALAD / IDF. Esta franja se asocia a mayor riesgo de desbordamiento lipídico y resistencia a la insulina, por lo que conviene vigilar marcadores metabólicos junto a tu médico. El método ${metodoLabel} evalúa adiposidad subcutánea, por lo que este parámetro funcional ayuda a proteger tu salud metabólica de forma oportuna.`;
    }
  } else {
    diagnosticoText = `${nombreAtleta}, tu perímetro de cintura (${cintura} cm) e Índice Cintura/Estatura (WHtR = ${whtr}) se encuentran en rangos óptimos, un patrón habitualmente asociado a mejor protección metabólica y mejor sensibilidad a la insulina según la ALAD/IDF.`;
  }

  return {
    cintura,
    cinturaRegistrada: true,
    whtr,
    whtrAlerta,
    icc,
    categoria,
    nivelRiesgo,
    whtrCategoria,
    iccCategoria,
    rangoStr,
    diagnosticoText,
  };
}

// ---------------------------------------------------------------------------
// 2. Clasificación de % Grasa Corporal (American Council on Exercise - ACE)
// ---------------------------------------------------------------------------

export interface FatClassification {
  pctGrasa: number;
  categoria: string;
  rangoStr: string;
}

export function classifyBodyFat(pctGrasa: number, genero: 'masculino' | 'femenino' = 'masculino'): FatClassification {
  const rounded = Math.round(pctGrasa * 10) / 10;

  if (genero === 'femenino') {
    if (rounded < 14) return { pctGrasa: rounded, categoria: 'Grasa esencial', rangoStr: '10 – 13 %' };
    if (rounded <= 20) return { pctGrasa: rounded, categoria: 'Atletas', rangoStr: '14 – 20 %' };
    if (rounded <= 24) return { pctGrasa: rounded, categoria: 'Buena forma física (fitness)', rangoStr: '21 – 24 %' };
    if (rounded <= 31) return { pctGrasa: rounded, categoria: 'Aceptable', rangoStr: '25 – 31 %' };
    return { pctGrasa: rounded, categoria: 'Obesidad', rangoStr: '≥ 32 %' };
  } else {
    if (rounded < 6) return { pctGrasa: rounded, categoria: 'Grasa esencial', rangoStr: '2 – 5 %' };
    if (rounded <= 13) return { pctGrasa: rounded, categoria: 'Atletas', rangoStr: '6 – 13 %' };
    if (rounded <= 17) return { pctGrasa: rounded, categoria: 'Buena forma física (fitness)', rangoStr: '14 – 17 %' };
    if (rounded <= 24) return { pctGrasa: rounded, categoria: 'Aceptable', rangoStr: '18 – 24 %' };
    return { pctGrasa: rounded, categoria: 'Obesidad', rangoStr: '≥ 25 %' };
  }
}

// ---------------------------------------------------------------------------
// 3. Clasificación de % Masa Muscular
// ---------------------------------------------------------------------------

export interface MuscleClassification {
  pctMusculo: number;
  categoria: string;
  rangoStr: string;
}

export function classifyMuscleMass(pctMusculo: number, genero: 'masculino' | 'femenino' = 'masculino'): MuscleClassification {
  const rounded = Math.round(pctMusculo * 10) / 10;

  if (genero === 'femenino') {
    if (rounded < 28) return { pctMusculo: rounded, categoria: 'Bajo', rangoStr: '< 28 %' };
    if (rounded <= 34) return { pctMusculo: rounded, categoria: 'Promedio', rangoStr: '28 – 34 %' };
    if (rounded <= 38) return { pctMusculo: rounded, categoria: 'Bueno', rangoStr: '34 – 38 %' };
    return { pctMusculo: rounded, categoria: 'Alto', rangoStr: '> 38 %' };
  } else {
    if (rounded < 32) return { pctMusculo: rounded, categoria: 'Bajo', rangoStr: '< 32 %' };
    if (rounded <= 38) return { pctMusculo: rounded, categoria: 'Promedio', rangoStr: '32 – 38 %' };
    if (rounded <= 44) return { pctMusculo: rounded, categoria: 'Bueno', rangoStr: '38 – 44 %' };
    return { pctMusculo: rounded, categoria: 'Alto', rangoStr: '> 44 %' };
  }
}

// ---------------------------------------------------------------------------
// 4. Cálculo de % Grasa por Método (Yuhasz, Faulkner, ISAK)
// ---------------------------------------------------------------------------

export function calculateBodyFatPct(
  pliegues: PlieguesCutaneos,
  metodo: 'Yuhasz' | 'Faulkner' | 'ISAK' = 'Yuhasz',
  genero: 'masculino' | 'femenino' = 'masculino'
): number {
  const triceps = pliegues.triceps || 0;
  const subescapular = pliegues.subescapular || 0;
  const suprailiaco = pliegues.suprailiaco || pliegues.supraespinal || 0;
  const abdominal = pliegues.abdominal || 0;
  const muslo = pliegues.muslo || 0;
  const pantorrilla = pliegues.pantorrilla || 0;

  if (metodo === 'Faulkner') {
    // 4 pliegues: tríceps, subescapular, suprailíaco, abdominal
    const sum4 = triceps + subescapular + suprailiaco + abdominal;
    if (sum4 <= 0) return 15;
    const fatPct = 5.783 + 0.153 * sum4;
    return Math.max(3, Math.min(60, Math.round(fatPct * 10) / 10));
  }

  if (metodo === 'ISAK') {
    // Ecuación de Carter (1982), validada para la suma de 6 pliegues: tríceps, subescapular,
    // suprailíaco, abdominal, muslo y pierna. Antebrazo y supraespinal se registran para el
    // perfil ISAK completo (informe/somatotipo) pero NO se suman a esta regresión: los
    // coeficientes de Carter fueron calibrados para 6 pliegues, no 8, y sumar de más infla
    // artificialmente el resultado.
    const sum6 = triceps + subescapular + suprailiaco + abdominal + muslo + pantorrilla;
    if (sum6 <= 0) return 15;
    const fatPct = genero === 'femenino' ? 3.5803 + 0.1548 * sum6 : 2.585 + 0.1051 * sum6;
    return Math.max(3, Math.min(60, Math.round(fatPct * 10) / 10));
  }

  // Yuhasz por defecto (6 pliegues)
  const sum6 = triceps + subescapular + suprailiaco + abdominal + muslo + pantorrilla;
  if (sum6 <= 0) return 15;
  const fatPct = genero === 'femenino' ? 4.56 + 0.143 * sum6 : 3.64 + 0.097 * sum6;
  return Math.max(3, Math.min(60, Math.round(fatPct * 10) / 10));
}

// ---------------------------------------------------------------------------
// 5. Fraccionamiento de 4 Masas (Grasa, Muscular, Ósea, Residual)
// ---------------------------------------------------------------------------

export const ANTHROPOMETRY_METHOD_LABELS: Record<ValoracionAntropometrica['metodo'], string> = {
  Yuhasz: 'Yuhasz (6 pliegues)',
  Faulkner: 'Faulkner (4 pliegues)',
  ISAK: 'Perfil ampliado — Carter (6 pliegues)',
};

export function isRecordedMeasurement(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export interface FourMassFractionation {
  kgGrasa?: number;
  pctGrasa?: number;
  kgMusculo?: number;
  pctMusculo?: number;
  kgOseo?: number;
  pctOseo?: number;
  kgResidual: number;
  pctResidual: number;
  ratioMusculoGrasa?: number;
}

export function calculateFourMasses(
  pesoKg: number,
  estaturaCm: number,
  pctGrasa: number | undefined,
  diametros?: DiametrosOseos,
  genero: 'masculino' | 'femenino' = 'masculino',
  // Se mantiene en la firma por compatibilidad con los llamadores existentes; la masa ósea
  // usa la misma ecuación de Rocha para los 3 métodos, así que ya no cambia el cálculo.
  _metodo: 'Yuhasz' | 'Faulkner' | 'ISAK' = 'Yuhasz'
): FourMassFractionation {
  if (!isRecordedMeasurement(pesoKg)) return { kgResidual: 0, pctResidual: 0 };

  const kgGrasa = pctGrasa === undefined ? undefined : Math.round(pesoKg * pctGrasa) / 100;

  // Rocha usa los diámetros biestiloideo de muñeca y bicondíleo del fémur, en metros.
  let kgOseo: number | undefined;
  const munecaCm = diametros?.muneca_biestiloidea;
  const rodillaCm = diametros?.rodilla;
  if (isRecordedMeasurement(munecaCm) && isRecordedMeasurement(rodillaCm) && isRecordedMeasurement(estaturaCm)) {
    const estaturaM = estaturaCm / 100;
    const munecaM = munecaCm / 100;
    const rodillaM = rodillaCm / 100;
    const estimatedBoneMass = 3.02 * Math.pow(estaturaM ** 2 * munecaM * rodillaM * 400, 0.712);
    kgOseo = Math.round(estimatedBoneMass * 100) / 100;
  }
  const pctOseo = kgOseo === undefined ? undefined : Math.round(kgOseo / pesoKg * 1000) / 10;

  // Masa Residual (Wurch)
  const kgResidual = Math.round(pesoKg * (genero === 'femenino' ? 0.209 : 0.241) * 100) / 100;
  const pctResidual = Math.round((kgResidual / pesoKg) * 100 * 10) / 10;

  // Masa Muscular (Diferencial Matiegka)
  const kgMusculo = kgGrasa === undefined || kgOseo === undefined
    ? undefined
    : Math.max(0, Math.round((pesoKg - (kgGrasa + kgOseo + kgResidual)) * 100) / 100);
  const pctMusculo = kgMusculo === undefined ? undefined : Math.round(kgMusculo / pesoKg * 1000) / 10;
  const ratioMusculoGrasa = kgMusculo === undefined || !kgGrasa ? undefined : Math.round(kgMusculo / kgGrasa * 100) / 100;

  return {
    kgGrasa,
    pctGrasa: pctGrasa === undefined ? undefined : Math.round(pctGrasa * 10) / 10,
    kgMusculo,
    pctMusculo,
    kgOseo,
    pctOseo,
    kgResidual,
    pctResidual,
    ratioMusculoGrasa,
  };
}

// ---------------------------------------------------------------------------
// 6. Somatotipo de Heath-Carter (Endomorfia, Mesomorfia, Ectomorfia)
// ---------------------------------------------------------------------------

export function calculateSomatotype(
  pesoKg: number,
  estaturaCm: number,
  pliegues: PlieguesCutaneos,
  perimetros?: PerimetrosCorporales,
  diametros?: DiametrosOseos
): SomatotipoResult {
  if (pesoKg <= 0 || estaturaCm <= 0) {
    return { endo: 0, meso: 0, ecto: 0, x: 0, y: 0 };
  }

  const triceps = pliegues.triceps || 10;
  const subescapular = pliegues.subescapular || 10;
  const suprailiaco = pliegues.suprailiaco || pliegues.supraespinal || 10;

  // 1. Endomorfia
  const sum3 = (triceps + subescapular + suprailiaco) * (170.18 / estaturaCm);
  let endo = -0.7182 + 0.1451 * sum3 - 0.00068 * (sum3 * sum3) + 0.0000014 * (sum3 * sum3 * sum3);
  endo = Math.max(0.5, Math.round(endo * 10) / 10);

  // 2. Mesomorfia
  const codoCm = diametros?.codo || 6.5;
  const rodillaCm = diametros?.rodilla || 9.5;
  const brazoCorr = (perimetros?.brazo_contraido || perimetros?.brazo || 32) - (triceps / 10);
  const pantorrillaCorr = (perimetros?.pantorrilla || 36) - ((pliegues.pantorrilla || 10) / 10);

  let meso = 0.858 * codoCm + 0.601 * rodillaCm + 0.188 * brazoCorr + 0.161 * pantorrillaCorr - 0.131 * estaturaCm + 4.5;
  meso = Math.max(0.5, Math.round(meso * 10) / 10);

  // 3. Ectomorfia (HWR: Height-Weight Ratio)
  const hwr = estaturaCm / Math.cbrt(pesoKg);
  let ecto = 0.1;
  if (hwr >= 40.75) {
    ecto = 0.732 * hwr - 28.58;
  } else if (hwr >= 38.25) {
    ecto = 0.463 * hwr - 17.63;
  }
  ecto = Math.max(0.1, Math.round(ecto * 10) / 10);

  // Coordenadas bidimensionales X, Y para Somatocarta
  const x = Math.round((ecto - endo) * 100) / 100;
  const y = Math.round((2 * meso - (endo + ecto)) * 100) / 100;

  return { endo, meso, ecto, x, y };
}

export function getSomatotypeDiagnostic(endo: number, meso: number, ecto: number, nombreAtleta: string = 'El atleta'): string {
  const maxComp = Math.max(endo, meso, ecto);

  if (maxComp === endo && endo >= meso && endo >= ecto) {
    if (meso >= ecto) {
      return `La gráfica de somatotipo ubica a ${nombreAtleta} con un componente endomórfico marcadamente predominante y un componente mesomórfico secundario (biotipo endo-mesomorfo). Presenta tendencia a la acumulación de grasa corporal pero con una sólida base estructural y muscular para trabajo de fuerza.`;
    } else {
      return `La gráfica de somatotipo ubica a ${nombreAtleta} en la zona endomórfica predominante. Se recomienda priorizar el déficit calórico controlado combinando sobrecarga progresiva y resistencia metabólica.`;
    }
  } else if (maxComp === meso && meso >= endo && meso >= ecto) {
    if (endo >= ecto) {
      return `La gráfica de somatotipo ubica a ${nombreAtleta} con una fuerte dominancia mesomórfica y endomorfia secundaria (biotipo meso-endomorfo). Destaca por su alta masa muscular y estructura física robusta para rendimiento de potencia.`;
    } else {
      return `La gráfica de somatotipo ubica a ${nombreAtleta} con un biotipo meso-ectomorfo (gran tono muscular con baja grasa relativa y extremidades estilizadas), ideal para estética atlética y fuerza relativa.`;
    }
  } else if (maxComp === ecto && ecto >= endo && ecto >= meso) {
    if (meso >= endo) {
      return `La gráfica de somatotipo ubica a ${nombreAtleta} con dominancia ectomórfica y respuesta mesomórfica secundaria (biotipo ecto-mesomorfo), caracterizado por porcentaje graso muy bajo y físico estilizado.`;
    } else {
      return `La gráfica de somatotipo ubica a ${nombreAtleta} en el cuadrante ectomórfico (complexión delgada y metabolismo elevado). Se sugiere enfocar en superávit calórico nutricional y volumen de hipertrofia.`;
    }
  } else {
    return `La gráfica de somatotipo ubica a ${nombreAtleta} en una zona central equilibrada entre Endomorfia (${endo}), Mesomorfia (${meso}) y Ectomorfia (${ecto}), brindando alta flexibilidad para recomposición corporal.`;
  }
}

// ---------------------------------------------------------------------------
// 7. Metabolismo, Balance Calórico y Prescripción de Macronutrientes
// ---------------------------------------------------------------------------

export interface EnergyAndMacros {
  bmr: number;
  tdee: number;
  targetCalories: number;
  ajustePct: number;
  protein: MacroDistribution;
  fat: MacroDistribution;
  carbs: MacroDistribution;
}

export function calculateEnergyAndMacros(
  pesoKg: number,
  estaturaCm: number,
  edad: number,
  pctGrasa: number,
  frecuenciaEntreno: string = '3-4',
  ajusteCaloricoPct: number = 0,
  gProteinPerKg: number = 2.0,
  gFatPerKg: number = 1.0,
  genero: 'masculino' | 'femenino' = 'masculino'
): EnergyAndMacros {
  if (pesoKg <= 0) {
    const emptyMacro: MacroDistribution = { gPerKg: 0, grams: 0, calories: 0, percentage: 0 };
    return {
      bmr: 0, tdee: 0, targetCalories: 0, ajustePct: 0,
      protein: emptyMacro, fat: emptyMacro, carbs: emptyMacro,
    };
  }

  // BMR (Katch-McArdle si hay % grasa o Mifflin-St Jeor)
  let bmr = 0;
  if (pctGrasa > 0) {
    const masaMagraKg = pesoKg * (1 - pctGrasa / 100);
    bmr = Math.round(370 + 21.6 * masaMagraKg);
  } else {
    bmr = Math.round(10 * pesoKg + 6.25 * estaturaCm - 5 * edad + (genero === 'masculino' ? 5 : -161));
  }

  // Factor de actividad física (NEAT + EAT)
  let activityMultiplier = 1.375;
  if (frecuenciaEntreno.includes('1-2') || frecuenciaEntreno.includes('baja')) activityMultiplier = 1.2;
  else if (frecuenciaEntreno.includes('3-4') || frecuenciaEntreno.includes('moderada')) activityMultiplier = 1.45;
  else if (frecuenciaEntreno.includes('5-6') || frecuenciaEntreno.includes('alta')) activityMultiplier = 1.65;
  else if (frecuenciaEntreno.includes('diario') || frecuenciaEntreno.includes('atleta')) activityMultiplier = 1.8;

  const tdee = Math.round(bmr * activityMultiplier);
  const targetCalories = Math.max(1000, Math.round(tdee * (1 + ajusteCaloricoPct / 100)));

  // Proteínas (4 kcal/g)
  const pGrams = Math.round(pesoKg * gProteinPerKg);
  const pCalories = pGrams * 4;
  const pPct = Math.round((pCalories / targetCalories) * 100);

  // Grasas (9 kcal/g)
  const fGrams = Math.round(pesoKg * gFatPerKg);
  const fCalories = fGrams * 9;
  const fPct = Math.round((fCalories / targetCalories) * 100);

  // Carbohidratos (4 kcal/g) - Resto de calorías necesarias
  const cCalories = Math.max(0, targetCalories - (pCalories + fCalories));
  const cGrams = Math.round(cCalories / 4);
  const cGPerKg = Math.round((cGrams / pesoKg) * 10) / 10;
  const cPct = Math.max(0, 100 - (pPct + fPct));

  return {
    bmr,
    tdee,
    targetCalories,
    ajustePct: ajusteCaloricoPct,
    protein: { gPerKg: gProteinPerKg, grams: pGrams, calories: pCalories, percentage: pPct },
    fat: { gPerKg: gFatPerKg, grams: fGrams, calories: fCalories, percentage: fPct },
    carbs: { gPerKg: cGPerKg, grams: cGrams, calories: cCalories, percentage: cPct },
  };
}

// ---------------------------------------------------------------------------
// 8. Requerimiento de Hidratación Diaria y Clasificación Ratio Músculo/Grasa
// ---------------------------------------------------------------------------

export interface WaterRequirement {
  minL: number;
  maxL: number;
  rangoStr: string;
}

/**
 * Requerimiento de Hidratación Diaria
 *
 * Criterio: la base de 30–35 ml/kg/día es la recomendación general más usada en
 * dietética clínica para adultos sanos (con origen en el informe de 1945 del Food
 * and Nutrition Board de EE.UU., recogida luego en guías de nutrición deportiva).
 * El ajuste por frecuencia de entrenamiento sigue el criterio práctico habitual de
 * sumar volumen adicional según el volumen/intensidad semanal de ejercicio.
 *
 * Aclaración: el ACSM sí tiene guías de hidratación, pero son sobre reposición
 * pre/durante/post-ejercicio (p. ej. 5–7 ml/kg 4h antes de entrenar), no una cifra de
 * litros totales por día — por eso no se cita aquí como fuente de esta tabla.
 * Esto es una estimación general, no una prescripción médica ni un reemplazo del
 * cálculo de tasa de sudoración individual (pesaje pre/post-ejercicio) para atletas
 * de alto rendimiento.
 */
export function calculateWaterRequirement(pesoKg: number, frecuenciaEntreno: string = '3-4'): WaterRequirement {
  if (pesoKg <= 0) return { minL: 0, maxL: 0, rangoStr: '0 L / día' };

  let minMlPerKg = 38;
  let maxMlPerKg = 43;

  if (frecuenciaEntreno.includes('1-2') || frecuenciaEntreno.includes('baja')) {
    minMlPerKg = 35;
    maxMlPerKg = 40;
  } else if (frecuenciaEntreno.includes('5-6') || frecuenciaEntreno.includes('alta') || frecuenciaEntreno.includes('diario') || frecuenciaEntreno.includes('atleta')) {
    minMlPerKg = 42;
    maxMlPerKg = 48;
  }

  const minL = Math.round((pesoKg * minMlPerKg / 1000) * 10) / 10;
  const maxL = Math.round((pesoKg * maxMlPerKg / 1000) * 10) / 10;

  return {
    minL,
    maxL,
    rangoStr: `${minL} – ${maxL} L / día`,
  };
}

export interface MuscleFatRatioClassification {
  ratio: number;
  nivel: string;
  desc: string;
  color: string;
}

/**
 * Clasificación del Ratio Músculo / Grasa
 *
 * Nota importante: no hay una tabla publicada y ampliamente citada que fije puntos de
 * corte específicos para el ratio "masa muscular (kg) / masa grasa (kg)" tal como se
 * calcula acá. El GREC (Grupo Español de Cineantropometría, FEMEDE — "Protocolo de
 * valoración de la composición corporal para el reconocimiento médico-deportivo",
 * Arch Med Dep. 2010;27(139):330-44) e ISAK publican protocolos de medición y
 * fraccionamiento corporal, pero no esta tabla de corte en particular. Existe además
 * el índice adiposo-muscular (IAMC) de Alastrué et al., pero es una fórmula distinta.
 *
 * Los rangos de abajo son un criterio práctico propio, coherente con las categorías
 * "Aceptable/Bueno" de las tablas de % grasa (ACE) y % muscular ya usadas en este
 * motor — no una cita textual de una fuente única. Si se necesita trazabilidad total,
 * conviene documentarlo explícitamente como criterio del entrenador.
 */
export function classifyMuscleFatRatio(
  ratio: number,
  genero: 'masculino' | 'femenino' = 'masculino'
): MuscleFatRatioClassification {
  const r = Math.round(ratio * 100) / 100;
  if (genero === 'femenino') {
    if (r < 1.0) {
      return { ratio: r, nivel: 'Inicial / Bajo', desc: 'Priorizar desarrollo muscular y reducción de grasa corporal.', color: '#d97706' };
    } else if (r <= 1.5) {
      return { ratio: r, nivel: 'Saludable / Atlético', desc: 'Buen balance entre masa magra y tejido adiposo.', color: '#16a34a' };
    } else {
      return { ratio: r, nivel: 'Composición Atlética Avanzada', desc: 'Excelente dominancia muscular con muy baja grasa relativa.', color: '#0284c7' };
    }
  } else {
    if (r < 1.2) {
      return { ratio: r, nivel: 'Inicial / Bajo', desc: 'Priorizar desarrollo muscular y reducción de grasa corporal.', color: '#d97706' };
    } else if (r <= 2.0) {
      return { ratio: r, nivel: 'Saludable / Atlético', desc: 'Buen balance entre masa magra y tejido adiposo.', color: '#16a34a' };
    } else {
      return { ratio: r, nivel: 'Composición Atlética Avanzada', desc: 'Excelente dominancia muscular con muy baja grasa relativa.', color: '#0284c7' };
    }
  }
}

// ---------------------------------------------------------------------------
// 9. Evaluador Principal de Valoración Antropométrica Completa
// ---------------------------------------------------------------------------

export function processFullAnthropometry(input: {
  cliente_id: string;
  entrenador_id?: string | null;
  fecha: string;
  edad: number;
  peso: number;
  estatura: number;
  estatura_sentado?: number | null;
  metodo: 'Yuhasz' | 'Faulkner' | 'ISAK';
  objetivo?: string | null;
  frecuencia_entreno?: string | null;
  pliegues?: PlieguesCutaneos;
  perimetros?: PerimetrosCorporales;
  diametros?: DiametrosOseos;
  ajuste_calorico_pct?: number;
  g_proteina_kg?: number;
  g_grasa_kg?: number;
  genero?: 'masculino' | 'femenino';
  notas?: string | null;
}): ValoracionAntropometrica {
  const genero = input.genero || 'masculino';
  const pliegues = input.pliegues || {};
  const perimetros = input.perimetros || {};
  const diametros = input.diametros || {};

  // 1. IMC
  const bmiInfo = calculateBMI(input.peso, input.estatura);

  // 2. % Grasa
  const plieguesBase = [pliegues.triceps, pliegues.subescapular, pliegues.suprailiaco || pliegues.supraespinal];
  const plieguesGrasa = [...plieguesBase, pliegues.abdominal];
  if (input.metodo !== 'Faulkner') plieguesGrasa.push(pliegues.muslo, pliegues.pantorrilla);
  const pctGrasa = plieguesGrasa.every(isRecordedMeasurement) ? calculateBodyFatPct(pliegues, input.metodo, genero) : undefined;
  const fatInfo = pctGrasa === undefined ? undefined : classifyBodyFat(pctGrasa, genero);

  // 3. Masas
  const masses = calculateFourMasses(input.peso, input.estatura, pctGrasa, diametros, genero, input.metodo);
  const muscleInfo = masses.pctMusculo === undefined ? undefined : classifyMuscleMass(masses.pctMusculo, genero);

  // 4. Somatotipo
  const medidasSomatotipo = [...plieguesBase, pliegues.pantorrilla, diametros.codo, diametros.rodilla, perimetros.brazo_contraido, perimetros.pantorrilla];
  const somato = medidasSomatotipo.every(isRecordedMeasurement)
    ? calculateSomatotype(input.peso, input.estatura, pliegues, perimetros, diametros)
    : undefined;

  // 5. Metabolismo y Macros
  const energy = calculateEnergyAndMacros(
    input.peso,
    input.estatura,
    input.edad,
    pctGrasa ?? 0,
    input.frecuencia_entreno || '3-4',
    input.ajuste_calorico_pct || 0,
    input.g_proteina_kg || 2.0,
    input.g_grasa_kg || 1.0,
    genero
  );

  // 6. Hidratación
  const water = calculateWaterRequirement(input.peso, input.frecuencia_entreno || '3-4');

  return {
    cliente_id: input.cliente_id,
    entrenador_id: input.entrenador_id,
    fecha: input.fecha,
    edad: input.edad,
    peso: input.peso,
    estatura: input.estatura,
    estatura_sentado: input.estatura_sentado,
    metodo: input.metodo,
    genero,
    objetivo: input.objetivo,
    frecuencia_entreno: input.frecuencia_entreno,
    pliegues,
    perimetros,
    diametros,
    imc: bmiInfo.imc,
    clasificacion_imc: bmiInfo.categoria,
    pct_grasa: masses.pctGrasa,
    clasificacion_grasa: fatInfo?.categoria,
    kg_grasa: masses.kgGrasa,
    pct_musculo: masses.pctMusculo,
    clasificacion_musculo: muscleInfo?.categoria,
    kg_musculo: masses.kgMusculo,
    pct_oseo: masses.pctOseo,
    kg_oseo: masses.kgOseo,
    pct_residual: masses.pctResidual,
    kg_residual: masses.kgResidual,
    ratio_musculo_grasa: masses.ratioMusculoGrasa,
    agua_recomendada_l: water.rangoStr,
    somatotipo: somato,
    bmr: energy.bmr,
    tdee: energy.tdee,
    target_calorias: energy.targetCalories,
    ajuste_calorico_pct: energy.ajustePct,
    macros: {
      proteina: energy.protein,
      grasa: energy.fat,
      carbohidratos: energy.carbs,
    },
    notas: input.notas,
  };
}
