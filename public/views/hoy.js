// Portada «Hoy» (#/hoy): lo mejor del día de TODAS las ligas en una sola pantalla. Arriba el resumen (partidos, picks,
// en vivo y el registro reciente); debajo «En vivo ahora», «Empiezan pronto» y «Mejores del día», ordenados por calidad
// (hoy-model.js). Cada liga carga por su cuenta (progressive.js) y se pinta al llegar; la que falla se reintenta sola.
// La tarjeta del pick es la de Mejores apuestas (views/picks.js): aquí solo se le añade la franja «Al boleto».
// ?dia=manana → los partidos de mañana; ?todos=1 → «Mejores del día» completa.
import { h, raw, fmtPct, ymd, badge, emptyState, errorState, teamLogo, headshot, infoTip } from '../ui.js';
import * as picksView from './picks.js';
import { pickText } from '../picktext.js';
import { LEAGUES, leagueById, isLite } from '../leagues.js';
import { createSlots, tally } from '../progressive.js';
import { skeleton } from '../skeleton.js';
import { buildDay, startsIn, mergeRecords, recordTone, slipPick, loadText, BEST_FIRST, MIN_P } from '../hoy-model.js';

const TICK_MS = 60_000; // cuentas atrás y marcadores en vivo
const NEAR_MS = 15 * 60_000; // un partido a punto de empezar también se vuelve a pedir
const dayLabel = (d) => d.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
const hasGames = (s) => s.status === 'ok' && s.value.games.length > 0;

// La tarjeta de Mejores apuestas. Si esa vista dejara de exportarla, queda una tarjeta mínima con lo mismo.
const pickCard = (it) => (picksView.gameCard ? picksView.gameCard(it.g, it.picks, it.x, it.lg, it.day)
  : h`<article class="card hoy-plain"><p class="hint">${it.lg.title}</p><h3>${it.g.home?.name} vs ${it.g.away?.name}</h3>
      <ul>${it.picks.map((p) => h`<li>${pickText(p, it.g)} · <b>${fmtPct(p.p, 0)}</b></li>`)}</ul>
      <a href="#/${it.lg.id}/games/${encodeURIComponent(it.g.id)}">Ver el partido<span aria-hidden="true"> →</span></a></article>`);

// Tarjeta del pick + franja con un botón por pick para llevarlo al boleto. adds: id → pick del boleto.
function item(it, adds, { countdown = false } = {}) {
  const btns = it.picks.map((p) => {
    const text = pickText(p, it.g), pick = slipPick(it.lg, it.g, p, text);
    adds.set(pick.id, pick);
    return h`<button type="button" class="hoy-add" data-add="${pick.id}" data-k="${pick.id}" aria-pressed="false" aria-label="${text}, ${it.g.home?.name} vs ${it.g.away?.name}: al boleto"><i aria-hidden="true"></i><span>${text}</span></button>`;
  });
  return h`<div class="hoy-item" data-vt-card>${pickCard(it)}
    <div class="hoy-act">${countdown ? h`<span class="hoy-in" data-starts="${it.starts}"></span>` : ''}<span class="hoy-act-l">Al boleto</span>${btns}</div></div>`;
}

const crest = (t, lg) => (lg.sport === 'tennis' ? headshot({ headshot: t?.photo, name: t?.name }, { size: 24 }) : teamLogo(t, { size: 24, league: lg.id }));
// Partido en juego: marcador, minuto y, si lo había, el pick previo. Lleva a En vivo (o al partido en las ligas sin esa vista).
function liveCard(it) {
  const { lg, g } = it, p = it.picks[0];
  const href = `#/${lg.id}/${isLite(lg) ? 'games' : 'live'}/${encodeURIComponent(g.id)}${lg.sport === 'tennis' && it.day ? `?date=${it.day}` : ''}`;
  const side = (t) => h`<span class="hoy-team">${crest(t, lg)}<b>${t?.name}</b><span class="hoy-score num">${t?.score ?? '–'}</span></span>`;
  return h`<a class="card hoy-live" href="${href}" data-k="live:${lg.id}:${g.id}" data-vt-card>
    <span class="hoy-live-top"><span class="hoy-lg">${lg.title}</span>${badge(g.status?.detail || 'En vivo', { tone: 'neg', dot: true })}</span>
    ${side(g.home)}${side(g.away)}
    ${p ? h`<span class="hoy-prev">Pick previo: <b>${pickText(p, g)}</b> · ${fmtPct(p.p, 0)}</span>` : h`<span class="hoy-prev">Sin pick previo.</span>`}
  </a>`;
}

const section = (id, title, n, hint, body) => h`<section class="hoy-sec" aria-labelledby="hoy-${id}">
  <header class="hoy-sec-head"><h2 id="hoy-${id}">${title}<span class="count">${n}</span></h2>${hint ? h`<p class="hint">${hint}</p>` : ''}</header>${body}</section>`;

const tile = (label, value, sub, tone = '') => h`<li class="hoy-stat${tone ? ` ui-tone-${tone}` : ''}"><span class="hoy-stat-l">${label}</span><b class="num">${value}</b><small>${sub}</small></li>`;

function summary(day, rec, { loading, tomorrow }) {
  const c = day.counts, shown = day.soon.length + day.best.length;
  const dash = loading && !c.games ? '…' : null;
  const w = rec?.week ?? rec?.month;
  return h`<ul class="hoy-stats"${loading ? raw(' aria-busy="true"') : ''}>
    ${tile('Partidos', dash ?? c.games, c.games ? `en ${c.leagues} ${c.leagues === 1 ? 'liga' : 'ligas'}${c.done ? ` · ${c.done} ${c.done === 1 ? 'terminado' : 'terminados'}` : ''}` : loading ? 'buscando en todas las ligas' : 'en ninguna liga')}
    ${tile('Picks', dash ?? c.picks, c.picks ? `en ${shown} ${shown === 1 ? 'partido' : 'partidos'} por jugar` : 'de 50 % o más')}
    ${tomorrow ? '' : tile('En vivo', dash ?? c.live, c.live ? 'ahora mismo' : 'ninguno ahora', c.live ? 'neg' : '')}
    ${w ? tile(rec.week ? 'Últimos 7 días' : 'Últimos 30 días', fmtPct(w.hit, 0), `${w.won} de ${w.n} · prometía ${fmtPct(w.promised, 0)}${rec.yesterday ? ` · ayer ${rec.yesterday.won} de ${rec.yesterday.n}` : ''}`, recordTone(w))
      : rec?.yesterday ? tile('Ayer', `${rec.yesterday.won} de ${rec.yesterday.n}`, 'picks del partido acertados') : ''}
  </ul>`;
}

export default {
  title: (ctx) => (ctx.query.get('dia') === 'manana' ? 'Mañana' : 'Hoy'),
  async render(el, { api, store, query, router }) {
    const tomorrow = query.get('dia') === 'manana';
    const date = new Date(Date.now() + (tomorrow ? 864e5 : 0)), day = ymd(date);
    let all = query.get('todos') === '1';
    const titleOf = (id) => leagueById(id)?.title ?? id;

    el.innerHTML = h`<header class="view-head hoy-head"><div><h1>${tomorrow ? 'Mañana' : 'Hoy'}</h1><p class="hint">${dayLabel(date)} · lo mejor de todas las ligas</p></div>
        <nav class="chips hoy-days" aria-label="Día"><a href="#/hoy"${tomorrow ? '' : raw(' aria-current="page"')}>Hoy</a><a href="#/hoy?dia=manana"${tomorrow ? raw(' aria-current="page"') : ''}>Mañana</a></nav></header>
      <div data-sum></div><div data-body></div><p class="hoy-load" role="status" aria-live="polite" data-load></p>`;
    const sumEl = el.querySelector('[data-sum]'), bodyEl = el.querySelector('[data-body]'), loadEl = el.querySelector('[data-load]');
    if (!bodyEl) return undefined; // elemento falso de los tests

    // Una liga = partidos del día y, solo si hay, sus picks y su registro (el registro nunca tumba la liga).
    const slots = createSlots(LEAGUES.map((l) => l.id), async (id, { fresh } = {}) => {
      const games = (await api.get('/api/games', { league: id, date: day }, { fresh })).data ?? [];
      if (!games.length) return { games, picks: [], acc: null, record: null };
      const [pk, record] = await Promise.all([
        api.get('/api/picks', { league: id, date: day }, { fresh }),
        api.get('/api/record', { league: id }).then((r) => r?.data ?? null, () => null),
      ]);
      return { games, picks: pk.data ?? [], acc: pk.accuracy ?? null, record };
    }, () => schedule());

    const adds = new Map();
    let last = '', raf = 0, alive = true;
    const schedule = () => { if (alive && !raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); };
    // Qué picks están ya en el boleto: va aparte del HTML para que añadir uno no repinte las tarjetas.
    function sync() {
      const ids = new Set(store.get('picks').map((p) => p.id));
      for (const b of bodyEl.querySelectorAll('[data-add]')) b.setAttribute('aria-pressed', String(ids.has(b.dataset.add)));
    }
    const fill = () => { for (const s of bodyEl.querySelectorAll('[data-starts]')) { const t = startsIn(Number(s.dataset.starts)); s.textContent = t.startsWith('en ') ? `Empieza ${t}` : 'Ya empieza'; } };

    function paint() {
      if (!alive) return;
      const list = slots.list(), t = tally(list, hasGames), loading = t.pending.length > 0;
      const ok = list.filter((s) => s.status === 'ok');
      const model = buildDay(ok.map((s) => ({ lg: leagueById(s.key), day, ...s.value })));
      sumEl.innerHTML = t.failed.length === list.length ? '' : String(summary(model, mergeRecords(ok.map((s) => s.value.record)), { loading, tomorrow })); // sin ninguna liga no hay nada que contar

      adds.clear();
      const c = model.counts, shown = model.soon.length + model.best.length;
      const best = all ? model.best : model.best.slice(0, BEST_FIRST), more = model.best.length - best.length;
      const parts = [];
      if (model.live.length) parts.push(section('live', 'En vivo ahora', model.live.length, '', h`<div class="hoy-lives">${model.live.map(liveCard)}</div>`));
      if (model.soon.length) parts.push(section('soon', 'Empiezan pronto', model.soon.length, 'En las próximas 3 horas, por hora de inicio.', h`<div class="pk-grid">${model.soon.map((it) => item(it, adds, { countdown: true }))}</div>`));
      if (model.best.length) parts.push(section('best', tomorrow ? 'Mejores de mañana' : 'Mejores del día', model.best.length,
        h`De mayor a menor calidad. ${infoTip('La calidad parte de la probabilidad del pick; suma si la liga tiene precisión medida fuera de muestra, si ese tipo de pick cumplió en el backtest y si una cuota leída paga más de lo justo.', { label: 'Cómo se ordenan' })}`,
        h`<div class="pk-grid">${best.map((it) => item(it, adds))}</div>${more > 0 ? h`<p class="hoy-more"><button type="button" class="btn" data-all>Ver ${more} ${more === 1 ? 'partido' : 'partidos'} más</button></p>` : ''}`));

      const when = tomorrow ? 'mañana' : 'hoy', other = tomorrow ? { label: 'Ver hoy', href: '#/hoy' } : { label: 'Ver mañana', href: '#/hoy?dia=manana' };
      if (!shown && !loading) {
        if (t.failed.length === list.length) parts.push(errorState(list[0].error, { title: 'No se pudo cargar el día' }));
        else if (!c.games) parts.push(emptyState({ icon: '∅', title: `No hay partidos ${when}`, text: `Ninguna de las ${list.length - t.failed.length} ligas que sigue Oddsy juega ${when}.`, action: other }));
        else parts.push(emptyState({ icon: '∅', title: `${tomorrow ? 'Mañana' : 'Hoy'} no hay picks que valgan`,
          text: c.done === c.games ? `Los ${c.games} partidos de hoy ya terminaron.`
            : `De ${c.games} ${c.games === 1 ? 'partido' : 'partidos'} ${when}, ninguno por jugar tiene un pick de al menos ${fmtPct(MIN_P, 0)}${c.live ? ' (los que están en juego van arriba)' : ''}. Mejor no forzar una apuesta.`, action: other }));
      } else if (!shown && loading) parts.push(skeleton('card', { count: 4, label: 'Cargando los picks del día…' }));
      if (c.hidden && !loading) parts.push(h`<p class="hint hoy-note">${c.hidden} ${c.hidden === 1 ? 'partido está' : 'partidos están'} en ligas donde Oddsy todavía no publica picks: no supera a los resultados de la temporada pasada.</p>`);

      const html = parts.join('');
      if (html !== last) { // solo si cambió: las cuentas atrás van aparte y no repintan (ni reinician animaciones)
        const k = bodyEl.contains(document.activeElement) ? document.activeElement.dataset?.k : null;
        last = html;
        bodyEl.innerHTML = html;
        if (k) [...bodyEl.querySelectorAll('[data-k]')].find((n) => n.dataset.k === k)?.focus({ preventScroll: true });
      }
      fill();
      sync();
      const text = loadText(t, list.length, titleOf);
      const retry = !loading && t.failed.length && t.failed.length < list.length;
      const foot = String(h`${text}${retry ? h` <button type="button" class="btn" data-again>Reintentar</button>` : ''}`);
      if (loadEl.dataset.v !== foot) { loadEl.dataset.v = foot; loadEl.innerHTML = foot; }
    }

    // Marcadores y estados: se vuelven a pedir los partidos de las ligas con algo en juego o a punto de empezar.
    async function refresh() {
      if (document.hidden) return;
      const now = Date.now();
      await Promise.all(slots.list().filter((s) => s.status === 'ok' && s.value.games.some((g) => g.status?.state === 'in' || (g.status?.state === 'pre' && Date.parse(g.start) - now < NEAR_MS)))
        .map(async (s) => {
          const games = await api.get('/api/games', { league: s.key, date: day }, { fresh: true }).then((r) => r.data, () => null);
          if (games?.length && s.status === 'ok') s.value = { ...s.value, games };
        }));
      schedule();
    }

    el.addEventListener('click', (e) => {
      const add = e.target.closest('[data-add]');
      const pick = add && adds.get(add.dataset.add);
      if (pick) return void (store.hasPick(pick.id) ? store.removePick(pick.id) : store.addPick(pick));
      if (e.target.closest('[data-all]')) { all = true; router.setParam('todos', '1'); return paint(); }
      if (e.target.closest('[data-again]')) for (const s of slots.list()) if (s.status === 'error') slots.retry(s.key);
    });
    // El boleto también cambia desde su panel: se refleja en los botones sin repintar.
    const off = store.on('picks', sync);

    paint();
    slots.start();
    const timer = tomorrow ? 0 : setInterval(refresh, TICK_MS);
    return () => { alive = false; clearInterval(timer); cancelAnimationFrame(raf); off(); };
  },
};
