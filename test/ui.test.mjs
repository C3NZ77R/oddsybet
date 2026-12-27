import { test } from 'node:test';
import assert from 'node:assert/strict';
import { h, esc, raw, fmtOdds, fmtPct, bookInfo, bookChip, hitBar, barChart } from '../public/ui.js';
import { store, encodePicks, decodePicks } from '../public/store.js';

test('fmtOdds: siempre decimal con dos cifras', () => {
  assert.equal(fmtOdds(1.909), '1.91');
  assert.equal(fmtOdds(2.5), '2.50');
  assert.equal(fmtOdds(2.5, 'american'), '2.50'); // ya no hay otro formato
  for (const bad of [null, undefined, 1, 0.5, NaN, 'x']) assert.equal(fmtOdds(bad), '—');
});

test('fmtPct', () => {
  assert.equal(fmtPct(0.5), '50.0%');
  assert.equal(fmtPct(0.666, 0), '67%');
  assert.equal(fmtPct(null), '—');
});

test('h escapa los valores, no anida dos veces y une arrays', () => {
  const evil = '<img src=x onerror="alert(1)">';
  assert.equal(String(h`<p>${evil}</p>`), '<p>&lt;img src=x onerror=&quot;alert(1)&quot;&gt;</p>');
  assert.equal(String(h`<a title="${"' & \""}">`), '<a title="&#39; &amp; &quot;">');
  assert.equal(String(h`<ul>${['<a>', 'b'].map((x) => h`<li>${x}</li>`)}</ul>`), '<ul><li>&lt;a&gt;</li><li>b</li></ul>');
  assert.equal(String(h`${null}${undefined}${false}${0}`), '0');
  assert.equal(String(h`${raw('<b>ok</b>')}`), '<b>ok</b>');
  assert.equal(esc(h`<i>x</i>`), '<i>x</i>'); // un Safe no se vuelve a escapar
});

test('bookInfo normaliza claves y títulos; bookChip escapa casas desconocidas', () => {
  assert.equal(bookInfo('williamhill_us').name, 'Caesars');
  assert.equal(bookInfo('DraftKings').key, 'draftkings');
  assert.equal(bookInfo('LowVig.ag').key, 'lowvig');
  assert.equal(bookInfo('unibet_eu').key, 'unibet');
  assert.equal(bookInfo('').name, 'Sin casa');
  const chip = String(bookChip('<script>'));
  assert.ok(!chip.includes('<script>'));
  assert.ok(chip.includes('&lt;script&gt;'));
});

test('parsePropKey (ui.js, lo usa el boleto) deshace propKey, decodificada o no', async () => {
  const { propKey, parsePropKey } = await import('../public/ui.js');
  const p = { athleteId: '3', player: 'Ana', stat: 'pts', line: 20.5, side: 'Under', gameId: '9' };
  for (const k of [propKey(p), decodeURIComponent(propKey(p))]) assert.deepEqual(parsePropKey(k), p);
  assert.equal(parsePropKey('%%no'), null);
});

test('bookChip de Oddsy: iniciales OD (CF quedó de Coflas Bet)', () => {
  assert.match(String(bookChip('oddsy')), />OD<\/i>/);
});

test('hitBar: 10 segmentos y % de acierto sin contar pushes', () => {
  const s = String(hitBar([true, false, null, true], { label: true }));
  assert.equal((s.match(/<i class=/g) || []).length, 10);
  assert.match(s, /Acierto 67% \(2 de 3\)/);
  assert.match(String(hitBar(0.7)), /Acierto 70%/);
  assert.match(String(hitBar(null)), /Sin datos/);
});

test('barChart: título accesible, línea discontinua y colores por lado', () => {
  const s = String(barChart({ values: [10, 30, 24.5], labels: ['a', 'b', 'c'], line: 24.5, title: 'Puntos <L3>' }));
  assert.match(s, /<title id="[^"]+">Puntos &lt;L3&gt;<\/title>/);
  assert.match(s, /stroke-dasharray/);
  assert.match(s, /fill="var\(--err\)"/);
  assert.match(s, /fill="var\(--pos\)"/);
  assert.match(s, /fill="var\(--muted\)"/); // igual a la línea = push
});

test('compartir: encode/decode ida y vuelta con tildes', () => {
  const picks = [
    { id: 'p1', label: 'Peña Más de 2.5 goles', price: 1.91, book: 'wplay', league: 'colombia', gameId: '123', addedAt: 1 },
    { id: 'p2', label: 'LeBron James Over 24.5', price: 2.1, book: 'fanduel', league: 'nba', gameId: null },
  ];
  const s = encodePicks(picks);
  assert.match(s, /^[A-Za-z0-9_-]+$/); // seguro en una URL
  assert.deepEqual(decodePicks(s), picks.map(({ addedAt, ...p }) => p));
});

test('compartir: decode descarta entradas inválidas', () => {
  const enc = (v) => btoa(JSON.stringify(v));
  assert.deepEqual(decodePicks('%%%no-base64'), []);
  assert.deepEqual(decodePicks(enc({ a: 1 })), []);
  assert.deepEqual(decodePicks(''), []);
  assert.deepEqual(decodePicks(enc([['id', 'label', 'no-num'], ['id2', 'ok', 0.5], [5, 'x', 2], ['id3', 'bien', 3, { x: 1 }]])), [
    { id: 'id3', label: 'bien', price: 3, book: null, league: null, gameId: null },
  ]);
  assert.equal(decodePicks(enc(Array.from({ length: 80 }, (_, i) => [`id${i}`, 'x', 2]))).length, 50);
});

test('compartir: decode ignora ids repetidos (un enlace armado no duplica picks)', () => {
  const enc = (v) => btoa(JSON.stringify(v));
  assert.deepEqual(decodePicks(enc([['a', 'A', 2], ['a', 'A otra vez', 3], ['b', 'B', 2]])).map((p) => [p.id, p.label]), [['a', 'A'], ['b', 'B']]);
});

test('store: track guarda solo los 300 props vistos más recientemente', () => {
  store.set('views', Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`k${i}`, { view: 1, add: 0, last: i }])));
  try {
    store.track('nuevo');
    const views = store.get('views');
    assert.equal(Object.keys(views).length, 300);
    assert.ok(views.nuevo && views.k399 && views.k101);
    assert.ok(!views.k100 && !views.k0);
  } finally { store.set('views', {}); }
});

test('store: addPick reemplaza por id, removePick y track', () => {
  store.set('picks', []);
  store.addPick({ id: 'a', label: 'A', price: 2 });
  store.addPick({ id: 'a', label: 'A2', price: 2.2 });
  assert.equal(store.get('picks').length, 1);
  assert.equal(store.get('picks')[0].label, 'A2');
  assert.ok(store.hasPick('a'));
  let seen = null;
  const off = store.on('picks', (v) => { seen = v; });
  store.removePick('a');
  off();
  assert.deepEqual(seen, []);
  store.track('k1', 'view');
  store.track('k1', 'add');
  store.track('k1', 'view');
  assert.equal(store.get('views').k1.view, 2);
  assert.equal(store.get('views').k1.add, 1);
});

test('ficha de tenis: encabezado con nombre y Elo; marcador, games y % de más de X games', async () => {
  const { normScoreboard, eloFrom } = await import('../lib/tennis.mjs');
  const { headHtml, perspective, hitsHtml } = await import('../public/views/tennis-player.js');
  const { readFileSync } = await import('node:fs');
  const matches = normScoreboard(JSON.parse(readFileSync(new URL('./fixtures/atp-month.json', import.meta.url), 'utf8')));
  const id = '2375';
  const mine = matches.filter((m) => m.a.id === id || m.b.id === id);
  const player = { id, name: 'Alexander <Zverev>', country: 'Germany', flag: null };
  const s = String(headHtml({ player, rank: 2, points: 9720, elo: eloFrom(matches).get(id) }));
  assert.match(s, /Alexander &lt;Zverev&gt;/);
  assert.match(s, /Elo/);
  assert.match(s, /#2/);
  const final = perspective(matches.find((m) => m.id === '182677'), '9250'); // Shelton perdió la final 3-6 6-7 7-5 2-6
  assert.equal(final.score, '3-6 6-7(2) 7-5 2-6');
  assert.equal(final.sets, '1-3');
  assert.deepEqual([final.total_games, final.games_won, final.sets_won], [42, 18, 1]);
  assert.equal(final.won, false);
  const rows = mine.map((m) => perspective(m, id));
  const valid = rows.filter((r) => !r.retired);
  for (const [stat, line] of [['total_games', 22.5], ['games_won', 12.5], ['sets_won', 1.5]]) {
    const k = valid.slice(0, 5).filter((r) => r[stat] > line).length;
    assert.match(String(hitsHtml(rows, stat, line)), new RegExp(`${k} de ${Math.min(5, valid.length)}`), stat);
  }
});

test('Partidos: la tarjeta pone % y cuota en la fila de cada lado, con fila de empate en fútbol', async () => {
  const { mainParts } = await import('../public/views/games.js');
  const { marketsFor } = await import('../lib/markets.mjs');
  const g = { id: '7', home: { abbr: 'MNC', name: 'Manchester City' }, away: { abbr: 'FUL', name: 'Fulham' } };
  const markets = marketsFor('soccer', { kind: 'poisson', lh: 2.2, la: 0.6 });
  const [H, D, A] = markets.find((m) => m.key === '1x2').selections;
  const ctx = { picks: [], store, league: 'epl' };
  const o = mainParts(g, { by: new Map([['7', markets]]), accuracy: null }, ctx);
  assert.ok(o.home.includes(fmtPct(H.p, 0)) && o.home.includes(fmtOdds(H.oddsy)) && o.home.includes('gm-fav1'));
  assert.ok(o.away.includes(fmtPct(A.p, 0)) && !o.away.includes('gm-fav1'));
  assert.ok(o.draw.includes('Empate') && o.draw.includes(fmtOdds(D.oddsy)));
  assert.equal(ctx.picks.length, 3);
  // Barra de arriba abajo: visitante, empate, local.
  assert.deepEqual([...o.main.matchAll(/flex-grow:([\d.]+)/g)].map((x) => Number(x[1])), [A, D, H].map((s) => Number((s.p * 100).toFixed(1))));
  // Ganador de dos lados (tenis): sin empate; sin cuotas, solo el motivo.
  const ml = { key: 'ml', label: 'Ganador', selections: [{ name: 'MNC', p: 0.6, fair: 1.67, oddsy: 1.6 }, { name: 'FUL', p: 0.4, fair: 2.5, oddsy: 2.4 }] };
  const t = mainParts(g, { by: new Map([['7', [ml]]]), accuracy: null }, { ...ctx, picks: [], tennis: true });
  assert.equal(t.draw, '');
  assert.ok(t.home.includes('60%') && t.away.includes('40%'));
  const none = mainParts(g, { by: new Map(), accuracy: null }, ctx);
  assert.match(none.main, /no tiene cuotas/);
  assert.equal(none.home + none.away + none.draw, '');
});

test('Partidos: la tabla de mercados muestra probabilidad, Justa y Oddsy de cada selección', async () => {
  const { marketTables } = await import('../public/views/games.js');
  const { marketsFor } = await import('../lib/markets.mjs');
  const markets = marketsFor('basketball', { kind: 'normal', mu: 3, sigma: 14, total: 220, sigmaT: 19.4 });
  const d = { id: '1', home: { abbr: 'DET', name: 'Pistons' }, away: { abbr: 'BOS', name: 'Celtics' } };
  const ctx = { picks: [], store, league: 'nba' };
  const html = marketTables(d, { data: { markets }, accuracy: { n: 616, brier: 0.2159, baseline: { brier: 0.2475 } } }, ctx);
  assert.match(html, /Justa/);
  assert.match(html, /Oddsy/);
  const [home] = markets.find((m) => m.key === 'ml').selections;
  assert.ok(html.includes(`DET`) && html.includes(fmtOdds(home.fair)) && html.includes(fmtOdds(home.oddsy)));
  assert.match(html, /Brier 0\.216 en 616 partidos/);
  // Cada mercado marca la opción más probable.
  assert.equal(html.match(/Más probable/g).length, markets.length);
  assert.equal(ctx.picks.length, markets.flatMap((m) => m.selections).length);
  assert.ok(ctx.picks.every((p) => p.book === 'oddsy'));
  assert.doesNotMatch(html, /línea del mercado/);
  assert.match(marketTables(d, { data: { markets, x: { mkt: 1 } }, accuracy: null }, { ...ctx, picks: [] }), /Con la línea del mercado/);
});

test('Mejores apuestas: si falla un día se muestran los otros; si falla todo, error', async () => {
  const { default: view } = await import('../public/views/picks.js');
  const game = { id: 'g1', start: '2099-01-01T00:00:00Z', status: { state: 'pre' }, home: { name: 'Millonarios' }, away: { name: 'Nacional' } };
  const fakeApi = (okDays) => {
    const seen = [];
    const day = (d) => (seen.includes(d) || seen.push(d), seen.indexOf(d));
    const fail = () => Promise.reject(new Error('caído'));
    return {
      games: async (lg, d) => (okDays.includes(day(d)) ? { data: [game] } : fail()),
      get: async (path, { date }) => (okDays.includes(day(date)) ? { accuracy: { publish: true }, data: [{ gameId: 'g1', picks: [{ market: 'ml', name: 'Local', p: 0.6, minOdds: 1.8 }] }] } : fail()),
    };
  };
  const el = {};
  await view.render(el, { api: fakeApi([0]), leagueInfo: { id: 'colombia', title: 'Liga BetPlay' } });
  assert.match(String(el.innerHTML), /Gana Millonarios/);
  await assert.rejects(view.render({}, { api: fakeApi([]), leagueInfo: { id: 'colombia', title: 'Liga BetPlay' } }), /caído/);
});

test('Mejores apuestas: junto a la probabilidad, el historial del tramo; con menos de 30 picks, "muestra pequeña"', async () => {
  const { default: view, recordText } = await import('../public/views/picks.js');
  assert.match(String(recordText({ from: 80, n: 105, said: 0.83, hit: 0.81 })), /81\s?%.*en 105 picks/);
  assert.equal(String(recordText({ from: 90, n: 29, said: 0.91, hit: 0.5 })), 'muestra pequeña');
  assert.match(String(recordText({ from: 80, n: 30, said: 0.83, hit: 0.8 })), /en 30 picks/);
  assert.equal(String(recordText(null)), '—');
  const game = { id: 'g1', start: '2099-01-01T00:00:00Z', status: { state: 'pre' }, home: { name: 'Millonarios' }, away: { name: 'Nacional' } };
  const picks = [{ market: 'ml', name: 'Local', p: 0.84, minOdds: 1.25, record: { from: 80, n: 105, said: 0.83, hit: 0.81 } },
    { market: 'ou', label: 'Totales', name: 'Más', line: 2.5, p: 0.6, minOdds: 1.75, record: { from: 60, n: 22, said: 0.64, hit: 0.9 } }];
  const el = {};
  await view.render(el, { api: { games: async () => ({ data: [game] }), get: async (path) => (path === '/api/record' ? { data: null } : { accuracy: { publish: true }, data: [{ gameId: 'g1', picks }] }) }, leagueInfo: { id: 'colombia', title: 'Liga BetPlay' } });
  const s = String(el.innerHTML);
  assert.match(s, /81\s?% <small>en 105 picks<\/small>/);
  assert.match(s, /muestra pequeña/);
  assert.doesNotMatch(s, /90\s?%/); // el 90 % de 22 picks no se muestra
  // Tarjeta del partido: nombres completos de los dos lados, barra con la probabilidad y color según qué tan probable es.
  assert.match(s, /<b>Millonarios<\/b><\/span> <i class="pk-vs">vs<\/i> <span class="pk-side">.*<b>Nacional<\/b>/s);
  assert.match(s, /class="pk-pick tone-hi".*--p:0\.840/s);
  assert.match(s, /class="pk-pick tone-mid".*--p:0\.600/s);
  assert.match(s, /href="#\/colombia\/games\/g1"/);
  assert.doesNotMatch(s, /Apuesta solo si tu casa paga <b>/); // el párrafo de arriba se fue: queda como ayuda de «Cuota mínima»
});

test('Tendencias: el rango de cuotas es decimal, con punto o coma', async () => {
  const { oddsIn } = await import('../public/views/insights.js');
  assert.equal(oddsIn('1.85'), 1.85);
  assert.equal(oddsIn(' 2,5 '), 2.5);
  for (const blank of ['', '  ', null, '-', 'abc', '1', '-300']) assert.equal(oddsIn(blank), null);
});

test('Props: la línea por defecto del detalle es la misma que la del servidor (propLine)', async () => {
  const { medianLine } = await import('../public/views/props.js');
  const { propLine } = await import('../lib/props.mjs');
  // Del más reciente al más viejo: los 10 primeros bajos y los 15 siguientes altos (la mediana de 10 y la de 20 difieren).
  const vals = [...Array(10).fill(3), ...Array(15).fill(20)];
  assert.equal(medianLine(vals), propLine(vals).line);
  for (const v of [[7, 9, 8, 12, 5, 6, 11, 10], [0, 0, 1, 0, 2, 0, 0, 1, 0]]) assert.equal(medianLine(v), propLine(v).line);
  assert.equal(medianLine([]), 0.5);
});

test('picks del día: dayText resume las apuestas más probables para WhatsApp', async () => {
  const { dayText } = await import('../public/views/picks.js');
  const g = { home: { name: 'Millonarios' }, away: { name: 'Nacional' } };
  const rows = [[g, [{ market: '1x2', name: 'Millonarios', p: 0.55, minOdds: 1.85 }, { market: 'total', label: 'Total', name: 'Más de 2.5', p: 0.6, minOdds: 1.7 }]]];
  const t = dayText('Liga BetPlay', rows, 8, null, 'https://oddsy.example/#/col.1/picks');
  assert.match(t, /Liga BetPlay/);
  assert.ok(t.includes('https://oddsy.example/#/col.1/picks')); // quien lo recibe puede verificarlo
  assert.match(t, /\+18\. Oddsy no recibe apuestas; juega con responsabilidad\.$/);
  assert.ok(t.indexOf('Más de 2.5') < t.indexOf('Gana Millonarios')); // la más probable primero
});

// ---------- PWA (seguimiento de apuestas: avisos con Oddsy cerrado) ----------
test('PWA: manifiesto, íconos en disco, enlaces en las dos páginas y service worker válido', async () => {
  const { readFileSync } = await import('node:fs');
  const { execFileSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const pub = (f) => new URL(`../public/${f}`, import.meta.url);
  const m = JSON.parse(readFileSync(pub('manifest.webmanifest'), 'utf8'));
  assert.equal(m.display, 'standalone');
  assert.equal(m.start_url, '/#hoy');
  assert.equal(m.id, '/', 'el id no cambia: si no, la app instalada sería otra');
  const size = (src) => { const png = readFileSync(pub(src.replace(/^\//, ''))); return [png.readUInt32BE(16), png.readUInt32BE(20)]; };
  for (const px of [192, 512]) {
    const icon = m.icons.find((i) => i.sizes === `${px}x${px}`);
    assert.ok(icon, `ícono de ${px}`);
    assert.deepEqual(size(icon.src), [px, px]);
  }
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'), 'maskable aparte del any');
  assert.ok(!m.icons.some((i) => i.purpose === 'any maskable'), 'any maskable en un solo ícono está desaconsejado');
  for (const i of m.icons) assert.equal(size(i.src)[0], Number(i.sizes.split('x')[0]), i.src);
  const mono = m.icons.find((i) => i.purpose === 'monochrome');
  assert.equal(readFileSync(pub(mono.src.slice(1)))[25], 6, 'monocromo con alfa (RGBA)');
  for (const s of m.shortcuts) assert.deepEqual(size(s.icons[0].src), [96, 96]);
  assert.equal(new Set(m.shortcuts.map((s) => s.icons[0].src)).size, m.shortcuts.length, 'un ícono distinto por atajo');
  const pages = ['index.html', 'clasica.html'].map((f) => readFileSync(pub(f), 'utf8')), clasica = pages[1];
  for (const html of pages) {
    assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest"/);
    assert.match(html, /<link rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png"/);
    assert.doesNotMatch(html, /<script>|onclick=/, 'sin scripts en línea: la CSP los bloquea');
  }
  assert.deepEqual(size('icons/apple-touch-icon.png'), [180, 180]);
  execFileSync(process.execPath, ['--check', fileURLToPath(pub('sw.js'))]);
  const sw = readFileSync(pub('sw.js'), 'utf8');
  assert.match(sw, /addEventListener\('push'/);
  assert.match(sw, /addEventListener\('notificationclick'/);
  assert.match(sw, /badge: '\/icons\/badge-96\.png'/); // sin badge, Android pinta un cuadro blanco
  assert.deepEqual(size('icons/badge-96.png'), [96, 96]);
  assert.match(sw, /'\/offline\.html'/); // la página sin conexión va en el precache
  assert.ok(readFileSync(pub('offline.html'), 'utf8').includes('offline.js'));
  assert.ok(sw.includes(`SHARE_PATH = '${m.share_target.action}'`), 'share_target apunta a la ruta que atiende sw.js');
  assert.equal(m.share_target.params.files[0].name, 'ticket');
  for (const s of m.shortcuts) assert.match(s.url, /^\/#(hoy|predice|mias)$/);
  assert.match(clasica, /<script src="\/boot\.js"><\/script>/); // al cargar: instalable y listo para recibir pantallazos
  assert.match(readFileSync(pub('boot.js'), 'utf8'), /serviceWorker\?\.register\(['"]\/sw\.js['"]\)/); // también minificado (comillas dobles)
  assert.match(sw, /clients\.claim\(\)/); // navigate() del clic necesita controlar la página abierta
});

test('PWA: el servidor sirve el manifiesto con su tipo', async () => {
  const { handler } = await import('../server.mjs');
  let headers;
  await handler({ url: '/manifest.webmanifest', method: 'GET' }, { writeHead(s, h) { headers = h; return this; }, end() {} });
  assert.equal(headers['content-type'], 'application/manifest+json');
});

// ---------- registro de picks en Mejores apuestas ----------
const REC = {
  since: '2026-10-20',
  day: { date: '2026-11-02', yesterday: true, picks: [
    ...Array.from({ length: 7 }, () => ({ home: 'Millonarios', away: 'Nacional', market: 'dc', label: 'Doble oportunidad', name: 'Local o empate', line: null, p: 0.78, status: 'ganada', score: '2-1', reason: null })),
    ...Array.from({ length: 3 }, () => ({ home: 'Junior', away: 'Santa Fe', market: 'ou', label: 'Total de goles 2.5', name: 'Más', line: 2.5, p: 0.66, status: 'perdida', score: '1-0', reason: 'Se perdió por poco (por 2 goles)' })),
  ] },
  windows: [{ days: 7, won: 31, lost: 9, voided: 1, promised: 0.76, hit: 0.775 }, { days: 30, won: 120, lost: 34, voided: 2, promised: 0.75, hit: 0.779 }],
  all: { days: 30, won: 400, lost: 190, promised: 0.68, hit: 0.678 },
  markets: [{ market: 'dc', n: 300, promised: 0.77, hit: 0.8 }, { market: 'ou', n: 200, promised: 0.6, hit: 0.52 }],
  model: { at: '2026-11-03T09:20:00Z', status: 'en_uso', n: 5000, nTest: 600, llBase: 0.62, llModel: 0.6 },
};

test('registro: la tarjeta muestra ayer 7 de 10, cada pick con ✓/✗ y la razón, y lo prometido contra lo que salió', async () => {
  const { recordHtml } = await import('../public/views/picks.js');
  const s = String(recordHtml(REC));
  assert.match(s, /Ayer · 7 de 10/);
  assert.match(s, /Millonarios o empate/);
  assert.equal((s.match(/✗/g) ?? []).length, 3);
  assert.match(s, /Se perdió por poco \(por 2 goles\)/);
  assert.match(s, /7 días<\/span><b>78%<\/b><small>31 de 40 · prometía 76%<\/small>/);
  assert.match(s, /^<details class="card pk-record"><summary>/); // plegado: los picks van primero
  assert.match(s, /aria-label="Acierto 70%"/); // la barra del resumen: 7 de 10
  assert.match(s, /Doble oportunidad/);
  assert.match(s, /en uso/);
  assert.equal(String(recordHtml(null)), '');
  assert.match(String(recordHtml({ ...REC, day: null, windows: REC.windows.map((w) => ({ ...w, won: 0, lost: 0 })), all: { won: 0, lost: 0 }, markets: [], since: '2026-11-03' })), /El registro empezó el 3 (de )?nov/);
  assert.match(String(recordHtml({ since: null, day: null, windows: [], all: { won: 0, lost: 0 }, markets: [], model: null })), /El registro empieza/);
  assert.match(String(recordHtml({ ...REC, day: { ...REC.day, yesterday: false } })), /2 (de )?nov · 7 de 10/);
});

test('registro: la vista pone la tarjeta y la ★; un pick bajo 50 % no se muestra; si /api/record falla, los picks salen igual', async () => {
  const { default: view } = await import('../public/views/picks.js');
  const game = { id: 'g1', start: '2099-01-01T00:00:00Z', status: { state: 'pre' }, home: { name: 'Millonarios' }, away: { name: 'Nacional' } };
  const picks = [{ market: 'dc', label: 'Doble oportunidad', name: 'Local o empate', p: 0.8, minOdds: 1.32, featured: true }, { market: 'ml', name: 'Local', p: 0.45, raw: 0.55, minOdds: 2.4 }];
  const api = (record) => ({
    games: async () => ({ data: [game] }),
    get: async (path) => (path === '/api/record' ? record() : { accuracy: { publish: true }, data: [{ gameId: 'g1', picks }] }),
  });
  const el = {};
  await view.render(el, { api: api(async () => ({ data: REC })), leagueInfo: { id: 'colombia', title: 'Liga BetPlay' } });
  const s = String(el.innerHTML);
  assert.match(s, /Ayer · 7 de 10/);
  assert.match(s, /★/);
  assert.match(s, /Mejor predicción del partido/);
  assert.doesNotMatch(s, /Gana Millonarios/); // el de 45 % no se muestra
  const el2 = {};
  await view.render(el2, { api: api(async () => { throw new Error('caído'); }), leagueInfo: { id: 'colombia', title: 'Liga BetPlay' } });
  assert.match(String(el2.innerHTML), /Millonarios o empate/);
  assert.doesNotMatch(String(el2.innerHTML), /Registro de Oddsy|Ayer ·/);
});

test('registro: dayText pone primero los picks del partido y agrega cómo le fue ayer', async () => {
  const { dayText } = await import('../public/views/picks.js');
  const g = { home: { name: 'Millonarios' }, away: { name: 'Nacional' } };
  const rows = [[g, [{ market: '1x2', name: 'Local', p: 0.9, minOdds: 1.2 }, { market: 'dc', name: 'Local o empate', p: 0.72, minOdds: 1.5, featured: true }]]];
  const t = dayText('Liga BetPlay', rows, 8, REC);
  assert.ok(t.indexOf('Millonarios o empate') < t.indexOf('Gana Millonarios'));
  assert.match(t, /★ Millonarios vs Nacional/);
  assert.match(t, /Ayer: 7 de 10 · últimos 30 días: 78%/);
});

test('registro: si /api/record tarda, los picks salen igual (sin esperarlo más de 1.5 s)', async () => {
  const { default: view } = await import('../public/views/picks.js');
  const game = { id: 'g1', start: '2099-01-01T00:00:00Z', status: { state: 'pre' }, home: { name: 'Millonarios' }, away: { name: 'Nacional' } };
  const api = { games: async () => ({ data: [game] }), get: async (path) => (path === '/api/record' ? new Promise(() => {}) : { accuracy: { publish: true }, data: [{ gameId: 'g1', picks: [{ market: 'ml', name: 'Local', p: 0.6, minOdds: 1.8 }] }] }) };
  const el = {};
  const t0 = Date.now();
  await view.render(el, { api, leagueInfo: { id: 'colombia', title: 'Liga BetPlay' } });
  assert.ok(Date.now() - t0 < 2500);
  assert.match(String(el.innerHTML), /Gana Millonarios/);
  assert.doesNotMatch(String(el.innerHTML), /Registro de Oddsy/);
});

test('picks: la doble oportunidad nombra a los dos equipos ("Millonarios o Nacional", no "o visitante")', async () => {
  const { dayText } = await import('../public/views/picks.js');
  const g = { home: { name: 'Millonarios' }, away: { name: 'Nacional' } };
  const t = dayText('Liga BetPlay', [[g, ['Local o visitante', 'Empate o visitante', 'Local o empate'].map((name, i) => ({ market: 'dc', label: 'Doble oportunidad', name, p: 0.8 - i / 10, minOdds: 1.4 }))]]);
  assert.match(t, /Doble oportunidad: Millonarios o Nacional/);
  assert.match(t, /Doble oportunidad: Empate o Nacional/);
  assert.match(t, /Doble oportunidad: Millonarios o empate/);
  assert.doesNotMatch(t, /visitante/i);
});

test('Partidos: al repintar, el foco vuelve al mismo control de la misma tarjeta', async () => {
  const { focusSpot, refocus } = await import('../public/views/games.js');
  globalThis.CSS ??= { escape: (s) => s };
  const card = (id) => {
    const els = [{ id: `${id}-link` }, { id: `${id}-pick`, focus() { focused = this.id; } }];
    const c = { dataset: { id }, querySelectorAll: () => els };
    els.forEach((e) => { e.closest = () => c; });
    return c;
  };
  let focused = null;
  const before = [card('1'), card('2')], after = [card('1'), card('2')];
  const list = (cards) => ({
    contains: (a) => cards.some((c) => c.querySelectorAll().includes(a)),
    querySelector: (sel) => cards.find((c) => sel === `.gm-card[data-id="${c.dataset.id}"]`) ?? null,
  });
  const spot = focusSpot(list(before), before[1].querySelectorAll()[1]);
  assert.deepEqual(spot, { id: '2', i: 1 });
  refocus(list(after), spot);
  assert.equal(focused, '2-pick');
  assert.equal(focusSpot(list(before), { closest: () => null }), null); // foco fuera de la lista
  refocus(list(after), null); // sin foco previo no hace nada
});

test('Mejores apuestas: el porqué del pick cotizado con la línea del mercado, sin precios ajenos', async () => {
  const { whyText } = await import('../public/views/picks.js');
  assert.equal(whyText({ raw: 0.7 }, {}), ''); // sin línea, el modelo solo: nada que explicar
  const same = whyText({ raw: 0.7, pModel: 0.69, pOpen: 0.69 }, { mkt: 1 });
  assert.match(same, /coincide \(69\s?%\)/);
  assert.doesNotMatch(same, /se movió/);
  assert.equal(whyText({ raw: 0.7 }, { mkt: 1 }), 'Con la línea del mercado.');
  const moved = whyText({ raw: 0.7, pModel: 0.55, pOpen: 0.62 }, { mkt: 1 });
  assert.match(moved, /solo daba 55\s?%/);
  assert.match(moved, /solo daba 55\s?%; abrió en 62\s?% y se movió a favor\.$/);
  assert.match(whyText({ raw: 0.6, pOpen: 0.7 }, { mkt: 1 }), /en contra/);
});

test('Partidos «Empiezan en»: solo los que no empezaron y arrancan dentro de la ventana, sin repetidos y por hora', async () => {
  const { startingSoon } = await import('../public/views/games.js');
  const now = Date.parse('2026-11-09T12:00:00Z');
  const at = (h) => new Date(now + h * 3_600_000).toISOString();
  const nba = { id: 'nba' }, wnba = { id: 'wnba' };
  const it = (id, h, state = 'pre', l = nba) => ({ g: { id, start: at(h), status: { state } }, l, date: '20261109' });
  const items = [it('a', 5), it('b', 1), it('c', 0.5, 'in'), it('d', -1), it('e', 13), it('b', 1), it('b', 2, 'pre', wnba)];
  const ids = (h) => startingSoon(items, h, now).map((x) => `${x.l.id}:${x.g.id}`);
  assert.deepEqual(ids(3), ['nba:b', 'wnba:b']);
  assert.deepEqual(ids(12), ['nba:b', 'wnba:b', 'nba:a']);
  assert.deepEqual(ids(24), ['nba:b', 'wnba:b', 'nba:a', 'nba:e']);
});

test('Partidos: el aviso de Betano dice si las líneas están confirmadas, son de una lectura vieja o estimadas', async () => {
  const { marketTables } = await import('../public/views/games.js');
  const { marketsFor } = await import('../lib/markets.mjs');
  const markets = marketsFor('basketball', { kind: 'normal', mu: 3, sigma: 14, total: 220, sigmaT: 19.4 });
  const d = { id: '1', home: { abbr: 'DET', name: 'Pistons' }, away: { abbr: 'BOS', name: 'Celtics' } };
  const noStore = { get: () => null, hasPick: () => false }; // sin cuotas del marcador
  const render = (data) => marketTables(d, { data: { markets, ...data }, accuracy: null }, { picks: [], store: noStore, league: 'nba' });
  const at = Date.now() - 20 * 60000;
  assert.match(render({ betano: { at, fresh: true } }), /Líneas confirmadas en Betano hace 20 minutos/);
  assert.match(render({ betano: { at: Date.now() - 7 * 3600e3, fresh: false } }), /Lectura de Betano de hace 7 horas: líneas estimadas/);
  for (const data of [{ betano: null }, {}]) {
    const html = render(data);
    assert.match(html, /Líneas estimadas: sin lectura de Betano/);
    assert.doesNotMatch(html, /<th scope="col">Betano/); // sin cuotas no hay columna
  }
  // Con lectura fresca, la selección trae cuota y ventaja del servidor; la sospechosa muestra la cuota sin la ventaja.
  const [ml, ...rest] = markets;
  const [a, b] = ml.selections;
  const withOdds = [{ ...ml, selections: [{ ...a, betano: 1.91, edge: 0.04 }, { ...b, betano: 2.6, edge: 0.31, suspect: true }] }, ...rest];
  const html = marketTables(d, { data: { markets: withOdds, betano: { at, fresh: true } }, accuracy: null }, { picks: [], store: noStore, league: 'nba' });
  assert.match(html, /<th scope="col">Betano/);
  assert.match(html, /1\.91 <small class="pos">\+4 %<\/small>/);
  assert.match(html, /2\.60 <small class="pp-na">por verificar<\/small>/);
  assert.doesNotMatch(html, /31 %/);
});

test('Mejores apuestas: con cuota de Betano, la ventaja con signo; "sin valor" si paga menos de lo justo y "por verificar" si es sospechosa', async () => {
  const { default: view, betanoText } = await import('../public/views/picks.js');
  assert.equal(String(betanoText({ p: 0.6 })), '');
  assert.match(String(betanoText({ betano: 1.8, edge: 0.08, value: true })), /class="pos">Betano 1\.80 · \+8 %</);
  assert.match(String(betanoText({ betano: 1.1, edge: -0.076, value: false })), /class="">Betano 1\.10 · -8 % · sin valor</);
  const sus = String(betanoText({ betano: 2.6, edge: 0.31, value: true, suspect: true }));
  assert.match(sus, /Betano 2\.60 · por verificar/);
  assert.doesNotMatch(sus, /31 %|pos/);
  // Sin value (servidor anterior) se deduce de la ventaja.
  assert.match(String(betanoText({ betano: 1.1, edge: -0.05 })), /sin valor/);
  const game = { id: 'g1', start: '2099-01-01T00:00:00Z', status: { state: 'pre' }, home: { name: 'Millonarios' }, away: { name: 'Nacional' } };
  const picks = [{ market: 'ml', name: 'Local', p: 0.84, minOdds: 1.25, betano: 1.1, edge: -0.076, value: false }, { market: 'ou', label: 'Totales', name: 'Más', line: 2.5, p: 0.6, minOdds: 1.75 }];
  const el = {};
  await view.render(el, { api: { games: async () => ({ data: [game] }), get: async (path) => (path === '/api/record' ? { data: null } : { accuracy: { publish: true }, data: [{ gameId: 'g1', picks, betano: { at: Date.now(), fresh: true } }] }) }, leagueInfo: { id: 'colombia', title: 'Liga BetPlay' } });
  const s = String(el.innerHTML);
  assert.match(s, /<b>1\.25<\/b><small class="">Betano 1\.10 · -8 % · sin valor<\/small>/);
  assert.match(s, /<dd><b>1\.75<\/b><\/dd>/); // el pick sin cuota de Betano queda como antes
});

test('Mejores apuestas: los errores de cuota de Betano van arriba, de mayor a menor ventaja; con lectura y sin ninguno se dice; sin lectura, nada', async () => {
  const { default: view, valueHtml } = await import('../public/views/picks.js');
  assert.equal(String(valueHtml([], false)), '');
  assert.match(String(valueHtml([], true)), /Errores de cuota en Betano.*ninguna cuota de Betano se sale/s);
  const game = (id, home) => ({ id, start: '2099-01-01T00:00:00Z', status: { state: 'pre' }, home: { name: home }, away: { name: 'Nacional' } });
  const v = (edge, betano) => ({ market: '1x2', name: 'Empate', p: 0.25, minOdds: 4.2, betano, edge, value: true });
  const data = [{ gameId: 'g1', picks: [], value: [v(0.06, 4.24)] }, { gameId: 'g2', picks: [], value: [v(0.12, 4.48)] }, { gameId: 'ya-empezó', picks: [], value: [v(0.2, 4.8)] }];
  const el = {};
  await view.render(el, { api: { games: async () => ({ data: [game('g1', 'Millonarios'), game('g2', 'Junior')] }), get: async (path) => (path === '/api/record' ? { data: null } : { accuracy: { publish: true }, data }) }, leagueInfo: { id: 'colombia', title: 'Liga BetPlay' } });
  const s = String(el.innerHTML);
  assert.match(s, /<td>Empate<br><small>Junior vs Nacional · [^<]*<\/small><\/td><td>25%<\/td><td>4\.20<\/td><td><b>4\.48<\/b> <small class="pos">\+12 %<\/small><\/td>/);
  assert.ok(s.indexOf('Junior vs Nacional') < s.indexOf('Millonarios vs Nacional'), 'la de más ventaja primero');
  assert.doesNotMatch(s, /4\.80/); // un partido que no está por jugar no cuenta
});

test('fotos de ESPN: se piden al tamaño en pantalla (×2) a su redimensionador; otras URL, intactas', async () => {
  const { sized } = await import('../public/ui.js');
  assert.equal(sized('https://a.espncdn.com/i/headshots/nba/players/full/3112335.png', 40), 'https://a.espncdn.com/combiner/i?img=/i/headshots/nba/players/full/3112335.png&w=96&h=70');
  assert.equal(sized('https://a.espncdn.com/i/teamlogos/nba/500/scoreboard/bkn.png', 24), 'https://a.espncdn.com/combiner/i?img=/i/teamlogos/nba/500/scoreboard/bkn.png&w=48&h=48');
  assert.equal(sized('https://a.espncdn.com/i/teamlogos/nba/500/bkn.png', 500), 'https://a.espncdn.com/combiner/i?img=/i/teamlogos/nba/500/bkn.png&w=240&h=240');
  for (const u of ['https://flagcdn.com/w40/co.png', '/api/photo?name=x&sport=soccer', 'https://a.espncdn.com/combiner/i?img=/i/x.png&w=1', '', null]) assert.equal(sized(u, 40), u);
});
