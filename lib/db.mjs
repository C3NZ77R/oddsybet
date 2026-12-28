// Seguimiento: dispositivos, apuestas y selecciones en Supabase por su API REST (PostgREST) con fetch, sin SDK. Solo el
// servidor habla con Supabase, con la service role key. snake_case en la base, camelCase en el resto de Oddsy.
import { httpError } from './espn.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Solo el primer nivel: jsonb (state, notified, subscription, prior) se guarda tal cual.
const camel = (row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k.replace(/_(\w)/g, (_, c) => c.toUpperCase()), v]));
const snake = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined).map(([k, v]) => [k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), v]));

const SEL_COLS = ['id', 'betId', 'league', 'gameId', 'gameStart', 'market', 'stat', 'athleteId', 'athleteName', 'side', 'line', 'odds', 'label', 'prior', 'status', 'current', 'state'];
const selRow = (s) => snake(Object.fromEntries(SEL_COLS.filter((k) => k in s).map((k) => [k, s[k]])));
// Un insert de varias filas exige las mismas claves en todas (PGRST102): una selección «no seguida» trae tres y una de la NBA,
// muchas más. Lo que falta va en null, o con el valor de la tabla donde no se admite null.
const SEL_BASE = { league: 'nba', state: {} };
export function mismasClaves(sels) {
  const claves = SEL_COLS.filter((k) => sels.some((s) => s[k] !== undefined));
  return sels.map((s) => Object.fromEntries(claves.map((k) => [k, s[k] ?? SEL_BASE[k] ?? null])));
}
function betOf({ track_selections: sels, track_devices: dev, ...row }) {
  const b = { ...camel(row), selections: (sels ?? []).map(camel) };
  if (dev) b.device = dev;
  return b;
}
const WITH_SELS = '*,track_selections(*)';

export function createDb({ url, key, fetch = globalThis.fetch }) {
  async function rest(path, { method = 'GET', body, prefer } = {}) {
    let res;
    try {
      res = await fetch(`${url}/rest/v1/${path}`, {
        method,
        headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json', ...(prefer && { prefer }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw httpError(502, 'No se pudo guardar el seguimiento');
    }
    if (!res.ok) throw httpError(502, 'No se pudo guardar el seguimiento');
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }
  const rpc = (fn, args) => rest(`rpc/${fn}`, { method: 'POST', body: args });
  // Todas las páginas de una consulta ordenada (PostgREST corta en 1 000 filas).
  async function paged(path) {
    const out = [];
    for (let offset = 0; ; offset += 1000) {
      const page = await rest(`${path}&limit=1000&offset=${offset}`);
      out.push(...page.map(camel));
      if (page.length < 1000) return out;
    }
  }
  const eq = (v) => `eq.${encodeURIComponent(v)}`;

  return {
    rest, rpc, paged, // para los módulos con tablas propias (lib/cuenta, lib/avisos): los valores van con encodeURIComponent
    async createDevice({ secretHash, subscription, platform }) {
      const [row] = await rest('track_devices', { method: 'POST', body: snake({ secretHash, subscription, platform }), prefer: 'return=representation' });
      return { id: row.id };
    },
    async getDevice(id) {
      if (!UUID.test(String(id))) return null; // un id inventado sería un 400 de PostgREST, no un error del servidor
      const [row] = await rest(`track_devices?id=${eq(id)}&select=*`);
      return row ? camel(row) : null;
    },
    touchDevice: (id, patch = {}) => rest(`track_devices?id=${eq(id)}`, { method: 'PATCH', body: snake({ ...patch, lastSeenAt: new Date().toISOString() }) }),
    deleteDevice: (id) => rest(`track_devices?id=${eq(id)}`, { method: 'DELETE' }),

    // Dos peticiones: si fallan las selecciones, se borra la apuesta para no dejarla vacía.
    async createBet(deviceId, { book = null, odds = null } = {}, selections) {
      const [bet] = await rest('track_bets', { method: 'POST', body: snake({ deviceId, book, odds }), prefer: 'return=representation' });
      try {
        const sels = await rest('track_selections', { method: 'POST', body: mismasClaves(selections.map((s) => ({ ...s, betId: bet.id }))).map(selRow), prefer: 'return=representation' });
        return betOf({ ...bet, track_selections: sels });
      } catch (err) {
        await rest(`track_bets?id=${eq(bet.id)}`, { method: 'DELETE' }).catch(() => {});
        throw err;
      }
    },
    listBets: async (deviceId) => (await rest(`track_bets?device_id=${eq(deviceId)}&select=${WITH_SELS}&order=created_at.desc`)).map(betOf),
    async deleteBet(deviceId, betId) {
      if (!UUID.test(String(betId))) return false;
      return (await rest(`track_bets?id=${eq(betId)}&device_id=${eq(deviceId)}`, { method: 'DELETE', prefer: 'return=representation' })).length > 0;
    },
    async activeBets() { // de a 1 000, el tope de PostgREST: sin paginar, las que pasan del tope nunca se cierran
      const out = [];
      for (let offset = 0; ; offset += 1000) {
        const page = await rest(`track_bets?status=in.(pendiente,en_juego)&select=${WITH_SELS},track_devices(id,subscription,prefs)&order=id&limit=1000&offset=${offset}`);
        out.push(...page.map(betOf));
        if (page.length < 1000) return out;
      }
    },
    saveBet: ({ id, status, notified, settledAt }) => rest(`track_bets?id=${eq(id)}`, { method: 'PATCH', body: snake({ status, notified, settledAt }) }),
    // Upsert por id en una sola petición: cada fila va completa (las columnas not null también).
    saveSelections: (sels) => (sels.length ? rest('track_selections?on_conflict=id', { method: 'POST', body: sels.map(selRow), prefer: 'resolution=merge-duplicates' }) : null),

    bumpReads: (day, keys, limits) => rpc('track_bump', { p_day: day, p_keys: keys, p_limits: limits }),
    takeLease: (seconds) => rpc('track_take_lease', { p_seconds: seconds }),
    releaseLease: () => rest('track_lease?id=eq.1', { method: 'PATCH', body: { until: '1970-01-01T00:00:00Z' } }),

    // ---------- registro de picks (pick_log, pick_model, pick_state) ----------
    // Filas completas y con las mismas claves: PostgREST exige columnas parejas en un insert de varias filas.
    upsertPicks: (rows) => (rows.length ? rest('pick_log?on_conflict=id', { method: 'POST', body: rows.map(snake), prefer: 'resolution=merge-duplicates' }) : null),
    insertPicks: (rows) => (rows.length ? rest('pick_log?on_conflict=id', { method: 'POST', body: rows.map(snake), prefer: 'resolution=ignore-duplicates' }) : null),
    // Pendientes de un partido que ya no están en la foto nueva (un mercado cuyo pick desapareció).
    dropMissing: (league, gameId, keepIds) => rest(`pick_log?league=${eq(league)}&game_id=${eq(gameId)}&status=eq.pendiente${keepIds.length
      ? `&id=${encodeURIComponent(`not.in.(${keepIds.map((id) => `"${id}"`).join(',')})`)}` : ''}`, { method: 'DELETE' }),
    // Registro de props (prop_log, lib/proplog.mjs): sin la tabla, rest lanza y el tick de props se salta.
    upsertProps: (rows) => (rows.length ? rest('prop_log?on_conflict=id', { method: 'POST', body: rows.map(snake), prefer: 'resolution=merge-duplicates' }) : null),
    pendingProps: async (before) => (await rest(`prop_log?status=eq.pendiente&game_start=lt.${encodeURIComponent(before)}&select=*&order=game_start&limit=1000`)).map(camel),
    // Señales en sombra (injury_log y ai_pick, lib/shadow.mjs). Sin las tablas, rest lanza y ese tick se salta.
    upsertInjuries: (rows) => (rows.length ? rest('injury_log?on_conflict=id', { method: 'POST', body: rows.map(snake), prefer: 'resolution=merge-duplicates' }) : null),
    pendingInjuries: async (before) => (await rest(`injury_log?result=eq.pendiente&game_start=lt.${encodeURIComponent(before)}&select=*&order=game_start&limit=1000`)).map(camel),
    insertAiPicks: (rows) => (rows.length ? rest('ai_pick?on_conflict=id', { method: 'POST', body: rows.map(snake), prefer: 'resolution=ignore-duplicates' }) : null),
    aiSeenSince: async (since) => (await rest(`ai_pick?seen_at=gte.${encodeURIComponent(since)}&select=id,seen_at&limit=1000`)).map(camel),
    aiCallsSince: async (since) => (await rest(`ai_call?at=gte.${encodeURIComponent(since)}&select=at,model,status,wait_s&order=at.desc&limit=1000`)).map(camel),
    insertAiCalls: (rows) => rest('ai_call', { method: 'POST', body: rows.map(snake) }),
    // Señales en vivo ya resueltas (live_log, lib/tick.mjs): la misma jugada de dos personas es una fila.
    saveLive: (rows) => (rows.length ? rest('live_log?on_conflict=id', { method: 'POST', body: rows.map(snake), prefer: 'resolution=ignore-duplicates' }) : null),
    featuredBetween: async (from, to) => (await rest(`pick_log?status=eq.pendiente&source=eq.live&featured=is.true&game_start=gt.${encodeURIComponent(from)}&game_start=lte.${encodeURIComponent(to)}&select=*&order=game_start&limit=200`)).map(camel),
    injuriesSince: (since) => paged(`injury_log?game_start=gte.${encodeURIComponent(since)}&result=in.(jugo,no_jugo)&select=id,status,said,result,p_play,limited,minutes&order=id`),
    aiSince: (since, v) => paged(`ai_pick?game_start=gte.${encodeURIComponent(since)}&prompt_v=eq.${v}&select=*&order=id`),
    pendingPicks: async (before) => (await rest(`pick_log?status=eq.pendiente&game_start=lt.${encodeURIComponent(before)}&select=*&order=game_start&limit=1000`)).map(camel),
    // Lo que se dijo de esos partidos antes de empezar.
    picksDe: async (league, ids) => (ids.length ? (await rest(`pick_log?league=${eq(league)}&source=eq.live&game_id=in.(${ids.map((id) => `"${encodeURIComponent(id)}"`).join(',')})&select=*&order=game_start,id&limit=1000`)).map(camel) : []),
    // Paginado de a 1 000 (el tope por defecto de PostgREST en Supabase) hasta una página corta.
    async rowsSince({ since, select = '*', sport, league, source, settled = false }) {
      const filters = [`game_start=gte.${encodeURIComponent(since)}`, sport && `sport=${eq(sport)}`, league && `league=${eq(league)}`,
        source && `source=${eq(source)}`, settled && 'status=in.(ganada,perdida)'].filter(Boolean).join('&');
      const out = [];
      for (let offset = 0; ; offset += 1000) {
        const page = await rest(`pick_log?select=${select}&${filters}&order=game_start,id&limit=1000&offset=${offset}`);
        out.push(...page.map(camel));
        if (page.length < 1000) return out;
      }
    },
    latestModel: async () => (await rest('pick_model?select=model&order=id.desc&limit=1'))[0]?.model ?? null,
    saveModel: (model) => rest('pick_model', { method: 'POST', body: { model } }),
    getState: async () => (await rest('pick_state?id=eq.1&select=backfill'))[0]?.backfill ?? {},
    setState: (backfill) => rest('pick_state?id=eq.1', { method: 'PATCH', body: { backfill } }),

    // ---------- lecturas de Betano (betano_read) ----------
    saveBetanoReads: (rows) => rest('betano_read?on_conflict=key', { method: 'POST', body: rows.map(snake), prefer: 'resolution=merge-duplicates' }),
    betanoReadGames: async (keys) => ((await rest(`betano_read?key=in.(${keys.map((k) => `"${encodeURIComponent(k)}"`).join(',')})&select=key,game`)) ?? []).map(camel),
    saveBetanoHistory: (rows) => rest('betano_history', { method: 'POST', body: rows.map(snake) }),
    // Historial de los partidos que empiezan entre from y to, leído antes de before.
    // Paginado: una ventana trae miles de lecturas (una por partido y hora con cambios) y el tope de 1 000 dejaba fuera
    // las más viejas, justo la toma de 3 h antes del inicio.
    async betanoCloses(from, to, before) {
      const out = [];
      for (let offset = 0; ; offset += 1000) {
        const page = await rest(`betano_history?start_at=gte.${encodeURIComponent(from)}&start_at=lt.${encodeURIComponent(to)}&read_at=lt.${encodeURIComponent(before)}&select=key,game,read_at&order=read_at.desc,key&limit=1000&offset=${offset}`);
        out.push(...page.map(camel));
        if (page.length < 1000) return out;
      }
    },
    // ---------- canal de Telegram (telegram_post) ----------
    telegramPost: async (day) => (await rest(`telegram_post?day=${eq(day)}&select=day,picks`))[0] ?? null,
    saveTelegramPost: ({ day, picks }) => rest('telegram_post?on_conflict=day', { method: 'POST', body: { day, picks }, prefer: 'resolution=merge-duplicates' }),
    betanoReads: async (from, to) => (await rest(`betano_read?start_at=gte.${encodeURIComponent(from)}&start_at=lt.${encodeURIComponent(to)}&select=game,read_at&order=start_at&limit=1000`)).map(camel),

    // ---------- avisos: preferencias y silencio por apuesta ----------
    savePrefs: (deviceId, prefs) => rest(`track_devices?id=${eq(deviceId)}`, { method: 'PATCH', body: { prefs } }),
    // Silenciar guarda notified.muted (jsonb de la apuesta): el tick ya no avisa de ella, pero la sigue cerrando.
    async muteBet(deviceId, betId) {
      if (!UUID.test(String(betId))) return false;
      const [bet] = await rest(`track_bets?id=${eq(betId)}&device_id=${eq(deviceId)}&select=notified`);
      if (!bet) return false;
      await rest(`track_bets?id=${eq(betId)}&device_id=${eq(deviceId)}`, { method: 'PATCH', body: { notified: { ...bet.notified, muted: true } } });
      return true;
    },

    // ---------- plataforma (supabase/migrations/20261220000000_platform.sql) ----------
    insertRum: (row) => rest('client_rum', { method: 'POST', body: snake(row) }),
    insertError: (row) => rest('client_errors', { method: 'POST', body: snake(row) }),
    rateHit: (key, windowS, max) => rpc('rate_hit', { p_key: key, p_window: windowS, p_max: max }),
    cacheGet: async (key) => (await rest(`api_cache?key=${eq(key)}&expires_at=gt.${encodeURIComponent(new Date().toISOString())}&select=body`))[0]?.body ?? null,
    cacheSet: (key, body, ttlS) => rest('api_cache?on_conflict=key', { method: 'POST', body: { key, body, expires_at: new Date(Date.now() + ttlS * 1000).toISOString() }, prefer: 'resolution=merge-duplicates' }),
    flags: async () => Object.fromEntries((await rest('app_flags?select=name,value')).map((r) => [r.name, r.value])),
    ping: () => rest('app_flags?select=name&limit=1'),
  };
}

// La base del registro de picks: null si falta alguna variable (local, preview).
export const dbFromEnv = (env = process.env) => (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY ? createDb({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY }) : null);
