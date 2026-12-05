// Últimos partidos de un jugador de tenis (campo last5 de cada lado en /api/games y /api/markets, del más reciente al más
// viejo): las marcas G/P de la tarjeta y la tabla del detalle. Estilos en css/tennis.css, prefijo tf-.
import { h } from './ui.js';

export const EMPTY = 'Sin partidos previos';
const SURF = { hard: 'Dura', clay: 'Arcilla', grass: 'Hierba' };
const dateTxt = (iso) => new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' });

// "Últimos 5: ganó 3. Del más viejo al más reciente: ganó, perdió (dobles), …": para lectores de pantalla y el title.
export function formSummary(last5, who = '') {
  const rows = last5 ?? [];
  if (!rows.length) return `${who ? `${who}: ` : ''}${EMPTY.toLowerCase()}`;
  const list = [...rows].reverse().map((r) => `${r.won ? 'ganó' : 'perdió'}${r.doubles ? ' (dobles)' : ''}`).join(', ');
  return `${who ? `${who}, ` : ''}últimos ${rows.length}: ganó ${rows.filter((r) => r.won).length}. Del más viejo al más reciente: ${list}`;
}

// Marcas de la tarjeta: una letra por partido (G ganó, P perdió), la más reciente a la derecha como las tendencias de
// equipo. Los dobles van con borde punteado. Sin partidos, el texto «Sin partidos previos».
export function formDots(last5, who = '') {
  const rows = last5 ?? [];
  if (!rows.length) return h`<span class="tf-none">${EMPTY}</span>`;
  const label = formSummary(rows, who);
  return h`<span class="tf-dots" role="img" aria-label="${label}" title="${label}">${[...rows].reverse().map((r) => h`<i class="${r.won ? 'w' : 'l'}${r.doubles ? ' d' : ''}">${r.won ? 'G' : 'P'}</i>`)}</span>`;
}

// Tabla del detalle para un lado: resultado, rival (con torneo y superficie debajo), marcador y fecha.
export function formTable(side) {
  const rows = side?.last5 ?? [];
  const name = side?.name ?? 'Jugador';
  if (!rows.length) return h`<div class="tf-block"><h3>${name}</h3><p class="tf-none">${EMPTY}.</p></div>`;
  return h`<div class="tf-block"><h3>${name} ${formDots(rows, name)}</h3>
    <table class="tf-table"><caption class="sr-only">Últimos ${rows.length} partidos de ${name}, del más reciente al más viejo</caption>
      <thead><tr><th scope="col"><span class="sr-only">Resultado</span></th><th scope="col">Rival y torneo</th><th scope="col" class="tf-num">Marcador</th><th scope="col" class="tf-num">Fecha</th></tr></thead>
      <tbody>${rows.map((r) => h`<tr><td><b class="tf-r ${r.won ? 'w' : 'l'}${r.doubles ? ' d' : ''}" title="${r.won ? 'Ganó' : 'Perdió'}">${r.won ? 'G' : 'P'}<span class="sr-only">${r.won ? 'anó' : 'erdió'}</span></b></td>
        <td><span class="tf-opp">${r.opp}</span>${r.doubles ? h` <span class="tf-tag">Dobles</span>` : ''}<small>${[r.tour, SURF[r.surface]].filter(Boolean).join(' · ')}</small></td>
        <td class="tf-num">${r.score}</td><td class="tf-num"><time datetime="${r.date}">${dateTxt(r.date)}</time></td></tr>`)}</tbody></table></div>`;
}

// Sección del detalle con los dos jugadores (home = jugador A, primero).
export const formSection = (g) => h`<section class="tf-sec" aria-labelledby="tf-title"><h2 id="tf-title">Últimos 5 partidos</h2>
  <div class="tf-grid">${formTable(g.home)}${formTable(g.away)}</div>
  <p class="tf-foot">Individuales primero; si no alcanzan, se completa con dobles. No incluye el circuito ITF.</p></section>`;
