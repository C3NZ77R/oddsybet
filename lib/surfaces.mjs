// Superficie de un torneo de tenis por tabla explícita (torneo o sede → dura, arcilla o hierba). Ni ESPN ni LiveScore la
// traen y las regex de lib/tennis.mjs y lib/challenger.mjs fallan con los nombres de patrocinador («Nordea Open», «Boss
// Open») y con las sedes que llevan otra dentro («Centurion» lleva «rio», «Tunisia» lleva «tunis»). La tabla se consulta
// antes que las regex y cubre todos los nombres de data/*.json (test/surfaces.test.mjs lo comprueba); un torneo nuevo
// que no esté aquí cae en las regex, como antes.
// shortcut: la tabla se mantiene a mano; cambiar si aparece una fuente con la superficie.

// Sin acentos, en minúsculas y solo letras y números: «Libéma Open» = «Libema Open», «Saint-Malo» = «Saint Malo».
export const normName = (s = '') => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// El torneo sin la etapa: «Halle Open: Qualification», «China Open, Qualification», «WTA Finals: Group A».
const baseName = (s) => String(s).replace(/\s*[:,]\s*qualification\s*$/i, '').split(':')[0];
// La sede de un nombre de LiveScore: «Lima 2, Peru» → «lima»; «Hersonissos 5» → «hersonissos».
const cityOf = (s) => normName(baseName(s).split(',')[0]).replace(/( \d+)+$/, '');

// Sede que cambia de superficie con el mes: by(resto, { superficie: [meses] }).
const by = (rest, months) => ({ rest, months });
const INDOOR = [10, 11, 12, 1, 2]; // de octubre a febrero se juega bajo techo

const list = (s) => s.split('|').map((x) => x.trim()).filter(Boolean);
function table({ hard = '', clay = '', grass = '', mixed = {} }) {
  const t = new Map();
  for (const [surface, names] of [['hard', hard], ['clay', clay], ['grass', grass]]) for (const n of list(names)) t.set(normName(n), surface);
  for (const [n, rule] of Object.entries(mixed)) t.set(normName(n), rule);
  return t;
}

// ---------- torneos (nombre exacto, de ESPN y de LiveScore) ----------
const ATP = table({
  hard: `Abierto Mexicano Telcel presentado por HSBC|ABN Amro Open|Adelaide International|AITO Hangzhou Open|Almaty Open|ASB Classic|Australian Open
    |Bank of China Hong Kong Tennis Open|BNP Paribas Fortis European Open|BNP Paribas Open|Brisbane International presented by ANZ|Bybit Stockholm Open
    |Chengdu Open|China Open|Cincinnati Open|Delray Beach Open|Dubai Duty Free Tennis Championships|Erste Bank Open|Grand Prix Auvergne-Rhône-Alpes
    |Hangzhou Open|Kinoshita Group Japan Open Tennis Championships|Miami Open presented by Itau|Mifel Tennis Open by Telcel Oppo|Moselle Open
    |Mubadala DC Open|National Bank Open presented by Rogers|Nexo Dallas Open|Next Gen ATP Finals presented by PIF|Nitto ATP Finals|Open Occitanie
    |Qatar ExxonMobil Open|Rolex Paris Masters|Rolex Shanghai Masters|Swiss Indoors Basel|US Open|Vanda Pharmaceuticals Hellenic Championship
    |Winston-Salem Open
    |ASB Classic (Auckland)|ATP Finals|ATP World Tour Finals|ATP World Tour Finals Doubles|Brisbane International|Canadian Open|Cincinnati|Dallas Open
    |Dubai Tennis Championships|Erste Bank Open (Vienna)|European Open (Antwerp)|Hellenic Championship|Hong Kong Open|Indian Wells Masters
    |Japan Open (Tokyo)|Laver Cup|Los Cabos Open|Mexican Open (Acapulco)|Miami Open|Moselle Open (Metz)|Open Sud de France (Montpellier)|Paris Masters
    |Qatar Open (Doha)|Rotterdam Open|Shanghai Rolex Masters|Stockholm Open`,
  clay: `Barcelona Open Banc Sabadell|BCI Seguros Chile Open|Bitpanda Hamburg Open|BMW Open by Bitpanda|EFG Swiss Open Gstaad
    |Fayez Sarofim & Co. U.S. Men's Clay Court Championship|Generali Open|Gonet Geneva Open|Grand Prix Hassan II|IEB+ Argentina Open
    |Internazionali BNL d'Italia|Millennium Estoril Open|Mutua Madrid Open|Nordea Open|Plava Laguna Croatia Open Umag|Rio Open presented by Claro
    |Roland Garros|Rolex Monte-Carlo Masters|Tiriac Open presented by UniCredit Bank
    |Argentina Open|Barcelona Open|Bavarian International Tennis Championships|Chile Open (Santiago)|Croatia Open (Umag)|Estoril Open
    |Generali Open (Kitzbuhel)|Geneva Open|Grand Prix Hassan II (Marrakesh)|Hamburg European Open|Internazionali BNL d'Italia (Rome)|Madrid Open
    |Monte-Carlo Masters|Rio Open|Swedish Open|Swiss Open (Gstaad)|US Men's Clay Court Championships|French Open`,
  grass: `Boss Open|HSBC Championships|Lexus Eastbourne Open|Libéma Open|Terra Wortmann Open|Vanda Pharmaceuticals Mallorca Championships|Wimbledon
    |Eastbourne International|Eastbourne Open|Halle Open|Mallorca Championships|Queen's Club Championships (London)|Stuttgart Open`,
  // El ATP de Lyon era de arcilla en mayo; el de octubre es bajo techo.
  mixed: { 'Lyon Open': by('hard', { clay: [5] }) },
});

const WTA = table({
  hard: `125 Jinan Open|125 Philippine Women's Open|Abierto GNP Seguros|Abierto Tampico|Adelaide International|ASB Classic|ATX Open|Austin 125
    |Austin 125 2|Australian Open|BNP Paribas Open|Brisbane International presented by ANZ|Caldas da Rainha Ladies Open|Cancun Tennis Open
    |Changsha Open|Chennai Open|China Open|Cincinnati Open|Delta Motors Tolentino Open|Dow Tennis Classic|Dubai Duty Free Tennis Championships
    |Ennoble Care Philly Open|Eupago Porto Open|FAGE WTA Finals Indian Wells|Figueira Da Foz Ladies Open|Guadalajara 125 Open
    |Guadalajara Open presentado por Santander|Guangzhou Open|Hobart International|Huzhou Open|Jiangxi Open|Jingshan Tennis Open
    |Kinoshita Group Japan Open|Korea Open|L&T Maha Open|Livesport Prague Open|Mérida Open|Miami Open presented by Itau
    |Mubadala Abu Dhabi Open presented by Abu Dhabi Sports Council|Mubadala Citi DC Open|Ningbo Open|Odlum Brown VanOpen|Oeiras 1 Jamor Indoor
    |Oeiras 2 Jamor Indoor|Omnium Banque Nationale présenté par Rogers|Open Angers Loire Trélazé|Open Arena Les Sables d'Olonne|Open BLS de Limoges
    |Ostrava Open|Prudential Hong Kong Tennis Open|Puerto Vallarta Open|Qatar Ladies Open|RoveretOpen Città della Pace|Samsun Open
    |Singapore Tennis Open|SP Open|Suzhou Open|Tennis in the Land powered by Rocket|The Memphis Classic|Toray Pan Pacific Open Tennis
    |Transylvania Open powered by Kaufland|Turk Telekom Ankara Open|US Open|Valle D'Aosta Ladies Open|Warsaw T-Mobile Polish Open
    |Workday Canberra International|Wuhan Open
    |Abu Dhabi Open|Adelaide International 1|ASB Classic (Auckland)|Austin Open|Brisbane International|Canadian Open|Cincinnati
    |Dubai Tennis Championships|Guadalajara Open Akron|Indian Wells Masters|Japan Open|Korea Open, Seoul|Merida Open Akron|Miami Open|Monterrey Open
    |Mubadala DC Open|Pan Pacific Open (Tokyo)|Prague Open|Qatar Open|Sao Paulo Open|Singapore Open|Transylvania Open (Cluj-Napoca)|WTA Manila
    |WTA Finals|WTA Finals Doubles|WTA Finals, Serena Williams Group|WTA Finals, Stefanie Graf Group|Final Stage, Singles|Final Stage, Doubles`,
  clay: `ATIK Antalya Open|ATV Bancomat Tennis Open|BBVA Open Internacional De Valencia|Catalonia Open Solgironès|Citta di Grado Tennis Cup
    |Copa Colsanitas Colsubsidio|Credit One Charleston Open|Engie Open presented by MundoTênis Tours|Generali Open Ladies Kitzbühel|Grand Est Open 88
    |Grand Prix Open Villa de Madrid by Silverway|Grand Prix Son Altesse Royale La Princesse Lalla Meryem|IEB+ Argentina Open
    |Internationaux de Strasbourg presented by Mammotion|Internazionali BNL d'Italia|Internazionali di Calabria|Internazionali Femminili Di Brescia
    |Istanbul Open|L'Open 35 de Saint Malo|Lisboa Belem Open|LP Open by IND|Makarska Open|Megasaray Hotels Open 1|Megasaray Hotels Open 2
    |Megasaray Hotels Open 3|Montreux Nestlé Open|MSC Hamburg Ladies Open|Mutua Madrid Open|Nordea Open|Oeiras Jamor Ladies Open|Oeiras Open CETO
    |Open Capfinances Rouen Métropole|Open delle Puglie Trofeo|Open Internacional de San Sebastian|Open Solgironès|Palermo Ladies Open
    |Parma Ladies Open presented by Iren|Porsche Tennis Grand Prix|Quito Open|Reto Win Tennis Cali Open|Roland Garros|Trophée Clarins
    |Tucumán Open by McDonald's|Unicredit Iasi Open|Zavarovalnica Triglav Ljubljana|Vanda Pharmaceuticals Mallorca Women's Championships
    |Charleston Open|Copa Colsanitas (Bogota)|GP SAR La Princesse Lalla Meryem|Hamburg European Open|Iasi Open|Internationaux de Strasbourg
    |Internazionali BNL d'Italia (Rome)|Madrid Open|Madrid WTA Challenger|Rouen Open|Stuttgart Open|French Open`,
  grass: `Bad Homburg Open powered by Solarwatt|Cerity Partners Hall of Fame Open for the Van Alen Cup Presented by the Margaret Fund
    |Lexus Birmingham Open|Lexus Eastbourne Open|Lexus Ilkley Open|Lexus Nottingham Open|Libéma Open|The HSBC Championships
    |VANDA Pharmaceuticals Berlin Tennis Open|Wimbledon
    |Bad Homburg Open|Eastbourne Open|German Open, Berlin|HSBC Championships|Nottingham Open`,
  // Linz era bajo techo en invierno; desde 2026 va en abril y en arcilla.
  mixed: { 'Upper Austria Ladies Linz': by('hard', { clay: [4] }) },
});

// ---------- sedes de LiveScore (Challenger de hombres; WTA y WTA 125 de mujeres) ----------
const SEDES_MEN = table({
  hard: `Abidjan|Astana|Athens|Baton Rouge|Bengaluru|Bergamo|Bloomfield Hills|Brest|Brisbane|Brisbane Challenger|Brownsburg|Busan|Canberra|Cancun|Cary|Cassis|Champaign
    |Charlottesville|Chennai|Cherbourg|Cleveland|Columbus|Drummondville|Fort Worth|Glasgow|Granby|Guangzhou|Gwangju|Helsinki|Hersonissos|Islamabad
    |Istanbul|Jinan|Jingshan|Jiujiang|Knoxville|Kobe|Koblenz|Kozerki|Lexington|Lille|Lincoln|Little Rock|Lugano|Manacor|Manama|Matsuyama|Metepec|Metz
    |Miyazaki|Monastir|Morelia|Morelos|Mouilleron-Le-Captif|New Delhi|Ningbo|Nonthaburi|Noumea|Olbia|Orleans|Pau|Phan Thiet|Phoenix|Playford|Porto
    |Pozoblanco|Pune|Quebec City|Quimper|Rennes|Roanne|Samsun|San Diego|Segovia|Seoul|Shanghai|Sioux Falls|Soma Bay|South Africa|St. Brieuc|St. Tropez
    |Sydney|Taipei|Temuco|Tenerife|Thionville|Tiburon|Tyler|Vancouver|Villena|Winnipeg|Wuning|Wuxi|Yokkaichi|Yokohama|Zhangjiagang`,
  clay: `Aix en Provence|Antofagasta|Asuncion|Augsburg|Barletta|Bogota|Bonn|Bordeaux|Braga|Brasov|Braunschweig|Brazzaville|Bucharest|Buenos Aires
    |Bunschoten|Cagliari|Cali|Campinas|Como|Concepcion|Cordenons|Cordoba|Curitiba|Florianopolis|Francavilla|Genoa|Guayaquil|Hagen|Heilbronn|Iasi
    |Itajai|Kigali|Liberec|Lima|Lisbon|Maia|Mauthausen|Mexico City|Milan|Montemar|Montevideo|Monza|Murcia|Naples|Ostrava|Parma|Perugia|Piracicaba
    |Plovdiv|Poznan|Prague|Prostejov|Quito|Rome|Rosario Challenger|Royan|San Luis Potosi|San Marino|Santa Cruz|Santiago|Santos|Sao Leopoldo|Sarasota
    |Savannah|Seville|Shymkent|Slovakia|Split|Szczecin|Tallahassee|Tampere|Tigre|Todi|Trieste|Troyes|Tucuman|Tulln|Tunis|Valencia|Vicenza|Villa Maria
    |Zadar|Zagreb|Zug`,
  grass: 'Birmingham|Ilkley',
  mixed: {
    Bratislava: by('clay', { hard: INDOOR }), // junio en arcilla; el de noviembre, bajo techo
    Lyon: by('clay', { hard: INDOOR }),
    Oeiras: by('clay', { hard: INDOOR }), // los de enero y febrero son los «Indoor» del Jamor
    Nottingham: by('hard', { grass: [6, 7] }), // el de enero es bajo techo
    'Newport Beach': by('hard', { grass: [7] }), // en julio es el Hall of Fame Open de Newport (Rhode Island), no el de California
  },
});

const SEDES_WOMEN = table({
  hard: `Angers|Ankara|Austin|Caldas da Rainha|Canberra|Courmayeur|Figueira Da Foz|Huzhou|Jingshan|Jiujiang|Les Sables d'Olonne|Limoges|Midland|Mumbai
    |Philadelphia|Porto|Rovereto|Samsun|Suzhou|Tolentino|Vancouver|Warsaw`,
  clay: `Antalya|Bastad|Brescia|Buenos Aires|Cali|Colina|Contrexeville|Istanbul|Kitzbuehel|La Bisbal|Lisbon|Ljubljana|Makarska|Montreux|Palermo|Paris
    |Parma|Quito|Rome|Saint-Malo|Tucuman|Valencia`,
  grass: 'Birmingham|Ilkley',
  mixed: {
    Mallorca: by('clay', { grass: [6] }), // el WTA 125 de octubre es en arcilla
    Oeiras: by('clay', { hard: INDOOR }),
    'Newport Beach': by('hard', { grass: [7] }),
  },
});

// ---------- palabras de patrocinador o de torneo (por si cambia el resto del nombre de un año a otro) ----------
const words = (o) => Object.entries(o).flatMap(([surface, names]) => list(names).map((n) => [` ${normName(n)} `, surface]));
const WORDS = {
  atp: words({
    // La segunda línea: nombres de 2018 a 2024 (para cuando se rehaga data/atp-elo.json; hoy sus filas no traen el torneo).
    clay: `Chile Open|BMW Open|Bavarian International|Clay Court|Generali Open|Hassan II|Argentina Open|Nordea Open|Swedish Open|Tiriac Open
      |Cordoba Open|Brasil Open|Hungarian Open|Open Parc Auvergne|Serbia Open|Sardegna Open|Andalucia Open|Emilia Romagna Open|Belgrade Open`,
    grass: `Boss Open|HSBC Championships|Libema Open|Terra Wortmann|Hall of Fame Open
      |Gerry Weber Open|Noventi Open|Fever Tree Championships|cinch Championships|MercedesCup|Mercedes Cup|Nature Valley International|Viking International|Rothesay International`,
  }),
  wta: words({
    clay: 'Megasaray|Nordea Open|Saint Malo|Solgirones|Argentina Open|LP Open by IND|Grand Est Open|Open delle Puglie|Lalla Meryem',
    grass: 'Libema Open|Hall of Fame Open',
  }),
};

// Dudosos: nombres de data/*.json cuya superficie no se pudo confirmar. No están en la tabla: salen como antes (por las
// regex; entre paréntesis, lo que dan hoy). Se listan para que el test de cobertura los conozca y para revisarlos.
export const DUDOSOS = {
  atp: [],
  wta: list(`Adana Open|Angola Ladies Open|Axeria Open 2026 powered by Intaro Sport|Curitiba Open|DIRECTV Open Presentado por Compesar|Dubrovnik Open
    |Enka Open|Kia Open|Memorial Eugenio Fontana|Queretaro Open|Río Ladies Open by MundoTênis Tours|Vanda Pharmaceuticals Athens Open|Athens Open
    |Billie Jean King Cup`), // todos dura
  men: list(`Alicante, Spain|Brasilia, Brazil|Hamburg, Germany|La Paz, Bolivia|La Paz 2, Bolivia|Porto 2, Portugal|Rio de Janeiro, Brazil
    |Sao Paulo, Brazil
    |Ankara, Turkey|Bari, Italy|Biella, Italy|Blumenau, Brazil|Bucaramanga, Colombia|Catania, Italy|Cattolica, Italy|Cervia, Italy|Cesenatico, Italy
    |Chisinau, Moldova|Chisinau 2, Moldova|Copenhagen, Denmark|Costa do Sauipe, Brazil|Dublin, Ireland|Florence, Italy|Guanzate, Italy
    |Kingston, Jamaica|Kingston 2, Jamacia|Liege, Belgium|Menorca, Spain|Next Gen ATP Finals
    |Palermo, Italy|Roehampton, England|Roehampton 2, England|San Salvador, El Salvador|Santo Domingo, Dominican Republic|Sion, Switzerland
    |Italy, Taranto|Targu Mures|Trnava, Slovakia|Trnava 2, Slovakia|Davis Cup`), // las dos primeras líneas, arcilla; el resto, dura
  women: list(`Barranquilla, Colombia|Istanbul 2
    |Adana, Turkiye|Curitiba, Brazil|Dubrovnik|Luanda, Angola|Modena|Queretaro, Mexico|Sopo, Colombia|Targu Mures, Romania`), // la primera línea, arcilla; el resto, dura
};
const DOUBT = Object.fromEntries(Object.entries(DUDOSOS).map(([k, v]) => [k, new Set(v.map(normName))]));

const monthOf = (date) => (date ? Number(String(date).slice(5, 7)) || null : null);
const pick = (rule, month) => (typeof rule === 'string' ? rule
  : Object.entries(rule.months).find(([, ms]) => ms.includes(month))?.[0] ?? rule.rest);

// Superficie de la tabla o null (no está: que decidan las regex). tour: 'atp' | 'wta'. date: ISO del partido, para las
// sedes que cambian con el mes (sin fecha vale la habitual). sedes: el nombre viene de LiveScore y puede ser una sede
// («Lima 2, Peru»).
export function tableSurface(name, tour = 'atp', date = null, { sedes = false } = {}) {
  if (!name) return null;
  const wta = tour === 'wta';
  const key = normName(baseName(name));
  if (!key) return null;
  const month = monthOf(date);
  if (sedes) {
    if (DOUBT[wta ? 'women' : 'men'].has(key)) return null;
    const hit = (wta ? SEDES_WOMEN : SEDES_MEN).get(key) ?? (wta ? WTA : ATP).get(key) ?? (wta ? SEDES_WOMEN : SEDES_MEN).get(cityOf(name));
    if (hit) return pick(hit, month);
  } else {
    if (DOUBT[wta ? 'wta' : 'atp'].has(key)) return null;
    const hit = (wta ? WTA : ATP).get(key);
    if (hit) return pick(hit, month);
  }
  const padded = ` ${key} `;
  return WORDS[wta ? 'wta' : 'atp'].find(([w]) => padded.includes(w))?.[1] ?? null;
}

// ¿El nombre está clasificado (tabla o dudoso)? Para el test de cobertura de data/*.json.
export function known(name, tour = 'atp', { sedes = false } = {}) {
  const key = normName(baseName(name));
  const wta = tour === 'wta';
  const doubt = sedes ? [DOUBT[wta ? 'women' : 'men'], DOUBT[wta ? 'wta' : 'atp']] : [DOUBT[wta ? 'wta' : 'atp']];
  return doubt.some((d) => d.has(key)) || tableSurface(name, tour, null, { sedes }) != null;
}
