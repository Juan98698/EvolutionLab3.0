/**
 * boot-guard.js — red de seguridad contra la "pantalla en blanco permanente".
 *
 * Es un script CLÁSICO (no módulo) y vive en /public a propósito: tiene que
 * ejecutarse incluso cuando el bundle principal de la app NO carga o lanza un
 * error antes de montar React (por ejemplo, un service worker que sirve una
 * combinación vieja/rota de archivos, o un módulo que falla al importarse).
 *
 * Qué hace:
 *  1. Registra el último error global (JS, promesas rechazadas y recursos que
 *     no cargaron) para poder mostrarlo.
 *  2. Si pasados BLANK_AFTER_MS la app no está "lista" o #root está vacío,
 *     muestra un aviso con dos salidas:
 *       - "Reparar": desregistra el service worker y borra las cachés.
 *         NO toca localStorage/IndexedDB, así que no pierde sesión ni datos.
 *       - "Borrar datos locales": limpia todo (equivale a "borrar datos del
 *         sitio"). Último recurso; cierra la sesión.
 *  3. Si la app termina cargando bien, el aviso desaparece solo.
 *
 * Señal de "app lista": la clase `auth-ready` en <body> (la agrega
 * SupabaseContext cuando termina de resolver la sesión).
 */
(function () {
  'use strict';

  if (window.performance && window.performance.mark) window.performance.mark('evolution:startup:html');

  // Runs before React, including when an essential script never finishes.
  function observeSlowStartup() {
    var performance = window.performance;
    var path = window.location.pathname;
    if (!/^\/(?:dashboard\/?|trainer\/?)?$/.test(path) || document.hidden ||
        !performance || !performance.getEntriesByType || !window.crypto || !window.crypto.randomUUID || !window.fetch) return;

    var threshold = 8000;
    var prefix = 'evolution:startup:';
    var phases = ['html', 'main', 'session-resolved', 'session-timeout', 'profile-request', 'profile-settled',
      'trainer-module-request', 'trainer-module', 'trainer-roster-request', 'trainer-roster-settled', 'trainer-ready',
      'athlete-module-request', 'athlete-module', 'athlete-plan-request', 'athlete-plan-settled', 'athlete-ready',
      'waiting-for-screen', 'monitoring', 'pwa-registration'];
    var attempt;
    var pending = [];
    var observer;
    var tasks = { count: 0, totalMs: 0, maxMs: 0 };
    var watchedAssets = {
      main: /^\/assets\/index-[\w-]+\.js$/,
      react: /^\/assets\/vendor-react-[\w-]+\.js$/,
      supabase: /^\/assets\/vendor-supabase-[\w-]+\.js$/,
      panel: /^\/assets\/(?:Trainer|Athlete)Dashboard-[\w-]+\.js$/,
      monitoring: /^\/assets\/sentrySdk-[\w-]+\.js$/,
      worker: /^\/sw\.js$/
    };

    function panel() {
      var current = window.location.pathname.replace(/\/$/, '');
      if (current === '/trainer') return 'trainer';
      if (current === '/dashboard') return 'athlete';
      if (current) return;
      try {
        var profile = JSON.parse(localStorage.getItem('pwa_user_profile'));
        if (profile && profile.onboarding_completado !== false) {
          if (profile.rol === 'entrenador') return 'trainer';
          if (profile.rol === 'cliente') return 'athlete';
        }
      } catch (e) {}
    }

    function recordTasks(entries) {
      entries.forEach(function (entry) {
        tasks.count++;
        tasks.totalMs += entry.duration;
        tasks.maxMs = Math.max(tasks.maxMs, entry.duration);
      });
    }

    if (window.PerformanceObserver && (window.PerformanceObserver.supportedEntryTypes || []).includes('longtask')) {
      try {
        observer = new window.PerformanceObserver(function (list) { recordTasks(list.getEntries()); });
        observer.observe({ type: 'longtask', buffered: true });
      } catch (e) { observer = null; }
    }

    function timing(entry) {
      return {
        startMs: Math.round(entry.startTime),
        requestMs: Math.round(entry.requestStart || 0),
        firstByteMs: Math.round(entry.responseStart || 0),
        endMs: Math.round(entry.responseEnd),
        workerMs: Math.round(entry.workerStart || 0),
        encodedBytes: entry.encodedBodySize || 0
      };
    }

    function send(payload) {
      window.fetch('/api/startup-diagnostics', {
        method: 'POST',
        body: JSON.stringify(payload),
        headers: { 'Content-Type': 'application/json' },
        credentials: 'omit',
        referrerPolicy: 'origin',
        priority: 'low',
        keepalive: true
      }).then(function (response) {
        if (response.status === 429 || response.status >= 500) enqueue(payload);
      }).catch(function () { enqueue(payload); });
    }

    function enqueue(payload) {
      pending.push(payload);
      window.addEventListener('online', flush, { once: true });
    }

    function flush() {
      pending.splice(0).forEach(send);
    }

    function report(outcome, screen, elapsed) {
      var deployment = document.querySelector('meta[name="evolution-deployment"]');
      if (!deployment || !deployment.content || !screen) return;
      attempt = attempt || window.crypto.randomUUID();
      var marks = {};
      performance.getEntriesByType('mark').forEach(function (entry) {
        var phase = entry.name.slice(prefix.length);
        if (entry.name.startsWith(prefix) && phases.includes(phase)) marks[phase] = Math.round(entry.startTime);
      });
      var assets = {};
      var navigation = performance.getEntriesByType('navigation')[0];
      if (navigation) assets.document = timing(navigation);
      performance.getEntriesByType('resource').forEach(function (entry) {
        var url = new URL(entry.name);
        if (url.origin !== location.origin) return;
        Object.keys(watchedAssets).forEach(function (name) {
          if (watchedAssets[name].test(url.pathname)) assets[name] = timing(entry);
        });
      });
      if (observer) recordTasks(observer.takeRecords());
      var payload = {
        attempt: attempt,
        deployment: deployment.content,
        panel: screen,
        outcome: outcome,
        elapsedMs: Math.ceil(elapsed),
        mobile: navigator.userAgentData ? navigator.userAgentData.mobile : /Android|iPhone|iPad|iPod|Mobile/.test(navigator.userAgent),
        standalone: window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
        connection: (navigator.connection || {}).effectiveType || null,
        online: navigator.onLine,
        phases: marks,
        assets: assets,
        longTasks: observer ? { count: tasks.count, totalMs: Math.round(tasks.totalMs), maxMs: Math.round(tasks.maxMs) } : null
      };
      if (navigator.onLine) send(payload);
      else enqueue(payload);
    }

    function stop() {
      window.clearTimeout(timeout);
      window.removeEventListener('evolution:startup:ready', onReady);
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVisibility);
      if (observer) observer.disconnect();
    }

    function onReady() {
      var screen = panel();
      var mark = performance.getEntriesByName(prefix + screen + '-ready', 'mark')[0];
      if (mark && mark.startTime > threshold && !document.hidden) report('ready', screen, mark.startTime);
      stop();
    }

    function onHide() {
      var elapsed = performance.now();
      if (!attempt && elapsed > threshold) report('pending', panel(), elapsed);
      stop();
    }

    function onVisibility() {
      if (document.hidden) onHide();
    }

    window.addEventListener('evolution:startup:ready', onReady);
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVisibility);
    var timeout = window.setTimeout(function () {
      if (!document.hidden) report('pending', panel(), Math.max(threshold + 1, performance.now()));
    }, Math.max(0, threshold + 1 - performance.now()));
  }

  observeSlowStartup();

  // Dar margen al arranque y a la comprobación inicial de la sesión.
  var BLANK_AFTER_MS = 15000;
  var CHECK_EVERY_MS = 1000;
  var OVERLAY_ID = 'evolab-boot-guard';

  var startedAt = Date.now();
  var lastError = '';

  function record(message) {
    if (!message) return;
    lastError = String(message).slice(0, 300);
  }

  // Capture = true para enterarnos también de <script>/<link> que no cargaron
  // (esos errores no burbujean hasta window).
  window.addEventListener(
    'error',
    function (event) {
      if (!event) return;
      var target = event.target;
      if (target && target !== window && (target.src || target.href)) {
        record('No se pudo cargar: ' + (target.src || target.href));
        return;
      }
      record(event.message || (event.error && event.error.message));
    },
    true
  );

  window.addEventListener('unhandledrejection', function (event) {
    var reason = event && event.reason;
    record(reason && reason.message ? reason.message : reason);
  });

  function isAppHealthy() {
    var root = document.getElementById('root');
    var ready = !!(document.body && document.body.classList.contains('auth-ready'));
    var hasContent = !!root && root.childElementCount > 0;
    return ready && hasContent;
  }

  function settle(tasks) {
    // Cada tarea se ejecuta aislada: si una falla, las demás siguen.
    return Promise.all(
      tasks.map(function (task) {
        try {
          return Promise.resolve(task()).catch(function () {});
        } catch (e) {
          return Promise.resolve();
        }
      })
    );
  }

  function unregisterServiceWorkers() {
    if (!('serviceWorker' in navigator) || !navigator.serviceWorker.getRegistrations) {
      return Promise.resolve();
    }
    return navigator.serviceWorker.getRegistrations().then(function (regs) {
      return Promise.all(
        regs.map(function (reg) {
          return reg.unregister();
        })
      );
    });
  }

  function clearCaches() {
    if (!('caches' in window)) return Promise.resolve();
    return caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          return caches.delete(key);
        })
      );
    });
  }

  function clearIndexedDb() {
    if (!window.indexedDB || typeof indexedDB.databases !== 'function') return Promise.resolve();
    return indexedDB.databases().then(function (dbs) {
      return Promise.all(
        dbs.map(function (db) {
          return new Promise(function (resolve) {
            if (!db || !db.name) return resolve();
            var req = indexedDB.deleteDatabase(db.name);
            req.onsuccess = req.onerror = req.onblocked = function () {
              resolve();
            };
          });
        })
      );
    });
  }

  function clearWebStorage() {
    try {
      localStorage.clear();
    } catch (e) {}
    try {
      sessionStorage.clear();
    } catch (e) {}
  }

  function reloadSoon() {
    window.location.reload();
  }

  /**
   * hard=false → solo service worker + cachés (conserva sesión y datos).
   * hard=true  → además localStorage, sessionStorage e IndexedDB.
   */
  function repair(hard) {
    var tasks = [unregisterServiceWorkers, clearCaches];
    if (hard) {
      clearWebStorage();
      tasks.push(clearIndexedDb);
    }
    // Si algo se cuelga, recargamos igual a los 4 s para no dejar al usuario atrapado.
    var fallback = window.setTimeout(reloadSoon, 4000);
    settle(tasks).then(function () {
      window.clearTimeout(fallback);
      reloadSoon();
    });
  }

  function makeButton(label, primary, onClick) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.style.cssText =
      'display:block;width:100%;margin-top:10px;padding:12px 16px;border-radius:12px;' +
      'font-size:13px;font-weight:700;cursor:pointer;font-family:system-ui,sans-serif;' +
      (primary
        ? 'background:rgba(0,212,255,.15);border:1px solid rgba(0,212,255,.5);color:#00d4ff;'
        : 'background:transparent;border:1px solid rgba(255,255,255,.18);color:rgba(255,255,255,.65);');
    btn.addEventListener('click', onClick);
    return btn;
  }

  function showOverlay() {
    if (document.getElementById(OVERLAY_ID) || !document.body) return;

    var overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.setAttribute('role', 'alert');
    overlay.style.cssText =
      'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;' +
      'justify-content:center;padding:24px;background:rgba(11,15,25,.94);color:#fff;' +
      'font-family:system-ui,sans-serif;text-align:center;';

    var card = document.createElement('div');
    card.style.cssText = 'max-width:340px;width:100%;';

    var title = document.createElement('div');
    title.textContent = 'La app no terminó de cargar';
    title.style.cssText = 'font-size:16px;font-weight:800;margin-bottom:8px;';

    var text = document.createElement('div');
    text.textContent =
      'Puede ser una versión guardada que quedó dañada. Reparar no borra tu sesión ni tus datos.';
    text.style.cssText = 'font-size:12px;opacity:.65;line-height:1.5;margin-bottom:6px;';

    card.appendChild(title);
    card.appendChild(text);

    if (lastError) {
      var detail = document.createElement('div');
      detail.textContent = lastError;
      detail.style.cssText =
        'font-size:10px;opacity:.4;word-break:break-word;margin:8px 0 4px;font-family:monospace;';
      card.appendChild(detail);
    }

    card.appendChild(
      makeButton('Reparar y recargar', true, function () {
        repair(false);
      })
    );
    card.appendChild(
      makeButton('Borrar datos locales (cierra sesión)', false, function () {
        var ok = window.confirm(
          'Esto borra los datos guardados en este dispositivo y cierra tu sesión. ' +
            'Las sesiones de entrenamiento sin sincronizar se perderán. ¿Continuar?'
        );
        if (ok) repair(true);
      })
    );

    overlay.appendChild(card);
    document.body.appendChild(overlay);
  }

  function hideOverlay() {
    var overlay = document.getElementById(OVERLAY_ID);
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
  }

  var timer = null;

  function tick() {
    if (isAppHealthy()) {
      // El guard vigila SOLO el arranque. Una vez que la app montó bien, se
      // desarma para siempre: cambios posteriores de `auth-ready` (logout,
      // sesión expirada) no son fallas de carga.
      hideOverlay();
      if (timer !== null) window.clearInterval(timer);
      timer = null;
      return;
    }
    if (Date.now() - startedAt >= BLANK_AFTER_MS) showOverlay();
  }

  timer = window.setInterval(tick, CHECK_EVERY_MS);

  // API mínima para depurar desde chrome://inspect y para los tests.
  window.__evolabBootGuard = {
    getLastError: function () {
      return lastError;
    },
    repair: repair
  };
})();
