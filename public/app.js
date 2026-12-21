// Shell de Oddsy Bet: router por hash, montaje de vistas, chips de liga y boleto "Mis picks".
import { api } from './api.js';
import { store, encodePicks, decodePicks } from './store.js';
import { ui, h, empty, fmtOdds, fmtPct, bookInfo, bookChip, raw, waIcon, parsePropKey, dataOf } from './ui.js';
import { LEAGUES, leagueById, isLite } from './leagues.js';
import { statOf } from './stats.js';
import { RG_LINE, importPicks, slipModel, combinedOdds, slipText, toastMs } from './shell.js';
import { openOverlay, closeOverlay, overlayHash } from './overlay.js';
import { initPwa, buzz } from './pwa.js';
import { settings, isAdult, confirmAdult, pausedFor, addStake, overLimit, stakedToday, cop } from './prefs.js';
import { initVitals } from './vitals.js';
import session, { rememberTarget } from './session.js';

const $ = (s) => document.querySelector(s);
const LEAGUE_VIEWS = ['picks', 'games', 'live', 'props', 'insights', 'popular'];
const DETAIL_VIEWS = ['props', 'games', 'live'];
const NAMES = { cuenta: 'Mi cuenta', props: 'Props', games: 'Partidos', live: 'En vivo', picks: 'Mejores apuestas', insights: 'Tendencias', popular: 'Populares', 'tennis-rankings': 'Ranking ATP', 'tennis-player': 'Jugador ATP', ajustes: 'Ajustes', precision: 'Precisión' };
// Con la pausa voluntaria (Ajustes) estas vistas no muestran pronósticos.
const PAUSED_VIEWS = new Set(['picks', 'props', 'live', 'insights', 'popular']);
const lastLeague = () => leagueById(store.get('league')) ?? LEAGUES[0];
// El tenis solo tiene Partidos y Mejores apuestas (sin props, insights ni populares).
const viewsOf = (lg) => (isLite(lg) ? ['games', 'picks'] : LEAGUE_VIEWS);
// Oddsy abre en los pronósticos de la liga.
const home = (lg) => `#/${lg.id}/picks`;
const defaultHash = () => home(lastLeague());
const BETS_HASH = '#/mis-apuestas'; // Mis apuestas vive en el panel Mis picks; esta ruta lo abre en esa pestaña
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const OPEN_ACCOUNT = ['entrar', 'registro', 'recuperar']; // las pantallas de cuenta sin sesión
// La hoja de las vistas (boot.js la activa sin bloquear el primer pintado): una vista no se pinta sin ella. Con tope,
// por si la hoja no llega: mejor una vista sin algún estilo que «Cargando…» para siempre.
const cssReady = Promise.race([/** @type {any} */ (self).oddsyCss ?? Promise.resolve(), new Promise((r) => setTimeout(r, 3_000))]);
const idle = (fn) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 2_000 }) : setTimeout(fn, 200));

// '#/nba/props/abc?x=1' → { name, league, params, query } | null
function parse(hash) {
  const [path, qs = ''] = String(hash).replace(/^#\/?/, '').split('?');
  const seg = path.split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
  const query = new URLSearchParams(qs);
  const r = (name, league = null, id) => ({ name, league, params: id != null ? { id } : {}, query });
  // Cuentas (views/cuenta.js): params.id es la pantalla.
  if (OPEN_ACCOUNT.includes(seg[0]) && seg.length === 1) return r('cuenta', null, seg[0]);
  if (seg[0] === 'cuenta' && (seg.length === 1 || (seg.length === 2 && ['perfil', 'nueva-clave'].includes(seg[1])))) return r('cuenta', null, seg[1] ?? '');
  if (seg[0] === 'share' && seg.length === 1) return r('share');
  if (seg[0] === 'betano' && seg.length === 1) return r('betano');
  // '#/nba/seguir' era el arranque de las instalaciones viejas: no abre el panel, cae en parse → null y va a los pronósticos.
  if (seg[0] === 'mis-apuestas' && seg.length === 1) return r('mis-apuestas');
  if (seg[0] === 'tennis-rankings' && seg.length === 1) return r('tennis-rankings');
  if (seg[0] === 'ajustes' && seg.length === 1) return r('ajustes');
  if (seg[0] === 'precision' && seg.length === 1) return r('precision');
  if (seg[0] === 'tennis-player' && seg.length === 2) return r('tennis-player', null, seg[1]);
  const lg = leagueById(seg[0]);
  if (lg && viewsOf(lg).includes(seg[1]) && (seg.length === 2 || (seg.length === 3 && DETAIL_VIEWS.includes(seg[1])))) return r(seg[1], lg, seg[2]);
  return null;
}

function navigate(hash, { replace = false } = {}) {
  const target = hash.startsWith('#') ? hash : `#${hash.startsWith('/') ? '' : '/'}${hash}`;
  if (target === location.hash) return route();
  if (replace) location.replace(target);
  else location.hash = target;
}

// ---------- router ----------
let seq = 0, cleanup = null, lastKey = '', lastRoute = ''; // lastRoute: la vista abierta, para volver a ella
function runCleanup() {
  const fn = cleanup;
  cleanup = null;
  try { fn?.(); } catch (err) { console.error(err); }
}

// Pantallas de cuenta: sin sesión, solo entrar, registro y recuperar; con sesión y sin perfil (+18 y Términos), solo
// completarlo. Solo se consulta la sesión al abrir una de ellas: el resto de la app no espera a /api/auth/me. El que de
// verdad protege los datos (con REQUIRE_LOGIN=1) es el candado del servidor, lib/gate.mjs.
async function accountGuard(r) {
  let s;
  try {
    s = await session.load();
  } catch (err) {
    $('#view').innerHTML = String(ui.errorBox(err.code === 'sin-auth' ? new Error('El inicio de sesión todavía no está disponible.') : err));
    return false;
  }
  const sub = r.params.id, open = OPEN_ACCOUNT.includes(sub);
  if (!s) {
    if (open) return true;
    location.replace('#/entrar');
    return false;
  }
  if (s.needsProfile) {
    if (sub === 'perfil' || sub === 'nueva-clave') return true;
    location.replace('#/cuenta/perfil');
    return false;
  }
  if (open || sub === 'perfil') { location.replace(defaultHash()); return false; }
  return true;
}

async function route() {
  const r = parse(location.hash);
  if (!r) return location.replace(defaultHash());
  if (r.name === 'cuenta' && !(await accountGuard(r))) return;
  if (r.name === 'share') return importShare(r.query);
  if (r.name === 'betano') return importBetano(r.query);
  // Aviso, atajo o captura: abre Mis apuestas sobre la vista que estaba (antes mandaba a la NBA y cambiaba la liga guardada).
  if (r.name === 'mis-apuestas') { openSlip('apuestas', r.query); return location.replace(lastRoute || defaultHash()); }
  const my = ++seq;
  lastRoute = location.hash;
  runCleanup();
  if (r.league && r.league.id !== store.get('league')) store.set('league', r.league.id);
  const league = r.league ?? lastLeague();
  updateChrome(r, league);

  const main = $('#view');
  const el = document.createElement('div');
  el.className = `view view-${r.name} view-enter`;
  el.innerHTML = ui.loading();
  main.setAttribute('aria-busy', 'true');
  const key = `${r.name}/${league.id}/${r.params.id ?? ''}`;
  const fresh = key !== lastKey;
  const swap = () => { if (my !== seq) return; main.replaceChildren(el); if (fresh) window.scrollTo(0, 0); }; // my !== seq: ya entró otra vista
  // Vista nueva: fundido corto entre la anterior y la que entra (View Transitions); sin soporte, o con movimiento
  // reducido, el cambio es directo. Se espera al cambio para que la vista se pinte ya dentro del documento.
  if (fresh && lastKey && document.startViewTransition && !reduced.matches) {
    const t = document.startViewTransition(swap);
    t.ready.catch(() => {}); // girar el teléfono a mitad del fundido lo aborta: no es un error
    const bail = setTimeout(() => t.skipTransition(), 500); // sin cuadros (pestaña de fondo, equipo lento) el fundido no retiene la vista
    await t.updateCallbackDone.catch(() => {});
    clearTimeout(bail);
    if (my !== seq) return;
  } else swap();
  // También al abrir un detalle o cambiar de liga: el enlace pulsado desaparece y el foco caería en <body>.
  if (fresh && lastKey) main.focus({ preventScroll: true });
  lastKey = key;
  setTitle(NAMES[r.name], r.league);

  const ctx = { league: league.id, leagueInfo: league, route: r.name, params: r.params, query: r.query, api, store, ui, navigate };
  const paused = pausedFor();
  if (paused && PAUSED_VIEWS.has(r.name)) { // pausa voluntaria: ni pronósticos ni cuotas hasta que termine
    const d = Math.ceil(paused / 86_400_000);
    el.innerHTML = h`<section class="card rg-pause"><h1>Estás en pausa</h1><p>Elegiste no ver pronósticos por un tiempo. Faltan ${d} ${d === 1 ? 'día' : 'días'}.</p><p>Puedes cambiar esto en <a href="#/ajustes">Ajustes</a> cuando termine.</p></section>`;
    main.removeAttribute('aria-busy');
    return;
  }
  try {
    const [m] = await Promise.all([import(`./views/${r.name}.js`).catch((err) => {
      throw new Error(`No se pudo cargar la vista «${NAMES[r.name]}». ${err.message}`);
    }), cssReady]);
    const mod = m.default;
    if (my !== seq) return;
    if (!mod?.render) throw new Error(`La vista «${NAMES[r.name]}» no exporta render().`);
    setTitle((typeof mod.title === 'function' ? mod.title(ctx) : mod.title) || NAMES[r.name], r.league);
    const ret = await mod.render(el, ctx);
    if (typeof ret !== 'function') return;
    if (my === seq) cleanup = ret;
    else try { ret(); } catch (err) { console.error(err); }
  } catch (err) {
    if (my !== seq) return;
    console.error(err);
    el.innerHTML = ui.errorBox(err);
  } finally {
    if (my === seq) main.removeAttribute('aria-busy');
    // .view-enter anima lo que entra mientras la vista carga; se quita después para que los repintados no se animen.
    setTimeout(() => el.classList.remove('view-enter'), 700);
  }
}

function setTitle(title, league) {
  document.title = `${title}${league ? ` · ${league.title}` : ''} | Oddsy Bet`;
}

function updateChrome(r, league) {
  for (const a of document.querySelectorAll('#nav [data-nav]')) {
    const v = a.dataset.nav;
    if (LEAGUE_VIEWS.includes(v)) a.href = `#/${(viewsOf(league).includes(v) ? league : LEAGUES[0]).id}/${v}`;
    if (v === r.name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  $('.brand').href = home(league);
  document.body.dataset.sport = league.sport; // acento de color del deporte (styles.css)
  const chips = $('#leagues');
  chips.hidden = !r.league;
  if (r.league) {
    const fav = settings().favorites; // las favoritas de Ajustes van primero
    const ordered = [...LEAGUES].sort((a, b) => Number(fav.includes(b.id)) - Number(fav.includes(a.id)));
    chips.innerHTML = h`${ordered.map((l) => h`<a href="#/${l.id}/${viewsOf(l).includes(r.name) ? r.name : 'games'}"${l.id === r.league.id ? raw(' aria-current="page"') : ''}>${l.title}</a>`)}`;
    const cur = chips.querySelector('[aria-current]');
    if (cur) chips.scrollLeft = cur.offsetLeft - chips.offsetLeft - 16; // solo horizontal: no mueve la página
  }
}

// ---------- compartir picks ----------
function importShare(query) {
  const incoming = decodePicks(query.get('p'));
  // El boleto nunca pasa de 50 picks, el mismo tope que decodePicks.
  const add = importPicks(store.get('picks'), incoming);
  if (add.length) store.set('picks', [...store.get('picks'), ...add]);
  toast(incoming.length
    ? `Se agregaron ${add.length} de ${incoming.length} picks que alguien armó con el modelo de Oddsy. Van aparte en tu boleto: la cuota viene del enlace, sin verificar.`
    : 'Este enlace no tiene picks válidos.');
  if (incoming.length) openSlip();
  const lg = leagueById(incoming[0]?.league);
  location.replace(lg ? `#/${lg.id}/picks` : defaultHash());
}

// ---------- líneas de Betano (las trae el marcador de public/betano.js) ----------
async function importBetano(query) {
  const { decodeAll: decodeBetano, save: saveBetano } = await import('./betano.js'); // solo con el marcador: fuera del arranque
  const { lines, games } = await decodeBetano(query.get('d'));
  const n = Object.keys(lines).length, players = new Set(Object.keys(lines).map((k) => k.split('|')[0])).size;
  // Con props, a los de la NBA; si solo hay partidos, a los Partidos de la última liga.
  const back = n ? '#/nba/props' : `#/${lastLeague().id}/games`;
  const what = [n && `${n} líneas de ${players} jugadores`, games.length && `cuotas de ${games.length} partidos`].filter(Boolean).join(' y ');
  if (what && !window.confirm(`¿Guardar ${what} de Betano? Solo si las trajiste tú con el marcador de Oddsy.`)) { location.replace(back); return; }
  if (what) saveBetano(store, lines, games);
  toast(what ? `Llegaron ${what} de Betano.` : 'Este enlace no trae cuotas de Betano.');
  location.replace(back);
}

async function sharePicks() {
  const url = `${location.origin}${location.pathname}#/share?p=${encodePicks(store.get('picks'))}`;
  try {
    await navigator.clipboard.writeText(url);
    toast('Enlace copiado. Quien lo abra recibirá estos picks.');
  } catch {
    window.prompt('Copia este enlace para compartir tus picks:', url);
  }
}

function shareWhatsApp() {
  const picks = store.get('picks');
  const url = `${location.origin}${location.pathname}#/share?p=${encodePicks(picks)}`;
  const text = slipText(picks, url, fmtOdds);
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}

// ---------- boleto ----------
const leagueTitle = (id) => leagueById(id)?.title ?? id;
const pickLi = (p) => h`<li class="slip-pick">
  <div class="slip-txt"><span class="slip-label">${p.label}</span>${p.league ? h`<small>${leagueTitle(p.league)}</small>` : ''}</div>
  <b class="slip-price">${fmtOdds(p.price)}</b>
  <button type="button" class="icon-btn sm" data-remove="${p.id}" aria-label="Quitar ${p.label}">✕</button>
</li>`;

function renderSlip() {
  const picks = store.get('picks');
  $('#slipCount').textContent = picks.length || '';
  $('#fabCount').textContent = picks.length;
  const body = $('#slipBody'), foot = $('#slipFoot');
  if (!picks.length) {
    body.innerHTML = empty('Sin picks todavía.');
    foot.innerHTML = '';
    return;
  }
  const { own, shared, warnings, blocked, total } = slipModel(picks);
  const groups = new Map();
  for (const p of own) {
    const k = bookInfo(p.book).key;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  }
  body.innerHTML = h`${warnings.map((w) => h`<p class="slip-warn">${w}</p>`)}
    ${[...groups.values()].map((list) => h`<section class="slip-group" aria-label="${bookInfo(list[0].book).name}: ${list.length} ${list.length === 1 ? 'pick' : 'picks'}">
      <header class="slip-ghead">${bookChip(list[0].book)}<span class="slip-n">${list.length}/${picks.length}</span>${list.length > 1 && !blocked ? h`<span class="slip-par" title="Cuota combinada del modelo">${fmtOdds(combinedOdds(list))}</span>` : ''}</header>
      <ul>${list.map(pickLi)}</ul></section>`)}
    ${shared.length ? h`<section class="slip-group slip-shared" aria-labelledby="slipSharedTitle">
      <header class="slip-ghead"><h3 id="slipSharedTitle">Picks que te compartieron</h3><span class="slip-n">${shared.length}/${picks.length}</span></header>
      <p class="slip-gnote">Cuota del enlace, sin verificar: no entra en la combinada.</p>
      <ul>${shared.map(pickLi)}</ul>
      <p class="slip-gnote"><button type="button" class="btn sm" data-drop-shared>Descartar los compartidos</button></p></section>` : ''}`;
  foot.innerHTML = h`<dl class="slip-total">
      <div><dt>Picks</dt><dd>${picks.length}</dd></div>
      <div><dt title="Solo una referencia: picks del mismo partido se influyen entre sí y cada casa combina a su manera">Cuota combinada</dt><dd>${fmtOdds(total)}</dd></div>
      <div><dt title="Probabilidad implícita en la cuota combinada, con el margen de Oddsy">Probabilidad</dt><dd>${fmtPct(total ? 1 / total : null, 1)}</dd></div>
    </dl>
    <div data-pairs></div>
    <p class="slip-note"><b>${RG_LINE}</b></p>
    ${stakeForm()}
    <div class="slip-actions"><button type="button" class="btn btn-primary" data-share>Compartir</button><button type="button" class="btn btn-wa" data-share-wa>${waIcon}WhatsApp</button><button type="button" class="btn" data-clear>Vaciar</button></div>`;
  renderPairs(picks);
}

// «Lo aposté»: registra el monto del día para el tope diario de Ajustes (solo en este celular).
function stakeForm() {
  const { dailyLimit } = settings(), today = stakedToday();
  return h`<form class="slip-stake" data-stake>
    <label><span>¿Cuánto apostaste?</span><input type="number" name="amount" inputmode="numeric" min="0" step="1000" placeholder="COP" required></label>
    <button type="submit" class="btn sm">Registrar</button>
    <small>Hoy: ${cop(today)}${dailyLimit ? ` de ${cop(dailyLimit)} (tu tope)` : ''}</small>
  </form>`;
}

// Props del mismo partido: cuánto acierta uno cuando acierta el otro, con los game logs de los dos jugadores.
let pairsRun = 0;
async function renderPairs(picks) {
  const run = ++pairsRun;
  const legs = picks.map((p) => ({ p, k: parsePropKey(p.id) })).filter(({ p, k }) => k?.athleteId != null && k.gameId != null && k.stat && Number.isFinite(k.line) && leagueById(p.league));
  const pairs = legs.flatMap((a, i) => legs.slice(i + 1).filter((b) => String(b.k.gameId) === String(a.k.gameId) && String(b.k.athleteId) !== String(a.k.athleteId)).map((b) => [a, b])).slice(0, 6);
  if (!pairs.length) return;
  const { pairHits } = await import('./betmath.js'); // fuera del arranque: la vista de inicio no lo usa
  const keyOf = (x) => `${x.p.league}|${x.k.athleteId}`;
  const keys = [...new Set(pairs.flat().map(keyOf))];
  const logs = new Map(await Promise.all(keys.map(async (key) => [key, dataOf(await api.gamelog(...key.split('|')).catch(() => null))])));
  const box = $('#slipFoot [data-pairs]');
  if (run !== pairsRun || !box) return;
  const leg = (x) => ({ games: logs.get(keyOf(x))?.games, valueOf: (g) => statOf(leagueById(x.p.league).sport, x.k.stat, g.stats), line: x.k.line, side: x.k.side });
  const pct = (a, b) => fmtPct(b ? a / b : null, 0);
  box.innerHTML = h`${pairs.map(([a, b]) => {
    const r = pairHits(leg(a), leg(b)), A = a.k.player, B = b.k.player;
    return r.n < 3 || !r.aHits
      ? h`<p class="slip-note">${A} y ${B}: hay pocos partidos juntos para comparar sus picks.</p>`
      : h`<p class="slip-note">${A} y ${B}: en ${r.n} partidos juntos, cuando ${A} acertó, ${B} también el ${pct(r.both, r.aHits)} de las veces (en total, el ${pct(r.bHits, r.n)}).${r.n < 8 ? ' Muestra pequeña.' : ''}</p>`;
  })}`;
}

const wide = window.matchMedia('(min-width: 1280px)');
let slipOpen = false;
function syncSlip() {
  const drawer = !wide.matches;
  $('#slip').hidden = drawer && !slipOpen;
  $('#slip').classList.toggle('open', drawer && slipOpen);
  $('#slipFab').setAttribute('aria-expanded', String(drawer && slipOpen));
}
// ---------- pestañas del panel: Boleto y Mis apuestas ----------
let slipTab = 'boleto', betsView = null; // betsView: la vista de Mis apuestas se monta una vez y queda viva (no pierde lo escrito)
function showSlipTab(tab, query = new URLSearchParams()) {
  slipTab = tab;
  const bets = tab === 'apuestas';
  for (const b of document.querySelectorAll('[data-slip-tab]')) b.setAttribute('aria-pressed', String(b.dataset.slipTab === tab));
  $('#slipBody').hidden = $('#slipFoot').hidden = bets;
  const el = $('#slipBets');
  el.hidden = !bets;
  if (!bets) return;
  if (betsView) return el.dispatchEvent(new Event('oddsy:show')); // vuelve a verse: refresca la lista y lee el pantallazo compartido
  el.innerHTML = ui.loading(3);
  betsView = import('./views/seguir.js').then((m) => m.default.render(el, { api, store, ui, query }))
    .catch((err) => { betsView = null; el.innerHTML = ui.errorBox(err); });
}

function openSlip(tab = slipTab, query) {
  slipOpen = true;
  syncSlip();
  showSlipTab(tab, query);
  if (!wide.matches) openOverlay('slip', () => closeSlip()); // cajón: atrás lo cierra
  if (!wide.matches) $('#slip .slip-close').focus();
}
function closeSlip(focusFab) {
  slipOpen = false;
  syncSlip();
  closeOverlay('slip');
  if (focusFab) $('#slipFab').focus();
}

// ---------- utilidades del shell ----------
let toastTimer;
function armToast() {
  const t = $('#toast');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), toastMs(t.textContent));
}
function toast(msg) {
  $('#toast').textContent = msg;
  $('#toast').classList.add('show');
  armToast();
}
// Se detiene mientras el puntero o el foco estén encima, para terminar de leerlo.
for (const ev of ['pointerenter', 'focusin']) $('#toast').addEventListener(ev, () => clearTimeout(toastTimer));
for (const ev of ['pointerleave', 'focusout']) $('#toast').addEventListener(ev, () => $('#toast').classList.contains('show') && armToast());

// ---------- eventos ----------
$('#view').addEventListener('click', (e) => { if (e.target.closest('[data-retry]')) route(); });
$('[data-skip]').addEventListener('click', (e) => { e.preventDefault(); $('#view').focus(); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (slipOpen && !wide.matches) closeSlip(true);
});

$('#slipFab').addEventListener('click', () => (slipOpen ? closeSlip() : openSlip()));
$('#slip').addEventListener('click', (e) => {
  const rm = e.target.closest('[data-remove]');
  if (rm) { store.removePick(rm.dataset.remove); $('#slipTitle').focus(); return; }
  if (e.target.closest('[data-slip-close]')) return closeSlip(true);
  const tab = e.target.closest('[data-slip-tab]');
  if (tab) return showSlipTab(tab.dataset.slipTab);
  if (e.target.closest('[data-retry]')) return showSlipTab('apuestas'); // no cargó Mis apuestas
  if (e.target.closest('[data-share-wa]')) return shareWhatsApp();
  if (e.target.closest('[data-share]')) return sharePicks();
  if (e.target.closest('[data-drop-shared]')) { store.set('picks', store.get('picks').filter((p) => !p.shared)); $('#slipTitle').focus(); return; }
  if (e.target.closest('[data-clear]') && window.confirm('¿Vaciar el boleto?')) store.set('picks', []);
});
$('#slip').addEventListener('submit', (e) => {
  if (!e.target.matches('[data-stake]')) return;
  e.preventDefault();
  const amount = Number(new FormData(e.target).get('amount'));
  if (!(amount > 0)) return;
  if (overLimit(amount) && !window.confirm(`Con ${cop(amount)} pasas tu tope diario de ${cop(settings().dailyLimit)}. Detenerse ahora es lo más sano. ¿Registrarlo igual?`)) return;
  addStake(amount);
  toast(`Registrado: ${cop(amount)}. Hoy llevas ${cop(stakedToday())}.`);
  renderSlip();
});
wide.addEventListener('change', syncSlip);

store.on('picks', renderSlip);
store.on('picks', (v, prev) => { if ((v?.length ?? 0) > (prev?.length ?? 0)) buzz('add'); });
store.on('rg', renderSlip);
store.on('settings', () => { renderSlip(); if (lastRoute) updateChrome(parse(lastRoute) ?? { league: null }, lastLeague()); });

window.addEventListener('hashchange', (e) => { if (!overlayHash(e)) route(); });
// Cuentas. body[data-auth]: 'off' sin inicio de sesión configurado (no se muestra nada de cuentas), 'guest' sin sesión,
// 'in' con sesión y 'out' cuando el servidor exige entrar (REQUIRE_LOGIN): ahí auth.css deja solo la tarjeta de entrar.
const acct = $('.acct-link'), legal = $('footer .legal-links');
let hadSession = false; // para decir «tu sesión terminó» solo a quien de verdad había entrado
function showAccount(s) {
  if (session.ready()) hadSession = true;
  const configured = s !== undefined;
  if (acct) acct.hidden = !configured;
  if (legal) legal.hidden = !configured;
  if (!configured) return void (document.body.dataset.auth = 'off');
  if (document.body.dataset.auth !== 'out' || session.ready()) document.body.dataset.auth = session.ready() ? 'in' : 'guest';
  if (acct) {
    acct.href = s ? '#/cuenta' : '#/entrar';
    acct.querySelector('span').textContent = s ? 'Mi cuenta' : 'Entrar';
    acct.setAttribute('aria-label', s ? 'Mi cuenta' : 'Entrar');
  }
}
session.onChange(showAccount);
// Una llamada al API supo que hace falta la sesión (candado activo) o el perfil: a la pantalla que toca, sin perder la vista.
window.addEventListener('oddsy:auth', (e) => {
  if (parse(location.hash)?.name === 'cuenta') return;
  rememberTarget(location.hash);
  if (e.detail === 'perfil') return location.replace('#/cuenta/perfil');
  document.body.dataset.auth = 'out';
  location.replace(hadSession ? '#/entrar?aviso=sesion' : '#/entrar');
});
// Tocar un aviso con Oddsy abierto: el service worker pide abrir Mis apuestas (sin sacar a la persona de su vista).
navigator.serviceWorker?.addEventListener('message', (e) => {
  const hash = e.data?.type === 'open' ? new URL(e.data.url, location.origin).hash : '';
  if (hash === BETS_HASH) openSlip('apuestas');
  else if (hash) location.hash = hash;
});
// ---------- deslizar entre ligas ----------
// Un deslizamiento horizontal claro sobre la vista pasa a la liga vecina (en el orden de los chips), en la misma vista.
// No cuenta si empieza sobre algo que ya se desliza de lado (tablas, chips, gráficos).
function scrollsX(el) {
  for (let n = el; n && n !== document.body; n = n.parentElement) if (n.scrollWidth > n.clientWidth + 4 && getComputedStyle(n).overflowX !== 'visible') return true;
  return false;
}
function initSwipe() {
  let x0 = null, y0 = 0, t0 = 0;
  $('#view').addEventListener('touchstart', (e) => {
    x0 = e.touches.length === 1 && !scrollsX(e.target) && !e.target.closest('input, select, textarea, [data-no-swipe]') ? e.touches[0].clientX : null;
    y0 = e.touches[0]?.clientY ?? 0; t0 = Date.now();
  }, { passive: true });
  $('#view').addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    x0 = null;
    if (Math.abs(dx) < 90 || Math.abs(dy) > 45 || Date.now() - t0 > 600) return;
    const r = parse(location.hash);
    if (!r?.league || r.params.id) return; // solo en las listas de una liga, no en un detalle
    const chips = [...document.querySelectorAll('#leagues a')];
    const i = chips.findIndex((a) => a.getAttribute('aria-current'));
    const next = chips[i + (dx < 0 ? 1 : -1)];
    if (!next) return;
    buzz('tap');
    location.hash = next.getAttribute('href');
  }, { passive: true });
}

// ---------- mayoría de edad ----------
// Oddsy habla de apuestas: la primera vez pide confirmar +18 (política de Google Play y ley colombiana). Se guarda en el
// navegador; sin confirmar, no se monta ninguna vista.
function ageGate() {
  if (isAdult()) return Promise.resolve();
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'age-gate';
    d.setAttribute('aria-labelledby', 'ageTitle');
    d.innerHTML = String(h`<h2 id="ageTitle">Oddsy es solo para mayores de 18 años</h2>
      <p>Aquí hay estadísticas y probabilidades de apuestas deportivas. Ninguna apuesta es segura: juega solo lo que puedas perder.</p>
      <div class="age-btns"><button type="button" class="btn btn-primary" data-adult>Soy mayor de 18</button><button type="button" class="btn" data-minor>Soy menor</button></div>`);
    document.body.append(d);
    d.addEventListener('cancel', (e) => e.preventDefault()); // Escape no lo salta
    d.addEventListener('click', (e) => {
      if (e.target.closest('[data-adult]')) { confirmAdult(); d.close(); d.remove(); resolve(); }
      if (e.target.closest('[data-minor]')) d.innerHTML = String(h`<h2 id="ageTitle">Vuelve cuando seas mayor de edad</h2><p>Oddsy no está disponible para menores de 18 años.</p>`);
    });
    d.showModal();
  });
}

syncSlip();
renderSlip();
initSwipe();
// Lo que no hace falta para el primer pintado (chat, burbujas de ayuda, pistas de scroll, tarjetas para compartir) se
// baja cuando el navegador queda libre, después de la hoja de las vistas (el chat usa sus estilos).
// ¿Hay cuentas? Se pregunta cuando el navegador queda libre: sin configurar (503 sin-auth), nada de cuentas se muestra.
cssReady.then(() => idle(() => session.load().catch(() => showAccount(undefined))));
cssReady.then(() => idle(() => Promise.all(['chat', 'fabs', 'tips', 'scrollhint', 'sharecard'].map((n) => import(`./${n}.js`)))
  .then(([chat, fabs, tips, hints, cards]) => { chat.initChat(); fabs.initFabs(); tips.initTips(); hints.initScrollHints(); cards.initShareCards(toast); })
  .catch((err) => console.error(err))));
initPwa({ toast, refresh: () => { api.clear?.(); return route(); } });
initVitals({ sample: () => api.get('/api/config').then((b) => b.data?.rumSample) });
ageGate().then(route);
