# Fútbol y básquet: laboratorio y mejoras del modelo — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lo mismo que el tenis (`docs/superpowers/plans/2026-12-07-tenis-elo-excelente.md`): un laboratorio que compara el modelo publicado contra variantes sobre los mismos partidos, una regla fija declarada antes de medir, y a producción solo lo que la pase en desarrollo y no se caiga en el tramo sellado.

**Architecture:** `scripts/team-lab.mjs` carga temporadas pasadas **solo desde `.cache/espn/`** (sin red: ESPN bloquea ráfagas locales), predice cada partido con `ratingsFromResults` + `expected` + `marketsFor` como `scripts/backtest.mjs`, y compara variantes pasadas como opciones. Cada variante vive detrás de una opción con el valor actual por defecto.

**Tech Stack:** Node ESM, `node --test`, `lib/ratings.mjs`, `lib/pricing.mjs`, `lib/markets.mjs`.

**Contexto:** en producción la mayoría de los picks de fútbol y básquet van anclados a la línea de la casa (`x.mkt`); el modelo pesa en partidos sin línea, en el relleno, en los totales y en Ambos marcan, que la auditoría (sección 6.1) encontró sobreconfiado: dijo 57,5 % y cumplió 48,9 % en 452 picks.

## Datos (en caché, comprobado)

| Liga | Temporadas | Partidos |
|---|---|---|
| NBA | 2024, 2025, 2026 | 1231 cada una |
| WNBA | 2023, 2024, 2025 | 261, 263, 311 |
| LaLiga, Premier, Champions, Libertadores, BetPlay | 2024 (historia) y 2025 | 380, 380, 186, 148, 451 en 2025 |

## Tramos

| Deporte | Ajuste | Desarrollo | Sellado |
|---|---|---|---|
| Básquet | NBA 2024, WNBA 2023 | NBA 2025, WNBA 2024 | NBA 2026, WNBA 2025 |
| Fútbol (5 ligas juntas) | primer 50 % de 2025 por fecha en cada liga | siguiente 30 % | último 20 % |

La historia de cada partido es la de siempre (`predict` de `scripts/backtest.mjs`: la temporada hasta el corte más la anterior en fútbol, o si la vigente es corta). El sellado se abre una sola vez, en la Task 6, con `--sellado`.

## Regla de entrada (por deporte, declarada antes de medir)

Una variante entra si, en desarrollo y con todas las ligas del deporte juntas:
1. el log-loss del mercado principal (fútbol: 1X2 de tres resultados; básquet: ganador) baja al menos 0.001;
2. el intervalo bootstrap al 95 % de esa diferencia, remuestreando **semanas**, queda entero bajo 0;
3. ningún mercado secundario empeora más de 0.001 de log-loss (fútbol: Más/Menos 2.5 y Ambos marcan; básquet: Más/Menos en la línea del modelo);
4. el ECE del mercado principal no sube más de 0.005.

Excepción declarada: una variante pensada para un mercado secundario (S1, Ambos marcan) entra si ese mercado cumple 1 y 2, y el principal cumple 3 y 4.

Ninguna variante se reintenta sobre desarrollo después de verla. Si falla, queda anotada en la auditoría y se prueba más adelante con datos nuevos.

## Variantes (todas declaradas acá)

| | Variante | Grilla (en el tramo de ajuste) | Por qué |
|---|---|---|---|
| S1 | ρ de Dixon-Coles ajustado (hoy −0.1 fijo) | −0.2 a 0.1 cada 0.05 | Ambos marcan sobreconfiado; ρ mueve 0-0, 1-0, 0-1 y 1-1 |
| S2 | Vida media del peso por antigüedad, fútbol (hoy 365 días) | 120, 180, 270, 365, 540, 730 | la plantilla cambia entre temporadas |
| S3 | Prior en partidos, fútbol (hoy 5) | 2, 3, 5, 8, 12 | cuánto se encoge a la media de liga |
| B1 | Vida media en básquet (hoy sin peso) | 30, 60, 90, 120, 180, 365 días | traspasos, lesiones y descansos dentro de la temporada |
| B2 | Descanso: puntos por partido en noches seguidas | coeficiente por mínimos cuadrados del residuo del margen en ajuste | el cansancio de back-to-back es conocido y el modelo no lo ve |
| B3 | Prior en partidos, básquet (hoy 5) | 2, 3, 5, 8, 12 | |

En básquet, cada brazo reajusta k, σ y σ_T (`fitNormal`) en su propio tramo de ajuste: cambiar la vida media cambia la escala de mu, y compararlo con la calibración del otro sería injusto.

## Review Focus

- Un partido sin equipos conocidos (recién ascendido): `expected` usa NEWCOMER y no debe dar NaN con ninguna variante.
- Vida media corta con equipos que juegan poco (Libertadores, Champions): los pesos no deben dejar a un equipo sin partidos efectivos.
- Descanso (B2): el primer partido de la temporada no cuenta como back-to-back, y un partido en sede neutral sigue sin localía.
- ρ positivo grande puede dar probabilidades negativas en 0-0: `scoreGrid` debe seguir sumando 1 y sin negativos en la grilla.
- El laboratorio nunca pide a la red: si falta un archivo en caché, falla en vez de pedirlo.

---

### Task 1: Laboratorio

**Files:** Create `scripts/team-lab.mjs`, `test/team-lab.test.mjs`.

**Interfaces:** `loadSport(sport) -> { leagues: [{ id, seasons: { [year]: results[] } }] }` (solo caché); `predictWith(sport, prev, games, opts) -> [{ id, t, outcome, homeScore, awayScore, model }]` (como `predict` de backtest.mjs, con `opts` pasado a `ratingsFromResults`/`expected`/`marketsFor`); `marketLL(sport, preds, key) -> { n, logloss, ece }`; `bootDiff(a, b)` por semana (mismo algoritmo que `scripts/tennis-lab.mjs`, reutilizado); `passes(sport, results, { secondaryTarget })`.

- [ ] Tests: `bootDiff` reutilizado; `passes` rechaza mejora principal con un secundario que empeora 0.002; acepta la excepción de S1; el cargador lanza si falta un archivo en caché (no pide a la red).
- [ ] Reproducir lo publicado: con la calibración de backtest.mjs, `nba` 2026 log-loss 0.574 (n 616) y `laliga` 2025 1.0003 (n 190) en su segunda mitad, ±0.001. Si no, parar y encontrar la diferencia.
- [ ] Commit.

### Task 2: S1 ρ de Dixon-Coles

`lib/pricing.mjs` ya acepta `rho` en `scoreGrid`; agregar `RHO` exportado (−0.1) y pasarlo desde `marketsFor('soccer')` y `lib/book.mjs`. Test: con `RHO` por defecto, mercados idénticos; la grilla con ρ de la variante suma 1 y no tiene negativos. Ajuste → desarrollo con la regla (excepción de Ambos marcan). Si entra, cambiar `RHO`.

### Task 3: S2 y S3 (vida media y prior del fútbol)

Ya son opciones de `ratingsFromResults`. Grilla en ajuste, desarrollo con la regla, cada una por separado. Si entra, `HALF_LIFE.soccer` o un `PRIOR` por deporte.

### Task 4: B1 y B3 (vida media y prior del básquet)

Igual que la Task 3 con `fitNormal` por brazo. Si entra: `HALF_LIFE.basketball` / `PRIOR`, y las constantes k, σ, σ_T se recalculan con `scripts/backtest.mjs` antes de publicar.

### Task 5: B2 descanso

`expected(sport, ratings, home, away, { rest: { home: días, away: días } })` resta `B2B` puntos a mu por cada lado que juega en noche seguida (días = 1). `rest` sale de la fecha del último partido de cada equipo en los resultados que ya tiene `getSeasonResults`. Test: primer partido de la temporada = sin descanso conocido = sin ajuste; neutral sin localía. Coeficiente por mínimos cuadrados en ajuste; desarrollo con la regla.

### Task 6: Sellado, revisión, producción

- [ ] Cada variante que entró, contra el modelo publicado, en el sellado, una vez. Si el mercado principal (o el objetivo, en S1) no baja, no se publica.
- [ ] `npm test`; `node scripts/backtest.mjs nba wnba laliga epl ucl libertadores colombia` **solo si las ligas siguen en caché** (si no, se deja `docs/accuracy.json` como está y se anota).
- [ ] Revisión independiente de la rama; arreglos con test.
- [ ] Integrar en un worktree, `git fetch`, `git push origin HEAD:main`, esperar el deploy de Vercel por SHA y probar `/api/markets` y `/api/picks` de una liga de cada deporte.
