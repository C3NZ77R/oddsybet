// Arranque clásico, antes que los módulos (la CSP no deja scripts en línea y este no depende de app.js):
//   1. Registra el service worker al cargar y no solo al activar avisos: así el celular puede instalar Oddsy, abrir sin
//      conexión y recibir pantallazos compartidos. Si un módulo falla, la app igual queda instalable.
//   2. Adelanta la vista que se va a abrir: precarga su módulo y pide sus datos mientras el navegador todavía baja
//      app.js y sus imports (antes: app.js → la vista → los datos, tres viajes en fila). api.js toma esas respuestas
//      de self.oddsyEarly en vez de repetir la petición.
//   3. Activa la hoja de estilos de las vistas (css/views.*.css, la arma scripts/build.mjs) sin bloquear el primer
//      pintado; app.js espera self.oddsyCss antes de pintar una vista.
navigator.serviceWorker?.register('/sw.js').catch(() => {});

(() => {
  // ---------- 3. hoja de las vistas ----------
  const sheet = document.querySelector('link[data-views]');
  self.oddsyCss = !sheet ? Promise.resolve() : new Promise((resolve) => {
    const on = () => { sheet.media = 'all'; resolve(); };
    if (sheet.sheet) on();
    else { sheet.addEventListener('load', on); sheet.addEventListener('error', on); }
  });

  // ---------- 2. la vista de entrada ----------
  try {
    const TENNIS = ['atp', 'challenger', 'wta', 'wta125'];
    const read = (k) => { try { return JSON.parse(localStorage.getItem(`oddsy.${k}`)); } catch { return null; } };
    const rg = read('rg') ?? {};
    // La primera vez sale la confirmación de +18, y con la pausa voluntaria no se muestran pronósticos: nada que adelantar.
    if (typeof rg.adult !== 'string' || Date.parse(rg.pausedUntil ?? '') > Date.now()) return;
    const stored = read('league');
    let [path] = location.hash.replace(/^#\/?/, '').split('?');
    if (!path) path = `${typeof stored === 'string' ? stored : 'nba'}/picks`;
    const [league, view, id] = path.split('/');
    if (!/^[a-z0-9-]{2,12}$/.test(league ?? '') || id) return; // un detalle (#/nba/games/123) no se adelanta
    const pad = (n) => String(n).padStart(2, '0');
    const ymd = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
    const day = (i) => { const t = new Date(); return ymd(new Date(t.getFullYear(), t.getMonth(), t.getDate() + i)); };
    const q = (o) => String(new URLSearchParams(o));
    const urls = [];
    const deps = { picks: ['picktext'], games: ['betmath', 'live', 'betano', 'tennis-form'], props: ['betmath', 'overlay', 'betano'], live: ['betmath', 'live'], insights: ['betmath'], popular: ['insights', 'betmath'] };
    if (!deps[view]) return;
    if (view === 'picks') {
      for (let i = 0; i < 3; i++) urls.push(`/api/games?${q({ league, date: day(i) })}`, `/api/picks?${q({ league, date: day(i) })}`);
      urls.push(`/api/record?${q({ league })}`);
    }
    if (view === 'games') {
      for (let i = 0; i < (TENNIS.includes(league) ? 3 : 15); i++) urls.push(`/api/games?${q({ league, date: day(i) })}`);
    }
    const early = new Map();
    for (const url of urls) early.set(url, { at: Date.now(), res: fetch(url).catch(() => null) });
    self.oddsyEarly = early;
    for (const m of [`views/${view}`, ...deps[view].map((d) => (d === 'insights' ? 'views/insights' : d))]) {
      const l = document.createElement('link');
      l.rel = 'modulepreload';
      l.href = `/${m}.js`;
      document.head.append(l);
    }
  } catch { /* sin localStorage o sin fetch: la app carga igual, solo que sin adelantarse */ }
})();
