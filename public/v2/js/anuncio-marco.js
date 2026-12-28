// El marco del anuncio (/anuncio-marco.html): carga el programa de ayeT-Studios y le cuenta a /anuncio.html qué pasa. Corre
// aislado (sin allow-same-origin), así que solo se hablan con mensajes; por lo mismo es un script normal y no un módulo.
//   de aquí para afuera  { anuncio: 'aqui' | 'hay' | 'visto' | 'falla', m }   m: lo que dijo su programa, para elegir el texto
//   de afuera para acá   { anuncio: 'pide', lugar, persona, espacio } y, cuando hay uno, { anuncio: 'muestra' }
(() => {
  const SDK = 'https://cdn.ayet.io/offerwall/js/ayetvideosdk.min.js', afuera = window.parent;
  if (afuera === window) return; // abierta sola no hace nada
  // location.origin es el de la dirección (el de Oddsy), aunque el del marco sea «null».
  const di = (anuncio, m) => afuera.postMessage({ anuncio, ...(m && { m: String(m.message ?? m).slice(0, 200) }) }, location.origin);
  let sdk = null, pidio = false;

  const carga = () => new Promise((ok, no) => { const s = document.createElement('script'); s.src = SDK; s.async = true; s.onload = ok; s.onerror = () => no(new Error('bloqueado')); document.head.append(s); });
  async function pide(d) {
    await carga(); if (!window.AyetVideoSdk) throw new Error('bloqueado');
    sdk = window.AyetVideoSdk;
    await Promise.race([sdk.init(d.lugar, d.persona, null), new Promise((_, no) => { setTimeout(no, 20_000, new Error('nada')); })]);
    // Completo o premiado: cualquiera de los dos manda a contar, porque quien decide es el servidor.
    Object.assign(sdk, { callbackRewarded: () => di('visto'), callbackComplete: () => di('visto'), callbackPlaying() {}, callbackProgress() {}, callbackError: (m) => di('falla', m ?? 'corte') });
    sdk.requestAd(d.espacio, () => di('hay'), (m) => di('falla', m ?? 'nada'));
  }

  addEventListener('message', (e) => {
    if (e.source !== afuera || e.origin !== location.origin) return; // solo la página de Oddsy que lo abrió
    if (e.data?.anuncio === 'pide' && !pidio) { pidio = true; pide(e.data).catch((x) => di('falla', x ?? 'nada')); }
    else if (e.data?.anuncio === 'muestra') sdk?.playFullsizeAd();
  });
  di('aqui');
})();
