const CACHE_NAME = 'reparto-ml-v38';
const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  'https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.0/firebase-database-compat.js',
];

const ESPERA_NAV_MS = 1500;   // 03/12/2026 · arranque rápido

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(STATIC_ASSETS.map(u => u.startsWith('./') ? new Request(u, { cache: 'reload' }) : u)))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith("reparto-ml-") && k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // Nunca interceptar: Firebase, GAS, Cloudflare Worker, non-GET
  if (url.hostname.includes('firebaseio.com') ||
      (url.hostname.includes('googleapis.com') && url.hostname !== 'fonts.googleapis.com') ||
      url.hostname.includes('script.google.com') ||
      url.hostname.includes('workers.dev') ||
      url.hostname.includes('identitytoolkit') ||
      url.hostname.includes('securetoken') ||
      event.request.method !== 'GET') {
    return;
  }

  // 03/12/2026 · arranque rápido: navegación con plazo. La red tiene ESPERA_NAV_MS; si no llegó, la copia guardada al instante y la red termina
  // por detrás (la guarda para la próxima apertura; el actualizador avisa si hay versión nueva). Sin copia, espera a la red.
  // Ojo: si la red pierde la carrera nadie lee su respuesta; un clone() sin leer traba la copia en Chrome y nunca se guarda.
  // Por eso: si gana la red, una parte a la pantalla y la otra al guardado; si llegó tarde, se guarda la respuesta entera.
  if (event.request.mode === 'navigate') {
    const guardada = () => caches.match(event.request, { ignoreSearch: true })
      .then(c => c || caches.match('./index.html')).then(c => c || caches.match('./'));
    const guardar = r => caches.open(CACHE_NAME).then(cache => cache.put(event.request, r)).catch(() => {});
    let listo = false, entregar;
    const respuesta = new Promise(res => { entregar = res; });
    const dar = r => { if (!listo && r) { listo = true; entregar(r); } };
    const plazo = setTimeout(() => guardada().then(dar), ESPERA_NAV_MS);
    // Pedido propio (no event.request): Chrome corta el de la navegación apenas la pantalla recibe la copia, y la página que
    // venía en camino no llegaría a guardarse. Una respuesta redirigida se rearma (una navegación no acepta «redirected»).
    const red = fetch(event.request.url, { credentials: 'same-origin' })
      .then(r => r.redirected ? new Response(r.body, { status: r.status, statusText: r.statusText, headers: r.headers }) : r)
      .then(r => {
      if (r && r.ok) {
        clearTimeout(plazo);
        if (listo) return guardar(r);                       // llegó tarde: queda para la próxima apertura
        const copia = r.clone(); dar(r); return guardar(copia);
      }
      return guardada().then(c => { clearTimeout(plazo); dar(c || r); });   // error del servidor: mejor la copia
    }).catch(() => guardada().then(c => {
      clearTimeout(plazo);
      dar(c || new Response(
            '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
            '<body style="font-family:sans-serif;background:#0f1220;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center;padding:24px">' +
            '<div><h2>📴 Sin señal</h2><p>No se pudo cargar la app. Volvé a intentar cuando tengas conexión.</p>' +
            '<button onclick="location.reload()" style="padding:12px 24px;border-radius:8px;border:none;background:#4f7cff;color:#fff;font-size:1rem">Reintentar</button></div>',
            { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          ));
    })).catch(() => dar(Response.error()));                  // nunca dejar la apertura colgada
    event.waitUntil(red);
    event.respondWith(respuesta);
    return;
  }

  // 03/12/2026 · arranque rápido: la hoja de letras bloquea el dibujo. El <link> la pide «no-cors» (respuesta opaca: no se sabe si llegó bien y la
  // rama de abajo no la guardaba): se pide con CORS (Google Fonts lo permite), se guarda solo si llegó bien y se sirve del guardado.
  if (url.hostname === 'fonts.googleapis.com') {
    event.respondWith(
      caches.match(event.request.url, { ignoreVary: true }).then(cached => cached ||
        fetch(new Request(event.request.url, { mode: 'cors', credentials: 'omit' })).then(response => {
          if (response && response.ok) {
            const copia = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(event.request.url, copia)).catch(() => {});
          }
          return response;
        }))
    );
    return;
  }

  // Assets estáticos (Firebase SDK, fuentes, íconos): cache-first
  event.respondWith(
    caches.match(event.request).then(cached => {
      if (cached) return cached;
      return fetch(event.request).then(response => {
        if (response && response.status === 200) {
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, response.clone()));
        }
        return response;
      });
    })
  );
});
