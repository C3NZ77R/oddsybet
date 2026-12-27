// ¿Acierta más el Elo del tenis o la cuota de Betano? Con los picks cerrados del registro (pick_log) y el historial de
// lecturas (betano_history): para cada partido, la última lectura de antes de empezar, y el log-loss de los cuatro mercados
// con el Elo solo, con mezclas y con la cuota. Decide el peso de lib/ancla.mjs: se elige en la primera mitad y se mira en la segunda.
// También por cuántas horas tenía la lectura al empezar el partido (porEdad): si las de 12 a 24 h pierden 0,01 o más contra las
// de 0 a 3 h, con 600 partidos, la cuota vieja tiene que pesar menos (ANCLA.edad en lib/ancla.mjs).
// Uso: node --env-file-if-exists=.env scripts/ancla-lab.mjs [desde=2026-12-05]
//      node scripts/ancla-lab.mjs --datos registro.json betano.json   (sin base: filas ya bajadas)
import { readFile } from 'node:fs/promises';
import { gameFor } from '../public/betano.js';
import { matchDistFrom, shapeOf } from '../lib/tennis.mjs';
import { fair } from '../lib/book.mjs';
import { ANCLA, dudaBetano } from '../lib/ancla.mjs';
import { dbFromEnv } from '../lib/db.mjs';

const H = 3_600_000, logit = (p) => Math.log(p / (1 - p)), sig = (z) => 1 / (1 + Math.exp(-z));
const ll = (p, y) => -Math.log(Math.min(0.999, Math.max(0.001, y ? p : 1 - p)));
const media = (xs) => { const m = xs.reduce((s, x) => s + x, 0) / xs.length; return [m, Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, xs.length - 1) / xs.length)]; };

// filas: { id, league, gameStart, home, away, market, side, line, pRaw, status }; lecturas: { key, startAt, readAt, game }.
export function partidos(filas, lecturas) {
  const por = new Map();
  for (const r of filas) { const k = r.id.split(':').slice(0, 2).join(':'); (por.get(k) ?? por.set(k, []).get(k)).push(r); }
  const L = lecturas.map((h) => ({ key: h.key, game: h.game, start: Date.parse(h.startAt), read: Date.parse(h.readAt) })), out = [];
  for (const picks of por.values()) {
    const ml = picks.find((r) => r.market === 'ml'), start = Date.parse(ml?.gameStart), ultima = new Map();
    if (!ml) continue;
    for (const h of L) if (h.read < Math.min(start, h.start) && start - h.read <= ANCLA.edad && Math.abs(h.start - start) < 12 * H && !(ultima.get(h.key)?.read > h.read)) ultima.set(h.key, h);
    const d = { start: ml.gameStart, home: { name: ml.home }, away: { name: ml.away } }, hit = gameFor({ games: [...ultima.values()].map((h) => ({ ...h.game, at: h.read })) }, d);
    const elo = ml.side === 0 ? ml.pRaw : 1 - ml.pRaw;
    if (hit?.g.ml?.length !== 2 || !hit.g.ml.every((o) => o > 1) || dudaBetano(hit, d, elo)) continue;
    const [a, b] = fair(hit.g.ml);
    out.push({ start, league: ml.league, elo, cuota: hit.flip ? b : a, picks, horas: (start - hit.g.at) / H });
  }
  return out.sort((a, b) => a.start - b.start);
}
/** El ganador con la cuota y con el Elo, por horas de la lectura: { de, a, n, cuota, elo, se }. cambia: null mientras no haya 600
 *  partidos (y 100 en cada punta); después, si la cuota vieja pierde 0,01 o más contra la fresca. */
export function porEdad(ps, tramos = [[0, 3], [3, 12], [12, 24]]) {
  const filas = tramos.map(([de, a]) => {
    const xs = ps.filter((d) => d.horas >= de && d.horas < a + (a === 24 ? 1e-9 : 0)).flatMap((d) => { const r = d.picks.find((x) => x.market === 'ml'); return r ? [[(r.side === 0) === (r.status === 'ganada'), d]] : []; });
    const [cuota, se] = xs.length ? media(xs.map(([y, d]) => ll(d.cuota, y))) : [null, null];
    return { de, a, n: xs.length, cuota, se, elo: xs.length ? media(xs.map(([y, d]) => ll(d.elo, y)))[0] : null };
  });
  const n = filas.reduce((s, f) => s + f.n, 0), [f0, f1] = [filas[0], filas.at(-1)];
  return { filas, n, cambia: n < 600 || f0.n < 100 || f1.n < 100 ? null : f1.cuota - f0.cuota >= 0.01 };
}
const memo = new Map();
function dist(p, liga) { const q = Math.round(p * 1e3) / 1e3, k = `${liga}|${q}`; return memo.get(k) ?? memo.set(k, matchDistFrom(q, 3, shapeOf(liga, 3))).get(k); }
function pDe(d, r) {
  if (r.market === 'ml' || r.market === 'first_set') { const a = r.market === 'ml' ? d.pA : d.firstSet; return r.side === 0 ? a : 1 - a; }
  if (r.market === 'ou_games') { const mas = d.games.reduce((s, p, k) => (k > r.line ? s + p : s), 0); return r.side === 0 ? mas : 1 - mas; }
  const l = r.side === 0 ? +r.line : -r.line, a = Object.entries(d.margin).reduce((s, [g, p]) => (+g + l > 0 ? s + p : s), 0);
  return r.side === 0 ? a : 1 - a;
}

async function datos(args) {
  const i = args.indexOf('--datos');
  if (i >= 0) {
    const [reg, bet] = await Promise.all([args[i + 1], args[i + 2]].map(async (f) => JSON.parse(await readFile(f, 'utf8'))));
    const iso = (s) => new Date(s * 1e3).toISOString();
    return [reg.filter((r) => r[1] === 'live' && r[3] === 'tennis').map((r) => ({ id: r[0], league: r[2], gameStart: iso(r[4]), home: r[5], away: r[6], market: r[7], side: r[9], line: r[10], pRaw: r[11], status: r[13], x: r[15] })),
      bet.map(([key, s, t, game]) => ({ key, startAt: iso(s), readAt: iso(t), game }))];
  }
  const db = dbFromEnv(), desde = args[0] ?? '2026-12-05', ahora = new Date().toISOString();
  if (!db) throw new Error('Falta la base (SUPABASE_URL y su llave) o --datos registro.json betano.json');
  return [await db.paged(`pick_log?select=id,league,game_start,home,away,market,side,line,p_raw,status,x&source=eq.live&sport=eq.tennis&status=in.(ganada,perdida)&game_start=gte.${desde}`), await db.betanoCloses(desde, ahora, ahora)];
}

if (process.argv[1]?.endsWith('ancla-lab.mjs')) {
  const [filas, lecturas] = await datos(process.argv.slice(2));
  // Los que ya salieron con ancla (x.bk) no dicen nada del Elo solo.
  const ps = partidos(filas.filter((r) => !r.x?.bk), lecturas), medio = ps[ps.length >> 1]?.start;
  console.log(`${ps.length} partidos con lectura de antes de empezar`);
  const e = porEdad(ps);
  for (const f of e.filas) console.log(`  lectura de ${f.de} a ${f.a} h: n ${f.n}${f.n ? `  cuota ${f.cuota.toFixed(4)} ± ${f.se.toFixed(4)}  Elo ${f.elo.toFixed(4)}` : ''}`);
  console.log(e.cambia == null ? `  faltan partidos para decidir si la cuota vieja pesa menos (${e.n} de 600)` : e.cambia ? '  la cuota vieja pierde 0,01 o más: bajar su peso' : '  la cuota vieja aguanta');
  for (const mercado of ['ml', 'first_set', 'games_hcp', 'ou_games']) {
    console.log(`\n${mercado}`);
    for (const w of [0.5, 0.3, 0.2, 0.1, 0]) {
      const mitad = [[], []]; let dijo = 0, si = 0;
      for (const d of ps) for (const r of d.picks) if (r.market === mercado) {
        const p = pDe(dist(sig(w * logit(d.elo) + (1 - w) * logit(d.cuota)), d.league), r), y = r.status === 'ganada';
        mitad[+(d.start >= medio)].push(ll(p, y) - ll(r.pRaw, y)); dijo += Math.max(p, 1 - p); si += (p >= 0.5) === y;
      }
      const [m, se] = media(mitad.flat()), n = mitad.flat().length;
      console.log(`  Elo ${w}: n ${n}  Δ log-loss ${m.toFixed(4)} ± ${se.toFixed(4)}  mitades ${mitad.map((x) => media(x)[0].toFixed(4)).join(' / ')}  dijo ${(100 * dijo / n).toFixed(1)} % acertó ${(100 * si / n).toFixed(1)} %`);
    }
  }
}
