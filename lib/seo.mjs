// Páginas de pronóstico que los buscadores sí pueden leer: HTML completo del servidor, sin JavaScript y con una dirección
// propia por partido (la app vive detrás de un #, que Google ignora). Rutas:
//   /pronosticos                                   ligas y próximos partidos
//   /pronosticos/<liga>                            partidos de la liga: próximos y últimos resultados
//   /pronosticos/<liga>/<local>-vs-<visitante>-<id>       el partido; con .png, su imagen para compartir
//   /sitemap.xml y /robots.txt
// Reglas: un partido sin probabilidades del modelo, aplazado o con un equipo por definir va con noindex (no se llena
// Google de páginas vacías); de un partido terminado nunca se presenta un cálculo de hoy como si fuera el pronóstico de
// antes: el pick publicado sale del registro (pick_log) y lo recalculado se dice.
import { leagueById } from '../public/leagues.js';
import { INJURY } from '../public/ui.js';
import { pickText } from '../public/picktext.js';
import { httpError, mapLimit, uniqueById } from './espn.mjs';
import { clock, dayMonth, shortDay } from './chat-time.mjs';
import { dayOf } from './picklog.mjs';
import { gameImage } from './ogimage.mjs';

// Ligas con páginas: dirección pública → liga. Sumar una es agregar una fila (de ESPN, fútbol o básquet).
export const SEO_LEAGUES = [
  { slug: 'liga-betplay', id: 'colombia', the: 'la Liga BetPlay' },
  { slug: 'nba', id: 'nba', the: 'la NBA' },
];
const DAY = 86_400_000;
const AHEAD = 14 * DAY, RECENT = 7 * DAY, KEEP = 30 * DAY; // próximos, resultados en la liga y lo que lista el sitemap
const FORM_N = 5, MIN_RECORD = 20, MIN_MICRO = 5;
const OFF = /POSTPONED|CANCEL|ABANDONED|SUSPENDED/;

export const escHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const e = escHtml;
export const slugify = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const LONG = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const longDay = (iso) => { const p = Object.fromEntries(LONG.formatToParts(Date.parse(iso)).map((x) => [x.type, x.value])); return `${p.weekday} ${p.day} de ${p.month} de ${p.year}`; };
const pct = (p) => `${Math.round(p * 100)} %`;
const avg = (total, n) => (total / n).toFixed(1).replace('.', ',');

const known = (t) => /^\d+$/.test(t?.id ?? '') && t.name && !/^(tbd|tba|por definir)\b|\/| winner| loser/i.test(t.name);
const usable = (g) => Boolean(g?.id && g.start && known(g.home) && known(g.away));
const off = (g) => OFF.test(g.status?.name ?? '');
const done = (g) => g.status?.state === 'post' && !off(g) && g.home.score != null && g.away.score != null;
const versus = (g) => `${g.home.name} vs ${g.away.name}`;
const scoreOf = (g) => `${g.home.score}-${g.away.score}`;

export const leaguePath = (sl) => `/pronosticos/${sl.slug}`;
export const gamePath = (sl, g) => `${leaguePath(sl)}/${slugify(g.home.name)}-vs-${slugify(g.away.name)}-${g.id}`;

/** Meses YYYYMM que toca [from, to]: ESPN ya no acepta rangos de días y sí un mes entero. */
export function monthsOf(from, to) {
  const out = [];
  let [y, m] = dayOf(from).split('-').map(Number);
  const end = dayOf(to).slice(0, 7).replace('-', '');
  for (;;) {
    const ym = `${y}${String(m).padStart(2, '0')}`;
    out.push(ym);
    if (ym >= end) return out;
    if (++m > 12) { m = 1; y++; }
  }
}

/** Las probabilidades del ganador en orden local, (empate,) visitante; [] si el modelo no las tiene. */
export function winnerOf(g, markets) {
  const m = markets?.find((x) => x.key === '1x2') ?? markets?.find((x) => x.key === 'ml');
  if (!m || m.selections.some((s) => !(s.p >= 0 && s.p <= 1))) return [];
  const name = { Local: g.home.name, Visitante: g.away.name };
  return m.selections.map((s) => ({ label: name[s.name] ?? s.name, p: s.p, fair: s.fair, team: s.name in name }));
}
/** La línea más pareja de un mercado con varias (total de goles, total de puntos, hándicap). */
export const evenest = (markets, key) => (markets ?? []).filter((m) => m.key === key && m.selections.length === 2)
  .sort((a, b) => Math.abs(a.selections[0].p - 0.5) - Math.abs(b.selections[0].p - 0.5))[0] ?? null;

/** Últimos n resultados de un equipo antes de start: [{ r: 'G'|'E'|'P', score, rival, home, date }]. */
export const formOf = (games, teamId, start, n = FORM_N) => games
  .filter((g) => done(g) && Date.parse(g.start) < Date.parse(start) && (g.home.id === teamId || g.away.id === teamId))
  .sort((a, b) => b.start.localeCompare(a.start)).slice(0, n)
  .map((g) => {
    const home = g.home.id === teamId, [us, them] = home ? [g.home, g.away] : [g.away, g.home];
    return { r: us.score > them.score ? 'G' : us.score < them.score ? 'P' : 'E', score: `${us.score}-${them.score}`, rival: them.name, home, date: g.start };
  });

/** Frases con lo que hizo un equipo en sus últimos partidos (lib/micro.mjs); solo conteos, sin interpretar. */
export function microLines(sport, m) {
  if (!(m?.n >= MIN_MICRO)) return [];
  const sum = (xs) => xs.reduce((s, x) => s + x, 0);
  if (sport === 'basketball') {
    const best = m.qWon.indexOf(Math.max(...m.qWon));
    return [
      `Promedia ${avg(sum(m.pf), m.n)} puntos a favor y ${avg(sum(m.pa), m.n)} en contra en los cuatro cuartos.`,
      m.htLead.n > 0 && `Llegó ganando al descanso en ${m.htLead.n} de ${m.n} partidos y ganó ${m.htLead.w} de esos.`,
      m.htTrail.n > 0 && `Llegó perdiendo al descanso en ${m.htTrail.n} de ${m.n} y remontó ${m.htTrail.w}.`,
      `Su mejor cuarto es el ${best + 1}.º: lo ganó en ${m.qWon[best]} de ${m.n} partidos.`,
    ].filter(Boolean);
  }
  return [
    `Promedia ${avg(sum(m.gf), m.n)} goles a favor y ${avg(sum(m.ga), m.n)} en contra.`,
    m.scoredFirst.n > 0 && `Marcó primero en ${m.scoredFirst.n} de ${m.n} partidos y ganó ${m.scoredFirst.w} de esos.`,
    m.concededFirst.n > 0 && `Recibió el primer gol en ${m.concededFirst.n} de ${m.n} y ganó ${m.concededFirst.w} de esos.`,
    `Marcó del minuto 76 en adelante en ${m.lateFor} de ${m.n} partidos y recibió gol en ese tramo en ${m.lateAgainst}.`,
  ].filter(Boolean);
}

// ---------- plantilla ----------
const CSS = `@font-face{font-family:Inter;src:url(/fonts/inter-latin.woff2) format("woff2");font-weight:100 900;font-display:swap}
:root{color-scheme:dark;--line:#1f262d;--muted:#9aa4ae;--teal:#2fe2c4;--peach:#f6a47c}
*{box-sizing:border-box}body{margin:0;background:#000;color:#f2f5f7;font:16px/1.6 Inter,system-ui,sans-serif}
a{color:var(--teal)}a:focus-visible{outline:2px solid var(--teal);outline-offset:3px}
header,main,footer{max-width:760px;margin:0 auto;padding:16px}header{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--line)}
.brand{font-size:20px;font-weight:800;letter-spacing:-.02em;color:#f2f5f7;text-decoration:none}
.crumbs{font-size:14px;color:var(--muted);margin:0 0 8px}h1{font-size:clamp(26px,6vw,36px);line-height:1.15;letter-spacing:-.02em;margin:0 0 8px;text-wrap:balance}
h2{font-size:20px;line-height:1.3;margin:36px 0 8px}h3{font-size:16px;margin:20px 0 4px}p{margin:0 0 12px;max-width:68ch}.muted{color:var(--muted)}.small{font-size:14px}table+p{margin-top:10px}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{text-align:left;padding:10px 12px 10px 0;border-bottom:1px solid var(--line)}th{font-weight:600}thead th{color:var(--muted);font-size:14px;font-weight:500}td.n,th.n{text-align:right;padding-right:0;padding-left:12px;white-space:nowrap}
.bar{display:flex;gap:3px;height:12px;margin:16px 0}.bar i{display:block;background:#626d78}.bar i:first-child{background:var(--teal)}.bar i:last-child{background:var(--peach)}
ul{margin:0 0 12px;padding-left:20px}ul.games{list-style:none;padding:0}ul.games li{border-bottom:1px solid var(--line)}ul.games a{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:12px 0;min-height:44px;color:#f2f5f7;text-decoration:none}ul.games a:hover{color:var(--teal)}ul.games span:last-child{color:var(--muted);white-space:nowrap;font-size:14px}
.btn{display:inline-block;padding:12px 20px;border-radius:12px;background:var(--teal);color:#041311;font-weight:700;text-decoration:none}footer{border-top:1px solid var(--line);margin-top:40px;color:var(--muted);font-size:14px}`;
// JSON-LD: un «</script>» en un nombre no puede cerrar la etiqueta.
const ld = (data) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;

function layout({ origin, path, title, desc, image = null, index = true, crumbs = [], data = [], body }) {
  const url = `${origin}${path}`, img = image ? `${origin}${image}` : `${origin}/icons/icon-512.png`;
  const trail = [{ name: 'Pronósticos', path: '/pronosticos' }, ...crumbs];
  const list = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: trail.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: `${origin}${c.path}` })) };
  return `<!doctype html>
<html lang="es-CO"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)}</title><meta name="description" content="${e(desc)}">
<meta name="robots" content="${index ? 'index, follow, max-image-preview:large' : 'noindex, follow'}">
${index ? `<link rel="canonical" href="${e(url)}">` : ''}
<meta property="og:type" content="website"><meta property="og:site_name" content="Oddsy Bet"><meta property="og:locale" content="es_CO">
<meta property="og:title" content="${e(title)}"><meta property="og:description" content="${e(desc)}"><meta property="og:url" content="${e(url)}">
<meta property="og:image" content="${e(img)}">${image ? '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">' : ''}
<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}"><meta name="theme-color" content="#000000">
<link rel="icon" href="/icons/icon-192.png"><style>${CSS}</style>${ld(list)}${data.map(ld).join('')}
</head><body>
<header><a class="brand" href="/">oddsybet</a><a href="/pronosticos">Pronósticos</a></header>
<main>${crumbs.length ? `<nav class="crumbs" aria-label="Ruta"><a href="/pronosticos">Pronósticos</a>${crumbs.slice(0, -1).map((c) => ` › <a href="${e(c.path)}">${e(c.name)}</a>`).join('')}</nav>` : ''}
${body}</main>
<footer><p>+18. Ninguna apuesta es segura: juega con responsabilidad. Oddsy no recibe apuestas ni dinero. Datos de ESPN; probabilidades calculadas por Oddsy.</p></footer>
</body></html>`;
}

// ---------- contenido ----------
const gameList = (sl, games) => `<ul class="games">${games.map((g) => `<li><a href="${e(gamePath(sl, g))}"><span>${e(versus(g))}</span><span>${e(done(g) ? scoreOf(g) : g.status?.state === 'in' ? 'En juego' : `${shortDay(dayOf(Date.parse(g.start)))}, ${clock(g.start)}`)}</span></a></li>`).join('')}</ul>`;

// Cómo le ha ido a Oddsy en la liga: lo prometido junto a lo cumplido, también cuando sale mal.
function recordText(record, the) {
  const w = record?.windows?.find((x) => x.days === 30), n = (w?.won ?? 0) + (w?.lost ?? 0);
  return n < MIN_RECORD || w.promised == null ? '' : `<h2>Cómo le ha ido a Oddsy en ${e(the)}</h2><p>En los últimos 30 días, el pick principal de cada partido acertó ${w.won} de ${n} (${pct(w.hit)}). El modelo les daba en promedio ${pct(w.promised)}. <a href="/#/precision">Ver la precisión completa</a>.</p>`;
}

function leadOf(g, probs) {
  const when = `${longDay(g.start)} a las ${clock(g.start)}, hora de Colombia`;
  if (off(g)) return `El partido entre ${g.home.name} y ${g.away.name} no se jugó en la fecha prevista (${longDay(g.start)}).`;
  if (done(g)) return `${g.home.name} y ${g.away.name} jugaron el ${longDay(g.start)}. Marcador final: ${g.home.name} ${g.home.score}, ${g.away.name} ${g.away.score}.`;
  const fav = [...probs].filter((x) => x.team).sort((a, b) => b.p - a.p)[0];
  return `${g.neutral ? `${g.home.name} y ${g.away.name} se enfrentan` : `${g.home.name} recibe a ${g.away.name}`} el ${when}.${!fav ? '' : probs.length === 2 && Math.round(fav.p * 100) === 50 ? ' Oddsy lo ve parejo: 50 % para cada uno.' : ` Oddsy le da a ${fav.label} un ${pct(fav.p)} de probabilidad de ganar${probs.length === 3 ? ` y un ${pct(probs[1].p)} al empate` : ''}.`}`;
}

const fairOf = (s) => (s.fair ? s.fair.toFixed(2).replace('.', ',') : '—');
const RESULT = { G: 'Ganó', E: 'Empató', P: 'Perdió' };
const STATUS = { ganada: 'Acertó', perdida: 'Falló', nula: 'Quedó nulo', pendiente: 'Resultado por confirmar' };

export function gamePage({ origin, sl, lg, g, markets = [], micro = null, league = [], injuries = [], pick = null, record = null }) {
  const probs = winnerOf(g, markets), path = gamePath(sl, g), final = done(g), title = lg.title;
  const lead = leadOf(g, probs), pre = g.status?.state === 'pre' && !off(g);
  const total = evenest(markets, 'ou'), spread = lg.sport === 'basketball' ? evenest(markets, 'spread') : null; // ±0,5 es lo mismo que ganar: no se repite
  const rows = [
    ...probs.map((x) => [x.team ? `Gana ${x.label}` : x.label, x]),
    ...(total ? total.selections.map((s) => [`${s.name} de ${String(s.line).replace('.', ',')} ${lg.sport === 'soccer' ? 'goles' : 'puntos'}`, s]) : []),
    ...(Math.abs(spread?.selections[0].line ?? 0) > 1 ? spread.selections.map((s) => [`${s.name === 'Local' ? g.home.name : g.away.name} ${s.line > 0 ? '+' : ''}${String(s.line).replace('.', ',')} puntos`, s]) : []),
  ];
  const teams = [['home', g.home], ['away', g.away]];
  const meets = league.filter((x) => done(x) && x.id !== g.id && x.start < g.start && [x.home.id, x.away.id].sort().join() === [g.home.id, g.away.id].sort().join()).sort((a, b) => b.start.localeCompare(a.start));
  const parts = [
    `<h1>${final ? `${e(g.home.name)} ${g.home.score}-${g.away.score} ${e(g.away.name)}: resultado y pronóstico` : `Pronóstico ${e(versus(g))}`}</h1><p>${e(lead)}</p>`,
    final && pick && `<h2>Lo que Oddsy publicó antes del partido</h2><p>${e(pickText(pick, g))}, con ${pct(pick.p)} de probabilidad. <strong>${e(STATUS[pick.status] ?? '')}</strong>.</p>`,
    rows.length && `<h2>Probabilidades del partido</h2>${probs.length ? `<div class="bar" aria-hidden="true">${probs.map((x) => `<i style="flex:${x.p.toFixed(4)}"></i>`).join('')}</div>` : ''}
<table><thead><tr><th scope="col">Resultado</th><th scope="col" class="n">Probabilidad</th><th scope="col" class="n">Cuota justa</th></tr></thead><tbody>${rows.map(([name, s]) => `<tr><th scope="row">${e(name)}</th><td class="n">${pct(s.p)}</td><td class="n">${fairOf(s)}</td></tr>`).join('')}</tbody></table>
<p class="small muted">${final ? 'Recalculadas después del partido, solo con los resultados anteriores a él: pueden diferir de las que se publicaron ese día.' : 'La cuota justa es la que corresponde a esa probabilidad, sin margen de ninguna casa. Cambia con las bajas y los resultados.'}</p>`,
  ];
  const forms = teams.map(([, t]) => [t, formOf(league, t.id, g.start)]);
  if (forms.some(([, f]) => f.length)) parts.push(`<h2>Últimos partidos en ${e(sl.the)}</h2>${forms.filter(([, f]) => f.length).map(([t, f]) => `<h3>${e(t.name)}</h3><ul>${f.map((x) => `<li>${RESULT[x.r]} ${x.score} ${x.home ? 'en casa contra' : 'de visita contra'} ${e(x.rival)} <span class="muted">(${e(dayMonth(x.date))})</span></li>`).join('')}</ul>`).join('')}`);
  if (meets.length) parts.push(`<h2>Enfrentamientos recientes</h2><ul>${meets.slice(0, 5).map((x) => `<li><a href="${e(gamePath(sl, x))}">${e(x.home.name)} ${scoreOf(x)} ${e(x.away.name)}</a> <span class="muted">(${e(dayMonth(x.start))})</span></li>`).join('')}</ul>`);
  const lines = teams.map(([k, t]) => [t, micro?.[k]?.n, microLines(lg.sport, micro?.[k])]).filter(([, , l]) => l.length);
  if (lines.length) parts.push(`<h2>Cómo llegan</h2>${lines.map(([t, n, l]) => `<h3>${e(t.name)}, últimos ${n} partidos</h3><ul>${l.map((x) => `<li>${e(x)}</li>`).join('')}</ul>`).join('')}`);
  const hurt = pre ? teams.map(([, t]) => [t, injuries.filter((i) => i.teamId === t.id && i.athlete?.name)]).filter(([, l]) => l.length) : [];
  if (hurt.length) parts.push(`<h2>Bajas y dudas</h2>${hurt.map(([t, l]) => `<h3>${e(t.name)}</h3><ul>${l.map((i) => `<li>${e(i.athlete.name)}: ${e((INJURY[i.status] ?? i.status ?? 'Sin estado').toLowerCase())}</li>`).join('')}</ul>`).join('')}`);
  parts.push(`<p><a class="btn" href="/#/${lg.id}/games/${g.id}">${final ? 'Ver el partido en Oddsy' : 'Ver más mercados en Oddsy'}</a></p>`, recordText(record, sl.the));
  const now = league.filter((x) => usable(x) && !off(x) && x.id !== g.id && x.status?.state === 'pre').sort((a, b) => a.start.localeCompare(b.start)).slice(0, 6);
  if (now.length) parts.push(`<h2>Más partidos de ${e(sl.the)}</h2>${gameList(sl, now)}`);
  const index = probs.length > 0 && usable(g) && !off(g);
  return layout({
    origin, path, index, image: probs.length ? `${path}.png` : null, desc: lead,
    title: `${final ? `${g.home.name} ${scoreOf(g)} ${g.away.name}: resultado y pronóstico` : `${versus(g)}: pronóstico y probabilidades`} (${dayMonth(g.start)}) | Oddsy`,
    crumbs: [{ name: title, path: leaguePath(sl) }, { name: versus(g), path }],
    data: [{
      '@context': 'https://schema.org', '@type': 'SportsEvent', name: versus(g), startDate: g.start, url: `${origin}${path}`, sport: lg.sport === 'soccer' ? 'Soccer' : 'Basketball',
      eventStatus: `https://schema.org/${/CANCEL/.test(g.status?.name ?? '') ? 'EventCancelled' : off(g) ? 'EventPostponed' : 'EventScheduled'}`,
      homeTeam: { '@type': 'SportsTeam', name: g.home.name }, awayTeam: { '@type': 'SportsTeam', name: g.away.name },
    }],
    body: parts.filter(Boolean).join('\n'),
  });
}

const upcoming = (games, now) => games.filter((g) => !off(g) && g.status?.state !== 'post' && Date.parse(g.start) <= now + AHEAD);
const recent = (games, now) => games.filter((g) => done(g) && Date.parse(g.start) >= now - RECENT).reverse();
const NONE = '<p class="muted">No hay partidos en los próximos 14 días. Esta página se llena sola cuando salga el calendario.</p>';

export function leaguePage({ origin, sl, lg, games, record = null, now }) {
  const next = upcoming(games, now), past = recent(games, now);
  return layout({
    origin, path: leaguePath(sl), title: `Pronósticos de ${sl.the}: probabilidades de cada partido | Oddsy`,
    desc: `Probabilidades y estadísticas de los próximos partidos de ${sl.the}, calculadas con resultados reales. +18.`,
    crumbs: [{ name: lg.title, path: leaguePath(sl) }],
    body: `<h1>Pronósticos de ${e(sl.the)}</h1><p>Probabilidades de cada partido de ${e(sl.the)}, calculadas por Oddsy con los resultados de los equipos. Horas de Colombia.</p>
<h2>Próximos partidos</h2>${next.length ? gameList(sl, next) : NONE}${past.length ? `<h2>Últimos resultados</h2>${gameList(sl, past)}` : ''}${recordText(record, sl.the)}`,
  });
}

export function hubPage({ origin, leagues, now }) {
  return layout({
    origin, path: '/pronosticos', title: 'Pronósticos deportivos de hoy con probabilidades | Oddsy',
    desc: 'Probabilidades de los próximos partidos de la Liga BetPlay y la NBA, con estadísticas reales y la precisión del modelo a la vista. +18.',
    body: `<h1>Pronósticos deportivos</h1><p>Oddsy calcula la probabilidad de cada resultado con los partidos ya jugados y publica también cuántas veces falla. <a href="/#/precision">Ver la precisión</a>.</p>
${leagues.map(({ sl, lg, games }) => { const next = upcoming(games, now).slice(0, 8); return `<h2><a href="${leaguePath(sl)}">${e(lg.title)}</a></h2>${next.length ? gameList(sl, next) : NONE}`; }).join('')}`,
  });
}

export const sitemap = (origin, paths) => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map((p) => `<url><loc>${e(origin + p)}</loc></url>`).join('\n')}
</urlset>
`;

const message = (origin, path, title, text) => layout({ origin, path, title: `${title} | Oddsy`, desc: text, index: false, body: `<h1>${e(title)}</h1><p>${e(text)}</p><p><a class="btn" href="/pronosticos">Ver los pronósticos</a></p>` });

// ---------- servicio ----------
/**
 * deps: getGames(liga, YYYYMM), getEvent(liga, id), getMarkets(liga, id) → { data: { markets } }, getMicro, getInjuries(liga),
 * getRecord(liga) → registro | null, getPick(liga, id) → fila de pick_log | null. Los cuatro últimos son opcionales: si
 * fallan, la página sale sin esa parte.
 * handle(ruta) → { status, type, body, edge (segundos en la CDN; 0 = no se guarda), location? }
 */
export function createSeo(deps, { origin, now = Date.now } = {}) {
  const HTML = 'text/html; charset=utf-8';
  const page = (body, edge) => ({ status: 200, type: HTML, body, edge });
  const soft = (fn) => Promise.resolve().then(fn).catch(() => null);
  const between = async (id, from, to) => uniqueById((await mapLimit(monthsOf(from, to), 2, (ym) => deps.getGames(id, ym))).flat())
    .filter((g) => { const t = Date.parse(g.start); return usable(g) && t >= from && t <= to; }).sort((a, b) => a.start.localeCompare(b.start));
  const listed = (sl) => between(sl.id, now() - KEEP, now() + AHEAD);

  async function game(sl, last) {
    const [, id, ext] = /^(?:[a-z0-9-]*-)?(\d{1,12})(\.png)?$/.exec(last) ?? [];
    if (!id) throw httpError(404, 'No encontrado');
    const lg = leagueById(sl.id);
    // ESPN responde 404, o 400, a un id que no existe. Solo aquí: un 400 en el calendario es un fallo, no un «no existe».
    const g = await deps.getEvent(lg.id, id).catch((err) => { throw /respondió 40[04]$/.test(err.message ?? '') ? httpError(404, 'No encontrado') : err; });
    if (!known(g.home) || !known(g.away) || !g.start) throw httpError(404, 'No encontrado');
    const path = `${gamePath(sl, g)}${ext ?? ''}`;
    if (path !== `${leaguePath(sl)}/${last}`) return { status: 301, type: HTML, body: '', edge: 3600, location: path };
    const start = Date.parse(g.start), final = done(g);
    const edge = g.status?.state === 'in' ? 60 : final ? 6 * 3600 : 900;
    // Sin mercados por un fallo pasajero la página saldría con noindex y Google la sacaría: mejor el error (503), que se reintenta.
    const markets = off(g) ? [] : (await deps.getMarkets(lg.id, id))?.data?.markets ?? [];
    if (ext) {
      const probs = winnerOf(g, markets);
      return { status: 200, type: 'image/png', edge, body: gameImage({ league: lg.title, home: g.home.name, away: g.away.name, probs,
        when: final ? longDay(g.start) : `${longDay(g.start)}, ${clock(g.start)}`, score: final ? [String(g.home.score), String(g.away.score)] : null }) };
    }
    const back = lg.sport === 'soccer' ? 75 * DAY : 30 * DAY; // el fútbol juega una vez por semana: más atrás para juntar 5
    const [league, micro, injuries, record, pick] = await Promise.all([
      soft(() => between(lg.id, start - back, Math.max(start, Math.min(start + AHEAD, now() + AHEAD)))),
      soft(() => deps.getMicro(lg.id, id)),
      g.status?.state === 'pre' && lg.id === 'nba' ? soft(() => deps.getInjuries(lg.id)) : null,
      soft(() => deps.getRecord(lg.id)),
      final ? soft(() => deps.getPick(lg.id, id)) : null,
    ]);
    return page(gamePage({ origin, sl, lg, g, markets, micro, league: league ?? [], injuries: injuries ?? [], record, pick }), edge);
  }

  async function route(path) {
    if (path === '/robots.txt') return { status: 200, type: 'text/plain; charset=utf-8', edge: 86400, body: `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n` };
    if (path === '/sitemap.xml') { // si falla una liga, falla entero: uno a medias quedaría guardado en la CDN
      const lists = await Promise.all(SEO_LEAGUES.map(async (sl) => [leaguePath(sl), ...(await listed(sl)).filter((g) => !off(g)).map((g) => gamePath(sl, g))]));
      return { status: 200, type: 'application/xml; charset=utf-8', edge: 3600, body: sitemap(origin, ['/', '/pronosticos', ...lists.flat()]) };
    }
    const [root, slug, last, ...rest] = path.split('/').filter(Boolean);
    if (root !== 'pronosticos' || rest.length) throw httpError(404, 'No encontrado');
    if (!slug) return page(hubPage({ origin, now: now(), leagues: await Promise.all(SEO_LEAGUES.map(async (sl) => ({ sl, lg: leagueById(sl.id), games: await listed(sl) }))) }), 900);
    const sl = SEO_LEAGUES.find((x) => x.slug === slug);
    if (!sl) throw httpError(404, 'No encontrado');
    if (last) return game(sl, last);
    const [games, record] = await Promise.all([listed(sl), soft(() => deps.getRecord(sl.id))]);
    return page(leaguePage({ origin, sl, lg: leagueById(sl.id), games, record, now: now() }), 900);
  }

  return {
    async handle(path) {
      try {
        return await route(path);
      } catch (err) {
        if (err.status === 404) return { status: 404, type: HTML, edge: 300, body: message(origin, '/pronosticos', 'No encontramos esta página', 'El partido no existe o la dirección está incompleta.') };
        return { status: 503, type: HTML, edge: 0, error: err, body: message(origin, '/pronosticos', 'No pudimos cargar los datos', 'La fuente de datos no respondió. Vuelve a intentarlo en unos minutos.') };
      }
    },
  };
}
