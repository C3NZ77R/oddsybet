# Canal de Telegram con las mejores apuestas y cuota real de Betano: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

Reemplaza a `2026-11-29-bot-telegram.md`. Ese plan dependía de OddsPapi porque no teníamos la cuota de Betano. Desde el
5 de diciembre el lector local (`scripts/betano-reader.mjs`, cada hora por systemd) guarda la cuota de **betano.co** en
`betano_read`, y `findPicks` ya la trae en cada pick (`betano`) cuando recibe `book`. Se van OddsPapi, su cuenta, su
límite de 250 llamadas, el emparejador nuevo y la Task 0 manual.

**Goal:** un bot publica en un canal de Telegram las 3 mejores apuestas del día que Betano paga a 1.55 o más, y avisa
si la cuota de alguna baja de 1.55 antes del partido.

**Architecture:** pg_cron de Supabase llama a `POST /api/picklog/telegram` a las 10, 11, 12, 13 y 17 (Bogotá). La ruta
mira `telegram_post`: si hoy no se publicó y la lectura de Betano tiene menos de 3 h, saca los picks con `findPicks`
(con `book` y un filtro `keep` por cuota), manda los 3 más probables y los guarda; si ya se publicó, vuelve a cotizar
los que no han empezado y avisa por cada uno que bajó de 1.55.

**Tech Stack:** Node 22 ESM, `node --test`, `fetch` nativo, Bot API de Telegram, pg_cron + pg_net, Supabase REST. Sin
dependencias nuevas, sin LLM.

## Límite que hay que aceptar

La cuota sale del computador de Camilo. Si a las 10:00 no hay lectura de las últimas 3 h, ese intento no publica y
el de las 11, 12, 13 o 17 lo hace en cuanto haya una. Con el computador apagado todo el día, ese día no sale nada.
Es mejor que publicar una cuota vieja.

## Global Constraints

- Corte 1.55, 3 picks por mensaje, ordenados por probabilidad de Oddsy. Con menos de 3 que cumplan, salen los que haya;
  con ninguno, no sale mensaje.
- Un pick sin cuota de Betano no sale. Los `suspect` ya los quita `findPicks`.
- Solo fútbol, básquet y tenis (las ligas de `public/leagues.js`). Texto plano, sin `parse_mode`.
- Cada mensaje cierra con `+18. Oddsy no recibe apuestas; juega con responsabilidad.` Nunca «seguro», «fijo» ni
  «gana plata».
- Variables nuevas en Vercel (Production): `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`. No van a logs, errores ni repo.
- Ningún test toca la red: `fetch`, la base y el reloj se inyectan.
- Deploy por `git push` a main. Índice compartido: `git diff --cached` antes de cada commit.
- Fuera de alcance en esta versión: resultado de ayer, boletín de los lunes, imágenes, comandos del bot.

## Review Focus

- Doble disparo del cron o llamada a mano: nunca dos mensajes del día ni dos avisos del mismo pick (upsert por `day`
  y `alerted`).
- Lectura vieja: sin lectura de menos de 3 h no se publica (`reason: 'lectura de Betano vieja'`).
- Al revisar, el pick se busca por `gameId`, mercado, lado y línea exactos; si ya no aparece o no tiene cuota, no avisa.
- Error de Telegram (403 porque el bot no es admin): la ruta responde 200 con `reason` y no guarda, así el siguiente
  intento lo reintenta. El token nunca sale en el mensaje de error.

---

### Task 1: `findPicks` acepta `keep` y devuelve con qué volver a encontrar el pick

**Files:** Modify `lib/predict.mjs` (`findPicks`) · Test `test/predict.test.mjs`

- Opción nueva `keep = () => true`: de cada partido sale el pick más probable que cumple `keep(pick)` (hoy sale el más
  probable sin más, y si ese paga 1.40 se pierde otro del mismo partido que paga 1.70).
- Cada fila suma `gameId`, `side` y `line`.
- [ ] Test que falla: con `keep: (p) => p.betano >= 1.55` sale el segundo pick del partido cuando el primero paga
  menos; con `keep: () => false`, cero picks; la fila trae `gameId`, `side`, `line`.
- [ ] Implementar, `node --test test/predict.test.mjs` pasa con los tests viejos.
- [ ] Commit `Predicciones: findPicks acepta un filtro de picks`.

### Task 2: `lib/telegram.mjs`, tabla y dos métodos de la base

**Files:** Create `lib/telegram.mjs`, `supabase/migrations/20261207000000_telegram.sql`, `test/telegram.test.mjs` ·
Modify `lib/db.mjs`

- Tabla `telegram_post (day date primary key, picks jsonb not null, sent_at timestamptz not null default now())`, RLS
  activado sin políticas, como `pick_log`.
- `createDb`: `telegramPost(day) → fila | null`, `saveTelegramPost({ day, picks })` (upsert por `day`).
- `export const TG_PICKS = 3, TG_MIN_PRICE = 1.55, TG_FRESH_MS = 3 * HOUR`
- `messageOf(picks, day, now)`, `alertOf(pick, price)`, `sendTelegram({ token, chat, text, fetch })`
- `runTelegram({ db, find, reprice, send, readAge, now })` → `{ mode: 'publish' | 'recheck', sent, day, reason? }`
- `telegramFromEnv(env)` → `{ run }` o `null` si falta alguna variable.

Mensaje:

```
🎯 Mejores apuestas de hoy (2026-12-08)

1. Atlético Nacional vs Millonarios
Liga BetPlay · 20:00
Gana Atlético Nacional
Betano la paga a 1.62 · 64 % según Oddsy

Cuotas de Betano revisadas a las 10:00. Si alguna baja de 1.55, avisamos aquí.
Más picks en https://oddsybet.vercel.app
+18. Oddsy no recibe apuestas; juega con responsabilidad.
```

Aviso:

```
⚠️ Cambio de cuota: Gana Atlético Nacional (Atlético Nacional vs Millonarios) bajó a 1.48 en Betano. Ya no llega a 1.55.
+18. Oddsy no recibe apuestas; juega con responsabilidad.
```

- [ ] Tests que fallan: texto exacto con hora de Bogotá; publicar con 5 candidatos manda uno solo con los 3 más
  probables y guarda; lectura vieja no manda; `send` que lanza 403 no guarda y el error no trae el token; revisar con
  un pick que bajó avisa una vez y la segunda corrida manda 0; dos corridas seguidas publican un solo mensaje;
  `telegramFromEnv({})` es `null`.
- [ ] Implementar, `node --test test/telegram.test.mjs test/db.test.mjs` pasa.
- [ ] Commit `Telegram: publica las mejores apuestas con cuota de Betano y avisa si bajan`.

### Task 3: ruta `/api/picklog/telegram`

**Files:** Modify `server.mjs` (`picklogRoute`), `docs/architecture.md`

- `POST` con `x-tick-secret`: 200 con lo de `runTelegram`, 401 con secreto malo, 503 sin configurar.
  `api/picklog/[...path].mjs` ya cubre la ruta en Vercel.
- `find` = `findPicks({ day: 'hoy' }, { model, book: await loadReads(db), keep })`; `reprice` = `getPicks` de la liga
  del pick con el mismo `book`; `readAge` = ahora menos el `at` más reciente de `loadReads`.
- [ ] `node --test` completo pasa (es el build de Vercel).
- [ ] Commit `Telegram: ruta del canal`.

### Task 4: producción

- [ ] **Camilo:** bot con @BotFather, canal público, bot como administrador con «Publicar mensajes», y en Vercel
  (proyecto `oddsybet`, Production) `TELEGRAM_BOT_TOKEN` y `TELEGRAM_CHAT_ID` (`@usuario_del_canal`).
- [ ] Aplicar la migración en Supabase (vivir-mejor) y `git push` a main.
- [ ] Prueba real con el secreto del cron: primera llamada `{"mode":"publish","sent":3}` y el mensaje en el canal;
  segunda `{"mode":"recheck","sent":0}`.
- [ ] Cron, en el SQL editor (el secreto lo lee la base del Vault, no pasa por el chat):

```sql
select cron.schedule('oddsy-telegram', '0 15,16,17,18,22 * * *', $$
  select net.http_post(
    url := 'https://oddsybet.vercel.app/api/picklog/telegram',
    headers := jsonb_build_object('x-tick-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'track_tick_secret')),
    timeout_milliseconds := 55000
  );
$$);
```

- [ ] Al otro día: `cron.job_run_details` con 200 y el canal con un mensaje.

## Siguiente fase (no entra aquí)

Del plan de difusión de diciembre: a las 10:00, «así nos fue ayer» con los picks del canal ya resueltos en `pick_log`,
y el boletín de los lunes con prometido contra cumplido.
