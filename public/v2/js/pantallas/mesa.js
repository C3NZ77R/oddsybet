// Tenis de mesa: los próximos partidos, quién viene en racha y cuánto gana cada jugador. Ruta: #mesa y #mesa-<id del jugador>.
// Los datos se guardan desde que empezamos a seguir la liga: siempre se dice desde cuándo.
import { h, datos, pct, num, cuando, fecha, escudo, noCargo, repinta } from '../base.js';

const son = (n, uno, varios = `${uno}s`) => `${num(n)} ${n === 1 ? uno : varios}`, llano = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const TANDA = 20;
const DE_DONDE = h`<p class="nota">El porcentaje sale de lo que pagan varias casas de apuestas, sin la parte que se ganan ellas. No es un cálculo nuestro. Los que no lo tienen todavía no tienen precio leído.</p>`;
const lado = (e, p, va) => h`<span class="lado ${va ? 'va' : ''}">${escudo(e, 28)}<span class="nom">${e.nombre}</span><b class="num">${p == null ? '' : pct(p)}</b></span>`;
const partido = (g) => h`<li><a class="cita" href="#partido-${g.clave}"><small>${g.estado === 'vivo' ? 'En juego' : cuando(g.inicio)}</small>${lado(g.local, g.gana?.local, g.gana?.local > 0.5)}${lado(g.visitante, g.gana?.visitante, g.gana?.visitante > 0.5)}</a></li>`;
const jugador = (j, dato, sub) => h`<li><a class="gente" href="#mesa-${j.id}">${escudo(j, 36)}<span><b>${j.nombre}</b><small>${sub}</small></span><b class="num">${dato}</b></a></li>`;
const desdeHay = (d) => (d.desde ? `Contamos ${son(d.partidos, 'partido')} desde el ${fecha(d.desde)}.` : 'Todavía no hemos guardado partidos terminados.');

async function lista(el) {
  let d; try { d = await datos('mesa'); } catch (e) { return void repinta(el, h`<div class="titular"><h1>Tenis de mesa</h1></div>${noCargo(e)}`); }
  let van = TANDA, busca = '';
  el.innerHTML = h`<div class="titular"><h1>Tenis de mesa</h1><p>Czech Liga Pro, la liga de República Checa: se juega casi todo el día, al mejor de cinco sets.</p></div>
    <section class="seccion"><header><h2>Lo que sigue</h2></header>${d.proximos.length ? h`<ul class="citas">${d.proximos.slice(0, 8).map(partido)}</ul>${DE_DONDE}` : h`<p class="nota">Ahora no hay partidos en el calendario.</p>`}</section>
    ${d.racha.length ? h`<section class="seccion"><header><h2>Vienen en racha</h2></header><ul class="lista">${d.racha.map((j) => jugador(j, num(j.racha.n), `${j.racha.gana ? 'Ganó' : 'Perdió'} los últimos ${j.racha.n}`))}</ul><p class="nota">Una racha cuenta lo que ya pasó. No dice que el siguiente salga igual.</p></section>` : ''}
    <section class="seccion"><header><h2>Los que más ganan</h2></header><p class="nota">${desdeHay(d)} Aquí van los que tienen cinco o más.</p>
      ${d.jugadores.length ? h`<label class="campo">Busca un jugador<input type="search" autocomplete="off" data-busca></label>` : ''}<div data-gente></div></section>`;
  const gente = el.querySelector('[data-gente]');
  const pinta = () => { const l = d.jugadores.filter((j) => llano(j.nombre).includes(busca));
    repinta(gente, l.length ? h`<ul class="lista">${l.slice(0, van).map((j) => jugador(j, pct(j.ganados / j.jugados), `Ganó ${j.ganados} de ${j.jugados}`))}</ul>${l.length > van ? h`<button type="button" class="boton suave" data-mas>Ver más</button>` : ''}` : busca ? h`<p class="nota">No encontramos a nadie con ese nombre.</p>` : ''); };
  el.querySelector('[data-busca]')?.addEventListener('input', (e) => { busca = llano(e.target.value.trim()); van = TANDA; pinta(); });
  gente.addEventListener('click', (e) => { if (e.target.closest('[data-mas]')) { van += TANDA; pinta(); gente.querySelectorAll('a')[van - TANDA]?.focus(); } });
  pinta();
}

async function ficha(el, id) {
  let j; try { j = await datos('mesa', { jugador: id }); } catch (e) {
    return void repinta(el, e.status === 404 || e.status === 400 ? h`<div class="titular"><h1>No tenemos a ese jugador</h1></div><p class="botones"><a class="boton" href="#mesa">Ver todos</a></p>` : h`<div class="titular"><h1>Jugador</h1></div>${noCargo(e)}`); }
  document.title = `${j.nombre} · Oddsy Bet`;
  const u = j.partidos.slice(0, 10), g = u.filter((p) => p.gano).length;
  el.innerHTML = h`<header class="cartel dep-mesa">${escudo(j, 64)}<div><h1>${j.nombre}</h1><p>Tenis de mesa, Czech Liga Pro</p></div>${j.jugados ? h`<dl class="num"><div><dt>Ganó</dt><dd>${num(j.ganados)}<small> de ${num(j.jugados)}</small></dd></div><div><dt>Últimos ${u.length}</dt><dd>${g}<small> ganados</small></dd></div></dl>` : ''}</header>
    ${j.jugados ? h`<p class="nota">Partidos desde el ${fecha(j.desde)}, cuando empezamos a guardarlos.${j.jugados < 10 ? ' Son pocos: no alcanzan para decir qué tan bueno es.' : ''}</p>` : ''}
    ${j.sigue.length ? h`<section class="seccion"><header><h2>Lo que le sigue</h2></header><ul class="citas">${j.sigue.map(partido)}</ul>${DE_DONDE}</section>` : ''}
    <section class="seccion"><header><h2>Sus últimos partidos</h2></header>${j.partidos.length ? h`<ul class="lista">${j.partidos.map((p) => h`<li><a class="gente" href="#mesa-${p.rival.id}"><span class="letra ${p.gano ? 'si' : 'no'}" aria-hidden="true">${p.gano ? 'G' : 'P'}</span><span><b>${p.gano ? 'Ganó' : 'Perdió'} contra ${p.rival.nombre}</b><small>${cuando(p.fecha)}</small></span><b class="num">${p.sets.join('–')}</b></a></li>`)}</ul>` : h`<p class="nota">Todavía no hemos guardado partidos terminados de este jugador.</p>`}</section>
    <p class="botones"><a class="boton suave" href="#mesa">Todos los jugadores</a></p>`;
}

export default { titulo: (param) => (param ? 'Jugador de tenis de mesa' : 'Tenis de mesa'), render: (el, { param }) => (param ? ficha(el, param) : lista(el)) };
