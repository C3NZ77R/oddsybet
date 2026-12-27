// Cuenta las visitas con Vercel Web Analytics: qué página, desde qué país y con qué tipo de aparato. Sin cookies y sin saber
// quién es. Va en la app, en la clásica y en las páginas de lib/web; aparte, porque la CSP no deja scripts en línea.
// No cuenta en local ni dentro de la app de Android (movil/), que sirve sus propios archivos.
(() => {
  if (/\bOddsyApp\//.test(navigator.userAgent ?? '') || /^(localhost|127\.0\.0\.1|\[::1\]|.+\.(localhost|test))$/.test(location.hostname)) return;
  self.va ??= function () { (self.vaq ??= []).push(arguments); };
  // Solo la página: después de ? o # puede venir el código para entrar a una cuenta o el partido que alguien mira.
  self.va('beforeSend', (e) => ({ ...e, url: e.url.split(/[?#]/)[0] }));
  const s = document.createElement('script');
  s.src = '/_vercel/insights/script.js'; s.defer = true;
  document.head.append(s);
})();
