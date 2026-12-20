// Base de los reels: atmósfera, cierre con la marca, ayudas de animación y el seek que usa render.mjs.
// Cada reel define window.REEL = { duration, end: { at, btn, sub }, legalAt, sfx: [[t, 'whoosh'|'pop'|'tick'], ...], build(tl, H) }.
(() => {
  const R = window.REEL, D = R.duration;
  const root = document.getElementById('root');
  root.insertAdjacentHTML('afterbegin', `<div id="atmo"><div id="haze"></div><div class="beam" id="beam1"></div><div class="beam" id="beam2"></div><div id="dots"></div></div>`);
  root.insertAdjacentHTML('beforeend', `
    <div id="end" class="scene clip" data-start="${R.end.at}" data-duration="${D - R.end.at + 1}"><div class="cam" id="end-cam">
      <div id="end-ring"></div>
      <div id="end-logo" class="col">oddsy <b>bet</b></div>
      <div id="end-btn"><span>${R.end.btn}</span><i class="sh" id="end-sh"></i></div>
      <div id="end-sub" class="col">${R.end.sub}</div>
    </div></div>
    <div id="flash"></div>
    <div id="handle">@oddsybet_co</div>
    <div id="legal" class="clip" data-start="${R.legalAt ?? R.end.at}" data-duration="${D}">+18 · Oddsy no es una casa de apuestas<br>Juega con responsabilidad</div>
    <div id="vignette"></div><div id="grain"></div>`);

  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const dots = document.getElementById('dots'), DOTS = [];
  for (let i = 0; i < 34; i++) {
    const d = document.createElement('div'); d.className = 'dot'; const s = 4 + rnd() * 10;
    Object.assign(d.style, { width: s + 'px', height: s + 'px', left: rnd() * 1080 + 'px', top: 300 + rnd() * 1500 + 'px', opacity: (0.15 + rnd() * 0.5).toFixed(2) });
    dots.appendChild(d); DOTS.push([d, 60 + rnd() * 160, (rnd() - 0.5) * 80]);
  }

  const tl = gsap.timeline({ paused: true });
  const E = { arrive: 'expo.out', cam: 'power2.inOut', out: 'power3.in' };
  const H = {
    E,
    // palabras que entran desenfocadas, una tras otra
    words: (sel, t, st = 0.07) => tl.fromTo(sel, { opacity: 0, filter: 'blur(10px)', y: 24 }, { opacity: 1, filter: 'blur(0px)', y: 0, duration: 0.22, ease: 'power4.out', stagger: st }, t),
    pop: (sel, t, from = 1.8) => tl.fromTo(sel, { opacity: 0, scale: from, filter: 'blur(18px)' }, { opacity: 1, scale: 1, filter: 'blur(0px)', duration: 0.26, ease: E.arrive }, t),
    rise: (sel, t, y = 60) => tl.fromTo(sel, { opacity: 0, y, filter: 'blur(10px)' }, { opacity: 1, y: 0, filter: 'blur(0px)', duration: 0.32, ease: E.arrive }, t),
    shine: (sel, t, d = 0.7) => tl.fromTo(sel, { backgroundPosition: '100% 0' }, { backgroundPosition: '0% 0', duration: d, ease: 'power2.inOut' }, t),
    flash: (t, o = 0.6) => tl.fromTo('#flash', { opacity: 0 }, { keyframes: [{ opacity: o, duration: 0.04, ease: 'none' }, { opacity: 0, duration: 0.3, ease: 'power2.out' }], immediateRender: false }, t),
    // golpe de cámara al entrar una escena
    punch: (cam, t) => {
      tl.fromTo(cam, { scale: 1.16, transformOrigin: '50% 35%' }, { scale: 1, duration: 0.45, ease: 'expo.out' }, t);
      tl.fromTo(cam, { x: 0, y: 0 }, { keyframes: [{ x: -16, y: 9, duration: 0.04 }, { x: 12, y: -10, duration: 0.04 }, { x: -7, y: 5, duration: 0.04 }, { x: 0, y: 0, duration: 0.05 }], immediateRender: false }, t + 0.02);
    },
    // salida de escena: se acerca y se desenfoca
    out: (cam, t) => tl.to(cam, { scale: 1.5, opacity: 0, filter: 'blur(18px)', duration: 0.22, ease: E.out }, t),
    drift: (cam, t, d) => tl.to(cam, { scale: 1.05, duration: d, ease: 'none', transformOrigin: '50% 40%' }, t),
    count: (el, from, to, t, d, fmt) => { const o = { n: from }; tl.to(o, { n: to, duration: d, ease: 'power3.out', onUpdate: () => { document.querySelector(el).textContent = fmt(o.n); } }, t); },
  };

  // Atmósfera continua
  tl.fromTo('#beam1', { rotation: -16 }, { rotation: 12, duration: D, ease: 'sine.inOut' }, 0);
  tl.fromTo('#beam2', { rotation: 16 }, { rotation: -12, duration: D, ease: 'sine.inOut' }, 0);
  tl.fromTo('#haze', { x: 0, scale: 1 }, { x: -60, scale: 1.15, duration: D, ease: 'none' }, 0);
  DOTS.forEach(([d, up, dx]) => tl.fromTo(d, { y: 0, x: 0 }, { y: -up * 2.55, x: dx, duration: D, ease: 'none' }, 0));
  tl.to({}, { duration: D, onUpdate() { const f = Math.floor(this.time() * 24); document.getElementById('grain').style.transform = `translate(${(f * 37) % 100 - 50}px, ${(f * 61) % 100 - 50}px)`; } }, 0);

  R.build(tl, H);

  // Cierre
  const a = R.end.at;
  H.flash(a - 0.05);
  tl.fromTo('#end-ring', { scale: 0, rotation: -180 }, { scale: 1, rotation: 0, duration: 0.6, ease: 'back.out(1.6)' }, a);
  tl.to('#end-ring', { rotation: 160, duration: D - a, ease: 'none' }, a + 0.6);
  tl.fromTo('#end-logo', { opacity: 0, y: 40, filter: 'blur(14px)' }, { opacity: 1, y: 0, filter: 'blur(0px)', duration: 0.4, ease: E.arrive }, a + 0.15);
  tl.fromTo('#end-btn', { scale: 0.4, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.4, ease: 'back.out(1.8)' }, a + 0.35);
  tl.fromTo('#end-sh', { x: -160 }, { x: 900, duration: 0.7, ease: 'power2.inOut' }, a + 0.8);
  H.words('#end-sub', a + 0.6, 0);
  tl.fromTo('#end-cam', { scale: 1.06 }, { scale: 1, duration: D - a, ease: 'power2.out' }, a);
  tl.fromTo('#legal', { opacity: 0 }, { opacity: 1, duration: 0.2 }, R.legalAt ?? a);
  tl.fromTo('#handle', { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0.6);
  tl.to({}, { duration: 0.01 }, D);

  const clips = [...document.querySelectorAll('.clip')];
  window.__hfSeek = (t) => {
    clips.forEach((el) => { const s = +el.dataset.start, d = +el.dataset.duration; el.style.visibility = t >= s && t < s + d ? 'visible' : 'hidden'; });
    tl.seek(t, false);
  };
  root.dataset.duration = D;
  window.__sfx = R.sfx || [];
  window.__hfSeek(0);
})();
