// Clásico y antes que todo (la CSP no deja scripts en línea): enlaces de la versión anterior, tema, lo que ya nos dijo en
// ella y el service worker. Deja en self: oddsyTema (la usa «Más»), oddsyDestino (a dónde iba, para la bienvenida),
// oddsyInstala (el permiso del navegador para instalar la app) y oddsyApp (true dentro de la app de Android, movil/).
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
  navigator.serviceWorker?.register('/sw.js').catch(() => {});
})();
