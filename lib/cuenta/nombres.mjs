// Usuario, apodo y nombre: qué se acepta, nombres reservados e insultos. Sin red: lo usan lib/auth.mjs y perfil.mjs.
//   problemaUsername / problemaApodo / problemaNombre(valor ya limpio) → null si sirve, o el motivo para la persona.
// El filtro frena lo evidente (también con números, letras repetidas, tildes o separado) sin tocar palabras de todos los
// días: «computador», «Vergara», «cálculo», «Maricaro» o «Putumayo» pasan. Lo ambiguo (sapo, polla, perra) también pasa.

export const limpiaUsername = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');
export const limpiaTexto = (v) => (typeof v === 'string' ? v.normalize('NFKC').replace(/\s+/g, ' ').trim() : '');
export const avatarOk = (v) => typeof v === 'string' && /^a([1-9]|1[0-2])$/.test(v);

// ---------- cómo se compara ----------
// Tres lecturas del mismo texto: los números como letras (1 = i, 1 = l) y los números como separadores («culo123»).
const LETRA = { 0: 'o', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g', '@': 'a', $: 's', '!': 'i' };
function lecturas(texto) {
  const s = texto.normalize('NFKC').toLowerCase().replace(/ñ/g, 'ny').normalize('NFD').replace(/\p{M}/gu, '');
  return [...new Set([...['i', 'l'].map((uno) => s.replace(/[\d@$!]/g, (c) => (c === '1' ? uno : LETRA[c] ?? ' '))), s])].map((x) => x.split(/[^a-z]+/).filter(Boolean));
}
const unaVez = (s) => s.replace(/(.)\1+/g, '$1'); // «puuuta» → «puta»; los patrones van escritos sin letras dobles

// Se buscan dentro de cada palabra. Los (?<!…) y (?!…) son las palabras normales que las contienen.
const DENTRO = new RegExp([
  '(?<!com|dis|di|im|am|ca|ma|re)p[uv]t[ao]', // computador, disputa, diputado, imputado, amputado, Caputo, Maputo, reputación
  '(?<!en|con|di|al)[vb]erga(?!r|n|mo)', // envergadura, converga, diverga, alberga, Vergara, Vergaño, bergamota
  'mari[ck](?:a|as|on|ona|ones|ada)(?![a-z])', // Maricarmen, Maricaro
  '(?<!pe)[ck]ul(?:iao|iad[oa]|ead[oa])', // peculiar
  'jueput', 'malparid', 'malnacid', 'gonorea', 'pirob[oa]', 'care(?:chimb|pich|cul|verg|mond)', 'm[iy]erda', '[ck]abron', 'pendej', '(?:hu|gu|w)e[vb]on',
  'mama(?:gue[vb]|hue[vb]|verg|cul|bich)', '(?:chupa|lame|rompe|come)(?:cul|verg|pij|pich|pol)', '[ck]onch[ae](?:tu|su|de)', 'chinga(?!z)', 'pelotud', 'cacoro',
  'imbecil', 'idiota', 'estupid', 'subnormal', 'mongolic', 'retrasad', 'negrata', 'sudaca', 'violador', 'pedofil', 'pederast', 'porno', 'hitler',
  'fuck', 'bitch', 'ashole', 'pusy', 'whore',
].join('|'));
// Solo como palabra completa: casi todas viven dentro de otras (cálculo, Penélope, pijama, Dickinson).
const ENTERA = /^(?:(?:el|mi|tu|su)?[ck]ul(?:o|os|on|ona|ito|ote|azo)|penes?|pijas?|pichas?|tetas?|tetona|reput[ao]s?|p[uv]t(?:i[ctk]?[ao]s?|on|ona|ear)|vrga|hpta|jpta|hdp|mrda|vagina|semen|conyo|tarad[oa]|folar|folame|neonazis?|nazis?|cunt|slut|dick|penis)$/;
const CRUDO = /nigg(?:er|a)/; // sin quitar dobles: Níger y Nigeria son países

export function grosero(texto) {
  return lecturas(texto).some((palabras) => palabras.some((p, i) => {
    if (CRUDO.test(p) || DENTRO.test(unaVez(p)) || ENTERA.test(unaVez(p))) return true;
    // Partida en pedazos («pu ta», «c.u.l.o»): los pedazos seguidos tienen que dar justo la palabra.
    for (let j = i + 1, junta = p; j < palabras.length && junta.length < 16; j++) {
      junta += palabras[j];
      const u = unaVez(junta), m = u.length > 3 && u.match(DENTRO);
      if (m && m.index === 0 && u.length - m[0].length <= 2) return true;
      if (u.length > 3 && ENTERA.test(u)) return true;
    }
    return false;
  }));
}

// ---------- reservados: nadie se hace pasar por Oddsy, por su equipo ni por una casa ----------
const RESERVADOS = new Set(('admin root null undefined api www web app ayuda help support staff equipo team oficial official moderador moderator mod sistema system creador creator '
  + 'anonimo anonymous usuario username user invitado guest cuenta perfil entrar ranking gemas estrella premios contacto legal privacidad terminos seguridad security noreply info ventas stake bwin codere').split(' '));
const MARCA = /od[sz]y|betano|betplay|wplay|rushbet|coljuegos|(?<![a-z])(?:admin|soporte)/;
const reservado = (texto) => lecturas(texto).some((ps) => [ps.join(''), ...ps].some((p, i) => MARCA.test(unaVez(p)) || (i === 0 && RESERVADOS.has(p))));

// ---------- reglas ----------
const LARGO = /(?:\d[ ._-]*){7,}/; // un teléfono o una cédula: el usuario y el apodo los ven todos
export function problemaUsername(u) {
  if (!u) return 'Elige un usuario.';
  if (!/^[a-z0-9_]+$/.test(u)) return 'El usuario solo lleva letras sin tilde, números y guion bajo.';
  if (u.length < 3 || u.length > 20) return 'El usuario va de 3 a 20 caracteres.';
  if (!/[a-z]/.test(u)) return 'Ponle al menos una letra a tu usuario.';
  if (LARGO.test(u)) return 'No uses tu teléfono ni tu cédula: el usuario lo ven los demás.';
  if (reservado(u)) return 'Ese usuario está reservado. Elige otro.';
  if (grosero(u)) return 'Ese usuario puede ofender a alguien. Elige otro.';
  return null;
}
export function problemaApodo(a) {
  if (!a) return 'Escribe tu apodo.';
  if (a.length < 2 || a.length > 24) return 'El apodo va de 2 a 24 caracteres.';
  if (!/^[A-Za-zÀ-ÖØ-öø-ÿĀ-ſ0-9 ._'’-]+$/.test(a) || !/\p{L}/u.test(a)) return 'El apodo lleva letras, números y espacios.'; // sin emojis ni letras de otros alfabetos que se ven iguales
  if (LARGO.test(a) || /\.(?:com?|net|org|io|bet|app|me|tv|link|shop|xyz)(?![a-z])/i.test(a)) return 'No pongas teléfonos ni páginas web en el apodo: lo ven los demás.';
  if (reservado(a)) return 'Ese apodo está reservado. Elige otro.';
  if (grosero(a)) return 'Ese apodo puede ofender a alguien. Elige otro.';
  return null;
}
export function problemaNombre(n) {
  if (!n) return 'Escribe tu nombre.';
  if (n.length > 40) return 'El nombre va hasta 40 caracteres.';
  return /^\p{L}[\p{L}\p{M} .'’-]*$/u.test(n) ? null : 'Escribe tu nombre solo con letras.';
}

// Parecidos a uno que ya está en uso. Quien llama mira en la base cuáles siguen libres.
export function parecidos(u, azar = Math.random) {
  const b = u.replace(/_+$/, '').slice(0, 15), n = (d) => Math.floor((1 + azar() * 9) * 10 ** (d - 1));
  return [...new Set([`${b}_${n(1)}`, `${b}${n(2)}`, `soy_${b}`, `${b}_col`, `${b}${n(3)}`, `${b}_${n(2)}`, `${b}_${n(3)}`, `${b}${n(4)}`])].filter((x) => !problemaUsername(x));
}
