// Examen fijo del asistente (scripts/chat-examen.mjs) y revisión de los números sin fuente (lib/chat-numeros.mjs). Sin red ni Gemini.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AHORA, califica, dato, PREGUNTAS } from '../scripts/chat-examen.mjs';
import { NO_CONFIRMADO, numerosSinFuente, sinFrases } from '../lib/chat-numeros.mjs';
import { chat } from '../lib/chat.mjs';

test('examen: 60 preguntas distintas; cada herramienta trae el dato que hace falta y la respuesta modelo aprueba', async () => {
  assert.equal(new Set(PREGUNTAS.map((q) => q[0])).size, 60);
  const mal = [];
  for (const q of PREGUNTAS) {
    const d = await dato(q);
    if (q[3] && !q[3].test(d)) mal.push(q[0] + ' · la herramienta no lo trae: ' + d.slice(0, 200));
    const r = califica(q, q[4], d);
    if (r.length) mal.push(q[0] + ' · ' + r.join(', '));
  }
  assert.deepEqual(mal, []);
});

test('examen: la misma respuesta con un porcentaje, una cuota o un dato cambiado reprueba 9 de cada 10 veces', async () => {
  let vistos = 0, total = 0;
  for (const q of PREGUNTAS.filter((x) => x[1])) {
    const d = await dato(q);
    for (const m of q[4].matchAll(/(?<![\p{L}\d.,:\-–+])(\d+(?:\.\d+)?)( %)?(?![\d\p{L}:\-–]|[.,]\d)/gu)) {
      const x = Number(m[1]), dec = m[1].split('.')[1]?.length;
      if (!m[2] && !dec && x <= 12) continue; // los números chicos no se revisan
      const otro = m[2] ? (x > 85 ? x - 9 : x + 9) : dec ? (x * 1.13).toFixed(dec) : x + 17;
      total++;
      if (califica(q, q[4].slice(0, m.index) + otro + (m[2] ?? '') + q[4].slice(m.index + m[0].length), d).length) vistos++;
    }
  }
  assert.ok(total > 60, String(total));
  assert.ok(vistos / total >= 0.9, vistos + ' de ' + total);
});

test('numerosSinFuente: ve el porcentaje, la cuota, el marcador, la hora, la fecha y el dato inventados', () => {
  const datos = JSON.stringify({ when: 'hoy 8:00 p. m.', score: '54-49', x: 'Nacional: 52 % · justa 1.92', recent: [24, 18, 22], date: '2026-12-04' });
  assert.deepEqual(numerosSinFuente('Nacional 52 %, justa 1.92, hoy 8:00 p. m. Va 54-49. Hizo 24, 18 y 22. Fue el 4 de diciembre.', datos), []);
  assert.deepEqual(numerosSinFuente('Nacional 67 %, paga 2.35, a las 9:30 p. m. Va 60-41. Hizo 31. Fue el 9 de diciembre.', datos).sort(), ['2.35', '31', '60-41', '67 %', '9 de diciembre', '9:30']);
});

test('numerosSinFuente: deja pasar las cuentas que salen de los datos', () => {
  const datos = '{"p":0.71,"a":"24 de 46 (52 %)","b":"Sinner: 58 %"}';
  for (const r of ['Boston 71 %: falla 29 de cada 100 veces.', 'Con 71 % vale 1.41.', 'La combinada de 71 % y 58 % queda en 41 %.', 'Falló 22 y va 24-22.', 'Los últimos 10 y 3 picks. Solo +18, Línea 192.', 'Los 76ers y el 1X2 en LaLiga 2026-27.'])
    assert.deepEqual(numerosSinFuente(r, datos), [], r);
  assert.deepEqual(numerosSinFuente('20.000 a 2.05 te devuelven 41.000.', datos, '¿cuánto pagan 20.000 a cuota 2.05?'), []);
});

test('sinFrases quita solo la frase del número y no confunde 5 % con 55 %', () => {
  assert.equal(sinFrases('Nacional tiene 55 %. Viene con 5 % de mejora. Solo +18.', ['5 %']), 'Nacional tiene 55 %. Solo +18.');
  assert.equal(sinFrases('Gana 5 %.', ['5 %']), '');
});

const parte = (p) => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ candidates: [{ content: { role: 'model', parts: [p] }, finishReason: 'STOP' }] }) });
const conversa = async (...respuestas) => {
  const pedidos = [], tools = { find_picks: async () => ({ picks: [{ game: 'Boston vs Detroit', p: 0.71, fair: 1.41 }] }) };
  const cola = [parte({ functionCall: { name: 'find_picks', args: {} } }), ...respuestas.map((text) => parte({ text }))];
  const r = await chat({ messages: [{ role: 'user', text: '¿Qué hay para hoy?' }], page: '' }, { key: 'x', tools, now: AHORA, digest: async () => null, fallbacks: [], hedgeMs: 60_000, fetch: async (_, o) => { pedidos.push(JSON.parse(o.body)); return cola.shift(); } });
  return { ...r, pedidos };
};
test('chat: si dice un número que no vino de los datos, se le pide corregir y sale la corregida', async () => {
  const bien = await conversa('Boston gana 71 %.');
  assert.equal(bien.reply, 'Boston gana 71 %.');
  assert.equal(bien.pedidos.length, 2); // una buena no gasta otra consulta
  const r = await conversa('Boston gana 83 %.', 'Boston gana 71 %.');
  assert.equal(r.reply, 'Boston gana 71 %.');
  assert.match(JSON.stringify(r.pedidos[2].contents.at(-1)), /83 %/);
});
test('chat: si insiste, esa frase no sale; si era lo único, dice que no lo pudo confirmar', async () => {
  assert.equal((await conversa('Boston gana 83 %. Juega hoy.', 'Boston gana 83 %. Solo +18.')).reply, 'Solo +18.');
  assert.equal((await conversa('Boston gana 83 %.', 'Boston gana 84 %.')).reply, NO_CONFIRMADO);
});
