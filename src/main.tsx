import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import { SupabaseProvider } from './context/SupabaseContext.tsx';
import { ErrorBoundary } from './components/common/ErrorBoundary.tsx';
import { inject } from '@vercel/analytics';
import { initErrorTracking } from './lib/errorTracking.ts';
import { registerPwaServiceWorker } from './lib/pwaRegistration.ts';
import { reloadOnceForStaleChunk } from './lib/chunkRecovery.ts';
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
  console.warn('⚠️ Chunk desactualizado detectado, recargando automáticamente...', event);
  event.preventDefault();
  if (!reloadOnceForStaleChunk()) {
    console.warn('⚠️ Recarga por chunk desactualizado ya ejecutada recientemente. Evitando bucle infinito.');
  }
});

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

// Limpieza de Service Workers obsoletos o corruptos y sus cachés.
// Se ejecuta UNA SOLA VEZ por versión de despliegue. Si la clave no existe en localStorage,
// desregistra TODOS los SW activos, vacía TODAS las cachés, y recarga la página.
const purgeOldServiceWorkersAndCaches = async (): Promise<boolean> => {
  try {
    const CLEANUP_KEY = 'evolab_sw_cleanup_v4.2';
    if (localStorage.getItem(CLEANUP_KEY) !== 'true') {
      console.log('🔄 Iniciando purga automática de Service Workers y cachés obsoletos...');

      // 1. Desregistrar todos los Service Workers activos
      if ('serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        for (const registration of registrations) {
          await registration.unregister();
          console.log('🗑️ Service Worker desregistrado con éxito.');
        }
      }

      // 2. Borrar todas las cachés del navegador (precache, runtime, etc.)
      if ('caches' in window) {
        const cacheNames = await caches.keys();
        for (const cacheName of cacheNames) {
          await caches.delete(cacheName);
          console.log(`🗑️ Caché eliminada: ${cacheName}`);
        }
      }

      // Marcar como purgado para evitar bucles de limpieza
      localStorage.setItem(CLEANUP_KEY, 'true');
      console.log('🚀 Purga completada. Reiniciando aplicación limpia...');

      // Recargar la página para asegurar que todo corre sin interceptores viejos
      window.location.reload();
      return true;
    }
  } catch (error) {
    console.error('Error durante la purga de Service Workers:', error);
  }
  return false;
};

// Límite de tiempo para la purga: getRegistrations()/caches.keys() pueden no resolver
// nunca en algunos navegadores/estados corruptos. Sin este tope, `await` colgaba el
// arranque ANTES de montar React y la app quedaba en blanco en cada recarga.
const PURGE_TIMEOUT_MS = 4000;
const withTimeout = <T,>(promise: Promise<T>, ms: number, fallback: T): Promise<T> =>
  Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);

// Ejecutar purga PRIMERO, y solo después registrar el SW y montar React.
// Esto garantiza que nunca se re-registra un SW viejo/corrupto antes de purgarlo.
withTimeout(purgeOldServiceWorkersAndCaches(), PURGE_TIMEOUT_MS, false)
  .catch(() => false)
  .then((wasPurged) => {
  if (wasPurged) return; // La recarga ya está en curso, no inicializar nada.

  // Inicializar el servicio de error tracking ANTES de montar React, para
  // que cualquier error en la inicialización del árbol ya sea capturado.
  // Cada paso va aislado: un fallo en tracking/analíticas/SW nunca debe impedir
  // que React se monte (antes un throw aquí dejaba la pantalla en blanco).
  try {
    initErrorTracking();
  } catch (error) {
    console.error('No se pudo inicializar el error tracking:', error);
  }

  // Inicializar analíticas de Vercel
  try {
    inject();
  } catch (error) {
    console.error('No se pudieron inicializar las analíticas:', error);
  }

  // Registrar el Service Worker de forma defensiva tras verificar caché limpia.
  registerPwaServiceWorker().catch(() => {});

  const GlobalErrorFallback = (error: Error, reset: () => void) => (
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
        Tus datos están a salvo — se guardan localmente y en la nube antes de llegar a este punto.
        Probá recargar la página.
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
      <ErrorBoundary label="App" fallback={GlobalErrorFallback}>
        <SupabaseProvider>
          <App />
        </SupabaseProvider>
      </ErrorBoundary>
    </React.StrictMode>
  );
});
