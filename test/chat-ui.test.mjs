// Partes puras de la burbuja del asistente (public/chat.js): el formato seguro de las respuestas y las sugerencias.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReply, parseInline, renderReply, suggestions, usedText } from '../public/chat.js';

const txt = (v) => ({ t: 'text', v });

test('parseInline: negrita, cursiva y enlaces internos; lo demás queda como texto', () => {
  assert.deepEqual(parseInline('Hola **mundo** y *ya*'), [txt('Hola '), { t: 'b', v: 'mundo' }, txt(' y '), { t: 'i', v: 'ya' }]);
  assert.deepEqual(parseInline('Mira [Mejores apuestas](#/nba/picks).'), [txt('Mira '), { t: 'link', v: 'Mejores apuestas', href: '#/nba/picks' }, txt('.')]);
  assert.deepEqual(parseInline('2 * 3 * 4 = 24'), [txt('2 * 3 * 4 = 24')]); // asteriscos sueltos no son formato
  assert.deepEqual(parseInline(''), []);
});

test('parseInline: un enlace que no sea una sección de la app nunca se vuelve clicable', () => {
  for (const href of ['https://malo.example/x', 'javascript:alert(1)', '//malo.example', '#/nba/picks?x=<script>', 'data:text/html,x', '#/../../etc', '/api/chat']) {
    const out = parseInline(`ve a [aquí](${href}) ya`);
    assert.ok(out.every((p) => p.t !== 'link'), href);
    assert.ok(out.map((p) => p.v).join('').includes('aquí'));
  }
  assert.equal(parseInline('[Mis apuestas](#/mis-apuestas)')[0].href, '#/mis-apuestas');
});

test('parseReply: párrafos, listas con viñeta y numeradas, y títulos de Markdown como negrita', () => {
  const blocks = parseReply('✅ **Celtics vs Pistons**\nGana Celtics · 68 %\n\n- Uno\n- **Dos**\n* Tres\n\n1. Primero\n2) Segundo\n\n## Resumen\nListo.');
  assert.deepEqual(blocks.map((b) => b.type), ['p', 'ul', 'ol', 'p']);
  assert.deepEqual(blocks[0].lines, [[txt('✅ '), { t: 'b', v: 'Celtics vs Pistons' }], [txt('Gana Celtics · 68 %')]]);
  assert.deepEqual(blocks[1].items, [[txt('Uno')], [{ t: 'b', v: 'Dos' }], [txt('Tres')]]);
  assert.deepEqual(blocks[2].items, [[txt('Primero')], [txt('Segundo')]]);
  assert.deepEqual(blocks[3].lines, [[{ t: 'b', v: 'Resumen' }], [txt('Listo.')]]);
  assert.deepEqual(parseReply('   '), []);
  assert.deepEqual(parseReply(null), []);
});

test('parseReply: el HTML del modelo es texto, no marcado', () => {
  const [b] = parseReply('<img src=x onerror=alert(1)> <b>hola</b>');
  assert.deepEqual(b.lines, [[txt('<img src=x onerror=alert(1)> <b>hola</b>')]]);
});

// Documento mínimo: basta para ver que renderReply solo usa textContent y createElement, nunca innerHTML.
function fakeDoc() {
  const node = (tag) => ({ tag, children: [], attrs: {}, textContent: '', className: '',
    append(...xs) { this.children.push(...xs); }, setAttribute(k, v) { this.attrs[k] = v; },
    set innerHTML(v) { throw new Error('innerHTML no se usa'); } });
  return { createElement: node, createDocumentFragment: () => node('#fragment'), createTextNode: (v) => ({ tag: '#text', textContent: String(v) }) };
}
const flat = (n) => [n, ...(n.children ?? []).flatMap(flat)];

test('renderReply arma nodos con el texto tal cual y enlaces solo a secciones de la app', () => {
  const frag = renderReply('**Pick**: <script>x</script>\n- [NBA](#/nba/picks)\n- [malo](javascript:alert(1))', fakeDoc());
  const nodes = flat(frag);
  assert.deepEqual(frag.children.map((c) => c.tag), ['p', 'ul']);
  assert.ok(nodes.some((n) => n.tag === '#text' && n.textContent === ': <script>x</script>'));
  assert.ok(nodes.some((n) => n.tag === 'strong' && n.textContent === 'Pick'));
  const links = nodes.filter((n) => n.tag === 'a');
  assert.deepEqual(links.map((a) => [a.attrs.href, a.textContent]), [['#/nba/picks', 'NBA']]);
  assert.ok(!nodes.some((n) => n.tag === 'script'));
});

test('suggestions: arrancan por la liga abierta, suman los destacados de hoy y no repiten', () => {
  const nba = suggestions('#/nba/picks', ['¿Qué opinas de Boston Celtics vs Detroit Pistons?']);
  assert.equal(nba[0], 'Mejores picks de NBA para hoy');
  assert.equal(nba[1], '¿Qué opinas de Boston Celtics vs Detroit Pistons?');
  assert.ok(nba.includes('¿Cómo le fue ayer a Oddsy?') && nba.includes('¿Cómo activo los avisos?'));
  assert.ok(nba.length <= 5 && new Set(nba).size === nba.length);
  assert.equal(suggestions('#/mis-apuestas')[0], 'Algo seguro para hoy');
  assert.ok(suggestions('#/atp/picks').some((s) => /tenis/i.test(s)));
  assert.ok(suggestions('', [{ x: 1 }, 'a'.repeat(300), '  ']).every((s) => typeof s === 'string' && s.length <= 80)); // lo que llega del servidor se filtra
});

test('usedText dice en palabras qué datos consultó la respuesta', () => {
  assert.equal(usedText(['find_picks', 'get_injuries']), 'Consulté: predicciones de Oddsy y lesiones');
  assert.equal(usedText(['get_record']), 'Consulté: registro de picks');
  assert.equal(usedText(['find_picks', 'find_picks', 'cosa_rara']), 'Consulté: predicciones de Oddsy');
  assert.equal(usedText([]), '');
  assert.equal(usedText(undefined), '');
});
