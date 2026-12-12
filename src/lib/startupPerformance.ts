const prefix = 'evolution:startup:';
const pending = new Set<() => void>();
let screenReady = false;
let backgroundStarted = false;
let deadline: number | undefined;

export function markStartup(phase: string) {
  const name = prefix + phase;
  if (performance.getEntriesByName(name, 'mark').length === 0) performance.mark(name);
}

function startBackground() {
  if (backgroundStarted) return;
  backgroundStarted = true;
  clearTimeout(deadline);
  window.setTimeout(() => {
    for (const task of pending) task();
    pending.clear();
  }, 0);
}

export function completeStartup(screen: 'login' | 'athlete' | 'trainer') {
  if (screenReady) return;
  screenReady = true;
  markStartup(`${screen}-ready`);
  window.dispatchEvent(new Event('evolution:startup:ready'));
  startBackground();
}

/** Keep background services available even if a route stalls or has no readiness marker. */
export function afterStartup(task: () => void) {
  if (backgroundStarted) {
    window.setTimeout(task, 0);
    return;
  }
  pending.add(task);
  deadline ??= window.setTimeout(() => {
    if (!screenReady) markStartup('waiting-for-screen');
    startBackground();
  }, 8_000);
}
