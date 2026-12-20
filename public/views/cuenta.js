// Cuentas: entrar, crear cuenta, recuperar la contraseña, nueva contraseña, completar el perfil (+18 y Términos) y
// Mi cuenta (datos, comunicaciones, contraseña, descargar mis datos, cerrar sesión y eliminar la cuenta).
// Rutas: #/entrar · #/registro · #/recuperar · #/cuenta · #/cuenta/perfil · #/cuenta/nueva-clave. Servidor: lib/auth.mjs.
import session from '../session.js';
import { h, raw } from '../ui.js';

const TITLES = { entrar: 'Entrar', registro: 'Crear cuenta', recuperar: 'Recuperar contraseña', 'nueva-clave': 'Nueva contraseña', perfil: 'Completa tu perfil', '': 'Mi cuenta' };
const AVISOS = {
  confirmado: ['ok', 'Tu correo quedó confirmado. Ya puedes entrar.'],
  enlace: ['err', 'El enlace venció o ya se usó. Pide uno nuevo.'],
  google: ['err', 'No pudimos entrar con Google. Intenta de nuevo o usa tu correo.'],
  sesion: ['warn', 'Tu sesión terminó. Entra otra vez para seguir.'],
  eliminada: ['ok', 'Tu cuenta y tus datos quedaron eliminados.'],
  clave: ['ok', 'Contraseña actualizada.'],
};
const LEGAL = { terminos: '/legal/terminos.html', privacidad: '/legal/privacidad.html', juego: '/legal/juego-responsable.html', cookies: '/legal/cookies.html' };
const legalLink = (k, text) => h`<a href="${LEGAL[k]}" target="_blank" rel="noopener">${text}</a>`;

// Fecha máxima para tener 18 hoy (YYYY-MM-DD, hora local).
function adultMax(d = new Date()) {
  const m = new Date(d.getFullYear() - 18, d.getMonth(), d.getDate());
  return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}-${String(m.getDate()).padStart(2, '0')}`;
}
// Misma regla que passwordProblem del servidor, para avisar antes de enviar (el servidor manda).
export function pwHint(pw, email = '') {
  if (pw.length < 10) return 'Mínimo 10 caracteres.';
  if (!/\p{L}/u.test(pw) || !/\d/.test(pw)) return 'Usa letras y números.';
  const local = email.split('@')[0].toLowerCase();
  if (local.length >= 4 && pw.toLowerCase().includes(local)) return 'No uses tu correo en la contraseña.';
  return '';
}

const GOOGLE = raw('<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.7Z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.3a12 12 0 0 0 0 10.8l4-3.1Z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9Z"/></svg>');

const field = (id, label, input, help = '') => h`<div class="au-field"><label for="${id}">${label}</label>${input}${help ? h`<small class="au-help" id="${id}-help">${help}</small>` : ''}</div>`;
const pwInput = (id, auto, extra = '') => h`<div class="au-pw"><input id="${id}" name="${id}" type="password" autocomplete="${auto}" required maxlength="72" ${raw(extra)} /><button type="button" class="au-eye" data-eye="${id}" aria-label="Mostrar contraseña" aria-pressed="false">Ver</button></div>`;
const birthInput = (value = '', help = '') => h`<input id="birthdate" name="birthdate" type="date" required min="1900-01-01" max="${adultMax()}" value="${value}"${help ? raw(' aria-describedby="birthdate-help"') : ''} />`;

function shell(title, sub, body, { aviso, foot = '' } = {}) {
  const [tone, msg] = AVISOS[aviso] ?? [];
  return h`<section class="au-card" aria-labelledby="au-title">
    <div class="au-brand"><span class="logo" aria-hidden="true"></span> oddsy<b>bet</b></div>
    <h1 id="au-title" tabindex="-1">${title}</h1>
    ${sub ? h`<p class="hint">${sub}</p>` : ''}
    ${msg ? h`<p class="au-msg ${tone}" role="status">${msg}</p>` : ''}
    <p class="au-msg err" role="alert" data-err hidden></p>
    <p class="au-msg ok" role="status" data-ok hidden></p>
    ${body}
    ${foot}
  </section>
  <p class="au-legal">+18 · ${legalLink('terminos', 'Términos')} · ${legalLink('privacidad', 'Privacidad')} · ${legalLink('juego', 'Juego responsable')} · ${legalLink('cookies', 'Cookies')}</p>`;
}

const googleBtn = () => h`<a class="btn au-google" href="/api/auth/google">${GOOGLE} Continuar con Google</a><div class="au-or"><span>o con tu correo</span></div>`;

const consentBoxes = () => h`
  <label class="au-check"><input type="checkbox" name="acceptTerms" required /> <span>Tengo 18 años o más y acepto los ${legalLink('terminos', 'Términos y condiciones')}.</span></label>
  <label class="au-check"><input type="checkbox" name="acceptPrivacy" required /> <span>Autorizo el tratamiento de mis datos personales según la ${legalLink('privacidad', 'Política de privacidad')} (Ley 1581 de 2012).</span></label>
  <label class="au-check"><input type="checkbox" name="marketing" /> <span>Quiero recibir novedades de Oddsy por correo (opcional).</span></label>`;

const VIEWS = {
  entrar: (q) => shell('Entrar', 'Inicia sesión para ver los picks, partidos y props.', h`
    ${googleBtn()}
    <form class="au-form" data-form="login" novalidate>
      ${field('email', 'Correo', raw('<input id="email" name="email" type="email" autocomplete="username" required maxlength="254" inputmode="email" />'))}
      ${field('password', 'Contraseña', pwInput('password', 'current-password'))}
      <button class="btn btn-primary au-submit" type="submit">Entrar</button>
      <button class="au-link" type="button" data-resend hidden>Reenviar el correo de confirmación</button>
    </form>`, { aviso: q.get('aviso'), foot: h`<p class="au-alt"><a href="#/recuperar">¿Olvidaste tu contraseña?</a></p><p class="au-alt">¿No tienes cuenta? <a href="#/registro">Créala gratis</a></p>` }),

  registro: () => shell('Crear cuenta', 'Gratis. Solo para mayores de 18 años.', h`
    ${googleBtn()}
    <form class="au-form" data-form="signup" novalidate>
      ${field('email', 'Correo', raw('<input id="email" name="email" type="email" autocomplete="email" required maxlength="254" inputmode="email" />'))}
      ${field('password', 'Contraseña', pwInput('password', 'new-password', 'aria-describedby="password-help" minlength="10"'), 'Mínimo 10 caracteres, con letras y números.')}
      ${field('password2', 'Repite la contraseña', pwInput('password2', 'new-password', 'minlength="10"'))}
      ${field('birthdate', 'Fecha de nacimiento', birthInput('', true), 'La pedimos para confirmar que eres mayor de edad.')}
      ${consentBoxes()}
      <button class="btn btn-primary au-submit" type="submit">Crear cuenta</button>
    </form>`, { foot: h`<p class="au-alt">¿Ya tienes cuenta? <a href="#/entrar">Entra</a></p>` }),

  recuperar: () => shell('Recuperar contraseña', 'Te enviamos un enlace para crear una nueva.', h`
    <form class="au-form" data-form="recover" novalidate>
      ${field('email', 'Correo', raw('<input id="email" name="email" type="email" autocomplete="email" required maxlength="254" inputmode="email" />'))}
      <button class="btn btn-primary au-submit" type="submit">Enviar enlace</button>
    </form>`, { foot: h`<p class="au-alt"><a href="#/entrar">Volver a entrar</a></p>` }),

  'nueva-clave': () => shell('Nueva contraseña', 'Al guardarla se cierran tus sesiones en otros equipos.', h`
    <form class="au-form" data-form="password" novalidate>
      ${field('password', 'Nueva contraseña', pwInput('password', 'new-password', 'aria-describedby="password-help" minlength="10"'), 'Mínimo 10 caracteres, con letras y números.')}
      ${field('password2', 'Repítela', pwInput('password2', 'new-password', 'minlength="10"'))}
      <button class="btn btn-primary au-submit" type="submit">Guardar contraseña</button>
    </form>`),

  perfil: (q, s) => shell('Completa tu perfil', 'Un paso más antes de entrar a Oddsy.', h`
    <form class="au-form" data-form="profile" novalidate>
      ${field('birthdate', 'Fecha de nacimiento', birthInput(s?.account?.birthdate ?? '', true), 'Oddsy es solo para mayores de 18 años.')}
      ${consentBoxes()}
      <button class="btn btn-primary au-submit" type="submit">Continuar</button>
    </form>`, { foot: h`<p class="au-alt"><button class="au-link" type="button" data-logout>Salir</button></p>` }),

  '': (q, s) => {
    const u = s.user, a = s.account;
    const hasPw = u.providers.includes('email');
    const via = u.providers.map((p) => (p === 'email' ? 'correo y contraseña' : p === 'google' ? 'Google' : p)).join(' y ');
    return shell('Mi cuenta', '', h`
      <dl class="au-data">
        <div><dt>Correo</dt><dd>${u.email}</dd></div>
        <div><dt>Entras con</dt><dd>${via || '—'}</dd></div>
        ${a ? h`<div><dt>Fecha de nacimiento</dt><dd>${a.birthdate}</dd></div><div><dt>Términos aceptados</dt><dd>versión ${a.termsVersion}</dd></div>` : ''}
      </dl>
      <label class="au-check"><input type="checkbox" data-marketing ${a?.marketing ? raw('checked') : ''} /> <span>Recibir novedades de Oddsy por correo</span></label>
      ${hasPw ? h`<details class="au-sec"><summary>Cambiar contraseña</summary>
        <form class="au-form" data-form="password" novalidate>
          ${field('password', 'Nueva contraseña', pwInput('password', 'new-password', 'minlength="10"'), 'Mínimo 10 caracteres, con letras y números. Se cierran tus otras sesiones.')}
          ${field('password2', 'Repítela', pwInput('password2', 'new-password', 'minlength="10"'))}
          <button class="btn au-submit" type="submit">Guardar contraseña</button>
        </form></details>` : ''}
      <details class="au-sec"><summary>Tus datos (Ley 1581)</summary>
        <p class="hint">Puedes conocer, actualizar, rectificar y suprimir tus datos, y revocar la autorización. Lee la ${legalLink('privacidad', 'Política de privacidad')}.</p>
        <a class="btn" href="/api/auth/export" download>Descargar mis datos</a>
      </details>
      <div class="au-actions"><button class="btn" type="button" data-logout>Cerrar sesión</button></div>
      <details class="au-sec au-danger"><summary>Eliminar mi cuenta</summary>
        <p class="hint">Se borran tu cuenta, tu perfil y tus autorizaciones. No se puede deshacer.</p>
        <form class="au-form" data-form="delete" novalidate>
          ${hasPw ? field('delpw', 'Tu contraseña', raw('<input id="delpw" name="password" type="password" autocomplete="current-password" required maxlength="200" />'))
            : field('delconfirm', 'Escribe ELIMINAR', raw('<input id="delconfirm" name="confirm" type="text" autocomplete="off" required maxlength="10" />'))}
          <button class="btn au-del" type="submit">Eliminar mi cuenta</button>
        </form></details>`, { aviso: q.get('aviso') });
  },
};

const TARGET = 'oddsy.after-login';
export function rememberTarget(hash) { try { sessionStorage.setItem(TARGET, hash); } catch { /* sin almacenamiento */ } }
function takeTarget() {
  let t = null;
  try { t = sessionStorage.getItem(TARGET); sessionStorage.removeItem(TARGET); } catch { /* sin almacenamiento */ }
  // Solo rutas internas de Oddsy (#/…), nunca otra web.
  return t && /^#\/[\w\-/?=&%.]*$/.test(t) && !/^#\/(entrar|registro|recuperar)/.test(t) ? t : '#/';
}

export default {
  title: (ctx) => TITLES[ctx.params.id ?? ''] ?? 'Mi cuenta',
  async render(el, ctx) {
    const sub = ctx.params.id ?? '';
    const s = session.get();
    el.classList.add('view-cuenta');
    el.innerHTML = String(VIEWS[sub](ctx.query, s));
    el.querySelector('#au-title')?.focus({ preventScroll: true });
    const errBox = el.querySelector('[data-err]'), okBox = el.querySelector('[data-ok]');
    const say = (box, msg) => { errBox.hidden = okBox.hidden = true; if (msg) { box.textContent = msg; box.hidden = false; box.scrollIntoView?.({ block: 'nearest' }); } };
    const done = (hash) => { location.replace(hash); };

    el.addEventListener('click', async (e) => {
      const eye = e.target.closest('[data-eye]');
      if (eye) {
        const inp = el.querySelector(`#${eye.dataset.eye}`);
        const show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        eye.textContent = show ? 'Ocultar' : 'Ver';
        eye.setAttribute('aria-pressed', String(show));
        eye.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
        return;
      }
      if (e.target.closest('[data-logout]')) { await session.logout(); location.replace('#/entrar'); location.reload(); return; }
      if (e.target.closest('[data-resend]')) {
        const email = el.querySelector('#email')?.value.trim();
        try { await session.post('resend', { email }); say(okBox, 'Si el correo está registrado y sin confirmar, te llegó un enlace nuevo.'); } catch (err) { say(errBox, err.message); }
      }
    });
    el.querySelector('[data-marketing]')?.addEventListener('change', async (e) => {
      try { await session.post('marketing', { marketing: e.target.checked }); say(okBox, e.target.checked ? 'Listo: te escribiremos novedades.' : 'Listo: no te escribiremos novedades.'); } catch (err) { e.target.checked = !e.target.checked; say(errBox, err.message); }
    });

    for (const form of el.querySelectorAll('[data-form]')) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = new FormData(form);
        const v = (k) => String(f.get(k) ?? '');
        const btn = form.querySelector('[type=submit]');
        const kind = form.dataset.form;
        // Lo que se puede revisar sin el servidor.
        if (kind === 'signup' || kind === 'password') {
          const hint = pwHint(v('password'), v('email'));
          if (hint) return say(errBox, hint);
          if (v('password') !== v('password2')) return say(errBox, 'Las contraseñas no coinciden.');
        }
        if ((kind === 'signup' || kind === 'profile') && (!f.get('acceptTerms') || !f.get('acceptPrivacy'))) return say(errBox, 'Para continuar acepta los Términos y la Política de privacidad.');
        if (kind === 'delete' && !window.confirm('¿Eliminar tu cuenta de Oddsy para siempre?')) return;
        btn.disabled = true;
        say(errBox, '');
        try {
          if (kind === 'login') {
            const r = await session.post('login', { email: v('email'), password: v('password') });
            await session.load({ fresh: true });
            return done(r.needsProfile ? '#/cuenta/perfil' : takeTarget());
          }
          if (kind === 'signup') {
            const r = await session.post('signup', { email: v('email'), password: v('password'), birthdate: v('birthdate'), acceptTerms: true, acceptPrivacy: true, marketing: Boolean(f.get('marketing')) });
            if (!r.confirm) { await session.load({ fresh: true }); return done(takeTarget()); }
            form.hidden = true;
            el.querySelector('.au-google')?.setAttribute('hidden', '');
            el.querySelector('.au-or')?.setAttribute('hidden', '');
            return say(okBox, `Listo. Te enviamos un correo a ${v('email')} para confirmar tu cuenta. Ábrelo en este mismo navegador.`);
          }
          if (kind === 'recover') {
            await session.post('recover', { email: v('email') });
            form.hidden = true;
            return say(okBox, 'Si hay una cuenta con ese correo, te llegó un enlace para crear una contraseña nueva. Revisa también el spam.');
          }
          if (kind === 'password') {
            await session.post('password', { password: v('password') });
            form.reset();
            return sub === 'nueva-clave' ? done('#/cuenta?aviso=clave') : say(okBox, 'Contraseña actualizada. Cerramos tus otras sesiones.');
          }
          if (kind === 'profile') {
            await session.post('profile', { birthdate: v('birthdate'), acceptTerms: true, acceptPrivacy: true, marketing: Boolean(f.get('marketing')) });
            await session.load({ fresh: true });
            return done(takeTarget());
          }
          if (kind === 'delete') {
            await session.post('delete', { password: v('password') || undefined, confirm: v('confirm') || undefined });
            await session.logout();
            location.replace('#/entrar?aviso=eliminada');
            return location.reload();
          }
        } catch (err) {
          if (err.code === 'confirmar') el.querySelector('[data-resend]')?.removeAttribute('hidden');
          say(errBox, err.message);
        } finally {
          btn.disabled = false;
        }
      });
    }
  },
};
