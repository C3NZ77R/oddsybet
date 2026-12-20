// Shell de Oddsy Bet: router por hash, montaje de vistas, chips de liga y boleto "Mis picks".
import { api } from './api.js';
import { store, encodePicks, decodePicks } from './store.js';
import { ui, h, empty, fmtOdds, fmtPct, bookInfo, bookChip, raw, waIcon, parsePropKey, dataOf } from './ui.js';
import { LEAGUES, leagueById, isLite } from './leagues.js';
import { pairHits } from './betmath.js';
import { statOf } from './stats.js';
import { decodeAll as decodeBetano, save as saveBetano } from './betano.js';
import { RG_LINE, importPicks, slipModel, combinedOdds, slipText, toastMs } from './shell.js';
import { initChat } from './chat.js';
import { openOverlay, closeOverlay, overlayHash } from './overlay.js';
import { initFabs } from './fabs.js';
import { initTips } from './tips.js';
import { initScrollHints } from './scrollhint.js';
import session from './session.js';
import { rememberTarget } from './views/cuenta.js';

const $ = (s) => document.querySelector(s);
const LEAGUE_VIEWS = ['picks', 'games', 'live', 'props', 'insights', 'popular'];
const DETAIL_VIEWS = ['props', 'games', 'live'];
const NAMES = { cuenta: 'Mi cuenta', props: 'Props', games: 'Partidos', live: 'En vivo', picks: 'Mejores apuestas', insights: 'Tendencias', popular: 'Populares', 'tennis-rankings': 'Ranking ATP', 'tennis-player': 'Jugador ATP' };
const lastLeague = () => leagueById(store.get('league')) ?? LEAGUES[0];
// El tenis solo tiene Partidos y Mejores apuestas (sin props, insights ni populares).
const viewsOf = (lg) => (isLite(lg) ? ['games', 'picks'] : LEAGUE_VIEWS);
// Oddsy abre en los pronósticos de la liga.
const home = (lg) => `#/${lg.id}/picks`;
const defaultHash = () => home(lastLeague());
const BETS_HASH = '#/mis-apuestas'; // Mis apuestas vive en el panel Mis picks; esta ruta lo abre en esa pestaña
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const OPEN_ACCOUNT = ['entrar', 'registro', 'recuperar']; // las únicas pantallas sin sesión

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

// Candado de la interfaz: sin sesión solo se ven entrar, registro y recuperar; con sesión y sin perfil (+18 y Términos),
// solo completarlo. El que de verdad protege los datos es el del servidor (lib/gate.mjs): esto solo ordena las pantallas.
async function guard(r) {
  let s;
  try {
    s = await session.load();
  } catch (err) {
    const main = $('#view');
    main.innerHTML = String(ui.errorBox(err.code === 'sin-auth' ? new Error('El inicio de sesión todavía no está configurado en este servidor.') : err));
    return false;
  }
  const sub = r?.name === 'cuenta' ? r.params.id : null;
  const open = OPEN_ACCOUNT.includes(sub);
  document.body.dataset.auth = session.ready() ? 'in' : 'out';
  if (!s) {
    if (open) return true;
    if (r && location.hash) rememberTarget(location.hash);
    location.replace('#/entrar');
    return false;
  }
  if (s.needsProfile) {
    if (sub === 'perfil' || sub === 'nueva-clave') return true;
    if (r && !open) rememberTarget(location.hash);
    location.replace('#/cuenta/perfil');
    return false;
  }
  if (open || sub === 'perfil') { location.replace(defaultHash()); return false; }
  return true;
}

async function route() {
  const r = parse(location.hash);
  if (!(await guard(r))) return;
  if (!r) return location.replace(defaultHash());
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
  try {
    const mod = (await import(`./views/${r.name}.js`).catch((err) => {
      throw new Error(`No se pudo cargar la vista «${NAMES[r.name]}». ${err.message}`);
    })).default;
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
    chips.innerHTML = h`${LEAGUES.map((l) => h`<a href="#/${l.id}/${viewsOf(l).includes(r.name) ? r.name : 'games'}"${l.id === r.league.id ? raw(' aria-current="page"') : ''}>${l.title}</a>`)}`;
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
    <div class="slip-actions"><button type="button" class="btn btn-primary" data-share>Compartir</button><button type="button" class="btn btn-wa" data-share-wa>${waIcon}WhatsApp</button><button type="button" class="btn" data-clear>Vaciar</button></div>`;
  renderPairs(picks);
}

// Props del mismo partido: cuánto acierta uno cuando acierta el otro, con los game logs de los dos jugadores.
let pairsRun = 0;
async function renderPairs(picks) {
  const run = ++pairsRun;
  const legs = picks.map((p) => ({ p, k: parsePropKey(p.id) })).filter(({ p, k }) => k?.athleteId != null && k.gameId != null && k.stat && Number.isFinite(k.line) && leagueById(p.league));
  const pairs = legs.flatMap((a, i) => legs.slice(i + 1).filter((b) => String(b.k.gameId) === String(a.k.gameId) && String(b.k.athleteId) !== String(a.k.athleteId)).map((b) => [a, b])).slice(0, 6);
  if (!pairs.length) return;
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
wide.addEventListener('change', syncSlip);

store.on('picks', renderSlip);

window.addEventListener('hashchange', (e) => { if (!overlayHash(e)) route(); });
// Una llamada al API supo que la sesión terminó (o falta el perfil): a la pantalla que toca, sin perder la vista.
window.addEventListener('oddsy:auth', (e) => {
  if (parse(location.hash)?.name === 'cuenta') return;
  rememberTarget(location.hash);
  if (e.detail === 'perfil') return location.replace('#/cuenta/perfil');
  location.replace('#/entrar?aviso=sesion');
});
session.onChange(() => { document.body.dataset.auth = session.ready() ? 'in' : 'out'; });
// Tocar un aviso con Oddsy abierto: el service worker pide abrir Mis apuestas (sin sacar a la persona de su vista).
navigator.serviceWorker?.addEventListener('message', (e) => {
  const hash = e.data?.type === 'open' ? new URL(e.data.url, location.origin).hash : '';
  if (hash === BETS_HASH) openSlip('apuestas');
  else if (hash) location.hash = hash;
});
syncSlip();
renderSlip();
initChat();
initFabs();
initTips();
initScrollHints();
route();
