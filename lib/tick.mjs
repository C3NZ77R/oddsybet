// Seguimiento: un ciclo de revisión (lo dispara pg_cron cada 30 s con POST /api/track/tick). Candado → apuestas activas
// → summary de ESPN por partido → estado nuevo → guardar → push. Guarda antes de avisar: si el push falla se pierde un
// aviso, pero nunca se repite.
import { mapLimit } from './espn.mjs';
import { updateBet, ACTIVE, liveRows } from './track.mjs';
import { shouldNotify } from '../public/quiet.js';

const LEASE_S = 55; // menos que los 60 s de Vercel
const SOON_MS = 10 * 60_000; // partidos que empiezan en menos de 10 min o ya empezaron

const changed = (a, b) => a.status !== b.status || a.current !== b.current || JSON.stringify(a.state) !== JSON.stringify(b.state);

export async function runTick({ db, push, liveGame, now = Date.now() }) {
  const out = { bets: 0, pushes: 0, skippedGames: 0 };
  if (!(await db.takeLease(LEASE_S))) return out;
  const started = Date.now();
  try {
    const bets = await db.activeBets();
    const ids = [...new Set(bets.flatMap((b) => b.selections.filter((s) => ACTIVE.has(s.status) && s.gameId && Date.parse(s.gameStart) - now < SOON_MS).map((s) => s.gameId)))];
    const games = new Map();
    // Un partido que falla en ESPN queda fuera del Map: sus selecciones no se tocan (nunca un "fallada" falso).
    await mapLimit(ids, 6, async (id) => {
      try {
        games.set(id, await liveGame(id));
      } catch {
        out.skippedGames++;
      }
    });
    const gone = new Set(), senales = new Map(); // lo dicho en vivo que ya se resolvió, para medirlo (live_log)
    // Apuestas en juego por celular, para el número del ícono: baja cuando una se cierra en este tick.
    const active = new Map();
    for (const b of bets) active.set(b.device?.id, (active.get(b.device?.id) ?? 0) + 1);
    await mapLimit(bets, 8, async (bet) => {
      if (!bet.selections.some((s) => games.has(s.gameId))) return;
      out.bets++;
      const r = updateBet(bet, games, now);
      try {
        const sels = r.selections.filter((s, i) => changed(s, bet.selections[i]));
        if (sels.length) await db.saveSelections(sels);
        if (sels.length || r.status !== bet.status || JSON.stringify(r.notified) !== JSON.stringify(bet.notified)) {
          await db.saveBet({ id: bet.id, status: r.status, notified: r.notified, settledAt: ACTIVE.has(r.status) ? undefined : new Date(now).toISOString() });
        }
      } catch (err) {
        console.error('tick: no se guardó la apuesta', bet.id, err.message);
        return; // sin guardar no se avisa: el próximo tick lo intenta de nuevo
      }
      for (const [i, s] of r.selections.entries()) if (s.status !== bet.selections[i].status) for (const f of liveRows(s)) senales.set(f.id, f);
      if (!ACTIVE.has(r.status)) active.set(bet.device.id, Math.max(0, (active.get(bet.device.id) ?? 1) - 1));
      if (!r.push || gone.has(bet.device.id)) return;
      // Silenciada desde el aviso: solo el resultado final. Preferencias del celular: tipos de aviso y horas de silencio.
      if ((bet.notified?.muted && r.push.kind !== 'final') || !shouldNotify(bet.device.prefs, r.push.kind, now)) { out.quiet = (out.quiet ?? 0) + 1; return; }
      try {
        const res = await push.send(bet.device.subscription, { ...r.push, active: active.get(bet.device.id) ?? 0 });
        if (res.ok) out.pushes++;
        if (res.gone) {
          gone.add(bet.device.id);
          await db.deleteDevice(bet.device.id);
        }
      } catch (err) {
        console.error('tick: push falló', bet.id, err.message);
      }
    });
    if (senales.size) await db.saveLive?.([...senales.values()]).catch((err) => console.error('tick: live_log', err.message)); // sin la tabla, el seguimiento sigue igual
    return out;
  } finally {
    if (Date.now() - started < LEASE_S * 1000) await db.releaseLease(); // vencido, el candado ya puede ser de otro tick
  }
}
