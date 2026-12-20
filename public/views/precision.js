// ¿Qué tan preciso es Oddsy? La calibración publicada por liga: cuando el modelo dice X %, cuántas veces acertó de verdad
// (deciles del backtest, /api/calibration). Una barra por decil: lo que dijo Oddsy contra lo que pasó.
import { h, raw, fmtPct, empty, errorBox, loading } from '../ui.js';
import { LEAGUES, leagueById } from '../leagues.js';

const opts = (cur) => LEAGUES.filter((l) => l.sport !== 'tennis').map((l) => h`<option value="${l.id}"${l.id === cur ? raw(' selected') : ''}>${l.title}</option>`);

function table(c) {
  if (!c?.rows?.length) return empty('Todavía no hay suficientes partidos medidos en esta liga.');
  return h`<p class="pr-lead">Medido en <b>${c.n.toLocaleString('es-CO')}</b> pronósticos de partidos ya jugados, sin mirar el resultado al calcularlos.</p>
    <ul class="pr-rows">${c.rows.map((r) => {
      const diff = r.actual - r.predicted;
      const verdict = Math.abs(diff) < 0.03 ? 'justo' : diff > 0 ? 'se quedó corto (acertó más)' : 'se pasó (acertó menos)';
      return h`<li class="pr-row">
        <div class="pr-head"><b>Cuando dice ${fmtPct(r.from, 0)}–${fmtPct(r.to, 0)}</b><small>${r.n.toLocaleString('es-CO')} pronósticos</small></div>
        <div class="pr-bars" aria-hidden="true"><i class="pr-pred" style="--w:${(r.predicted * 100).toFixed(1)}%"></i><i class="pr-real" style="--w:${(r.actual * 100).toFixed(1)}%"></i></div>
        <p class="pr-txt">Decía en promedio <b>${fmtPct(r.predicted, 0)}</b> y acertó el <b>${fmtPct(r.actual, 0)}</b>: ${verdict}.</p>
      </li>`;
    })}</ul>
    <p class="pr-legend"><span class="pr-k pr-pred"></span> Lo que dijo Oddsy <span class="pr-k pr-real"></span> Lo que pasó</p>`;
}

export default {
  title: '¿Qué tan preciso es Oddsy?',
  async render(el, { api, store }) {
    let league = leagueById(store.get('league'))?.sport === 'tennis' ? 'nba' : store.get('league') ?? 'nba';
    async function paint() {
      el.innerHTML = h`<h1 class="view-title">¿Qué tan preciso es Oddsy?</h1>
        <p class="pr-intro">Un modelo bien calibrado acierta lo que dice: de 100 pronósticos al 70 %, unos 70 se cumplen. Así le fue a Oddsy.</p>
        <label class="pr-pick">Liga <select data-league>${opts(league)}</select></label>
        <div data-body>${loading(4)}</div>`;
      const body = el.querySelector('[data-body]');
      try {
        body.innerHTML = String(table((await api.calibration(league)).data));
      } catch (err) {
        body.innerHTML = String(errorBox(err));
      }
    }
    el.addEventListener('change', (e) => { if (e.target.matches('[data-league]')) { league = e.target.value; paint(); } });
    await paint();
  },
};
