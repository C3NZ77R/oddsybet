// Partidos: lista por fecha (#/{liga}/games) y detalle (#/{liga}/games/{id}). Tenis (ATP): jugadores con bandera y rank,
// sin tendencias ni récords de equipo; el detalle lleva ?date= para encontrar el partido.
// Cuotas: solo las del modelo Oddsy (/api/markets): probabilidad, cuota justa y cuota Oddsy. Apuestas del público: sin fuente gratuita.
import * as bm from '../betmath.js';
import { LEAGUES, leagueById } from '../leagues.js';
import { statForMarket } from '../stats.js';
import { ui as baseUi, dataOf, propKey, ymd } from '../ui.js';
import { mainTotal } from '../live.js';
import * as B from '../betano.js';
import { formDots, formSection } from '../tennis-form.js';

const DAYS = 15; // hoy + 14
const TENNIS_DAYS = 3; // ESPN solo publica el cuadro de los próximos días
const SURF = { hard: 'Dura', clay: 'Arcilla', grass: 'Hierba' };
const REFRESH_MS = 60_000;
const REC_ORDER = ['overall', 'home', 'road', 'vsconf', 'vsdiv'];
const REC_LABEL = { overall: 'Total', home: 'Local', road: 'Visita', vsconf: 'Conferencia', vsdiv: 'División' };
const NO_PUBLISH = 'Aún no mostramos cuotas en esta liga: Oddsy todavía no supera a los resultados de la temporada pasada';
const SOON_H = [3, 12, 24]; // «Empiezan en»: ventanas en horas
const SPORT_ES = { soccer: 'Fútbol', basketball: 'Básquet', tennis: 'Tenis' };

let ui = baseUi; // ctx.ui de la vista montada (solo hay una a la vez)
const esc = (s) => ui.esc(s ?? '');

// ---------- utilidades puras (exportadas para pruebas) ----------
const signed = (x) => (x == null ? '' : x > 0 ? `+${x}` : x === 0 ? 'PK' : String(x));
const lineTxt = (m, s) => (m.key.startsWith('ou') ? s.line : signed(s.line)); // totales sin signo
// Mercado principal de la tarjeta: 1X2 en fútbol, ganador en el resto.
export const mainMarket = (markets) => markets?.find((m) => m.key === '1x2') ?? markets?.find((m) => m.key === 'ml') ?? null;
export const accText = (acc) => (acc?.brier != null
  ? `Precisión de Oddsy: Brier ${acc.brier.toFixed(3)} en ${acc.n} partidos jugados (menos es mejor). Con solo los resultados de la temporada pasada: ${acc.baseline?.brier?.toFixed(3) ?? '—'}.`
  : 'Precisión de Oddsy: aún sin medir en esta liga.');
// items = [{ g, l, date }]: los que siguen sin empezar y arrancan en las próximas `hours` horas, sin repetidos y por hora.
export const startingSoon = (items, hours, now = Date.now()) => [...new Map(items
  .filter(({ g }) => g.status?.state === 'pre' && Date.parse(g.start) > now && Date.parse(g.start) <= now + hours * 3_600_000)
  .map((it) => [`${it.l.id}:${it.g.id}`, it])).values()]
  .sort((a, b) => Date.parse(a.g.start) - Date.parse(b.g.start));

// ---------- piezas de UI ----------
const timeOf = (iso) => new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });
const isLive = (g) => g.status?.state === 'in' || (g.status?.state === 'pre' && Date.parse(g.start) <= Date.now());
const selName = (g, s) => (s.name === 'Local' ? g.home.abbr || g.home.name : s.name === 'Visitante' ? g.away.abbr || g.away.name : s.name);
const selLabel = (g, m, s) => `${selName(g, s)}${s.line != null ? ` ${lineTxt(m, s)}` : ''}`;

// Botón con la cuota Oddsy de una selección (el aria-label lleva nombre, probabilidad y justa). picks = índice → pick del boleto.
function selBtn(g, m, s, ctx) {
  const name = selLabel(g, m, s);
  const short = (t) => t.abbr || t.name;
  const matchup = ctx.tennis ? `${short(g.home)} vs ${short(g.away)}` : `${short(g.away)} @ ${short(g.home)}`;
  // La línea va en el id: un mercado puede tener varias (tarjetas: total 3.5, 4.5, 5.5).
  const pick = { id: `oddsy:${ctx.league}:${g.id}:${m.key}:${m.label}${s.line != null ? ` ${Math.abs(s.line)}` : ''}:${s.name}`, label: `${name} (${m.label}) · ${matchup}`, price: s.oddsy, book: 'oddsy', league: ctx.league, gameId: g.id };
  ctx.picks.push(pick);
  return `<button type="button" class="gm-sel" data-pick="${ctx.picks.length - 1}" aria-pressed="${ctx.store.hasPick(pick.id)}" aria-label="${esc(`${name}: probabilidad ${ui.fmtPct(s.p)}, justa ${ui.fmtOdds(s.fair)}, Oddsy ${ui.fmtOdds(s.oddsy)}. Agregar a Mis picks`)}">${esc(ui.fmtOdds(s.oddsy))}</button>`;
}
// Clic en una selección: alterna el pick en el boleto.
function onPickClick(e, ctx) {
  const pick = ctx.picks[e.target.closest('[data-pick]')?.dataset.pick];
  if (!pick) return false;
  ctx.store.hasPick(pick.id) ? ctx.store.removePick(pick.id) : ctx.store.addPick(pick);
  return true;
}
// El boleto puede cambiar desde el panel: se refleja en los botones sin redibujar.
const syncPicks = (root, ctx) => ctx.store.on('picks', (list) => {
  const ids = new Set(list.map((p) => p.id));
  for (const b of root.querySelectorAll('[data-pick]')) b.setAttribute('aria-pressed', String(ids.has(ctx.picks[b.dataset.pick]?.id)));
});

// Barra de tendencia: un segmento por partido (más reciente a la derecha).
function trend(values, good, bad, what) {
  const v = (values ?? []).filter((x) => x != null);
  if (!v.length) return '<span class="gm-trend pp-na">—</span>';
  const k = v.filter((x) => x === good).length;
  const label = `${what}: ${k} de ${v.length}`;
  return `<span class="gm-trend" role="img" aria-label="${esc(label)}" title="${esc(label)}"><span class="gm-segs">${[...v].reverse().map((x) => `<i class="${x === good ? 'w' : x === bad ? 'l' : 'p'}"></i>`).join('')}</span><small>${k}/${v.length}</small></span>`;
}
const lastResults = (past, key) => (past ?? []).map((p) => p[key]);

function statusHtml(g) {
  const st = g.status?.state;
  if (st === 'in') return `<span class="gm-live">En vivo</span> <span>${esc(g.status.detail)}</span>`;
  if (st === 'post') return `<span>${esc(g.status.detail || 'Final')}</span>`;
  return `<span>${esc(timeOf(g.start))}</span>`;
}

function teamRow(g, side, tennis, odds = '') {
  const t = g[side];
  const score = g.status?.state !== 'pre' && t.score != null ? `<b class="gm-score">${esc(t.score)}</b>` : '';
  return `<div class="gm-team">${ui.teamLogo(t)}<span class="gm-tname"><span class="gm-tl"><b>${esc(t.abbr || t.name)}</b>${tennis ? '' : ` <small>${esc(t.name)}</small>`}</span>
      <span class="gm-tl">${t.record ? `<small class="gm-rec">${esc(t.record)}</small>` : ''}${tennis ? (t.last5 ? formDots(t.last5, t.name) : '') : `<span class="gm-tr" data-trend="${side}"><span class="gm-trend pp-na" aria-hidden="true">…</span></span>`}</span></span>${score}<span class="gm-odds" data-slot="${side}">${odds}</span></div>`;
}

// Orden de las filas de la tarjeta (de arriba abajo). En tenis home = jugador A, arriba.
const sidesOf = (tennis) => (tennis ? ['home', 'away'] : ['away', 'home']);

// Mercado principal repartido en la tarjeta como en Polymarket/Kalshi: % y cuota en la fila de cada lado, fila de empate
// en fútbol y una barra con el reparto. Sin cuotas, solo `main` lleva el motivo. Las claves son los data-slot de cardHtml.
export function mainParts(g, mk, ctx) {
  const none = (main) => ({ mkh: '', home: '', away: '', draw: '', main, acc: '' });
  if (!mk) return none(ui.loading(1));
  if (mk.error) return none(`<p class="gm-src">No pudimos cargar las cuotas de Oddsy (${esc(mk.error.message ?? mk.error)}).</p>`);
  if (mk.accuracy?.publish === false) return none(`<p class="gm-src">${NO_PUBLISH}.</p>`);
  const m = mainMarket(mk.by.get(String(g.id)));
  if (!m) return none('<p class="gm-src">Oddsy no tiene cuotas para este partido.</p>');
  // lib/markets.mjs arma el principal como [local, (empate), visitante]; en tenis [A, B] con A = home.
  const sel = { home: m.selections[0], away: m.selections.at(-1), draw: m.selections.length === 3 ? m.selections[1] : null };
  const top = m.selections.reduce((a, b) => (b.p > a.p ? b : a));
  const cell = (s) => `<span class="gm-pct${s === top ? ' gm-fav1' : ''}">${esc(ui.fmtPct(s.p, 0))}</span>${selBtn(g, m, s, ctx)}`;
  const [first, last] = sidesOf(ctx.tennis);
  const rows = [sel[first], sel.draw, sel[last]].filter(Boolean);
  const a = mk.accuracy;
  return {
    mkh: `<span>${esc(m.label)}</span><span class="gm-odds" aria-hidden="true"><span class="gm-pct">Prob.</span><span class="gm-colb">Oddsy</span></span>`,
    home: cell(sel.home),
    away: cell(sel.away),
    draw: sel.draw ? `<div class="gm-team"><span class="gm-xicon" aria-hidden="true">X</span><span class="gm-tname"><b>Empate</b></span><span class="gm-odds">${cell(sel.draw)}</span></div>` : '',
    main: `<div class="gm-split" aria-hidden="true">${rows.map((s) => `<i${s === top ? ' class="gm-fav1"' : ''} style="flex-grow:${(s.p * 100).toFixed(1)}"></i>`).join('')}</div>`,
    acc: a?.brier != null ? `<small class="gm-acc-chip" title="${esc(accText(a))}">Brier ${a.brier.toFixed(3)} vs ${a.baseline?.brier?.toFixed(3) ?? '—'}</small>` : '',
  };
}
// Llegaron las cuotas: llena los huecos de la tarjeta ya pintada (sin redibujarla, así no se pierden las tendencias).
function fillMain(card, g, mk, ctx) {
  const o = mainParts(g, mk, ctx);
  for (const el of card.querySelectorAll('[data-slot]')) el.innerHTML = o[el.dataset.slot];
}

function cardHtml(g, league, extra) {
  const tennis = extra.ctx.tennis;
  const [first, last] = sidesOf(tennis);
  const query = tennis && extra.date ? `?date=${encodeURIComponent(extra.date)}` : '';
  const event = [extra.title, g.tournament, g.round].filter(Boolean).join(' · '); // title: liga, en «Empiezan en»
  const o = mainParts(g, extra.mk, extra.ctx);
  return `<article class="gm-card" data-id="${esc(g.id)}" data-league="${esc(league)}">
    <div class="gm-top"><span class="gm-status" data-status>${statusHtml(g)}${extra.title ? ` · ${esc(ui.ago(g.start))}` : ''}</span>${event ? `<span class="gm-event">${esc(event)}</span>` : ''}</div>
    <div class="gm-teams"><div class="gm-mkh" data-slot="mkh">${o.mkh}</div>${teamRow(g, first, tennis, o[first])}<div data-slot="draw">${o.draw}</div>${teamRow(g, last, tennis, o[last])}</div>
    <div data-slot="main">${o.main}</div>
    <div class="gm-foot">
      <a class="gm-more" href="#/${esc(league)}/games/${encodeURIComponent(g.id)}${query}">Detalles del partido →</a><span data-slot="acc">${o.acc}</span>
    </div>
  </article>`;
}

// Pestañas accesibles propias (id único por grupo).
function tabsHtml(id, label, items) {
  return `<div role="tablist" class="gm-tabs" aria-label="${esc(label)}">${items.map((t, i) => `<button type="button" role="tab" id="${id}-t-${t.id}" aria-controls="${id}-p-${t.id}" aria-selected="${i === 0}">${esc(t.label)}</button>`).join('')}</div>
    ${items.map((t, i) => `<div role="tabpanel" class="gm-panel" id="${id}-p-${t.id}" aria-labelledby="${id}-t-${t.id}" data-tab="${t.id}"${i ? ' hidden' : ''}>${t.html}</div>`).join('')}`;
}
function onTabClick(root, e, onOpen) {
  const t = e.target.closest('[role="tab"]');
  if (!t || !root.contains(t)) return false;
  for (const b of t.parentElement.children) {
    const sel = b === t;
    b.setAttribute('aria-selected', String(sel));
    const p = root.querySelector(`#${CSS.escape(b.getAttribute('aria-controls'))}`);
    if (p) p.hidden = !sel;
    if (sel && p) onOpen?.(p);
  }
  return true;
}

// ---------- lista ----------
// Al repintar cada 60 s el foco vuelve al mismo control de la misma tarjeta (por data-id y posición).
const FOCUSABLE = 'a, button, summary, input, select';
export const focusSpot = (list, a) => {
  const card = a && list.contains(a) ? a.closest('.gm-card') : null;
  return card ? { id: card.dataset.id, i: [...card.querySelectorAll(FOCUSABLE)].indexOf(a) } : null;
};
export const refocus = (list, spot) => {
  if (spot) list.querySelector(`.gm-card[data-id="${CSS.escape(spot.id)}"]`)?.querySelectorAll(FOCUSABLE)[spot.i]?.focus();
};

async function renderList(root, ctx, lg, state) {
  const { api } = ctx;
  const tennis = lg.sport === 'tennis';
  root.innerHTML = `<header class="gm-header"><h1>Partidos · ${esc(lg.title)}</h1>${lg.id === 'atp' ? '<a class="gm-more" href="#/tennis-rankings">Ranking ATP →</a>' : ''}<span class="gm-badges" data-badges></span></header>
    <nav class="gm-dates gm-soon" aria-label="Empiezan pronto" data-soonbar></nav>
    <nav class="gm-dates" aria-label="Fechas" data-dates></nav>
    <p class="gm-livebar" data-livebar hidden><button type="button" class="btn sm" data-pause aria-pressed="false">Pausar actualización</button></p>
    <div class="gm-list" data-list>${ui.loading()}</div>
    <p class="gm-src" data-note hidden></p>`;

  const q = ctx.query;
  state.soon = SOON_H.find((h) => String(h) === q?.get('soon')) ?? 0; // 0: lista por fecha
  state.sport = LEAGUES.some((l) => l.sport === q?.get('sport')) ? q.get('sport') : lg.sport;
  const today = new Date();
  const days = Array.from({ length: tennis ? TENNIS_DAYS : DAYS }, (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + i));
  const res = await Promise.allSettled(days.map((d) => api.games(lg.id, ymd(d)).then(dataOf)));
  if (state.dead) return;
  const byDate = new Map();
  res.forEach((r, i) => {
    if (r.status === 'fulfilled' && r.value?.length) byDate.set(ymd(days[i]), r.value);
  });

  root.querySelector('[data-badges]').innerHTML = ui.sourceBadge(lg.id === 'challenger' ? 'livescore' : 'espn') + ui.sourceBadge('oddsy');
  const pc = { league: lg.id, store: ctx.store, picks: [], tennis };
  state.cleanups.push(syncPicks(root, pc));
  // Cuotas del modelo por liga y fecha: se piden al dibujar y quedan en caché.
  const marketsOf = (date, league = lg.id) => {
    const key = `${league}/${date}`;
    if (!state.markets.has(key)) {
      state.markets.set(key, api.markets(league, null, date)
        .then((r) => ({ accuracy: r.accuracy, by: new Map((r.data ?? []).map((x) => [String(x.gameId), x.markets])) }))
        .catch((error) => {
          state.markets.delete(key); // se reintenta al volver a dibujar
          return { error };
        }));
    }
    return state.markets.get(key);
  };

  const dates = [...byDate.keys()];
  const wanted = ctx.query?.get('date');
  state.date = byDate.has(wanted) ? wanted : dates[0];
  const label = (k) => {
    const d = days.find((x) => ymd(x) === k);
    const i = days.indexOf(d);
    if (i < 2) return i ? 'Mañana' : 'Hoy';
    const s = d.toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
    return s[0].toUpperCase() + s.slice(1);
  };
  const drawDates = () => {
    root.querySelector('[data-dates]').innerHTML = dates.map((k) => `<button type="button" data-date="${k}" aria-pressed="${!state.soon && k === state.date}">${esc(label(k))} <small>${byDate.get(k).length}</small></button>`).join('');
  };
  // Las ventanas siempre; los deportes solo con una ventana elegida.
  const drawSoonBar = () => {
    root.querySelector('[data-soonbar]').innerHTML = `<span>Empiezan en</span>${SOON_H.map((h) => `<button type="button" data-soon="${h}" aria-pressed="${h === state.soon}">${h} h</button>`).join('')}${
      state.soon ? Object.entries(SPORT_ES).map(([id, name]) => `<button type="button" data-sport="${id}" aria-pressed="${id === state.sport}">${name}</button>`).join('') : ''}`;
  };
  const setQuery = (qs) => {
    try {
      history.replaceState(history.state, '', `#/${lg.id}/games?${qs}`); // conserva la marca de capa abierta
    } catch { /* sin history: no pasa nada */ }
  };

  const io = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
    for (const en of entries) if (en.isIntersecting) { io.unobserve(en.target); loadTrend(en.target); }
  }, { rootMargin: '200px' }) : null;
  state.cleanups.push(() => io?.disconnect());
  const watchTrends = (list) => {
    for (const card of list.querySelectorAll('.gm-card')) if (card.querySelector('[data-trend]')) io ? io.observe(card) : loadTrend(card);
  };

  // Tendencia de cada lado desde GameDetail.lastFive (se pide solo para las tarjetas visibles).
  const loadTrend = async (card) => {
    const id = card.dataset.id;
    if (!state.details.has(id)) state.details.set(id, api.game(card.dataset.league, id).then(dataOf).catch(() => null));
    const d = await state.details.get(id);
    if (state.dead || !card.isConnected) return;
    for (const side of ['away', 'home']) {
      const slot = card.querySelector(`[data-trend="${side}"]`);
      if (slot) slot.innerHTML = trend(lastResults(d?.lastFive?.[side], 'result'), 'W', 'L', 'Partidos ganados');
    }
  };

  const drawList = () => {
    const my = ++state.draw; // otro dibujo (fecha o «Empiezan en») descarta las cuotas que lleguen tarde
    const list = root.querySelector('[data-list]');
    if (!byDate.size) {
      const err = res.find((r) => r.status === 'rejected');
      list.innerHTML = err && res.every((r) => r.status === 'rejected')
        ? ui.errorBox(err.reason)
        : ui.empty(`No hay partidos de ${lg.title} programados entre hoy y los próximos ${days.length - 1} días.`);
      return;
    }
    const games = [...byDate.get(state.date)].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    const date = state.date;
    const spot = focusSpot(list, document.activeElement);
    root.querySelector('[data-livebar]').hidden = !games.some(isLive);
    io?.disconnect();
    pc.picks = [];
    list.innerHTML = games.map((g) => cardHtml(g, lg.id, { mk: null, ctx: pc, date })).join('');
    watchTrends(list);
    const note = root.querySelector('[data-note]');
    marketsOf(date).then((mk) => {
      if (state.dead || my !== state.draw) return;
      for (const g of games) {
        const card = list.querySelector(`.gm-card[data-id="${CSS.escape(String(g.id))}"]`);
        if (card) fillMain(card, g, mk, pc);
      }
      note.textContent = mk.error || mk.accuracy?.publish === false ? '' : accText(mk.accuracy);
      note.hidden = !note.textContent;
      // Con las cuotas ya puestas la tarjeta queda como estaba; si el usuario no movió el foco, vuelve a su sitio.
      if (!document.activeElement || document.activeElement === document.body) refocus(list, spot);
    });
  };

  // «Empiezan en»: partidos de todas las ligas del deporte elegido que arrancan en las próximas state.soon horas.
  // shortcut: pide hoy y mañana en fecha local; si ESPN agrupa por otra zona horaria puede faltar alguno de madrugada al borde de las 24 h.
  const drawSoon = async () => {
    const my = ++state.draw;
    const { soon: hours, sport } = state;
    const list = root.querySelector('[data-list]');
    list.innerHTML = ui.loading();
    root.querySelector('[data-livebar]').hidden = true;
    root.querySelector('[data-note]').hidden = true;
    const pairs = LEAGUES.filter((l) => l.sport === sport).flatMap((l) => days.slice(0, 2).map((d) => [l, ymd(d)]));
    const got = await Promise.allSettled(pairs.map(([l, date]) => api.games(l.id, date).then(dataOf)));
    if (state.dead || my !== state.draw) return;
    const items = startingSoon(got.flatMap((r, i) => (r.value ?? []).map((g) => ({ g, l: pairs[i][0], date: pairs[i][1] }))), hours);
    if (!items.length) {
      list.innerHTML = got.every((r) => r.status === 'rejected')
        ? ui.errorBox(got[0].reason)
        : ui.empty(`Ningún partido de ${SPORT_ES[sport].toLowerCase()} empieza en las próximas ${hours} horas.`);
      return;
    }
    io?.disconnect();
    pc.picks = [];
    // Cada tarjeta arma sus picks con su liga; comparten pc.picks para que el clic y syncPicks los encuentren.
    for (const it of items) it.cx = { ...pc, league: it.l.id, tennis: it.l.sport === 'tennis' };
    list.innerHTML = items.map(({ g, l, date, cx }) => cardHtml(g, l.id, { mk: null, ctx: cx, date, title: l.title })).join('');
    watchTrends(list);
    for (const it of items) {
      marketsOf(it.date, it.l.id).then((mk) => {
        if (state.dead || my !== state.draw) return;
        const card = list.querySelector(`.gm-card[data-id="${CSS.escape(String(it.g.id))}"]`);
        if (card) fillMain(card, it.g, mk, it.cx);
      });
    }
  };

  drawSoonBar();
  drawDates();
  state.soon ? drawSoon() : drawList();

  root.addEventListener('click', (e) => {
    if (onPickClick(e, pc)) return;
    const p = e.target.closest('[data-pause]');
    if (p) {
      state.paused = !state.paused;
      p.setAttribute('aria-pressed', String(state.paused));
      p.textContent = state.paused ? 'Reanudar' : 'Pausar actualización';
      return;
    }
    const s = e.target.closest('button[data-soon], button[data-sport]'); // solo botones: <body> también lleva data-sport (app.js)
    if (s) {
      state.soon = Number(s.dataset.soon ?? state.soon);
      state.sport = s.dataset.sport ?? state.sport;
      setQuery(`soon=${state.soon}&sport=${state.sport}`);
      drawSoonBar();
      drawDates();
      drawSoon();
      return;
    }
    const b = e.target.closest('[data-date]');
    if (!b) return;
    state.soon = 0;
    state.date = b.dataset.date;
    setQuery(`date=${state.date}`);
    drawSoonBar();
    drawDates();
    drawList();
  });

  // Marcadores en vivo: cada 60 s si el día elegido tiene partidos en juego, y al volver a la pestaña (oculta no se pide).
  const tick = async () => {
    if (document.hidden || state.paused || state.soon) return; // pestaña oculta, en pausa o en «Empiezan en»: no se gasta red ni se repinta
    const date = state.date;
    if (!byDate.get(date)?.some(isLive)) return;
    try {
      const fresh = dataOf(await api.get('/api/games', { league: lg.id, date }, { fresh: true }));
      if (state.dead || !fresh?.length) return;
      byDate.set(date, fresh);
      if (date === state.date && !state.soon) drawList();
    } catch { /* se reintenta en el siguiente ciclo */ }
  };
  state.timer = setInterval(tick, REFRESH_MS);
  onVisible(state, tick);
}

// Al volver a la pestaña (de la app de la casa, de WhatsApp): el marcador al día sin esperar al siguiente ciclo.
function onVisible(state, fn) {
  if (typeof document === 'undefined') return;
  const on = () => { if (!document.hidden && !state.dead) fn(); };
  document.addEventListener('visibilitychange', on);
  state.cleanups.push(() => document.removeEventListener('visibilitychange', on));
}

// ---------- detalle ----------
function headerHtml(d) {
  const team = (side) => {
    const t = d[side];
    return `<div class="gm-hteam gm-${side}">${ui.teamLogo(t, { size: 40 })}<div><b>${esc(t.name)}</b><small>${side === 'home' ? 'Local' : 'Visita'}${t.record ? ` · ${esc(t.record)}` : ''}</small></div>
      ${d.status?.state !== 'pre' && t.score != null ? `<span class="gm-hscore">${esc(t.score)}</span>` : ''}</div>`;
  };
  const p = d.predictor;
  const pred = p && p.homeWinPct != null && p.awayWinPct != null
    ? `<div class="gm-pred"><span>${esc(d.away.abbr)} ${esc(ui.fmtPct(p.awayWinPct, 0))}</span>
        <span class="gm-predbar" role="img" aria-label="${esc(`Probabilidad de ganar según ESPN: ${d.away.abbr} ${ui.fmtPct(p.awayWinPct, 0)}, ${d.home.abbr} ${ui.fmtPct(p.homeWinPct, 0)}`)}"><i style="width:${(p.awayWinPct * 100).toFixed(1)}%"></i></span>
        <span>${esc(ui.fmtPct(p.homeWinPct, 0))} ${esc(d.home.abbr)}</span><small>Probabilidad de ganar según ESPN</small></div>`
    : '';
  const when = d.status?.state === 'pre' ? esc(ui.when(d.start)) : statusHtml(d);
  return `<div class="gm-hrow">${team('away')}<span class="gm-at">@</span>${team('home')}</div>
    <p class="gm-hstatus">${when}</p>${pred}`;
}

// Todos los mercados del modelo para el partido + récords ATS de ESPN.
function linesHtml(d, mk, ctx) {
  const lf = d.lastFive ?? {};
  const tr = (key, good, bad, what) => `<p class="gm-trends"><span>${esc(d.away.abbr)} ${trend(lastResults(lf.away, key), good, bad, `${d.away.abbr} ${what}`)}</span><span>${esc(d.home.abbr)} ${trend(lastResults(lf.home, key), good, bad, `${d.home.abbr} ${what}`)}</span><small>últimos ${Math.max(lf.away?.length ?? 0, lf.home?.length ?? 0) || 5}</small></p>`;
  const ats = `<section class="gm-mk"><h3>Récord contra el hándicap</h3>${d.ats ? recTable(d, d.ats) : ui.empty('ESPN no publica el récord contra el hándicap.')}</section>`;
  if (mk.error) return ui.errorBox(mk.error) + ats;
  if (mk.accuracy?.publish === false) return `<p class="gm-note">${NO_PUBLISH}.</p>${ats}`;
  if (!mk.data?.markets?.length) return ui.empty('Oddsy no tiene cuotas para este partido.') + ats;
  const trends = { ml: tr('result', 'W', 'L', 'ganó'), '1x2': tr('result', 'W', 'L', 'ganó'), spread: tr('ats', 'W', 'L', 'cubrió el hándicap'), ou: tr('ou', 'O', 'U', 'pasó el total') };
  return marketTables(d, mk, ctx, trends) + ats;
}

// Mercados del modelo como desplegables: el título muestra la opción más probable, dentro va qué se apuesta,
// una barra por probabilidad y la cuota. trends = HTML de tendencia por clave de mercado (solo en el primero de cada tipo).
export function marketTables(d, mk, ctx, trends = {}) {
  // Cuotas de Betano: primero las que leyó el servidor (s.betano, s.edge; mk.data.betano = { at, fresh } | null) y, si no
  // vienen, las que trajo el marcador (public/betano.js). Columna extra con la ventaja si la probabilidad de Oddsy es la real.
  const saved = B.saved(ctx.store), bt = B.gameFor(saved, d), read = mk.data.betano;
  const col = Boolean(bt) || mk.data.markets.some((m) => m.selections.some((s) => s.betano != null));
  const btCell = (m, s) => {
    const price = s.betano ?? B.priceFor(bt, m, s), e = s.betano != null && s.edge != null ? s.edge : B.edge(s.p, price);
    if (e == null) return '<td class="pp-na">—</td>';
    // suspect: ventaja de más de 25 %, casi siempre un mal emparejamiento; se muestra la cuota sin prometer la ventaja.
    return `<td>${esc(ui.fmtOdds(price))} <small class="${!s.suspect && e > 0 ? 'pos' : 'pp-na'}">${s.suspect ? 'por verificar' : `${e > 0 ? '+' : ''}${Math.round(e * 100)} %`}</small></td>`;
  };
  const agoOf = (at) => ui.ago(new Date(at).toISOString());
  // Qué tan confirmadas están las líneas: lectura fresca del servidor, cuotas del marcador, lectura vieja o ninguna.
  const note = read?.fresh ? `<p class="gm-src" data-betano="ok">Líneas confirmadas en Betano ${esc(agoOf(read.at))}</p>`
    : bt ? `<p class="gm-src" data-betano="marcador">Cuotas de Betano de tu marcador, de ${esc(agoOf(saved.at))}</p>`
    : read ? `<p class="gm-note" data-betano="vieja">Lectura de Betano de ${esc(agoOf(read.at))}: líneas estimadas</p>`
    : '<p class="gm-note" data-betano="no">Líneas estimadas: sin lectura de Betano</p>';
  const head = `<thead><tr><th scope="col">Opción</th><th scope="col">Probabilidad</th><th scope="col">Justa</th><th scope="col">Oddsy</th>${col ? '<th scope="col">Betano</th>' : ''}</tr></thead>`;
  const row = (m, s, top) => `<tr${s === top ? ' class="gm-top1"' : ''}><th scope="row">${esc(selName(d, s))}${s.line != null ? ` <span class="gm-line">${esc(lineTxt(m, s))}</span>` : ''}${s === top ? ' <small class="gm-tag">Más probable</small>' : ''}</th>
    <td><span class="gm-pc"><span class="gm-pbar" aria-hidden="true"><i style="width:${(s.p * 100).toFixed(1)}%"></i></span>${esc(ui.fmtPct(s.p))}</span></td><td>${esc(ui.fmtOdds(s.fair))}</td><td>${selBtn(d, m, s, ctx)}</td>${col ? btCell(m, s) : ''}</tr>`;
  const seen = new Set(), main = mainTotal(mk.data.markets);
  // x.mkt: cotizado con la línea del mercado (lib/book.mjs); la línea misma no se muestra.
  return `${note}<p class="gm-src">${ui.sourceBadge('oddsy')}${mk.data.x?.mkt ? ' <small title="Con la línea del mercado: en el backtest acierta más que el modelo solo">línea del mercado</small>' : ''}</p>`
    + mk.data.markets.map((m, i) => {
      // La tendencia del total va en la línea principal (fútbol tiene 0.5 a 5.5), no en la primera.
      const t = !seen.has(m.key) && (m.key !== 'ou' || m.selections[0].line === main) && trends[m.key];
      if (t) seen.add(m.key);
      const top = m.selections.reduce((a, b) => (b.p > a.p ? b : a));
      return `<details class="gm-mk gm-acc"${i ? '' : ' open'}><summary><h3>${esc(m.label)}</h3><span class="gm-fav" title="Opción más probable">${esc(selLabel(d, m, top))} · ${esc(ui.fmtPct(top.p))}</span></summary>
        <div class="scroll"><table class="gm-mt">${head}<tbody>${m.selections.map((s) => row(m, s, top)).join('')}</tbody></table></div>${t || ''}</details>`;
    }).join('')
    + `<p class="gm-src">${esc(accText(mk.accuracy))}</p>`;
}

// Detalle de un partido de tenis: jugadores (enlace a su ficha), torneo y todos los mercados del modelo.
async function renderTennisDetail(root, ctx, lg, id, state) {
  root.innerHTML = `<a class="gm-back" href="#/${esc(lg.id)}/games">← Partidos</a><div data-detail>${ui.loading()}</div>`;
  const date = ctx.query?.get('date');
  const mk = await ctx.api.markets(lg.id, id, /^\d{8}$/.test(date ?? '') ? date : null);
  if (state.dead) return;
  const g = mk.data.game;
  const pc = { league: lg.id, store: ctx.store, picks: [], tennis: true };
  state.cleanups.push(syncPicks(root, pc));
  // Ranking y ficha de jugador salen de ESPN: solo en ATP y WTA (Challenger y WTA 125 vienen de LiveScore).
  const tour = lg.espn; // 'atp' | 'wta' | null
  const href = (t) => `#/tennis-player/${encodeURIComponent(t.id)}${tour === 'wta' ? '?tour=wta' : ''}`;
  const player = (t, cls) => `<div class="gm-hteam ${cls}">${ui.teamLogo(t, { size: 48 })}<div>${tour ? `<a class="tn-player" href="${href(t)}"><b>${esc(t.name)}</b></a>` : `<b>${esc(t.name)}</b>`}
      ${tour ? `<small>${esc(t.record ? `Ranking ${t.record}` : 'Sin ranking')}</small>` : ''}</div>${g.status?.state !== 'pre' && t.score != null ? `<span class="gm-hscore">${esc(t.score)}</span>` : ''}</div>`;
  const where = [g.tournament, g.round, SURF[g.surface], g.bestOf && `al mejor de ${g.bestOf} sets`].filter(Boolean).join(' · ');
  const markets = mk.accuracy?.publish === false ? `<p class="gm-note">${NO_PUBLISH}.</p>`
    : mk.data.markets.length ? marketTables(g, mk, pc) : ui.empty('Oddsy no tiene cuotas para este partido.');
  root.querySelector('[data-detail]').innerHTML = `<header class="gm-head"><div class="gm-hrow">${player(g.home, 'gm-away')}<span class="gm-at">vs</span>${player(g.away, 'gm-home')}</div>
      <p class="gm-hstatus">${esc(where)}</p><p class="gm-hstatus">${g.status?.state === 'pre' ? esc(ui.when(g.start)) : statusHtml(g)}</p></header>
    ${g.home.last5 ? formSection(g) : ''}
    <section class="gm-main" aria-label="Mercados">${markets}</section>`;
  root.addEventListener('click', (e) => onPickClick(e, pc));
}

function recTable(d, recs) {
  const keys = [...new Set([...(recs.away ?? []), ...(recs.home ?? [])].map((r) => r.key))]
    .sort((a, b) => (REC_ORDER.indexOf(a) + 1 || 99) - (REC_ORDER.indexOf(b) + 1 || 99));
  if (!keys.length) return ui.empty('Sin récords.');
  const get = (side, k) => recs[side]?.find((r) => r.key === k);
  return `<div class="scroll"><table class="gm-rt"><thead><tr><th scope="col"></th><th scope="col">${esc(d.away.abbr)}</th><th scope="col">${esc(d.home.abbr)}</th></tr></thead><tbody>
    ${keys.map((k) => `<tr><th scope="row">${esc(REC_LABEL[k] || get('away', k)?.label || get('home', k)?.label || k)}</th><td>${esc(get('away', k)?.summary ?? '—')}</td><td>${esc(get('home', k)?.summary ?? '—')}</td></tr>`).join('')}
  </tbody></table></div>`;
}

function propsHtml(props, league, gameId, sport, kind) {
  const pick = {
    player: (p) => p.player && String(p.market || '').startsWith('player_'),
    team: (p) => /team/.test(p.market || ''),
    game: (p) => !String(p.market || '').startsWith('player_') && !/team/.test(p.market || ''),
  }[kind];
  const list = props.filter(pick);
  if (!list.length) {
    return ui.empty({
      player: 'Oddsy no tiene props de jugador para este partido.',
      team: 'Oddsy aún no calcula apuestas por equipo.',
      game: 'Oddsy aún no calcula otras apuestas del partido.',
    }[kind]);
  }
  const top = (p) => (p.books ?? []).reduce((b, x) => (x.price > (b?.price ?? 0) ? x : b), null);
  const statName = (p) => statForMarket(sport, p.market)?.name || p.stat || p.market;
  // Jugador → (estadística, línea) → lados.
  const groups = new Map();
  for (const p of list) {
    const who = p.player || 'Partido';
    if (!groups.has(who)) groups.set(who, { team: p.team, lines: new Map() });
    const lk = `${p.stat ?? p.market}|${p.line}`;
    const lines = groups.get(who).lines;
    if (!lines.has(lk)) lines.set(lk, { p, sides: {} });
    lines.get(lk).sides[p.side] = p;
  }
  const sideCell = (p) => {
    if (!p) return '<td class="pp-na">—</td>';
    const b = top(p);
    const label = `${p.side === 'Over' ? 'Más de' : p.side === 'Under' ? 'Menos de' : p.side} ${p.line}`;
    return `<td>${kind === 'player' ? `<a href="#/${esc(league)}/props/${propKey(p)}" aria-label="${esc(`${p.player}: ${label} ${statName(p)}, ver detalle`)}">` : ''}${esc(p.line)} ${b ? `<b>${esc(ui.fmtOdds(b.price))}</b>${ui.bookChip(b.title || b.key)}` : ''}${kind === 'player' ? '</a>' : ''}</td>`;
  };
  return [...groups].sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([who, g]) => `<section class="gm-player"><h3>${esc(who)}${g.team ? ` <small>${esc(g.team)}</small>` : ''}</h3>
    <div class="scroll"><table><thead><tr><th scope="col">Estadística</th><th scope="col">Más de</th><th scope="col">Menos de</th></tr></thead><tbody>
    ${[...g.lines.values()].map(({ p, sides }) => `<tr><th scope="row">${esc(statName(p))}</th>${sideCell(sides.Over)}${sideCell(sides.Under)}</tr>`).join('')}
    </tbody></table></div></section>`).join('');
}

function matchupHtml(d) {
  const A = esc(d.away.abbr), H = esc(d.home.abbr);
  const rank = (s) => (s?.rank ? ` <small class="gm-rank">${esc(s.rank)}º</small>` : '');
  const ts = d.teamStats ?? {};
  const keys = [...new Set([...(ts.away ?? []), ...(ts.home ?? [])].map((s) => s.key))];
  const get = (side, k) => ts[side]?.find((s) => s.key === k);
  const stats = keys.length
    ? `<div class="scroll"><table class="gm-rt"><thead><tr><th scope="col">Estadística</th><th scope="col">${A}</th><th scope="col">${H}</th></tr></thead><tbody>
      ${keys.map((k) => `<tr><th scope="row">${esc(get('away', k)?.label || get('home', k)?.label || k)}</th><td>${esc(get('away', k)?.display ?? '—')}${rank(get('away', k))}</td><td>${esc(get('home', k)?.display ?? '—')}${rank(get('home', k))}</td></tr>`).join('')}
      </tbody></table></div>`
    : ui.empty('ESPN no publica estadísticas de equipo para este partido.');
  const last = (side) => {
    const list = d.lastFive?.[side] ?? [];
    if (!list.length) return ui.empty('Sin partidos recientes.');
    const res = { W: 'G', L: 'P', T: 'E', P: 'E' }; // ganó / perdió / empate o push
    const ouTxt = { O: 'Más', U: 'Menos', P: 'Igual' };
    return `<ul class="gm-last">${list.map((p) => `<li><span>${esc(new Date(p.date).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' }))}</span>
      <span>${p.home ? 'vs' : '@'} ${esc(p.opp?.abbr ?? p.opp?.name ?? p.opp)}</span>
      <b class="gm-r${esc(p.result)}">${esc(res[p.result] ?? p.result ?? '')} ${esc(p.score ?? '')}</b>
      <span>${p.ats ? `Hándicap: ${esc(res[p.ats] ?? p.ats)}` : ''}</span><span>${p.ou ? `Total: ${esc(ouTxt[p.ou] ?? p.ou)}` : ''}</span></li>`).join('')}</ul>`;
  };
  return `<section class="gm-mk"><h3>Estadísticas: ${A} vs ${H}</h3>${stats}</section>
    <section class="gm-mk"><h3>Récords</h3>${recTable(d, d.records ?? {})}</section>
    <section class="gm-mk"><h3>Últimos partidos · ${A}</h3>${last('away')}</section>
    <section class="gm-mk"><h3>Últimos partidos · ${H}</h3>${last('home')}</section>`;
}

function lineupHtml(d) {
  const side = (s) => {
    const t = d[s];
    const starters = d.starters?.[s];
    const people = starters?.length ? starters : d.rosters?.[s] ?? [];
    const row = (a) => `<li>${ui.headshot(a)}<span><b>${esc(a.name)}</b> <small>${esc([a.pos, a.jersey != null && a.jersey !== '' ? `#${a.jersey}` : ''].filter(Boolean).join(' · '))}</small></span></li>`;
    const inj = (d.injuries ?? []).filter((i) => String(i.teamId) === String(t.id) || i.teamAbbr === t.abbr);
    const list = starters?.length
      ? `<h4>Titulares</h4><ul class="gm-people">${people.map(row).join('')}</ul>`
      : people.length
        ? `<details><summary>Plantilla (${people.length}) <small>· ESPN aún no publica titulares</small></summary><ul class="gm-people">${people.map(row).join('')}</ul></details>`
        : ui.empty('Sin alineación ni plantilla disponibles.');
    return `<section class="gm-mk"><h3>${ui.teamLogo(t)} ${esc(t.name)}</h3>${list}
      <h4>Lesiones</h4>${inj.length ? `<ul class="gm-inj">${inj.map((i) => `<li><span><b>${esc(i.athlete?.name)}</b> <small>${esc(i.athlete?.pos ?? '')}</small><br><small>${esc(i.detail ?? '')}${i.date ? ` · ${esc(ui.when(i.date))}` : ''}</small></span><span class="gm-st gm-st-${esc(String(i.status).toLowerCase().replace(/[^a-z]/g, ''))}">${esc(ui.INJURY[i.status] ?? i.status)}</span></li>`).join('')}</ul>` : '<p class="gm-src">Sin lesionados reportados.</p>'}</section>`;
  };
  return side('away') + side('home');
}

function insightsHtml(d) {
  let list = [];
  try {
    list = bm.teamInsights?.(d) ?? [];
  } catch { /* datos incompletos: sin insights */ }
  if (!list.length) return ui.empty('Sin datos suficientes para sacar tendencias.');
  return `<ul class="gm-ins">${list.map((i) => `<li><p>${esc(i.text)}</p>${i.pct != null ? `<small>${esc(ui.fmtPct(i.pct, 0))}${i.n ? ` · ${esc(i.k)} de ${esc(i.n)}` : ''}</small>` : ''}</li>`).join('')}</ul>`;
}

// ---------- detalles finos (/api/micro, lib/micro.mjs) ----------
// Solo conteos de los últimos partidos de cada equipo, siempre con su muestra; no son probabilidades de Oddsy.
export const hasMicro = (lg) => !!lg?.espn && !lg.src && (lg.sport === 'soccer' || lg.sport === 'basketball');
const kOfN = (k, n) => (n ? `${k} de ${n}` : '—');
const perGame = (x, n, d = 1) => (n ? (x / n).toFixed(d) : '—');
export function microHtml(d, m) {
  const sides = ['away', 'home'];
  const n = sides.map((s) => m?.[s]?.n ?? 0);
  if (!m || !n.some(Boolean)) return ui.empty('ESPN no tiene partidos anteriores de estos equipos.');
  const head = `<thead><tr><th scope="col">${m.sport === 'soccer' ? 'Minutos' : 'Cuarto'}</th>${sides.map((s) => `<th scope="col">${esc(d[s].abbr || d[s].name)}</th>`).join('')}</tr></thead>`;
  const table = (title, rows, note = '', th = head) => `<section class="gm-mk"><h3>${esc(title)}</h3>${note ? `<p class="gm-src">${esc(note)}</p>` : ''}
    <div class="scroll"><table class="gm-rt">${th}<tbody>${rows.map(([label, f]) => `<tr><th scope="row">${esc(label)}</th>${sides.map((s) => `<td>${m[s].n ? cell(f(m[s])) : '—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
  // Una celda es un texto o [texto, nota]: la nota va debajo para que la tabla quepa en 375 px.
  const cell = (v) => (Array.isArray(v) ? `${esc(v[0])}<br><small class="gm-rank">${esc(v[1])}</small>` : esc(v));
  const plain = head.replace(/<th scope="col">[^<]*<\/th>/, '<th scope="col">Situación</th>');
  const sample = `<p class="gm-src">Últimos partidos de cada equipo: ${sides.map((s, i) => `${esc(d[s].abbr || d[s].name)} ${n[i]}`).join(' · ')}. Son conteos, no probabilidades de Oddsy.</p>`;
  if (m.sport === 'soccer') {
    const rec = (r) => (r.n ? [`${r.w}G ${r.d}E ${r.l}P`, `en ${r.n}`] : 'ninguno');
    return sample
      + table('Goles por tramo', (m.buckets ?? []).map((b, i) => [`${b}'`, (t) => `${t.gf[i]} – ${t.ga[i]}`]).concat([
        ['1.er tiempo', (t) => `${t.half.gf[0]} – ${t.half.ga[0]}`], ['2.º tiempo', (t) => `${t.half.gf[1]} – ${t.half.ga[1]}`]]), 'A favor – en contra. El tiempo añadido cuenta en su tramo.')
      + table('Según el marcador', [
        ['Marcó primero', (t) => rec(t.scoredFirst)], ['Recibió primero', (t) => rec(t.concededFirst)],
        ['Ganaba al descanso', (t) => rec(t.htLead)], ['Empataba al descanso', (t) => rec(t.htLevel)], ['Perdía al descanso', (t) => rec(t.htTrail)],
        ['Marcó después del 75\'', (t) => kOfN(t.lateFor, t.n)], ['Recibió después del 75\'', (t) => kOfN(t.lateAgainst, t.n)],
        ['Marcó en los dos tiempos', (t) => kOfN(t.bothHalves, t.n)], ['Terminó 0-0', (t) => kOfN(t.goalless, t.n)],
      ], 'Partidos en esa situación y cómo terminaron: ganados, empatados y perdidos.', plain)
      + table('Tarjetas', [
        ['Amarillas por partido', (t) => perGame(t.yellows, t.n)], ['1.er tiempo / 2.º tiempo', (t) => `${perGame(t.yellowsHalf[0], t.n)} / ${perGame(t.yellowsHalf[1], t.n)}`],
        ['Rojas', (t) => String(t.reds)],
      ], '', plain);
  }
  return sample
    + table('Puntos por cuarto', [0, 1, 2, 3].map((i) => [`${i + 1}.º`, (t) => [`${perGame(t.pf[i], t.n)} – ${perGame(t.pa[i], t.n)}`, `ganó ${kOfN(t.qWon[i], t.n)}`]]), 'Promedio a favor – en contra y cuartos ganados.')
    + table('Según el marcador', [
      ['Ganaba al descanso y ganó', (t) => kOfN(t.htLead.w, t.htLead.n)], ['Perdía al descanso y remontó', (t) => kOfN(t.htTrail.w, t.htTrail.n)],
      ['Ganó la segunda mitad', (t) => kOfN(t.secondHalf, t.n)], ['Fue a prórroga', (t) => kOfN(t.ot, t.n)],
    ], '', plain);
}

async function renderDetail(root, ctx, lg, id, state) {
  const { api } = ctx;
  root.innerHTML = `<a class="gm-back" href="#/${esc(lg.id)}/games">← Partidos</a><div data-detail>${ui.loading()}</div>`;
  const [dRes, mRes] = await Promise.allSettled([api.game(lg.id, id).then(dataOf), api.markets(lg.id, id)]);
  if (state.dead) return;
  const box = root.querySelector('[data-detail]');
  if (dRes.status === 'rejected' || !dRes.value) {
    box.innerHTML = ui.errorBox(dRes.reason ?? new Error('Partido no encontrado'));
    return;
  }
  const d = dRes.value;
  let mk = mRes.status === 'fulfilled' ? mRes.value : { error: mRes.reason };
  // Con las líneas de Betano de este partido (básquet), Oddsy cotiza ahí: así hay con qué comparar la suya.
  const over = B.overOf(B.gameFor(B.saved(ctx.store), d));
  if (over && !mk.error) mk = await api.markets(lg.id, id, null, over).catch(() => mk);
  if (state.dead) return;
  const pc = { league: lg.id, store: ctx.store, picks: [] };
  state.cleanups.push(syncPicks(root, pc));
  const lazy = (kind) => `<div data-props="${kind}">${ui.loading()}</div>`;

  box.innerHTML = `<header class="gm-head" data-head>${headerHtml(d)}</header>
    <div class="gm-cols">
      <section class="gm-main" aria-label="Mercados">
        ${tabsHtml('gmm', 'Mercados', [
          { id: 'lines', label: 'Cuotas', html: linesHtml(d, mk, pc) },
          { id: 'player', label: 'Props de jugador', html: lazy('player') },
          { id: 'team', label: 'Props de equipo', html: lazy('team') },
          { id: 'game', label: 'Props del partido', html: lazy('game') },
        ])}
      </section>
      <aside class="gm-side" aria-label="Análisis del partido">
        ${tabsHtml('gms', 'Análisis', [
          { id: 'matchup', label: 'Enfrentamiento', html: matchupHtml(d) },
          { id: 'lineup', label: 'Alineaciones', html: lineupHtml(d) },
          { id: 'insights', label: 'Tendencias', html: insightsHtml(d) },
          ...(hasMicro(lg) ? [{ id: 'micro', label: 'Detalles finos', html: `<div data-micro>${ui.loading()}</div>` }] : []),
        ])}
      </aside>
    </div>`;

  // Props: se piden al abrir la pestaña (el modelo lee el historial de cada jugador).
  let propsP = null;
  const loadProps = async (panel) => {
    const slot = panel.querySelector('[data-props]');
    if (!slot || slot.dataset.done) return;
    slot.dataset.done = '1';
    propsP ??= api.props(lg.id, id);
    try {
      const r = await propsP;
      if (state.dead) return;
      slot.innerHTML = (r.source ? `<p class="gm-src">${ui.sourceBadge(r.source)}</p>` : '') + propsHtml(dataOf(r) ?? [], lg.id, id, lg.sport, slot.dataset.props);
    } catch (err) {
      if (!state.dead) slot.innerHTML = ui.errorBox(err);
      delete slot.dataset.done;
      propsP = null;
    }
  };
  // Detalles finos: también al abrir su pestaña (un año de partidos de la liga por petición).
  const loadMicro = async (panel) => {
    const slot = panel.querySelector('[data-micro]');
    if (!slot || slot.dataset.done) return;
    slot.dataset.done = '1';
    try {
      const r = await api.micro(lg.id, id);
      if (!state.dead) slot.innerHTML = microHtml(d, dataOf(r));
    } catch (err) {
      if (!state.dead) slot.innerHTML = ui.errorBox(err);
      delete slot.dataset.done;
    }
  };
  root.addEventListener('click', (e) => onPickClick(e, pc) || onTabClick(root, e, (p) => { loadProps(p); loadMicro(p); }));

  const tick = async () => {
    if (document.hidden) return;
    if (!isLive(d)) return;
    try {
      const fresh = dataOf(await api.get('/api/game', { league: lg.id, id }, { fresh: true }));
      if (state.dead || !fresh) return;
      Object.assign(d, { status: fresh.status, home: fresh.home, away: fresh.away });
      root.querySelector('[data-head]').innerHTML = headerHtml(d);
    } catch { /* se reintenta en el siguiente ciclo */ }
  };
  state.timer = setInterval(tick, REFRESH_MS);
  onVisible(state, tick);
}

export default {
  title: 'Partidos',
  async render(el, ctx) {
    ui = ctx.ui;
    const lg = typeof ctx.league === 'string' ? leagueById(ctx.league) : ctx.league;
    const state = { dead: false, timer: null, date: null, draw: 0, details: new Map(), markets: new Map(), cleanups: [] };
    const cleanup = () => {
      state.dead = true;
      clearInterval(state.timer);
      for (const f of state.cleanups) f();
    };
    el.innerHTML = '<div class="gm"></div>';
    const root = el.firstElementChild;
    if (!lg) {
      root.innerHTML = ui.empty('Liga desconocida.');
      return cleanup;
    }
    const id = ctx.params?.id;
    try {
      await (!id ? renderList(root, ctx, lg, state) : lg.sport === 'tennis' ? renderTennisDetail(root, ctx, lg, id, state) : renderDetail(root, ctx, lg, id, state));
    } catch (err) {
      if (!state.dead) root.innerHTML = ui.errorBox(err);
    }
    return cleanup;
  },
};
