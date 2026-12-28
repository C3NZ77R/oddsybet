// Clásico y antes que todo (la CSP no deja scripts en línea): enlaces de la versión anterior, tema, lo que ya nos dijo en
// ella, lo que la primera pantalla va a pedir y el service worker. Deja en self: oddsyTema (la usa «Más»), oddsyDestino (a dónde
// iba, para la bienvenida), oddsyInstala (el permiso del navegador para instalar la app), oddsyApp (true dentro de la app de
// Android, movil/), oddsyAdelanto (peticiones ya hechas, las toma datos() de base.js) y oddsyRegistro (promesa del service
// worker, para version.js).
(() => {
  self.oddsyApp = /\bOddsyApp\//.test(navigator.userAgent ?? '');
  const lee = (k) => { try { return JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch { return {}; } };

  // La versión anterior usaba #/liga/vista (enlaces compartidos, avisos del celular, el marcador de Betano): sigue viva en
  // /clasica.html. Lo de la cuenta es de esta versión, y el ícono de quien ya tenía la app instalada abre #/nba/picks: ese
  // no es un enlace, es la entrada.
  if (location.hash.startsWith('#/')) {
    const r = location.hash.slice(2), icono = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
    const NUEVAS = { entrar: 'entrar', registro: 'entrar-crear', recuperar: 'entrar-olvide', 'cuenta/perfil': 'entrar-datos', 'cuenta/nueva-clave': 'entrar-nueva' }; // las mismas de session.js
    const suya = r.match(/^(entrar|registro|recuperar|cuenta(?:\/[\w-]*)?)\/?(?:\?|$)/)?.[1];
    const aqui = suya ? NUEVAS[suya] ?? 'cuenta'
      : !r || (icono && /^nba\/(picks|seguir)$/.test(r)) ? 'hoy' : null;
    if (!aqui) { location.replace(`/clasica.html${location.hash}`); return; }
    location.replace(`/#${aqui}`);
  }

  // Quien ya confirmó en la clásica que es mayor de 18 no lo confirma otra vez.
  const mio = lee('oddsy2');
  if (!mio.mayor && typeof lee('oddsy.rg').adult === 'string') { try { localStorage.setItem('oddsy2', JSON.stringify({ ...mio, mayor: true })); } catch { /* sin almacenamiento */ } }

  // Tema: el que eligió o el del equipo; la barra del celular va del mismo color.
  const oscuro = matchMedia('(prefers-color-scheme: dark)'), raiz = document.documentElement; let tema = mio.tema;
  const pinta = () => {
    if (tema === 'light' || tema === 'dark') raiz.dataset.theme = tema; else delete raiz.dataset.theme;
    const negro = tema === 'dark' || (tema !== 'light' && oscuro.matches);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', negro ? '#000000' : '#f4f6f8');
    if (self.oddsyApp) self.Capacitor?.nativePromise?.('SystemBars', 'setStyle', { style: negro ? 'DARK' : 'LIGHT' })?.catch(() => {}); // la hora y la batería, legibles sobre ese color
  };
  self.oddsyTema = (t) => { tema = t; pinta(); };
  oscuro.addEventListener('change', pinta); pinta();

  // app.js manda a #bienvenida a quien no ha confirmado la edad: aquí queda a dónde iba. Este oyente va antes que el suyo.
  const anota = () => { if (location.hash.length > 1 && !/^#(bienvenida|pausa|\/)/.test(location.hash)) self.oddsyDestino = location.hash; };
  anota(); addEventListener('hashchange', anota);

  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); self.oddsyInstala = e; dispatchEvent(new Event('oddsy:instala')); });
  addEventListener('appinstalled', () => { self.oddsyInstala = null; dispatchEvent(new Event('oddsy:instala')); });
  if (self.oddsyApp) return; // en la app las pantallas ya están en el celular y las copias las lleva nativa.js
  // Una copia guardada puede llegar antes que version.js: queda anotada.
  navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'copia') self.oddsyCopia = e.data.at ?? ''; });

  // Lo que puede esperar a que la página cargue y el navegador quede libre: que no le quite señal a la primera pantalla.
  const enApp = /^\/(index\.html)?$/.test(location.pathname), sw = navigator.serviceWorker;
  const libre = new Promise((ok) => { addEventListener('load', () => (self.requestIdleCallback ? requestIdleCallback(ok, { timeout: 5000 }) : setTimeout(ok, 2000)), { once: true }); });
  // El service worker baja la app entera para que abra sin red.
  if (sw) self.oddsyRegistro = libre.then(() => sw.register('/sw.js')).catch(() => null);
  // Qué tan rápido abre y qué falla en los celulares de verdad, sin datos de nadie (vitals.js, la misma de la clásica). Las fallas
  // del arranque, que son las que dejan la pantalla en blanco, se guardan aquí hasta que llegue.
  if (enApp) {
    const antes = [], anotaFalla = (e) => antes.push(e), TIPOS = ['error', 'unhandledrejection'];
    for (const t of TIPOS) addEventListener(t, anotaFalla);
    libre.then(() => import('../../vitals.js')).then(({ initVitals }) => {
      for (const t of TIPOS) removeEventListener(t, anotaFalla);
      initVitals({ sample: () => fetch('/api/config').then((r) => r.json()).then((b) => b.data?.rumSample) });
      for (const e of antes) dispatchEvent(new e.constructor(e.type, e));
    }).catch(() => {});
  }

  // Adelanto: la pantalla que va a salir y sus datos bajan a la vez que app.js, no después. Solo lo que se va a usar de verdad:
  // las mismas reglas de app.js (sin la edad confirmada, bienvenida; en pausa, nada) y las mismas direcciones que pide hoy.js.
  const donde = location.hash.slice(1), pausada = Date.parse(lee('oddsy.rg').pausedUntil ?? '') > Date.now();
  const baja = (n) => { const l = document.createElement('link'); l.rel = 'modulepreload'; l.href = `/v2/js/${n}.js`; document.head.append(l); };
  if (enApp && !pausada) {
    if (!lee('oddsy2').mayor) { if (!/^(entrar|cuenta|mas|pausa)(-|$)/.test(donde)) baja('pantallas/bienvenida'); }
    else if (donde === '' || donde === 'hoy') {
      baja('pantallas/hoy'); baja('gemas'); self.oddsyAdelanto = {}; // gemas.js: la estrella del día, que Hoy siempre pide
      for (const u of ['/api/app/jugadas', '/api/app/partidos', '/api/app/resumen']) { const p = fetch(u, { signal: AbortSignal.timeout(20_000) }); p.catch(() => {}); self.oddsyAdelanto[u] = p; }
      const e = fetch('/api/cuenta/estrellas', { cache: 'no-store', signal: AbortSignal.timeout(20_000) }); e.catch(() => {}); self.oddsyAdelanto['/api/cuenta/estrellas'] = e; // la toma trae() de sesion.js
      setTimeout(() => { self.oddsyAdelanto = {}; }, 30_000); // si nadie lo tomó (se fue a otra pantalla), más tarde ya es viejo
    }
  }
})();
