// Ligas soportadas. Lo comparten el servidor (validación y rutas de ESPN) y el navegador.
// sport = deporte en las URL de ESPN y clave de STATS (public/stats.js); espn = liga en ESPN (en tenis, el circuito: con
// él hay ranking y ficha de jugador; null = la liga viene de LiveScore).
export const LEAGUES = [
  { id: 'nba', title: 'NBA', sport: 'basketball', espn: 'nba' },
  { id: 'wnba', title: 'WNBA', sport: 'basketball', espn: 'wnba' },
  { id: 'laliga', title: 'LaLiga', sport: 'soccer', espn: 'esp.1' },
  { id: 'epl', title: 'Premier League', sport: 'soccer', espn: 'eng.1' },
  { id: 'ucl', title: 'Champions', sport: 'soccer', espn: 'uefa.champions' },
  { id: 'libertadores', title: 'Libertadores', sport: 'soccer', espn: 'conmebol.libertadores' },
  { id: 'colombia', title: 'Liga BetPlay', sport: 'soccer', espn: 'col.1' },
  { id: 'atp', title: 'ATP', sport: 'tennis', espn: 'atp' },
  { id: 'challenger', title: 'Challenger', sport: 'tennis', espn: null }, // de LiveScore (lib/challenger.mjs): ESPN no lo cubre
  // Las ligas nuevas van al final: el relleno del registro de picks guarda la posición de la liga en esta lista.
  { id: 'wta', title: 'WTA', sport: 'tennis', espn: 'wta' },
  { id: 'wta125', title: 'WTA 125', sport: 'tennis', espn: null }, // de LiveScore también: ESPN lo mezcla con el WTA sin marcarlo
  // De ESPN, mismo camino que las demás de fútbol (lib/espn.mjs). Las copas solo traen sus propios partidos: un equipo
  // que no juega en la liga asociada entra con el prior de categoría inferior (OUTSIDER en lib/pool.mjs). with: ligas cuyos resultados
  // también alimentan los ratings (los ids de equipo de ESPN son los mismos en la liga y en la copa del país).
  { id: 'copadelrey', title: 'Copa del Rey', sport: 'soccer', espn: 'esp.copa_del_rey', with: ['laliga'] },
  { id: 'copacolombia', title: 'Copa Colombia', sport: 'soccer', espn: 'col.copa', with: ['colombia'] },
  // Europa League: con las cinco ligas grandes y la fuerza de cada una estimada en los cruces (lib/pool.mjs). En Champions,
  // Libertadores y Sudamericana la misma fusión no mejoró fuera de muestra: van sin with.
  { id: 'europa', title: 'Europa League', sport: 'soccer', espn: 'uefa.europa', with: ['laliga', 'epl', 'seriea', 'bundesliga', 'ligue1'] },
  { id: 'sudamericana', title: 'Sudamericana', sport: 'soccer', espn: 'conmebol.sudamericana' },
  { id: 'seriea', title: 'Serie A', sport: 'soccer', espn: 'ita.1' },
  { id: 'bundesliga', title: 'Bundesliga', sport: 'soccer', espn: 'ger.1' },
  { id: 'ligue1', title: 'Ligue 1', sport: 'soccer', espn: 'fra.1' },
  // De la API pública de la Euroleague (lib/euroleague.mjs): ESPN no las cubre. code = competición en esa API. Sin
  // plantillas ni estadísticas de jugador: solo Partidos y Mejores apuestas (lite).
  // with: cada una suma los resultados de la otra a sus ratings, con el nivel entre ambas (LEVEL en lib/ratings.mjs).
  { id: 'euroliga', title: 'Euroliga', sport: 'basketball', espn: null, src: 'euroleague', code: 'E', with: ['eurocup'] },
  { id: 'eurocup', title: 'EuroCup', sport: 'basketball', espn: null, src: 'euroleague', code: 'U', with: ['euroliga'] },
  // Tenis de mesa, de la API de Lossbeater (lib/ligapro.mjs). Sin TT_API_KEY sale sin partidos.
  { id: 'ligapro', title: 'Czech Liga Pro', sport: 'tabletennis', espn: null, src: 'lossbeater' },
];

// Ligas sin equipos ni jugadores de ESPN: tenis y las de otra fuente (src). Solo Partidos y Mejores apuestas.
export const isLite = (lg) => lg?.sport === 'tennis' || Boolean(lg?.src);
export const leagueById = (id) => LEAGUES.find((l) => l.id === id) ?? null;
