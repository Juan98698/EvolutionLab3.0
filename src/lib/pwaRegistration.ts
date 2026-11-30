const UPDATE_INTERVAL_MS = 5 * 60 * 1000;
let applyUpdate: (() => void) | undefined;

/** A route change can take the user out of an exercise or plan editor. */
export function applyPwaUpdateIfReady(): void {
  applyUpdate?.();
}

function isEditing(path: string): boolean {
  return /^\/(session\/active|trainer\/plan|solo\/planner)(?:\/|$)/.test(path) ||
    /^\/(trainer\/(config|branding)|solo\/config)(?:\/|$)/.test(path);
}

export function registerPwaServiceWorker(): (() => void) | undefined {
  const worker = navigator.serviceWorker;
  if (!worker || applyUpdate) return;

  let registration: ServiceWorkerRegistration | undefined;
  let controller = worker.controller;
  let pending = false;
  let stopped = false;
  let check: Promise<void> | undefined;

  applyUpdate = () => {
    if (!pending || document.hidden || isEditing(window.location.pathname)) return;
    pending = false;
    window.location.reload();
  };

  const onControllerChange = () => {
    const next = worker.controller;
    if (next && controller && next !== controller) pending = true;
    controller = next;
    applyPwaUpdateIfReady();
  };

  const checkForUpdate = () => {
    if (stopped || check || !navigator.onLine || document.hidden || pending) return;
    const refresh = async () => {
      // Bypass the HTTP cache for the worker script and imports. Explicitly
      // check existing installations, including at the start of a new tab.
      registration ??= await worker.register('/sw.js', { updateViaCache: 'none' });
      if (registration.active) await registration.update();
    };
    check = refresh().catch(() => { /* Retry when the app is visible or the connection returns. */ })
      .finally(() => { check = undefined; });
  };

  const onForeground = () => {
    applyPwaUpdateIfReady();
    checkForUpdate();
  };

  worker.addEventListener('controllerchange', onControllerChange);
  document.addEventListener('visibilitychange', onForeground);
  window.addEventListener('focus', onForeground);
  window.addEventListener('online', onForeground);
  window.addEventListener('pageshow', onForeground);
  const timer = window.setInterval(checkForUpdate, UPDATE_INTERVAL_MS);
  checkForUpdate();

  return () => {
    stopped = true;
    applyUpdate = undefined;
    worker.removeEventListener('controllerchange', onControllerChange);
    document.removeEventListener('visibilitychange', onForeground);
    window.removeEventListener('focus', onForeground);
    window.removeEventListener('online', onForeground);
    window.removeEventListener('pageshow', onForeground);
    window.clearInterval(timer);
  };
}
