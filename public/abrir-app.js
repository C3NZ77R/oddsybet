// Le entrega a la app el código del ingreso. Solo sirve ahí: el verificador (PKCE) está en las cookies de la app.
(() => {
  const de = new URLSearchParams(location.search), q = new URLSearchParams();
  for (const k of ['next', 'code', 'error']) { const v = de.get(k); if (v && /^[\w-]{1,200}$/.test(v)) q.set(k, v); }
  const app = `intent://entrar?${q}#Intent;scheme=oddsybet;package=bet.oddsy.app;end`;
  document.getElementById('abrir').href = app;
  document.getElementById('web').href = `/api/auth/callback?${q}`;
  location.href = app; // Chrome a veces lo deja sin tocar nada; si no, está el botón
})();
