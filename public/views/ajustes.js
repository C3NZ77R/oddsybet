// Ajustes: formato de cuota, tema, ahorro de datos, vibración, banco y Kelly, juego responsable (tope diario, recordatorio,
// pausa), avisos (tipos y horas de silencio, guardados también en el servidor para el tick), ligas favoritas y respaldo de
// lo guardado en el navegador. Todo se guarda al cambiar (store 'settings'); nada de esto sale del celular salvo los avisos.
import { h, raw } from '../ui.js';
import { LEAGUES } from '../leagues.js';
import { settings, saveSettings, formatOdds, cop, pause, pausedFor, stakedToday, exportBackup, parseBackup } from '../prefs.js';
import { trackApi } from '../track.js';

const opt = (v, cur, label) => h`<option value="${v}"${v === cur ? raw(' selected') : ''}>${label}</option>`;
const hours = (cur) => [opt('', cur == null ? '' : null, 'Sin silencio'), ...Array.from({ length: 24 }, (_, i) => opt(String(i), cur == null ? null : String(cur), `${String(i).padStart(2, '0')}:00`))];
const days = (ms) => Math.ceil(ms / 86_400_000);

export default {
  title: 'Ajustes',
  render(el, { store }) {
    let msg = '';
    function paint() {
      const s = settings(), paused = pausedFor();
      el.innerHTML = h`<h1 class="view-title">Ajustes</h1>
      ${msg ? h`<p class="card aj-msg" role="status">${msg}</p>` : ''}
      <form class="aj" data-form>
        <section class="card aj-sec" aria-labelledby="ajOdds"><h2 id="ajOdds">Cuotas</h2>
          <label class="aj-row"><span>Formato de cuota</span><select name="oddsFormat">${opt('decimal', s.oddsFormat, `Decimal (${formatOdds(1.85)})`)}${opt('american', s.oddsFormat, `Americana (${formatOdds(1.85, 'american')})`)}</select></label>
        </section>

        <section class="card aj-sec" aria-labelledby="ajLook"><h2 id="ajLook">Apariencia y datos</h2>
          <label class="aj-row"><span>Tema</span><select name="theme">${opt('dark', s.theme, 'Oscuro')}${opt('light', s.theme, 'Claro')}${opt('system', s.theme, 'Como el celular')}</select></label>
          <label class="aj-row"><span>Ahorro de datos <small>Sin fotos y con menos refrescos en vivo</small></span><select name="dataSaver">${opt('auto', s.dataSaver, 'Automático')}${opt('on', s.dataSaver, 'Activado')}${opt('off', s.dataSaver, 'Desactivado')}</select></label>
          <label class="aj-row"><span>Vibración</span><input type="checkbox" name="haptics"${s.haptics ? raw(' checked') : ''}></label>
        </section>

        <section class="card aj-sec" aria-labelledby="ajBank"><h2 id="ajBank">Banco y stake</h2>
          <p class="aj-note">Con tu banco, cada pick con ventaja muestra cuánto apostar según Kelly fraccional, nunca más del 2 % del banco.</p>
          <label class="aj-row"><span>Banco (COP)</span><input type="number" name="bankroll" inputmode="numeric" min="0" step="1000" value="${s.bankroll ?? ''}" placeholder="Sin banco"></label>
          <label class="aj-row"><span>Fracción de Kelly</span><select name="kelly">${opt('0.1', String(s.kelly), '1/10 (prudente)')}${opt('0.25', String(s.kelly), '1/4 (recomendado)')}${opt('0.5', String(s.kelly), '1/2 (agresivo)')}</select></label>
        </section>

        <section class="card aj-sec" aria-labelledby="ajRg"><h2 id="ajRg">Juego responsable</h2>
          <label class="aj-row"><span>Tope diario (COP) <small>Hoy llevas ${cop(stakedToday())} registrados en el boleto</small></span><input type="number" name="dailyLimit" inputmode="numeric" min="0" step="1000" value="${s.dailyLimit ?? ''}" placeholder="Sin tope"></label>
          <label class="aj-row"><span>Recordarme el tiempo de uso cada</span><select name="sessionMins">${[0, 30, 60, 120].map((m) => opt(String(m), String(s.sessionMins), m ? `${m} minutos` : 'Nunca'))}</select></label>
          <div class="aj-row"><span>${paused ? `Pausa activa: faltan ${days(paused)} ${days(paused) === 1 ? 'día' : 'días'}` : 'Tomar una pausa (oculta los pronósticos)'}</span>
            ${paused ? '' : h`<span class="aj-btns">${[1, 7, 30].map((d) => h`<button type="button" class="btn sm" data-pause="${d}">${d === 1 ? '24 h' : `${d} días`}</button>`)}</span>`}</div>
          <p class="aj-note">Apostar es entretenimiento, no una forma de ganar dinero. Si sientes que pierdes el control, busca ayuda: <a href="https://www.coljuegos.gov.co" target="_blank" rel="noopener">Coljuegos</a> publica la lista de operadores autorizados y orientación sobre juego responsable.</p>
        </section>

        <section class="card aj-sec" aria-labelledby="ajNotify"><h2 id="ajNotify">Avisos de mis apuestas</h2>
          ${store.get('track') ? '' : h`<p class="aj-note">Actívalos en Mis picks → Mis apuestas. Estos ajustes se aplican cuando estén activos.</p>`}
          <label class="aj-row"><span>Cuando empieza el partido</span><input type="checkbox" name="notify.start"${s.notify.start ? raw(' checked') : ''}></label>
          <label class="aj-row"><span>Avances (cerca de cumplir, en riesgo)</span><input type="checkbox" name="notify.progress"${s.notify.progress ? raw(' checked') : ''}></label>
          <label class="aj-row"><span>Resultado final</span><input type="checkbox" name="notify.final"${s.notify.final ? raw(' checked') : ''}></label>
          <label class="aj-row"><span>Silencio desde</span><select name="notify.quietFrom">${hours(s.notify.quietFrom)}</select></label>
          <label class="aj-row"><span>Silencio hasta</span><select name="notify.quietTo">${hours(s.notify.quietTo)}</select></label>
          <p class="aj-note">En silencio solo llega el resultado final.</p>
        </section>

        <section class="card aj-sec" aria-labelledby="ajFav"><h2 id="ajFav">Ligas favoritas</h2>
          <p class="aj-note">Van primero en la barra de ligas.</p>
          <div class="aj-chips">${LEAGUES.map((l) => h`<label class="aj-chip"><input type="checkbox" name="fav" value="${l.id}"${s.favorites.includes(l.id) ? raw(' checked') : ''}> ${l.title}</label>`)}</div>
        </section>
      </form>

      <section class="card aj-sec" aria-labelledby="ajBackup"><h2 id="ajBackup">Respaldo</h2>
        <p class="aj-note">Lo tuyo vive en este navegador: boleto, ajustes, líneas de Betano. Guárdalo en un archivo para pasarlo a otro celular o no perderlo al borrar datos. Los avisos se activan de nuevo en cada celular.</p>
        <p class="aj-btns"><button type="button" class="btn" data-export>Descargar respaldo</button>
        <label class="btn">Restaurar respaldo<input type="file" accept="application/json,.json" data-import hidden></label></p>
      </section>

      <section class="card aj-sec"><h2>Más</h2>
        <p class="aj-btns"><a class="btn" href="#/precision">¿Qué tan preciso es Oddsy?</a></p>
      </section>`;
    }

    function collect(form) {
      const f = new FormData(form), get = (k) => f.get(k);
      return {
        oddsFormat: get('oddsFormat'), theme: get('theme'), dataSaver: get('dataSaver'), haptics: f.has('haptics'),
        bankroll: get('bankroll') || null, kelly: Number(get('kelly')), dailyLimit: get('dailyLimit') || null, sessionMins: Number(get('sessionMins')),
        favorites: f.getAll('fav'),
        notify: { start: f.has('notify.start'), progress: f.has('notify.progress'), final: f.has('notify.final'), quietFrom: get('notify.quietFrom'), quietTo: get('notify.quietTo') },
      };
    }

    let pushTimer;
    el.addEventListener('change', (e) => {
      const form = e.target.closest('[data-form]');
      if (form) {
        const before = JSON.stringify(settings().notify);
        const s = saveSettings(collect(form));
        // Los avisos los decide el tick en el servidor: se le mandan sus preferencias (con la zona horaria del celular).
        if (JSON.stringify(s.notify) !== before && store.get('track')) {
          clearTimeout(pushTimer);
          pushTimer = setTimeout(() => trackApi.prefs({ ...s.notify, tz: Intl.DateTimeFormat().resolvedOptions().timeZone })
            .catch((err) => { msg = `No pude guardar los avisos en el servidor: ${err.message}`; paint(); }), 600);
        }
        return;
      }
      const file = e.target.closest('[data-import]')?.files?.[0];
      if (!file) return;
      file.text().then((text) => {
        const data = parseBackup(text);
        if (!window.confirm(`¿Reemplazar lo guardado en este navegador con el respaldo (${Object.keys(data).length} grupos de datos)?`)) return;
        for (const [k, v] of Object.entries(data)) store.set(k, v);
        msg = 'Respaldo restaurado.';
        paint();
      }).catch((err) => { msg = err.message; paint(); });
    });

    el.addEventListener('click', (e) => {
      const d = Number(e.target.closest('[data-pause]')?.dataset.pause);
      if (d) {
        if (!window.confirm(`Durante ${d === 1 ? '24 horas' : `${d} días`} Oddsy no te mostrará pronósticos. No se puede deshacer antes de tiempo. ¿Seguir?`)) return;
        pause(d);
        msg = 'Pausa activada. Aquí estaremos cuando vuelvas.';
        return paint();
      }
      if (e.target.closest('[data-export]')) {
        const blob = new Blob([JSON.stringify(exportBackup(), null, 1)], { type: 'application/json' });
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `oddsy-respaldo-${new Date().toISOString().slice(0, 10)}.json` });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      }
    });

    paint();
  },
};
