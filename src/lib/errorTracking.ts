/**
 * errorTracking.ts
 *
 * Capa de abstracción para el monitoreo de errores en producción.
 * Integrated with @sentry/react.
 */

import type * as Sentry from '@sentry/react';
import { afterStartup, markStartup } from './startupPerformance';

type SentrySdk = typeof import('./sentrySdk');

// ---------------------------------------------------------------------------
// Tipos públicos
// ---------------------------------------------------------------------------

export interface ErrorContext {
  /** Etiqueta del ErrorBoundary que atrapó el error (ej. "ActiveSession"). */
  label?: string;
  /** Stack del árbol de componentes React en el momento del error. */
  componentStack?: string | null;
  /** Metadatos adicionales a adjuntar al evento. */
  extra?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Estado interno del módulo
// ---------------------------------------------------------------------------

let _initialized = false;
let sdk: SentrySdk | undefined;
type TrackingUser = { id: string; email?: string; rol?: string };
let trackingUser: TrackingUser | null = null;
const earlyErrors: Array<{ error: Error; context?: ErrorContext }> = [];

function rememberEarlyError(error: Error, context?: ErrorContext) {
  if (earlyErrors.length < 12) earlyErrors.push({ error, context });
}

/**
 * Filtro `beforeSend` de Sentry (exportado para poder testearlo).
 *  - Descarta el ruido de scripts inyectados por navegadores in-app y de recargas de SW.
 *  - ChunkLoadError (chunk desactualizado que no se pudo resolver recargando): se agrupa
 *    bajo una huella fija y se descarta si el usuario está sin conexión, porque ahí el
 *    fallo es de red y no de la aplicación.
 */
export function sentryBeforeSend<T extends Sentry.ErrorEvent>(
  event: T,
  hint?: Sentry.EventHint
): T | null {
  const error = hint?.originalException;
  if (error && typeof error === 'object') {
    const message = String((error as any).message || '');
    const stack = String((error as any).stack || '');
    if (
      message.includes('webkit.messageHandlers') ||
      message.includes('registerSW') ||
      stack.includes('sendDataToNative') ||
      stack.includes('sendPageHideMessage')
    ) {
      return null; // Ignorar en Sentry (ruido de script inyectado de terceros o recarga de SW)
    }

    if ((error as any).name === 'ChunkLoadError') {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return null;
      }
      event.fingerprint = ['chunk-load-error'];
      event.tags = { ...event.tags, chunk_load_error: 'true' };
    }
  }
  return event;
}

function _initSentry(client: SentrySdk, dsn: string): void {
  client.init({
    dsn,
    environment: (import.meta as any).env?.MODE || 'development',
    tracesSampleRate: 0.2,
    ignoreErrors: [
      // Errores de scripts inyectados por navegadores in-app (Instagram, TikTok, Facebook en iOS)
      "undefined is not an object (evaluating 'window.webkit.messageHandlers')",
      "undefined is not an object (evaluating 'a.webkit.messageHandlers')",
      "webkit.messageHandlers",
      "sendDataToNative",
      "sendPageHideMessage",
      // Recargas dinámicas de chunks desactualizados de Vite
      "Failed to fetch dynamically imported module",
      "Importing a module script failed",
      "Cannot destructure property 'registerSW'",
      "registerSW"
    ],
    beforeSend: sentryBeforeSend
  });
  console.info('[ErrorTracking] Sentry inicializado exitosamente.');
}

function _captureSentry(client: SentrySdk, error: Error, context?: ErrorContext): void {
  client.withScope((scope) => {
    if (context?.label) scope.setTag('boundary', context.label);
    if (context?.componentStack) scope.setExtra('componentStack', context.componentStack);
    if (context?.extra) {
      Object.entries(context.extra).forEach(([k, v]) => scope.setExtra(k, v));
    }
    client.captureException(error);
  });
}

function applyTrackingUser(client: SentrySdk) {
  const user = trackingUser;
  client.setUser(user ? { id: user.id, email: user.email, username: user.rol } : null);
}

function scheduleSentry(dsn: string) {
  const onError = (event: ErrorEvent) => {
    if (event.error instanceof Error) rememberEarlyError(event.error);
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    if (event.reason instanceof Error) rememberEarlyError(event.reason);
  };
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);

  function start() {
    if (!navigator.onLine) {
      window.addEventListener('online', start, { once: true });
      return;
    }
    markStartup('monitoring');
    void import('./sentrySdk').then(client => {
      if (!client?.init) return;
      _initSentry(client, dsn);
      sdk = client;
      applyTrackingUser(client);
      for (const { error, context } of earlyErrors) _captureSentry(client, error, context);
    }).catch(error => {
      console.warn('[ErrorTracking] No se pudo iniciar el monitoreo.', error);
    }).finally(() => {
      earlyErrors.length = 0;
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    });
  }

  afterStartup(start);
}

// ---------------------------------------------------------------------------
// API pública
// ---------------------------------------------------------------------------

/**
 * Inicializa el servicio de error tracking.
 *
 * Instala el puente antes de montar React y carga el SDK después de la primera pantalla.
 *
 * Si VITE_SENTRY_DSN no está definida, opera silenciosamente en modo local.
 */
export function initErrorTracking(): void {
  if (_initialized) return;
  _initialized = true;

  const dsn = (import.meta as any).env?.VITE_SENTRY_DSN as string | undefined;

  if (typeof window !== 'undefined') {
    (window as any).captureException = captureException;

    // Polyfill defensivo para navegadores in-app de iOS (Instagram/Meta/TikTok).
    // Instagram inyecta scripts (sendDataToNative / sendPageHideMessage) que asumen
    // que window.webkit.messageHandlers siempre existe. Si no existe, lanza TypeError global.
    try {
      if (!(window as any).webkit) {
        (window as any).webkit = {};
      }
      if (!(window as any).webkit.messageHandlers) {
        (window as any).webkit.messageHandlers = new Proxy({}, {
          get: () => ({ postMessage: () => {} })
        });
      }
    } catch {
      // Ignorar en entornos donde window.webkit esté congelado
    }
  }

  if (dsn && typeof window !== 'undefined') {
    scheduleSentry(dsn);
  } else {
    if ((import.meta as any).env?.DEV) {
      console.info('[ErrorTracking] Sin VITE_SENTRY_DSN configurado — operando en modo local (console.error solamente).');
    }
  }
}

/**
 * Reporta una excepción al servicio de monitoreo configurado.
 *
 * Llamar desde `ErrorBoundary.componentDidCatch` (y de cualquier otro lugar
 * donde se quiera reportar un error fuera de los límites de React).
 */
export function captureException(error: Error, context?: ErrorContext): void {
  // Siempre loguear localmente para no perder nada en desarrollo.
  const prefix = context?.label ? `[ErrorTracking · ${context.label}]` : '[ErrorTracking]';
  console.error(prefix, error, context?.componentStack ?? '');

  const dsn = (import.meta as any).env?.VITE_SENTRY_DSN as string | undefined;
  if (sdk) _captureSentry(sdk, error, context);
  else if (dsn && _initialized) rememberEarlyError(error, context);
}

/**
 * Enriquece el contexto global del usuario en Sentry.
 */
export function setTrackingUser(user: TrackingUser | null): void {
  const dsn = (import.meta as any).env?.VITE_SENTRY_DSN as string | undefined;
  if (!dsn || !_initialized) return;

  trackingUser = user;
  if (sdk) applyTrackingUser(sdk);
}
