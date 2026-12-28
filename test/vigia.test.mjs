// Vigía (lib/vigia.mjs): con respuestas reales de ESPN guardadas no dice nada, y con ocho daños de mentira los ve todos. Sin red.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { revisaEspn, runVigia, toca } from '../lib/vigia.mjs';
import { quiebre } from '../lib/pruebas.mjs';
import { boxPlayers, normLive } from '../lib/espn.mjs';

const lee = (n) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), 'utf8'));
// El resumen guardado trae solo algunos jugadores: una fila «resto» completa minutos y puntos de cada equipo, como llega de verdad.
function completo(j) {
  const g = normLive(j, 'nba');
  for (const t of j.boxscore.players) {
    const c = t.statistics[0], lado = String(t.team.id) === g.home.id ? g.home : g.away, de = (k) => boxPlayers(j, 'basketball').filter((p) => p.teamId === String(t.team.id)).reduce((s, p) => s + (p.stats[k] ?? 0), 0);
    c.athletes.push({ athlete: { id: `resto${t.team.id}` }, stats: c.keys.map((k) => (k === 'minutes' ? String(240 - de('min')) : k === 'points' ? String(lado.score - de('pts')) : '0')) });
  }
  return j;
}
const sanas = () => ({ marcador: lee('scoreboard-nba'), resumen: completo(lee('summary-nba-post')), registro: lee('gamelog-nba'), lesiones: { injuries: lee('injuries-nba').injuries } });
const cambia = (f) => { const r = sanas(); f(r); return revisaEspn(r); };
const cruda = (o, de, a) => JSON.parse(JSON.stringify(o).replaceAll(`"${de}"`, `"${a}"`));

test('revisaEspn: las respuestas reales pasan limpias, y sin partidos jugados no se exige resumen', () => {
  assert.deepEqual(revisaEspn(sanas()), []);
  assert.deepEqual(revisaEspn({ marcador: { events: [] }, resumen: null, registro: null, lesiones: { injuries: [] } }), []);
});

test('revisaEspn: ve los ocho daños', () => {
  const danos = {
    'un 200 con error adentro': (r) => { r.marcador = { code: 500, message: 'boom' }; },
    'la lista cambió de nombre': (r) => { r.marcador = cruda(r.marcador, 'events', 'games'); },
    'sin local ni visitante': (r) => { r.marcador = cruda(r.marcador, 'homeAway', 'side'); },
    'estado con otro nombre': (r) => { r.marcador = cruda(r.marcador, 'state', 'phase'); },
    'puntos con otro nombre en la caja': (r) => { r.resumen = cruda(r.resumen, 'points', 'pointsScored'); },
    'minutos en cero': (r) => { for (const t of r.resumen.boxscore.players) for (const c of t.statistics) for (const a of c.athletes) if (a.stats.length) a.stats[c.keys.indexOf('minutes')] = '0'; },
    'registro corrido una columna': (r) => { r.registro.names.unshift(r.registro.names.pop()); },
    'lesiones sin fecha': (r) => { r.lesiones = cruda(r.lesiones, 'date', 'updated'); },
  };
  const ciegos = Object.entries(danos).filter(([, f]) => cambia(f).length === 0).map(([n]) => n);
  assert.deepEqual(ciegos, []);
});

test('runVigia: corre dos veces al día, guarda, y avisa solo lo nuevo', async () => {
  const caja = new Map(), avisos = [], db = { cacheGet: async (k) => caja.get(k) ?? null, cacheSet: async (k, v) => caja.set(k, v), rowsSince: async () => [] };
  const deps = { db, avisa: async (t) => avisos.push(t), crudos: async () => ({ ...sanas(), marcador: { code: 500 } }) };
  const t = Date.parse('2026-12-29T11:05:00Z');
  assert.equal(toca(Date.parse('2026-12-29T11:20:00Z')), false);
  assert.equal(await runVigia(deps, { now: t + 3_600_000 }), null);
  assert.deepEqual((await runVigia(deps, { now: t })).espn, ['marcadores: respondió un error']);
  await runVigia(deps, { now: t + 12 * 3_600_000 });
  assert.equal(avisos.length, 1); // el mismo daño no se repite
  assert.deepEqual((await runVigia({ ...deps, crudos: async () => { throw new Error('sin red'); } }, { now: t })).espn, ['no se pudo revisar: sin red']);
  assert.ok(await runVigia({ db: null, crudos: deps.crudos }, { now: t })); // sin base tampoco se cae
});

test('runVigia: los lunes dice qué mercado dejó de cumplir y desde cuándo', async () => {
  const now = Date.parse('2026-12-28T11:00:00Z'), avisos = [];
  const picks = Array.from({ length: 400 }, (_, i) => ({ id: `nba:${i}:ml`, sport: 'basketball', market: 'ml', p: 0.6, gameStart: new Date(now - (401 - i) * 3_600_000).toISOString(), status: (i < 200 ? i % 5 < 3 : i % 5 < 1) ? 'ganada' : 'perdida' }));
  const v = await runVigia({ db: { cacheGet: async () => null, cacheSet: async () => {}, rowsSince: async () => picks }, avisa: async (t) => avisos.push(t), crudos: async () => sanas() }, { now });
  assert.deepEqual(v.espn, []);
  assert.match(v.modelos[0], /^básquet · ml: decía 60 % y cumplió 40 % en 400 picks, desde el 2026-12-(19|20)$/);
  assert.match(avisos[0], /básquet · ml/);
});

test('quiebre: encuentra el punto donde empezó a fallar', () => {
  const xs = Array.from({ length: 300 }, (_, i) => ({ t: i, d: (i % 2 ? 0.5 : -0.5) + (i >= 200 ? -0.2 : 0) }));
  const q = quiebre(xs);
  assert.ok(Math.abs(q.t - 200) <= 2, JSON.stringify(q));
  assert.ok(Math.abs(q.d + 0.2) < 0.02);
  assert.equal(quiebre([]), null);
});
