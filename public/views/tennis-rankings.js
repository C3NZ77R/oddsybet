// Ranking ATP (#/tennis-rankings) o WTA (#/tennis-rankings?tour=wta): top 150 de ESPN con puntos, tendencia semanal y Elo
// de Oddsy. Cada fila abre la ficha del jugador.
import { h, sortableTable, teamLogo, sourceBadge } from '../ui.js';

const trend = (r) => (r.prev == null || r.rank == null ? null : r.prev - r.rank); // > 0: subió
const trendHtml = (d) => (d == null ? '—' : d === 0 ? h`<span class="tn-muted" aria-label="Sin cambios">=</span>`
  : h`<span class="${d > 0 ? 'tn-w' : 'tn-l'}" aria-label="${d > 0 ? 'Subió' : 'Bajó'} ${Math.abs(d)}">${d > 0 ? '▲' : '▼'}${Math.abs(d)}</span>`);

const TOURS = { atp: { name: 'ATP', q: '', who: 'Jugador' }, wta: { name: 'WTA', q: '?tour=wta', who: 'Jugadora' } };
const columns = (t) => [
  { key: 'rank', label: '#', align: 'right', defaultDir: 'asc' },
  { key: 'player', label: t.who, sort: (r) => r.player.name, defaultDir: 'asc',
    render: (r) => h`<a class="tn-player" href="#/tennis-player/${encodeURIComponent(r.player.id)}${t.q}">${teamLogo({ logo: r.player.flag, name: r.player.name, photo: r.player.photo ?? null }, { size: 28 })}${r.player.name}</a>` },
  { key: 'points', label: 'Puntos', align: 'right', render: (r) => r.points?.toLocaleString('es-CO') },
  { key: 'trend', label: 'Cambio semanal', align: 'right', sort: trend, render: (r) => trendHtml(trend(r)) },
  { key: 'elo', label: 'Elo', align: 'right', render: (r) => (r.elo == null ? null : Math.round(r.elo)) },
];

export default {
  title: 'Ranking ATP',
  async render(el, { api, navigate, query }) {
    const tour = query?.get('tour') === 'wta' ? 'wta' : 'atp', t = TOURS[tour], other = tour === 'wta' ? 'atp' : 'wta';
    const { data } = await (tour === 'wta' ? api.get('/api/tennis/rankings', { tour }) : api.tennisRankings());
    el.innerHTML = h`<header class="view-head"><div><h1>Ranking ${t.name}</h1>
      <p class="hint">Top 150 en individuales, con el Elo de Oddsy.</p></div>${sourceBadge('espn')}</header>
      <p class="tn-links"><a class="gm-more" href="#/${tour}/games">Partidos ${t.name} →</a><a class="gm-more" href="#/tennis-rankings${TOURS[other].q}">Ranking ${TOURS[other].name} →</a></p>`;
    el.append(sortableTable({ columns: columns(t), rows: data, sortKey: 'rank', sortDir: 'asc', pinFirst: 2, caption: `Ranking ${t.name}`, onRowClick: (r) => navigate(`#/tennis-player/${encodeURIComponent(r.player.id)}${t.q}`) }));
  },
};
