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
];

export const leagueById = (id) => LEAGUES.find((l) => l.id === id) ?? null;
