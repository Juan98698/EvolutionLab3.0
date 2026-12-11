let restAudio: AudioContext | undefined;

function restAudioContext() {
  const Audio = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Audio) return;
  if (!restAudio || restAudio.state === 'closed') restAudio = new Audio();
  return restAudio;
}

export function prepareRestAudio() {
  try { restAudioContext(); } catch { /* Audio is optional and can be restricted by the browser. */ }
}

function audioForAlert() {
  const audio = restAudioContext();
  if (audio?.state === 'suspended') void audio.resume().catch(() => {});
  return audio;
}

// ─── Rest timer audio & vibration alert ────────────────────────────────────
// Una transición dentro de una Súper Serie es un cambio de estación, no un
// descanso — la señal debe sentirse breve y urgente, nunca como la fanfarria
// de "ya puedes relajarte" que sí corresponde a un descanso completo.
export const playRestTimerStartAlert = (type: 'transition' | 'round' | 'standard' = 'standard') => {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(type === 'transition' ? [60] : [150, 80, 150]);
    } catch {}
  }

  if (type === 'transition') {
    // La Vibration API no existe en Safari/iOS (decisión deliberada de
    // Apple, no un bug) — así que la vibración de arriba no le llega a
    // buena parte de los atletas con iPhone. Este tono corto y suave (muy
    // distinto de la fanfarria de 4 notas del descanso completo) es la
    // señal real de "cambia ahora" para quien no sienta la vibración.
    try {
      const ctx = audioForAlert();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      gain.gain.setValueAtTime(0.25, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.15);
    } catch (e) {
      console.warn('No se pudo reproducir el tono de transición:', e);
    }
  }
};

export const playRestTimerEndAlert = (type: 'transition' | 'round' | 'standard' = 'standard') => {
  if (type === 'transition') {
    // Solo un toque suave: "cambia ya" — sin sonido, sin vibración larga.
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([80]);
      } catch {}
    }
    return;
  }

  // 1. Vibración háptica potente al terminar
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate([300, 120, 300, 120, 450]);
    } catch {}
  }

  // 2. Sonido audible deportivo LOUD sintetizado con Web Audio API (100% nativo)
  try {
    const ctx = audioForAlert();
    if (!ctx) return;

    const now = ctx.currentTime;
    const playBeep = (freq: number, startTime: number, duration: number, type: OscillatorType = 'triangle') => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, startTime);
      gain.gain.setValueAtTime(0.85, startTime);
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startTime);
      osc.stop(startTime + duration);
    };

    // Tono deportivo de 4 notas potente y claro (G5 -> A5 -> C6 -> E6)
    playBeep(783.99, now, 0.12, 'triangle');
    playBeep(880.00, now + 0.15, 0.12, 'triangle');
    playBeep(1046.50, now + 0.30, 0.12, 'triangle');
    playBeep(1318.51, now + 0.45, 0.40, 'sine');
  } catch (e) {
    console.warn('No se pudo reproducir el tono de audio del temporizador:', e);
  }
};
