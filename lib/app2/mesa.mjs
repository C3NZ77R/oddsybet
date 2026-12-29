// Tenis de mesa: los jugadores de la Czech Liga Pro (#mesa y #mesa-<id>). Todo sale de los partidos que se han ido guardando
// (lib/ligapro.mjs): «desde» dice desde cuándo hay datos, y la pantalla lo repite para que nadie lea de más en un balance corto.
// GET mesa → { desde, partidos, proximos:[P], racha:[J], jugadores:[J] } · GET mesa?jugador=<id> → { …equipo, partidos:[…], sigue:[P], … }
import { httpError } from '../espn.mjs';
import { LIGA, ligapro } from '../ligapro.mjs';
import { claveDe, equipoDe } from './comun.mjs';

const iso = (t) => new Date(t).toISOString();
const MINIMO = 5, RACHA = 4; // con menos partidos no entra en la lista de los que más ganan; racha: seguidos, ganados o perdidos
const persona = (id, name) => { const { nombre, corto, abbr, color } = equipoDe({ id, name }, LIGA); return { id, nombre, corto, abbr, color }; };
const jugadorDe = (x) => ({ ...persona(x.id, x.nombre), ganados: x.ganados, jugados: x.jugados, racha: x.racha });
const partidoDe = (g, precios) => { const p = precios[g.id]?.p ?? null; return { clave: claveDe(LIGA, g.id), inicio: iso(g.start), estado: g.status.state === 'in' ? 'vivo' : 'previa', local: persona(g.home.id, g.home.name), visitante: persona(g.away.id, g.away.name), gana: p == null ? null : { local: p, visitante: Math.round((1 - p) * 1e4) / 1e4 } }; };

export function crearMesa({ f = ligapro } = {}) {
  return {
    mesa: { params: ['jugador'], cdn: 300, l2: 600, tibio: true, async armar({ q, now }) {
      const id = q('jugador', /^\d{1,12}$/), precios = await f.precios(now).catch((e) => { console.error('app2, mesa, precios:', e.message); return {}; });
      if (id) {
        const j = await f.jugador(id, now); if (!j) throw httpError(404, 'No tenemos a ese jugador');
        return { ...persona(j.id, j.nombre), partidos: j.partidos.slice(0, 40).map((p) => ({ clave: claveDe(LIGA, p.id), fecha: iso(p.t), rival: persona(p.rival.id, p.rival.nombre), sets: p.sets, gano: p.gano })),
          jugados: j.partidos.length, ganados: j.partidos.filter((p) => p.gano).length, desde: j.partidos.length ? iso(j.partidos.at(-1).t) : null, sigue: j.sigue.map((g) => partidoDe(g, precios)) };
      }
      const dia = (n) => new Date(now - 5 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10).replaceAll('-', '');
      const [{ desde, partidos, lista }, hoy, manana] = await Promise.all([f.jugadores(now), f.getGames(dia(0), now), f.getGames(dia(1), now)]);
      const porGanar = (a, b) => b.ganados / b.jugados - a.ganados / a.jugados || b.jugados - a.jugados || a.nombre.localeCompare(b.nombre);
      const porJugar = [...hoy, ...manana].filter((g) => g.status.state === 'in' || (g.status.state === 'pre' && Date.parse(g.start) > now));
      return { desde, partidos, proximos: porJugar.slice(0, 40).map((g) => partidoDe(g, precios)),
        racha: lista.filter((x) => x.racha.n >= RACHA).sort((a, b) => b.racha.n - a.racha.n || porGanar(a, b)).slice(0, 12).map(jugadorDe),
        jugadores: lista.filter((x) => x.jugados >= MINIMO).sort(porGanar).slice(0, 200).map(jugadorDe) };
    } },
  };
}
export const rutas = crearMesa();
