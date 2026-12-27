// Registro: todo lo que dijimos, se haya cumplido o no, y cómo comprobarlo.
// #registro (todo) · #registro-futbol|basket|tenis · #registro-<liga>-<partido>-<mercado> (una jugada).
import { h, crudo, datos, noCargo, pct, cuota, num, hora, fecha, diaISO, ahora, cancha, DEPORTE } from '../base.js';

const DEPS = ['futbol', 'basket', 'tenis'], EN = { todo: 'En los tres deportes', futbol: 'En fútbol', basket: 'En básquet', tenis: 'En tenis' };
const ESTADO = { ganada: 'Se cumplió', perdida: 'No se cumplió', nula: 'Anulada', pendiente: 'En juego' };
const POCAS = 30, MONTO = 100_000, SEGUIDAS = 4; // páginas que cargan solas; después, un botón (si no, nunca se llega al pie)
const cien = (x) => Math.round(x * 100), plata = (x) => `$${num(Math.abs(Math.round((x * MONTO) / 100) * 100))}`, son = (n, uno, varios) => `${num(n)} ${n === 1 ? uno : varios}`;
const ICONO = { ganada: 'm4.500 10.500 4 4 7-8.500', perdida: 'm5.500 5.500 9 9m0-9-9 9', nula: 'M5 10h10', pendiente: 'M10 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16m0 4v4.200l2.600 1.600' };
const marca = (e) => crudo(`<svg class="marca-r ${e in ICONO ? e : 'pendiente'}" viewBox="0 0 20 20" aria-hidden="true"><path d="${ICONO[e] ?? ICONO.pendiente}"/></svg>`);
const dia = (iso) => { const d = diaISO(iso), a = ahora(); return d === diaISO(a) ? 'Hoy' : d === diaISO(a - 864e5) ? 'Ayer' : new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso)).replace(/^./, (c) => c.toUpperCase()); };

// Lo que se sella: el mismo texto con el que el servidor calcula la huella (lib/app2/registro.mjs), hecho con lo que se ve.
export const textoSello = (f, p = f.p) => ['oddsy', f.id, f.inicio, f.local, f.visitante, f.seleccion, f.linea ?? '-', p].join('|');
const huella = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join('');

// Lo que la persona dejó puesto, para encontrarlo igual al volver de una jugada.
const v = { dep: 'todo', lista: { resultado: '', liga: '', todas: '' }, filas: [], sigue: null, y: 0, volver: false };

// ── lo que significan los números, en palabras ──
function veredicto(g) {
  const d = g.salio - g.dicho;
  if (g.juicio === 'pocas') return `${son(g.n, 'partido es muy poco', 'partidos son muy pocos')} para saber si decimos bien.`;
  if (g.juicio === 'encima') return 'Se cumplieron más de las que esperábamos: nos quedamos cortos al calcular, y eso también es un error.';
  if (g.juicio === 'debajo') return 'Se cumplieron menos de las que esperábamos, y la diferencia ya no parece mala suerte: aquí exageramos.';
  return Math.abs(d) < 0.01 ? 'Se cumplen casi tantas como decimos.' : `Se cumplieron un poco ${d < 0 ? 'menos' : 'más'} de las que esperábamos. Con estos partidos, esa diferencia todavía puede ser suerte.`;
}
const dijimos = (g) => h`dijimos <b class="num">${pct(g.dicho, 1)}</b> y pasó <b class="num">${pct(g.salio, 1)}</b>`;

// ── protagonista: un aro de 100 rayitas, una por jugada ──
const RAYAS = crudo(Array.from({ length: 100 }, (_, i) => `<path style="--i:${i};--m:${i < 50 ? i * 2 : (i - 50) * 2}%" class="${i < 50 ? 'a' : 'b'}" d="M130 9v21" transform="rotate(${(i + 0.5) * 3.6} 130 130)"/>`).join(''));
const aro = h`<div class="aro-cien" aria-hidden="true"><svg viewBox="0 0 260 260"><g class="rayas">${RAYAS}</g><path class="espera" d="M130 1v37"/></svg><p><b></b><span>se cumplieron</span></p></div>`;
function frente(caja, res) {
  const g = v.dep === 'todo' ? res.total : res.deportes.find((d) => d.clave === v.dep), hay = g.n > 0, s = res.sinTenis;
  caja.className = `frente ${v.dep === 'todo' ? '' : `campo dep-${v.dep}`}`;
  caja.querySelector('.lineas').innerHTML = v.dep === 'todo' ? '' : cancha(v.dep);
  caja.querySelector('h1').innerHTML = hay ? h`De cada 100 jugadas que dijimos<span class="solo-lector">, se cumplieron ${cien(g.salio)}. Esperábamos ${cien(g.dicho)}.</span>` : h`Todavía no hay partidos de ${DEPORTE[v.dep]?.toLowerCase()} cerrados`;
  caja.querySelector('.aro-cien').hidden = !hay;
  if (hay) {
    caja.querySelectorAll('.rayas path').forEach((r, i) => r.classList.toggle('va', i < cien(g.salio)));
    caja.querySelector('.espera').style.transform = `rotate(${cien(g.dicho) * 3.6}deg)`;
    caja.querySelector('.aro-cien b').textContent = cien(g.salio);
  }
  caja.querySelector('.dice').innerHTML = !hay ? h`<p>Apenas se juegue el primero, aquí queda lo que dijimos y lo que pasó.</p>` : h`<p class="esperaba"><i aria-hidden="true"></i>Esperábamos ${cien(g.dicho)}</p><p class="ver-r">${veredicto(g)}</p>
    ${v.dep === 'todo' && g.salio > g.dicho && s.n && s.salio < s.dicho ? h`<p>El tenis sube el promedio. En fútbol y básquet juntos ${dijimos(s)}.</p>` : ''}
    <p>${EN[v.dep]} ${dijimos(g)}, en ${son(g.n, 'partido', 'partidos')} desde el ${fecha(res.desde)}. Cuenta la jugada principal de cada partido.</p>`;
}

// ── tira de las últimas: para arriba si se cumplió, para abajo si no ──
function tira(caja, filas) {
  const xs = filas.filter((f) => f.estado === 'ganada' || f.estado === 'perdida').slice(0, caja.clientWidth >= 640 ? 60 : 40).reverse(), n = xs.length, g = xs.filter((f) => f.estado === 'ganada').length;
  caja.hidden = !n; if (!n) return;
  caja.innerHTML = h`<header><h2>${n === 1 ? 'La última' : `Las últimas ${n}`}</h2><p class="menor"><b class="num">${g}</b> se cumplieron, <b class="num">${n - g}</b> no</p></header>
    <div class="barras" role="slider" tabindex="0" aria-label="Últimas ${n} jugadas, de la más vieja a la más nueva" aria-valuemin="1" aria-valuemax="${n}" style="--n:${n}">${xs.map((f) => h`<i class="${f.estado}"></i>`)}</div>
    <div class="puntas menor"><span>${fecha(xs[0].inicio)}</span><span>${fecha(xs[n - 1].inicio)}</span></div><p class="lupa"></p>`;
  const b = caja.querySelector('.barras'), l = caja.querySelector('.lupa'); let sel = -1;
  const elige = (i) => { i = Math.max(0, Math.min(n - 1, i)); if (i === sel) return; b.children[sel]?.classList.remove('va'); b.children[sel = i].classList.add('va'); const f = xs[i];
    b.setAttribute('aria-valuenow', i + 1); b.setAttribute('aria-valuetext', `${f.texto}, dijimos ${pct(f.p)}, ${ESTADO[f.estado].toLowerCase()}`);
    l.innerHTML = h`<a href="#registro-${f.id}">${marca(f.estado)}<span><b>${f.texto}</b> <small>${duelo(f)}, ${fecha(f.inicio)}</small></span><span class="num">${pct(f.p)}</span></a>`; };
  const en = (e) => { const c = b.getBoundingClientRect(); elige(Math.floor(((e.clientX - c.left) / c.width) * n)); };
  b.addEventListener('pointerdown', en); b.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || e.buttons) en(e); });
  b.addEventListener('keydown', (e) => { const s = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, Home: -n, End: n }[e.key]; if (s) { e.preventDefault(); elige(sel + s); } else if (e.key === 'Enter') location.hash = `#registro-${xs[sel].id}`; });
  elige(n - 1);
}
const duelo = (f) => `${f.localCorto} vs ${f.visitanteCorto}`;

// ── ¿pasa lo que decimos?: rayita = lo que dijimos, franja = lo que cabe por suerte, punto = lo que pasó ──
const entre = (t) => (t.hasta === 100 ? `${t.desde} % o más` : t.desde ? `${t.desde} a ${t.hasta} %` : 'Menos de 50 %');
function escala(caja, cal) {
  const ts = cal?.[v.dep] ?? [], min = Math.min(0.4, ...ts.map((t) => Math.floor(t.salio * 10) / 10)), x = (p) => ((Math.max(min, Math.min(1, p)) - min) / (1 - min)) * 100;
  caja.hidden = !ts.length; if (!ts.length) return;
  const ejes = [min, 0.6, 0.8, 1];
  caja.innerHTML = h`<header><h2>¿Pasa lo que decimos?</h2></header><p>Si decimos 70 %, tiene que cumplirse unas 70 de cada 100 veces. Cuando el punto cae dentro de la franja, vamos bien.</p>
    <ul class="claves"><li><i class="k-punto"></i>Lo que pasó</li><li><i class="k-raya"></i>Lo que dijimos</li><li><i class="k-franja"></i>Lo que cabe por suerte</li></ul>
    <div class="graf"><div class="ejes" aria-hidden="true"><span class="via">${ejes.map((q) => h`<i style="left:${x(q)}%"><b class="num">${pct(q)}</b></i>`)}</span></div>
    ${ts.map((t) => { const a = x(t.dicho - 2 * t.error), b = x(t.dicho + 2 * t.error); return h`<button type="button" class="tramo ${t.juicio}" data-t="${t.desde}" aria-pressed="false"><span class="et"><b class="num">${entre(t)}</b><small class="num">${son(t.n, 'jugada', 'jugadas')}</small></span><span class="via" aria-hidden="true"><i class="franja" style="left:${a}%;width:${b - a}%"></i><i class="raya" style="left:${x(t.dicho)}%"></i><i class="punto-r" style="left:${x(t.salio)}%"></i></span><span class="val num"><span class="solo-lector">pasó </span>${pct(t.salio)}</span></button>`; })}</div>
    <p class="lee" role="status"></p>
    <details><summary>Ver los números</summary><div class="tabla"><table><thead><tr><th>Dijimos</th><th>Jugadas</th><th>Esperábamos</th><th>Se cumplieron</th></tr></thead><tbody>${ts.map((t) => h`<tr><th>${entre(t)}</th><td>${num(t.n)}</td><td>${num(t.esperadas, t.esperadas % 1 ? 1 : 0)}</td><td>${num(t.ganadas)}</td></tr>`)}</tbody></table></div></details>`;
  const lee = caja.querySelector('.lee'), pon = (t) => { for (const b of caja.querySelectorAll('.tramo')) b.setAttribute('aria-pressed', String(+b.dataset.t === t.desde));
    lee.innerHTML = h`${t.hasta === 100 ? 'Cuando dijimos 80 % o más' : t.desde ? h`Cuando dijimos entre ${t.desde} y ${t.hasta} %` : 'Cuando dijimos menos de 50 %'}, esperábamos que se cumplieran <b class="num">${num(Math.round(t.esperadas))}</b> de ${num(t.n)} y se cumplieron <b class="num">${num(t.ganadas)}</b>. ${{ pocas: 'Son muy pocas para sacar conclusiones.', cumple: 'Dentro de lo normal.', encima: 'Más de lo que cabe por suerte: ahí nos quedamos cortos.', debajo: 'Menos de lo que cabe por mala suerte: ahí exageramos.' }[t.juicio]}`; };
  for (const b of caja.querySelectorAll('.tramo')) { const t = ts.find((q) => q.desde === +b.dataset.t); b.addEventListener('click', () => pon(t)); b.addEventListener('focus', () => pon(t)); b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') pon(t); }); }
  pon(ts.find((t) => t.juicio === 'debajo') ?? ts.reduce((a, b) => (b.n > a.n ? b : a))); // primero lo que hay que corregir
}

// ── por liga ──
function ligas(caja, res) {
  const deps = v.dep === 'todo' ? DEPS : [v.dep], fila = (l) => h`<li><button type="button" data-liga="${l.clave}"><b>${l.nombre}</b><small class="num">${son(l.n, 'partido', 'partidos')}</small><span class="num">${pct(l.dicho)}</span><span class="num paso ${l.juicio}">${pct(l.salio)}</span></button></li>`;
  const de = (d) => res.ligas.filter((l) => l.deporte === d);
  caja.innerHTML = h`<header><h2>Liga por liga</h2></header><div class="grupos">${deps.map((d) => { const m = de(d).filter((l) => l.n >= POCAS), p = de(d).filter((l) => l.n < POCAS); return h`<div class="dep-${d}"><h3><i class="punto"></i>${DEPORTE[d]}${m.length ? h`<span aria-hidden="true">Dijimos</span><span aria-hidden="true">Pasó</span>` : ''}</h3>
    ${m.length ? h`<ul>${m.map(fila)}</ul>` : p.length ? '' : h`<p class="menor">Todavía no hay partidos cerrados.</p>`}${p.length ? h`<details><summary>${p.length === 1 ? 'Una liga' : `${p.length} ligas`} con menos de ${POCAS} partidos</summary><ul>${p.map(fila)}</ul></details>` : ''}</div>`; })}</div>`;
}

// ── con plata ──
const rango = ([a, b]) => { const w = (x) => `${x < 0 ? 'perder' : 'ganar'} ${plata(x)}`; return `desde ${w(a)} hasta ${w(b)}`; };
function conPlata(caja, c) {
  const deps = v.dep === 'todo' ? DEPS : [v.dep], hay = deps.filter((d) => c[d]), gana = hay.filter((d) => c[d].juicio === 'gana'), tope = Math.max(0.5, ...hay.flatMap((d) => (c[d].entre ?? [c[d].roi]).map(Math.abs))), x = (q) => 50 + (Math.max(-1, Math.min(1, q / tope)) * 46);
  caja.innerHTML = h`<header><h2>¿Y se gana plata con esto?</h2></header>
    <p class="grande">${!hay.length ? 'Todavía no hay jugadas cerradas con precio de Betano para hacer esta cuenta.' : gana.length ? `${gana.map((d) => EN[d]).join(' y ').replace(' y En', ' y en')} la ganancia ya no parece suerte. Lo que venga puede ser distinto.` : 'Hoy no podemos decir que con esto se le gane a la casa.'}</p>
    ${hay.length ? h`<p>Hicimos la cuenta con las jugadas que tenían precio de Betano: siempre lo mismo en cada una. Por cada ${plata(1)} apostados, esto habría pasado.</p>
    <div class="campos" style="--k:${deps.length}">${deps.map((d) => { const p = c[d]; return h`<article class="campo dep-${d}"><h3>${DEPORTE[d]}</h3>${p ? h`<p class="cifra num">${p.roi < 0 ? '−' : p.roi > 0 ? '+' : ''}${plata(p.roi)}</p>
      ${p.entre ? h`<div class="suerte" aria-hidden="true"><i class="banda" style="left:${x(p.entre[0])}%;width:${x(p.entre[1]) - x(p.entre[0])}%"></i><i class="cero"></i><i class="aqui" style="left:${x(p.roi)}%"></i><span>Perder</span><span>Ganar</span></div>` : ''}
      <p>${son(p.n, 'jugada', 'jugadas')} en ${son(p.partidos, 'partido', 'partidos')}: ${{ pocos: 'muy poquito para concluir.', suerte: 'todavía puede ser suerte.', gana: 'ya no parece suerte.', pierde: 'perder aquí ya no es mala suerte.' }[p.juicio]}${p.entre ? ` Lo real puede estar ${rango(p.entre)}.` : ''}</p>` : h`<p>Todavía no hay jugadas cerradas con precio de Betano.</p>`}</article>`; })}</div>` : ''}`;
}

// ── una por una ──
const fila = (f) => h`<li><a class="fila" href="#registro-${f.id}">${marca(f.estado)}<b class="t">${f.texto}</b><span class="p num"><span class="solo-lector">Dijimos </span>${pct(f.p)}</span><span class="j">${duelo(f)}${f.marcador ? h`<span class="num"> ${f.marcador}</span>` : ''}</span><span class="e ${f.estado}">${ESTADO[f.estado]}</span><span class="l dep-${f.deporte}"><i class="punto"></i>${f.ligaNombre}</span></a></li>`;
function agrega(lista, filas) {
  for (const f of filas) { const d = diaISO(f.inicio); let g = lista.lastElementChild; if (g?.dataset.dia !== d) { g = document.createElement('section'); g.dataset.dia = d; g.innerHTML = h`<h3>${dia(f.inicio)}</h3><ul></ul>`; lista.append(g); } g.lastElementChild.insertAdjacentHTML('beforeend', fila(f)); }
}

async function portada(el, param) {
  if (DEPS.includes(param)) { v.dep = param; v.volver = false; }
  const filtro = () => { const q = { deporte: v.dep === 'todo' ? '' : v.dep, ...v.lista }; return Object.values(q).some(Boolean) ? q : null; };
  const primeras = () => datos('registro', v.dep === 'todo' ? null : { deporte: v.dep });
  const [res, cal, pri] = await Promise.all([datos('resumen'), datos('calibracion').catch(() => null), primeras().catch(() => null)]);
  if (!res.total.n && !pri?.filas.length) {
    el.innerHTML = h`<div class="titular"><h1>Aquí va a quedar todo lo que digamos</h1><p>Anotamos cada jugada antes de que empiece el partido y la cerramos con el resultado, se cumpla o no. Todavía no hay ninguna cerrada.</p></div><p class="botones"><a class="boton" href="#hoy">Ver las jugadas de hoy</a><a class="boton suave" href="#rachas">Mirar las rachas</a></p>`;
    return;
  }
  el.innerHTML = h`<div class="cambia" role="group" aria-label="Deporte">${['todo', ...DEPS].map((d) => h`<button type="button" class="${d === 'todo' ? '' : `dep-${d}`}" data-dep="${d}" aria-pressed="${d === v.dep}">${DEPORTE[d] ?? 'Los tres'}</button>`)}</div>
    <section class="frente"><div class="lineas"></div><h1></h1>${aro}<div class="dice" aria-live="polite"></div></section>
    <section class="seccion tira" aria-label="Últimos resultados"></section>
    <section class="seccion escala"></section><section class="seccion ligas"></section><section class="seccion plata"></section>
    <section class="seccion comprueba"><header><h2>Así se comprueba</h2></header><div class="cuerpo"><p>Cada jugada tiene una huella: un código que sale de lo que dijimos, la hora y los equipos. Si cambiáramos una sola letra, saldría otro. Desde que empieza el partido ya no se mueve: anótala y compárala cuando termine.</p><p data-ultima></p></div></section>
    <section class="seccion lista"><header><h2>Una por una</h2><p class="menor num" data-cuantas></p></header>
      <div class="filtros" role="group" aria-label="Resultado">${[['', 'Todas'], ['ganada', 'Se cumplieron'], ['perdida', 'No se cumplieron'], ['nula', 'Anuladas'], ['pendiente', 'En juego']].map(([k, t]) => h`<button type="button" class="filtro" data-res="${k}">${t}</button>`)}</div>
      <div class="otros"><label class="campo"><span>Liga</span><select data-liga-sel></select></label><button type="button" class="llave" role="switch" data-todas><span>Incluir las otras jugadas de cada partido</span><i aria-hidden="true"></i></button></div>
      <div class="filas"></div><div class="mas-f" aria-live="polite"></div></section>`;
  const $ = (s) => el.querySelector(s), lista = $('.filas'), mas = $('.mas-f'); let turno = 0, cargando = false, seguidas = 0, vivo = true;

  function pie(error) {
    mas.innerHTML = error ? noCargo(error) : cargando ? h`<p class="menor">Cargando más jugadas…</p>` : v.sigue ? h`<button type="button" class="boton suave ancho" data-mas>Ver más jugadas</button>` : v.filas.length ? h`<p class="menor">Eso es todo lo que hay con este filtro.</p>`
      : h`<div class="vacio"><h3>Nada con este filtro</h3><p>${v.lista.resultado === 'pendiente' ? 'Ahora mismo no se está jugando ningún partido con jugada nuestra.' : v.lista.resultado === 'nula' ? 'Se anula cuando el partido se aplaza o queda justo en la línea: no cuenta ni a favor ni en contra.' : 'Prueba con otra liga u otro resultado.'}</p><button type="button" class="boton suave chico" data-limpia>Quitar filtros</button></div>`;
  }
  async function trae(nueva) {
    if (cargando && !nueva) return;
    const t = ++turno; cargando = true; if (nueva) { lista.classList.add('espera-l'); seguidas = 0; } else pie();
    try {
      const r = await datos('registro', nueva ? filtro() : { ...filtro(), desde: v.sigue }); if (t !== turno || !vivo) return;
      if (nueva) { v.filas = []; lista.replaceChildren(); } v.filas.push(...r.filas); v.sigue = r.sigue; agrega(lista, r.filas); seguidas++; cargando = false; pie();
    } catch (e) { if (t !== turno || !vivo) return; cargando = false; if (nueva) { v.filas = []; v.sigue = null; lista.replaceChildren(); } pie(e); }
    lista.classList.remove('espera-l');
  }
  const ve = new IntersectionObserver(([x]) => { if (x.isIntersecting && v.sigue && !cargando && seguidas < SEGUIDAS && !mas.querySelector('[data-reintenta]')) trae(); }, { rootMargin: '700px 0px' });
  function controles() {
    for (const b of el.querySelectorAll('[data-dep]')) b.setAttribute('aria-pressed', String(b.dataset.dep === v.dep));
    for (const b of el.querySelectorAll('[data-res]')) b.setAttribute('aria-pressed', String(b.dataset.res === v.lista.resultado));
    const ls = res.ligas.filter((l) => v.dep === 'todo' || l.deporte === v.dep); if (!ls.some((l) => l.clave === v.lista.liga)) v.lista.liga = '';
    $('[data-liga-sel]').innerHTML = h`<option value="">Todas las ligas</option>${ls.map((l) => h`<option value="${l.clave}">${l.nombre}</option>`)}`; $('[data-liga-sel]').value = v.lista.liga; $('[data-todas]').setAttribute('aria-checked', String(Boolean(v.lista.todas)));
    const g = v.lista.liga ? ls.find((l) => l.clave === v.lista.liga) : v.dep === 'todo' ? res.total : res.deportes.find((d) => d.clave === v.dep);
    $('[data-cuantas]').textContent = v.lista.todas || !g?.n ? '' : { '': `${son(g.n, 'jugada cerrada', 'jugadas cerradas')}`, ganada: son(g.ganadas, 'se cumplió', 'se cumplieron'), perdida: son(g.n - g.ganadas, 'no se cumplió', 'no se cumplieron') }[v.lista.resultado] ?? '';
  }
  const ultimas = (r) => { tira($('.tira'), r?.filas ?? []); const f = r?.filas[0]; $('[data-ultima]').innerHTML = f ? h`<a class="boton suave" href="#registro-${f.id}">Comprobar la última</a>` : ''; };
  function pinta() { frente($('.frente'), res); escala($('.escala'), cal); ligas($('.ligas'), res); conPlata($('.plata'), res.conCuota); controles(); }
  async function cambia(d) {
    if (d === v.dep) return; v.dep = d;
    // Al cambiar de deporte cambian las alturas de arriba: la sección que se está mirando se queda donde estaba.
    const s = [...el.querySelectorAll('section.frente,section.seccion')].find((x) => x.getBoundingClientRect().bottom > 140), y = s?.getBoundingClientRect().top;
    pinta(); ultimas(await primeras().catch(() => null)); if (!vivo) return;
    if (s && y < 0) scrollBy(0, s.getBoundingClientRect().top - y); trae(true);
  }
  const filtra = (c) => { Object.assign(v.lista, c); controles(); trae(true); };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.dep) cambia(b.dataset.dep); else if (b.dataset.res != null) filtra({ resultado: b.dataset.res }); else if ('limpia' in b.dataset) filtra({ resultado: '', liga: '', todas: '' });
    else if (b.dataset.liga) { filtra({ liga: b.dataset.liga }); $('.lista').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); $('[data-liga-sel]').focus({ preventScroll: true }); }
    else if ('todas' in b.dataset) filtra({ todas: v.lista.todas ? '' : '1' });
    else if ('mas' in b.dataset) { seguidas = 0; trae(); } else if ('reintenta' in b.dataset) trae(!v.filas.length);
  });
  $('[data-liga-sel]').addEventListener('change', (e) => filtra({ liga: e.target.value }));

  pinta(); ultimas(pri);
  if (v.volver && v.filas.length) { agrega(lista, v.filas); seguidas = SEGUIDAS; pie(); const y = v.y; requestAnimationFrame(() => scrollTo(0, y)); } else trae(true);
  ve.observe(mas); v.volver = false;
  const mira = () => { v.y = scrollY; }; addEventListener('scroll', mira, { passive: true });
  return () => { vivo = false; ve.disconnect(); removeEventListener('scroll', mira); v.volver = location.hash.startsWith('#registro-') && !DEPS.includes(location.hash.slice(10)); };
}

// ── una jugada ──
const antes = (f) => { const m = Math.round((Date.parse(f.inicio) - Date.parse(f.guardada)) / 6e4), hs = Math.floor(m / 60); return m <= 0 ? '' : m < 60 ? son(m, 'minuto', 'minutos') : hs < 48 ? son(hs, 'hora', 'horas') : `${Math.round(hs / 24)} días`; };
const dibujo = (x) => crudo(`<svg viewBox="0 0 88 88" aria-hidden="true">${[...x].map((c, i) => `<rect x="${(i % 8) * 11}" y="${Math.floor(i / 8) * 11}" width="10" height="10" rx="2.500" opacity="${(0.08 + (parseInt(c, 16) / 15) * 0.92).toFixed(2)}"/>`).join('')}</svg>`);
const enGrupos = (x) => x.match(/.{8}/g).join(' ');
async function ficha(el, param) {
  const m = /^([a-z0-9]{2,14}-(?:ls)?\d{1,12})-(\w{1,20})$/.exec(param), filas = m ? (await datos('registro', { partido: m[1] })).filas : [], f = filas.find((x) => x.mercado === m?.[2]);
  const vuelve = h`<a class="volver" href="#registro"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>Registro</a>`;
  if (!f) { el.innerHTML = h`${vuelve}<div class="titular"><h1>No encontramos esa jugada</h1><p>Puede que el enlace esté cortado o que el partido no haya empezado: aquí aparecen desde que arrancan.</p></div><p class="botones"><a class="boton" href="#registro">Ver todo el registro</a></p>`; return; }
  const otras = filas.filter((x) => x !== f), t = antes(f), sets = f.deporte === 'tenis' && f.marcador ? f.marcador.split(' ').map((s) => s.split('-')) : f.marcador ? [f.marcador.split('-')] : [];
  const lado = (i, n) => h`<tr><th scope="row">${n}</th>${sets.map((s) => h`<td class="num ${+s[i] > +s[1 - i] ? 'va' : ''}">${s[i]}</td>`)}</tr>`;
  el.innerHTML = h`${vuelve}<div class="ficha"><article class="pick"><header class="cartel campo dep-${f.deporte}">${cancha(f.deporte)}<p>${f.ligaNombre}, ${fecha(f.inicio)}, ${hora(f.inicio)}</p><h1>${f.texto}</h1><p class="gigante num">${cien(f.p)}<sup>%</sup></p><p>Eso dijimos. ${f.principal ? 'Era la jugada principal del partido.' : 'Era una de las otras jugadas del partido.'}</p></header>
      <div class="final"><p class="res ${f.estado}">${marca(f.estado)}${ESTADO[f.estado]}</p>${sets.length ? h`<table class="tablero"><caption class="solo-lector">Marcador</caption>${lado(0, f.local)}${lado(1, f.visitante)}</table>` : h`<p>${f.local} vs ${f.visitante}</p>`}
      ${f.motivo ? h`<p class="mudo">${f.motivo}.</p>` : f.estado === 'pendiente' ? h`<p class="mudo">Se cierra sola cuando acabe el partido. La huella de abajo ya no cambia.</p>` : ''}${f.betano ? h`<p>Betano la pagaba a <b class="num">${cuota(f.betano)}</b>. Para nosotros valía <b class="num">${cuota(f.vale)}</b>.</p>` : ''}
      <p><a class="boton suave" href="#partido-${f.partido}">Ver el partido</a></p></div></article>
    <div class="prueba"><section class="panel compruebalo"><h2>Compruébalo tú</h2><p>${t ? `La anotamos el ${fecha(f.guardada)} a las ${hora(f.guardada)}, ${t} antes de empezar. ` : ''}Con esto se hace la huella:</p><p class="sellado"></p>
        <div class="huellas"><figure><figcaption>La del registro</figcaption>${dibujo(f.sello)}<code>${enGrupos(f.sello)}</code></figure><figure><figcaption>La que acabas de calcular</figcaption><div class="mia"></div></figure></div><p class="fallo-h" role="status"></p>
        <button type="button" class="llave" role="switch" aria-checked="false"><span>Cámbiale un punto a lo que dijimos</span><i aria-hidden="true"></i></button>
        <p class="nota">La huella muestra que lo de arriba es exactamente lo que está guardado. Para probar que no lo cambiamos después, anótala cuando empiece el partido y compárala al final.</p></section>
      ${otras.length ? h`<section class="otras"><h2>Lo demás que dijimos de este partido</h2><ul>${otras.map(fila)}</ul></section>` : ''}</div></div>`;
  const $ = (s) => el.querySelector(s), tr = $('.llave');
  const comprueba = async () => {
    const mal = tr.getAttribute('aria-checked') === 'true', p = mal ? Math.round((f.p + (f.p > 0.98 ? -0.01 : 0.01)) * 1e4) / 1e4 : f.p, partes = textoSello(f, p).split('|');
    $('.sellado').innerHTML = partes.map((x, i) => (mal && i === partes.length - 1 ? h`<mark>${x}</mark>` : h`${x}`)).join('<i>|</i>');
    if (!globalThis.crypto?.subtle) { $('.mia').innerHTML = '<p class="menor">Este navegador no puede calcularla aquí.</p>'; return; }
    const x = await huella(partes.join('|')), ok = x === f.sello; $('.mia').innerHTML = h`${dibujo(x)}<code>${enGrupos(x)}</code>`;
    $('.fallo-h').className = `fallo-h ${ok ? 'ganada' : 'perdida'}`; $('.fallo-h').innerHTML = h`${marca(ok ? 'ganada' : 'perdida')}<b>${ok ? 'Son iguales: es lo que está guardado.' : mal ? 'Ya no son iguales: un solo punto y la huella es otra.' : 'No son iguales. Escríbenos: algo cambió.'}</b>`;
  };
  tr.addEventListener('click', () => { tr.setAttribute('aria-checked', String(tr.getAttribute('aria-checked') !== 'true')); comprueba(); });
  await comprueba();
  return () => { if (!/^#(registro$|partido-)/.test(location.hash)) v.volver = false; }; // se fue a otra cosa: el registro abre desde arriba
}

export default {
  titulo: (param) => (param && !DEPS.includes(param) ? 'Una jugada del registro' : 'Registro'),
  render: (el, { param }) => (param && !DEPS.includes(param) ? ficha(el, param) : portada(el, param)),
};
