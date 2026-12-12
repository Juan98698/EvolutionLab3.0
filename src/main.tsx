import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import { SupabaseProvider } from './context/SupabaseContext.tsx';
import { ErrorBoundary } from './components/common/ErrorBoundary.tsx';
import { inject } from '@vercel/analytics';
import { initErrorTracking } from './lib/errorTracking.ts';
import { registerPwaServiceWorker } from './lib/pwaRegistration.ts';
import { reloadOnceForStaleChunk } from './lib/chunkRecovery.ts';
import { afterStartup, markStartup } from './lib/startupPerformance.ts';
import './index.css';
import './styles/studio.css';
import './styles/studio-components.css';
import './styles/studio-responsive.css';
import './styles/studio-session.css';

// Auto-recuperación de "Failed to fetch dynamically imported module": pasa
// cuando el navegador tiene un index.html/bundle viejo en memoria que
// apunta a un chunk (ej. ConfigRules-xxxxx.js) que un deploy más nuevo ya
// borró del servidor. Vite emite este evento específicamente para este
// caso — antes esto dejaba al usuario con una pantalla rota hasta que
// refrescara manualmente una segunda vez.
//
// OJO: al cancelar el evento con preventDefault(), Vite traga el error y el import()
// resuelve `undefined`. Los lazy() de la app usan lazyWithRetry (src/lib/lazyWithRetry.ts)
// para no terminar en un TypeError críptico cuando la recarga ya se intentó.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  if (!navigator.onLine) return;
  const payload = (event as Event & { payload?: unknown }).payload;
  if (/sentrySdk-[^/\s]+\.js/.test(String(payload))) return;
  console.warn('⚠️ Chunk desactualizado detectado, recargando automáticamente...', event);
  if (!reloadOnceForStaleChunk()) {
    console.warn('⚠️ Recarga por chunk desactualizado ya ejecutada recientemente. Evitando bucle infinito.');
  }
});
markStartup('main');

// Síncronamente inicializar el tema de enfoque para evitar parpadeos visuales (cero-flicker)
document.documentElement.setAttribute('data-design', 'studio');
document.documentElement.setAttribute('data-theme', 'studio');
// The router starts a new page at its heading; native history restoration must
// not reapply the previous long screen's scroll position after React mounts.
window.history.scrollRestoration = 'manual';

// Capturar el evento de instalación PWA globalmente de inmediato para evitar perderlo en re-renderizados
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  (window as any).deferredPWAInstallPrompt = e;
  window.dispatchEvent(new CustomEvent('pwa-prompt-available', { detail: e }));
});

// Inicializar el servicio de error tracking ANTES de montar React, para
// que cualquier error en la inicialización del árbol ya sea capturado.
// Cada paso va aislado: un fallo en tracking/analíticas/SW nunca debe impedir
// que React se monte (antes un throw aquí dejaba la pantalla en blanco).
try {
  initErrorTracking();
} catch (error) {
  console.error('No se pudo inicializar el error tracking:', error);
}

afterStartup(() => {
  try {
    inject();
  } catch (error) {
    console.error('No se pudieron inicializar las analíticas:', error);
  }
});

// The browser replaces the app shell without clearing workout data.
if (import.meta.env.PROD) {
  const registerWorker = () => {
    try {
      markStartup('pwa-registration');
      registerPwaServiceWorker();
    } catch (error) {
      console.warn('No se pudo registrar la PWA:', error);
    }
  };
  // Existing installations still check for updates immediately.
  if (navigator.serviceWorker?.controller) registerWorker();
  else afterStartup(registerWorker);
}

const renderGlobalError = (error: Error, reset: () => void) => (
  <div style={{
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: '100vh',
    background: '#0b0f19',
    color: 'white',
    fontFamily: "'Orbitron', sans-serif",
    padding: '24px',
    textAlign: 'center',
  }}>
    <div style={{ fontSize: '40px', marginBottom: '16px' }}>⚠️</div>
    <div style={{ fontSize: '15px', fontWeight: 800, letterSpacing: '0.5px', marginBottom: '8px' }}>
      ALGO SALIÓ MAL
    </div>
    <div style={{ fontSize: '12px', opacity: 0.6, marginBottom: '20px', maxWidth: '360px', fontFamily: 'system-ui, sans-serif' }}>
      Prueba recargar la página.
    </div>
    {import.meta.env.DEV && (
      <pre style={{ fontSize: '10px', opacity: 0.4, maxWidth: '90vw', overflow: 'auto', marginBottom: '20px' }}>
        {error.message}
      </pre>
    )}
    <button
      type="button"
      onClick={() => { reset(); window.location.reload(); }}
      style={{
        background: 'rgba(0, 212, 255, 0.12)',
        border: '1px solid rgba(0, 212, 255, 0.4)',
        color: '#00d4ff',
        borderRadius: '10px',
        padding: '10px 20px',
        fontSize: '12px',
        fontWeight: 700,
        letterSpacing: '0.5px',
        cursor: 'pointer',
        fontFamily: "'Orbitron', sans-serif",
      }}
    >
      RECARGAR
    </button>
  </div>
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary label="App" fallback={renderGlobalError}>
      <SupabaseProvider>
        <App />
      </SupabaseProvider>
    </ErrorBoundary>
  </React.StrictMode>
);
