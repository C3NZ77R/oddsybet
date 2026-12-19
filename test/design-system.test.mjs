import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { card, badge, skeleton, emptyState, errorState, meter, progressBar, sparkBars, dataTable, infoTip, toggleValue, nextTabIndex, trapTarget, h } from '../public/ui.js';
import { normTheme, resolveTheme, toggledTheme } from '../public/theme.js';

const css = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
// Declaraciones --nombre: valor de un bloque de CSS.
const decls = (block) => Object.fromEntries([...block.matchAll(/(--[\w-]+|color-scheme):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const blockAfter = (marker) => { const i = css.indexOf(marker); assert.ok(i >= 0, marker); const a = css.indexOf('{', i + marker.length - 1); return css.slice(a + 1, css.indexOf('}', a)); };
const dark = decls(blockAfter(':root {'));
const lightAuto = decls(blockAfter(':root:not([data-theme="dark"]) {'));
const lightForced = decls(blockAfter(':root[data-theme="light"] {'));

// Contraste WCAG entre dos colores #rgb / #rrggbb.
const lum = (hex) => {
  const x = hex.replace('#', ''), full = x.length === 3 ? [...x].map((c) => c + c).join('') : x;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

test('tema claro: el bloque automático y el forzado declaran lo mismo', () => {
  assert.deepEqual(lightAuto, lightForced);
  assert.equal(lightAuto['color-scheme'], 'light');
  for (const k of Object.keys(lightAuto)) assert.ok(k in dark, `${k} no existe en el tema oscuro`);
});

test('tokens: texto y acentos pasan AA (4.5) sobre las superficies, en los dos temas', () => {
  for (const [name, t] of [['oscuro', dark], ['claro', { ...dark, ...lightAuto }]]) {
    const surfaces = ['--color-bg', '--color-surface', '--color-surface-2'];
    const inks = ['--color-text', '--color-text-muted', '--color-accent', '--color-accent-2', '--color-accent-3', '--color-positive', '--color-negative', '--color-warning', '--sport-basketball', '--sport-soccer', '--sport-tennis'];
    for (const s of surfaces) for (const i of inks) {
      const c = contrast(t[i], t[s]);
      assert.ok(c >= 4.5, `${name}: ${i} sobre ${s} = ${c.toFixed(2)}`);
    }
    // Texto sobre rellenos de color (botón primario, insignias, celda destacada).
    for (const fill of ['--color-accent', '--color-accent-2', '--color-accent-3', '--color-positive', '--color-negative', '--color-warning']) {
      const c = contrast(t['--color-on-accent'], t[fill]);
      assert.ok(c >= 4.5, `${name}: on-accent sobre ${fill} = ${c.toFixed(2)}`);
    }
    // Bordes de control: 3:1 pide WCAG para lo no textual; el borde fuerte lo cumple sobre la superficie.
    assert.ok(contrast(t['--color-border-strong'], t['--color-surface']) >= 1.6, `${name}: borde fuerte`);
  }
});

test('los nombres anteriores siguen existiendo como alias de los tokens', () => {
  for (const [old, tok] of [['--bg', '--color-bg'], ['--panel', '--color-surface'], ['--panel-2', '--color-surface-2'], ['--line', '--color-border'], ['--text', '--color-text'], ['--muted', '--color-text-muted'], ['--teal', '--color-accent'], ['--pos', '--color-positive'], ['--err', '--color-negative'], ['--warn', '--color-warning'], ['--on-accent', '--color-on-accent']]) {
    assert.equal(dark[old], `var(${tok})`);
  }
});

test('tema: preferencia, resolución y alternancia', () => {
  assert.equal(normTheme('light'), 'light');
  assert.equal(normTheme('sepia'), 'auto');
  assert.equal(normTheme(null), 'auto');
  assert.equal(resolveTheme('auto', true), 'dark');
  assert.equal(resolveTheme('auto', false), 'light');
  assert.equal(resolveTheme('light', true), 'light');
  // Alternar cambia lo que se ve; si queda igual que el sistema, vuelve a 'auto'.
  assert.equal(toggledTheme('auto', true), 'light');
  assert.equal(toggledTheme('light', true), 'auto');
  assert.equal(toggledTheme('auto', false), 'dark');
  assert.equal(toggledTheme('dark', false), 'auto');
  assert.equal(toggledTheme('dark', true), 'light');
});

test('card, badge y estados escapan el texto y aceptan HTML seguro', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const c = String(card(h`<p>ok</p>`, { title: evil, sub: 'sub', actions: h`<button>x</button>`, footer: evil }));
  assert.ok(c.startsWith('<section class="card ui-card">'));
  assert.ok(c.includes('<p>ok</p>') && c.includes('<button>x</button>'));
  assert.ok(!c.includes('<img'));
  assert.ok(String(card('x', { tag: 'script' })).startsWith('<section'));
  assert.equal(String(badge(evil, { tone: 'pos', dot: true })), '<span class="ui-badge ui-tone-pos ui-badge-dot">&lt;img src=x onerror=alert(1)&gt;</span>');
  assert.ok(String(badge('x', { tone: 'raro' })).includes('ui-tone-neutral'));
  const e = String(emptyState({ title: evil, text: evil, action: { label: 'Ir', href: 'javascript:alert(1)' } }));
  assert.ok(!e.includes('<img') && e.includes('href="#"'));
  assert.ok(String(emptyState({ action: { label: 'Ir', href: '#/nba/props' } })).includes('href="#/nba/props"'));
  const err = String(errorState(new Error(evil)));
  assert.ok(err.includes('role="alert"') && err.includes('data-retry') && !err.includes('<img'));
  assert.ok(!String(errorState('x', { retry: false })).includes('data-retry'));
  assert.ok(String(infoTip('a "b"')).includes('data-tip="a &quot;b&quot;"'));
});

test('skeleton: variantes y límites', () => {
  assert.equal((String(skeleton('rows', 3)).match(/<i/g) ?? []).length, 3);
  assert.ok(String(skeleton('chart', 4)).includes('sk-chart') && String(skeleton('chart', 4)).includes('--h:'));
  assert.ok(String(skeleton('otra')).includes('sk-rows'));
  assert.equal((String(skeleton('rows', 9999)).match(/<i/g) ?? []).length, 40);
  assert.ok(String(skeleton()).includes('role="status"'));
});

test('meter y progressBar: valor acotado, aria y marca', () => {
  const m = String(meter(0.62, { label: 'Probabilidad', tone: 'pos', mark: 0.5 }));
  assert.ok(m.includes('role="meter"') && m.includes('aria-valuenow="0.62"') && m.includes('--p:0.62') && m.includes('--m:0.5') && m.includes('>62%<'));
  assert.ok(String(meter(150, { max: 100 })).includes('--p:1'));
  assert.ok(String(meter(-3)).includes('--p:0'));
  const none = String(meter(null));
  assert.ok(!none.includes('aria-valuenow') && none.includes('—'));
  const p = String(progressBar(null, { label: 'Leyendo' }));
  assert.ok(p.includes('role="progressbar"') && p.includes('ui-meter-busy') && !p.includes('ui-meter-val'));
  assert.ok(String(meter(7, { min: 0, max: 10, text: '7 de 10' })).includes('aria-valuetext="7 de 10"'));
});

test('sparkBars: color por encima y por debajo de la línea, y descripción', () => {
  const s = String(sparkBars([12, 18, 15.5, null], { line: 15.5, title: 'Puntos' }));
  assert.equal((s.match(/<rect/g) ?? []).length, 4);
  assert.ok(s.includes('sb-neg') && s.includes('sb-pos') && s.includes('sb-push') && s.includes('sb-none') && s.includes('sb-line'));
  assert.ok(s.includes('Línea 15.5: 1 de 3 por encima'));
  const plain = String(sparkBars([1, 2]));
  assert.ok(plain.includes('sb-acc') && !plain.includes('sb-line'));
  assert.ok(String(sparkBars([])).includes('sin datos'));
  assert.ok(!String(sparkBars([1], { title: '"><script>' })).includes('<script>'));
});

test('dataTable: cabecera, primera columna como encabezado de fila y vacío', () => {
  const t = String(dataTable({ caption: 'Tabla', columns: [{ key: 'n', label: 'Jugador' }, { key: 'v', label: 'Pts', align: 'right', render: (r) => h`<b>${r.v}</b>` }], rows: [{ n: '<x>', v: 3 }] }));
  assert.ok(t.includes('class="tbl tbl-pin"') && t.includes('<th scope="row" class="">&lt;x&gt;</th>') && t.includes('<td class="al-right"><b>3</b></td>'));
  assert.ok(String(dataTable({ columns: [{ key: 'a', label: 'A' }], rows: [], pinFirst: false })).includes('tbl-empty'));
  assert.ok(!String(dataTable({ columns: [{ key: 'a', label: 'A' }], rows: [{ a: 1 }], pinFirst: false })).includes('tbl-pin'));
});

test('toggleValue: chips de una elección y de varias', () => {
  assert.equal(toggleValue('a', 'b'), 'b');
  assert.equal(toggleValue('a', 'a'), 'a'); // sin allowEmpty no se queda sin elección
  assert.equal(toggleValue('a', 'a', { allowEmpty: true }), null);
  assert.equal(toggleValue(null, 'a'), 'a');
  assert.deepEqual(toggleValue(['a'], 'b', { multi: true }), ['a', 'b']);
  assert.deepEqual(toggleValue(['a', 'b'], 'a', { multi: true }), ['b']);
  assert.deepEqual(toggleValue(null, 1, { multi: true }), [1]);
  assert.deepEqual(toggleValue([1], '1', { multi: true }), []);
});

test('nextTabIndex: flechas con vuelta, Inicio y Fin', () => {
  assert.equal(nextTabIndex('ArrowRight', 0, 3), 1);
  assert.equal(nextTabIndex('ArrowRight', 2, 3), 0);
  assert.equal(nextTabIndex('ArrowLeft', 0, 3), 2);
  assert.equal(nextTabIndex('Home', 2, 3), 0);
  assert.equal(nextTabIndex('End', 0, 3), 2);
  assert.equal(nextTabIndex('Enter', 0, 3), null);
  assert.equal(nextTabIndex('ArrowRight', 0, 3, { rtl: true }), 2);
  assert.equal(nextTabIndex('ArrowRight', 0, 0), null);
});

test('trapTarget: el foco da la vuelta dentro de la hoja', () => {
  const [a, b, c] = ['a', 'b', 'c'];
  assert.equal(trapTarget([a, b, c], c, false), a);
  assert.equal(trapTarget([a, b, c], a, true), c);
  assert.equal(trapTarget([a, b, c], b, false), null);
  assert.equal(trapTarget([a, b, c], 'fuera', false), a);
  assert.equal(trapTarget([a, b, c], 'fuera', true), c);
  assert.equal(trapTarget([], null, false), 'self');
});
