// Mejores apuestas (#/<liga>/picks), la entrada de Oddsy: una tarjeta por partido de hoy a +2 días con las selecciones más
// probables según el modelo, la cuota mínima a la que vale la pena y cuánto se cumplió ese tipo de predicción en el
// backtest (/api/picks). Arriba, plegado, el registro de Oddsy (/api/record): cómo le fue a cada pick del partido (★),
// guardado antes de empezar y cerrado con ESPN.
import { h, raw, fmtPct, fmtOdds, when, empty, ymd, hitBar, teamLogo, headshot, waIcon } from '../ui.js';
import { settings, kellyStake, cop } from '../prefs.js';
import { RG_LINE } from '../shell.js';

import { pickText } from '../picktext.js';
const RECORD_WAIT_MS = 1500;
const LATE = Symbol('tarde');
// record: el tramo del backtest de ese mercado ({ from, n, said, hit }, lib/markets.mjs). Con menos de RECORD_MIN_N picks
// el porcentaje diría más de lo que la muestra sostiene.
export const RECORD_MIN_N = 30;
export const recordText = (r) => (!r ? '—' : r.n < RECORD_MIN_N ? 'muestra pequeña' : h`${fmtPct(r.hit, 0)} <small>en ${r.n} picks</small>`);
// Cuota de Betano del pick (la leyó el servidor) y la ventaja si la probabilidad de Oddsy es la real. suspect: ventaja de
// más de 25 %, casi siempre un mal emparejamiento; value false: Betano paga menos de lo justo. Sin cuota, nada.
export function betanoText(p) {
  if (p.betano == null) return '';
  const n = Math.round(p.edge * 100) || 0; // || 0: un −0.3 % redondea a −0 y se pintaría "-0 %"
  const pct = `${n > 0 ? '+' : ''}${n} %`;
  const tag = p.suspect ? 'por verificar' : (p.value ?? p.edge > 0) ? pct : `${pct} · sin valor`;
  return h`<small class="${!p.suspect && (p.value ?? p.edge > 0) ? 'pos' : ''}">Betano ${fmtOdds(p.betano)} · ${tag}</small>`;
}
// El porqué del pick del partido cotizado con la línea del mercado (x.mkt): qué decía el modelo solo y hacia dónde se
// movió la línea desde que abrió, en probabilidad (Oddsy no muestra precios ajenos). Diferencias de menos de 3 puntos
// no se cuentan.
export function whyText(p, x) {
  if (!x?.mkt || !p) return '';
  const parts = [];
  if (p.pModel != null) parts.push(Math.abs(p.raw - p.pModel) < 0.03 ? `el modelo de Oddsy coincide (${fmtPct(p.pModel, 0)})` : `el modelo de Oddsy solo daba ${fmtPct(p.pModel, 0)}`);
  if (p.pOpen != null && Math.abs(p.raw - p.pOpen) >= 0.03) parts.push(`abrió en ${fmtPct(p.pOpen, 0)} y se movió ${p.raw > p.pOpen ? 'a favor' : 'en contra'}`);
  return parts.length ? `Con la línea del mercado: ${parts.join('; ')}.` : 'Con la línea del mercado.';
}

// Color de la probabilidad: verde desde 75 %, menta desde 65 %, turquesa desde 58 % y ámbar por debajo (styles.css, .tone-*).
const TONES = [[0.75, 'hi'], [0.65, 'good'], [0.58, 'mid']];
export const toneOf = (p) => TONES.find(([min]) => p >= min)?.[1] ?? 'lo';
const hex = (c) => (/^#?[0-9a-f]{6}$/i.test(c ?? '') ? `#${String(c).replace('#', '')}` : null);
// Escudo del equipo; en tenis, la foto del jugador (photo de /api/games) o sus iniciales.
const crest = (t, tennis) => (tennis ? headshot({ headshot: t?.photo, name: t?.name }, { size: 44 }) : teamLogo(t, { size: 44 }));

// Stake sugerido con el banco de Ajustes: Kelly fraccional con la p de Oddsy y la cuota de Betano, solo con ventaja.
export function stakeText(p, s = settings()) {
  if (!s.bankroll || p.suspect || p.betano == null) return '';
  const k = kellyStake({ p: p.p, odds: p.betano, bankroll: s.bankroll, frac: s.kelly });
  return k ? h`<div><dt title="Kelly fraccional con tu banco de Ajustes, con tope del 2 %">Stake sugerido</dt><dd><b>${cop(k.stake)}</b> <small>${(k.fraction * 100).toFixed(1)} % del banco</small></dd></div>` : '';
}

function pickRow(p, g, why) {
  const card = { title: pickText(p, g), sub: g ? `${g.home?.name ?? ''} vs ${g.away?.name ?? ''}` : '', pct: fmtPct(p.p, 0), odds: fmtOdds(p.minOdds), when: g?.start ? when(g.start) : '' };
  return h`<li class="pk-pick tone-${toneOf(p.p)}${p.featured ? ' pk-top' : ''}">
    ${p.featured ? h`<span class="pk-badge" title="Mejor predicción del partido: la que cuenta en el registro de Oddsy"><span aria-hidden="true">★</span> Pick del partido</span>` : ''}
    <div class="pk-line"><span class="pk-name">${pickText(p, g)}</span><b class="pk-pct"><span class="sr-only">Probabilidad </span>${fmtPct(p.p, 0)}</b></div>
    <div class="pk-bar" aria-hidden="true"><i style="--p:${Math.min(1, Math.max(0, Number(p.p) || 0)).toFixed(3)}"></i></div>
    <dl class="pk-facts">
      <div><dt title="Apuesta solo si tu casa paga esta cuota o más">Cuota mínima</dt><dd><b>${fmtOdds(p.minOdds)}</b>${betanoText(p)}</dd></div>
      <div><dt title="Cuántas veces se cumplió este tipo de pronóstico en el backtest">Acierto histórico</dt><dd>${recordText(p.record)}</dd></div>
      ${stakeText(p)}
    </dl>${why ? h`<p class="pk-why">${why}</p>` : ''}
    <button type="button" class="btn sm pk-share" data-share-card="${JSON.stringify(card)}">Compartir como imagen</button>
  </li>`;
}

// lg: liga ({ id, title, sport }); day: fecha del API (20261205) con la que el detalle de tenis encuentra el partido.
function gameCard(g, picks, x, lg, day) {
  const top = picks.find((p) => p.featured);
  const why = whyText(top ?? picks[0], x);
  const tennis = lg.sport === 'tennis';
  const colors = [['--c1', hex(g.home?.color)], ['--c2', hex(g.away?.color)]].filter(([, c]) => c).map(([k, c]) => `${k}:${c}`).join(';');
  return h`<article class="card pk-game"${colors ? raw(` style="${colors}"`) : ''}>
    <p class="pk-meta"><span class="pk-league">${lg.title}</span><time datetime="${g.start}">${when(g.start)}</time>${x?.mkt ? h`<span class="pk-tag" title="La probabilidad parte de la línea del mercado: en el backtest acierta más que el modelo solo">Mercado</span>` : ''}</p>
    <h2 class="pk-match"><span class="pk-side">${crest(g.home, tennis)}<b>${g.home?.name}</b></span> <i class="pk-vs">vs</i> <span class="pk-side">${crest(g.away, tennis)}<b>${g.away?.name}</b></span></h2>
    <ul class="pk-picks">${picks.map((p) => pickRow(p, g, p === (top ?? picks[0]) && why.includes(':') ? why : ''))}</ul>
    <a class="pk-more" href="#/${lg.id}/games/${encodeURIComponent(g.id)}${tennis && day ? `?date=${day}` : ''}">Ver el partido<span aria-hidden="true"> →</span></a>
  </article>`;
}

// Errores de cuota (value de /api/picks): rows = [[partido, selección]], de mayor a menor ventaja. read: hubo lectura
// fresca de Betano; con ella y sin filas se dice que no hay ninguno, y sin lectura no sale nada.
export function valueHtml(rows, read) {
  if (!rows.length && !read) return '';
  return h`<section class="card pk-value"><h2>Errores de cuota en Betano</h2>${!rows.length ? h`<p class="hint">Ahora ninguna cuota de Betano se sale de la línea del mercado.</p>`
    : h`<p class="hint" title="Betano paga la cuota mínima o más en partidos cotizados con la línea del mercado: su precio se sale de ella">Revisa la cuota en Betano antes de apostar: puede haber cambiado.</p>
    <div class="scroll"><table class="tbl"><caption class="sr-only">Apuestas que Betano paga por encima de la cuota mínima</caption>
      <thead><tr><th scope="col">Apuesta</th><th scope="col">Probabilidad</th><th scope="col">Cuota mínima</th><th scope="col">Betano</th></tr></thead>
      <tbody>${rows.map(([g, p]) => h`<tr><td>${pickText(p, g)}<br><small>${g.home?.name} vs ${g.away?.name} · ${when(g.start)}</small></td><td>${fmtPct(p.p, 0)}</td><td>${fmtOdds(p.minOdds)}</td><td><b>${fmtOdds(p.betano)}</b> <small class="pos">+${Math.round(p.edge * 100)} %</small></td></tr>`)}</tbody>
    </table></div>`}</section>`;
}

// ---------- registro de Oddsy ----------
const MARKET_NAMES = { '1x2': 'Resultado', dc: 'Doble oportunidad', dnb: 'Empate no válido', ou: 'Totales', btts: 'Ambos marcan', ml: 'Ganador', spread: 'Hándicap',
  games_hcp: 'Hándicap de games', first_set: 'Primer set', ou_sets: 'Total de sets', ou_games: 'Total de games', ou_set1: 'Games del 1er set' };
const MARK = { ganada: ['✓', 'Ganada'], perdida: ['✗', 'Perdida'], nula: ['↺', 'Anulada'], pendiente: ['…', 'Pendiente'] };
const fmtDay = (d) => new Date(`${d}T12:00:00-05:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' }).replace('.', '');
const closedOf = (picks) => picks.filter((p) => p.status === 'ganada' || p.status === 'perdida');
// Parte ganada de los picks cerrados (null sin ninguno): la barra del resumen vale para cualquier cantidad de picks.
const wonShare = (picks) => (closedOf(picks).length ? closedOf(picks).filter((p) => p.status === 'ganada').length / closedOf(picks).length : null);
const dayTitle = (day) => `${day.yesterday ? 'Ayer' : fmtDay(day.date)} · ${closedOf(day.picks).filter((p) => p.status === 'ganada').length} de ${closedOf(day.picks).length}`;
// Un tramo del registro: el acierto en grande, verde si cumplió lo que Oddsy prometía. El valor contra la cuota de cierre va en title.
const totalTile = (label, w) => (w && w.won + w.lost ? h`<li class="pk-stat tone-${w.hit >= w.promised ? 'hi' : w.hit >= w.promised - 0.05 ? 'mid' : 'lo'}"${w.clvN >= 10 ? h` title="Cuota ${w.clv >= 0 ? 'mejor' : 'peor'} que la de cierre por ${fmtPct(Math.abs(w.clv), 1)} (${w.clvN} picks)"` : ''}><span>${label}</span><b>${fmtPct(w.hit, 0)}</b><small>${w.won} de ${w.won + w.lost} · prometía ${fmtPct(w.promised, 0)}</small></li>` : '');

function learnText(m) {
  if (!m) return '';
  const at = when(m.at);
  if (m.status === 'en_uso') return h`<p>Ajuste en uso desde ${at}: en las últimas 4 semanas, que guardó aparte para probarse, acertó mejor que el modelo solo (error ${m.llModel} contra ${m.llBase}; más bajo es mejor). Aprendió de ${m.n} picks cerrados.</p>`;
  if (m.status === 'sin_mejora') return h`<p>Último aprendizaje ${at}: lo aprendido no acertó mejor que el modelo solo en las últimas 4 semanas, así que Oddsy sigue con el modelo sin ajustes.</p>`;
  return h`<p>Todavía junta picks cerrados para aprender (lleva ${m.n ?? 0}).</p>`;
}

export function recordHtml(r) {
  if (!r) return '';
  if (!r.since) return h`<section class="card pk-record"><h2>Registro de Oddsy</h2><p>El registro empieza con el próximo partido que tenga pick.</p></section>`;
  const day = r.day;
  const g = (p) => ({ home: { name: p.home }, away: { name: p.away } });
  const list = day ? h`<ul class="pk-list">${day.picks.map((p) => {
    const [mark, label] = MARK[p.status] ?? MARK.pendiente;
    return h`<li class="pk-${p.status}"><span class="pk-mark" aria-hidden="true">${mark}</span> <span class="sr-only">${label}:</span> ★ ${p.home} vs ${p.away} · ${pickText(p, g(p))} · ${fmtPct(p.p, 0)}${p.score ? ` · ${p.score}` : ''}${p.reason && p.status !== 'ganada' ? h` <small>${p.reason}</small>` : ''}</li>`;
  })}</ul>` : '';
  const totals = [totalTile('7 días', r.windows?.[0]), totalTile('30 días', r.windows?.[1]), totalTile('Toda la lista', r.all)];
  if (!day && totals.every((t) => !t)) return h`<section class="card pk-record"><h2>Registro de Oddsy</h2><p>El registro empezó el ${fmtDay(r.since)}. El primer resultado sale cuando termine el primer partido con pick.</p></section>`;
  // Plegado: a la vista queda el resumen (ayer, 7 de 10) y los picks van primero; al abrirlo, los tramos y cada resultado.
  return h`<details class="card pk-record"><summary><h2>${day ? `Registro de Oddsy · ${dayTitle(day)}` : 'Registro de Oddsy'}</h2>${day ? hitBar(wonShare(day.picks)) : ''}</summary>
    <ul class="pk-stats">${totals}</ul>${list}
    <details><summary>Cómo aprende Oddsy</summary>
      ${r.markets?.length ? h`<table class="tbl"><caption class="sr-only">Prometido contra salido por mercado, últimos 30 días</caption>
        <thead><tr><th scope="col">Mercado</th><th scope="col">Picks</th><th scope="col">Prometía</th><th scope="col">Salió</th></tr></thead>
        <tbody>${r.markets.map((m) => h`<tr><td>${MARKET_NAMES[m.market] ?? m.market}</td><td>${m.n}</td><td>${fmtPct(m.promised, 0)}</td><td>${fmtPct(m.hit, 0)}</td></tr>`)}</tbody></table>` : ''}
      ${learnText(r.model)}
    </details></details>`;
}

// Resumen de texto de las mejores apuestas del día para pegarlo en un grupo o chat de WhatsApp: primero los picks del
// partido y, si hay registro, cómo le fue a Oddsy. url: el enlace a la vista, para que quien lo recibe lo verifique.
export function dayText(title, rows, max = 8, record = null, url = '') {
  const top = rows.flatMap(([g, ps]) => ps.map((p) => ({ g, p }))).sort((a, b) => Number(Boolean(b.p.featured)) - Number(Boolean(a.p.featured)) || b.p.p - a.p.p).slice(0, max);
  const lines = top.map(({ g, p }) => `• ${p.featured ? '★ ' : ''}${g.home?.name} vs ${g.away?.name}: ${pickText(p, g)} (${fmtPct(p.p, 0)}, cuota mínima ${fmtOdds(p.minOdds)})`);
  const month = record?.windows?.[1];
  const past = record?.day ? `${dayTitle(record.day).replace(' · ', ': ')}${month?.won + month?.lost ? ` · últimos 30 días: ${fmtPct(month.hit, 0)}` : ''}\n` : '';
  return `Picks de Oddsy Bet · ${title}\n${past}${lines.join('\n')}\nCuotas del modelo propio, con precisión publicada.${url ? `\n${url}` : ''}\n${RG_LINE}`;
}

export default {
  title: 'Mejores apuestas',
  async render(el, { api, leagueInfo: lg }) {
    const days = [0, 1, 2].map((i) => ymd(new Date(Date.now() + i * 864e5)));
    // Cada petición falla por separado: un error en el día +2 no tapa los picks de hoy.
    const failed = [];
    const safe = (p) => p.catch((err) => (failed.push(err), { data: [] }));
    const pending = Promise.all(days.map((d) => Promise.all([safe(api.games(lg.id, d)), safe(api.get('/api/picks', { league: lg.id, date: d }))])));
    // El registro va aparte: si falla, los picks salen igual sin la tarjeta; si tarda más de RECORD_WAIT_MS, llega después.
    const recordP = api.get('/api/record', { league: lg.id }).then((r) => r?.data ?? null, () => null);
    let timer;
    const late = new Promise((r) => { timer = setTimeout(r, RECORD_WAIT_MS, LATE); });
    const [res, first] = await Promise.all([pending, Promise.race([recordP, late])]).finally(() => clearTimeout(timer));
    let record = first === LATE ? null : first;
    if (failed.length === days.length * 2) throw failed[0];
    const games = new Map(res.flatMap(([gs]) => gs.data ?? []).map((g) => [g.id, g]));
    const dayOf = new Map(res.flatMap(([gs], i) => (gs.data ?? []).map((g) => [g.id, days[i]])));
    const acc = res.map(([, pk]) => pk.accuracy).find(Boolean); // la del primer día que respondió
    // Llegan también los picks que lo aprendido dejó bajo el 50 % (el registro los guarda); aquí no se muestran.
    const rows = res.flatMap(([, pk]) => pk.data ?? []).map((x) => [games.get(x.gameId), x.picks.filter((p) => p.p >= 0.5), x.x])
      .filter(([g, ps]) => g?.status?.state === 'pre' && ps.length).sort(([a], [b]) => a.start.localeCompare(b.start));
    const pre = res.flatMap(([, pk]) => pk.data ?? []).map((x) => [games.get(x.gameId), x]).filter(([g]) => g?.status?.state === 'pre');
    const value = pre.flatMap(([g, x]) => (x.value ?? []).map((p) => [g, p])).sort(([, a], [, b]) => b.edge - a.edge);
    const show = acc?.publish !== false;
    el.innerHTML = h`<header class="view-head"><h1>Mejores apuestas · ${lg.title}</h1>${show && rows.length ? h`<button type="button" class="btn btn-wa" data-wa>${waIcon}Compartir picks por WhatsApp</button>` : ''}</header>
      <div data-record>${recordHtml(record)}</div>
      ${!show ? empty('Aún no mostramos apuestas en esta liga: Oddsy todavía no supera a los resultados de la temporada pasada.')
        : h`${valueHtml(value, pre.some(([, x]) => x.betano?.fresh))}${rows.length ? h`<div class="pk-grid">${rows.map(([g, ps, x]) => gameCard(g, ps, x, lg, dayOf.get(g.id)))}</div>` : empty('No hay partidos próximos con apuestas de al menos 50%.')}`}`;
    el.querySelector?.('[data-wa]')?.addEventListener('click', () => window.open(`https://wa.me/?text=${encodeURIComponent(dayText(lg.title, rows, 8, record, `${location.origin}${location.pathname}#/${lg.id}/picks`))}`, '_blank', 'noopener'));
    // Si se cambió de vista mientras tanto, el hueco ya no está en la página y no se toca nada.
    if (first === LATE) recordP.then((rec) => {
      const slot = el.querySelector?.('[data-record]');
      if (rec && slot?.isConnected) (record = rec), (slot.innerHTML = String(recordHtml(rec)));
    });
  },
};
