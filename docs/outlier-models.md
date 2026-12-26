# Outlier — modelos y cómo arma sus props de jugador

Objetivo: entender **cómo Outlier produce y presenta sus props de jugador** para
entrenar el modelo propio de Oddsy. No se copia código, datos ni se llama a su
API privada (`/api` está bloqueado por robots.txt). Todo lo de abajo es
comportamiento observado y estructura del bundle público.

Fuente: ingeniería inversa del bundle de `app.outlier.bet/NBA/props` con REA
(`morluto/rea`, `analyze-web-bundle`, v7.1.0) el 2026-12-21: 112 scripts
capturados y analizados, 144 chunks, más lectura directa de los bundles
minificados (`leagueScheduleSelectors`, `PositiveEvRoute`, `filterDefinitions`,
`main`, `formatters`). Las citas de código son fragmentos minificados que sirven
de evidencia del *contrato de datos*, no para copiarse.

## Hallazgo central: el cliente solo presenta; el modelo vive en el servidor

El frontend de Outlier es una SPA (Vite + React + Redux, validación con Zod).
**No contiene modelo estadístico.** Se buscó y **no hay** función de error (`erf`),
CDF normal, z-scores, regresión ni librería de estadística en ningún bundle
(los "erf" que aparecen son subcadenas de `performance`/`overflow`). Lo único
que el cliente calcula es:

1. **Conversión de cuotas.** Americana → decimal:
   `d = a>0 ? a/100+1 : 100/(-a)+1` (`formatters`). Probabilidad implícita = `1/d`.
2. **Fracción de Kelly.** `stake = calculatedEV[método].kelly * OM[mult]` con
   `OM = {FULL:1, HALF:.5, QUARTER:.25, EIGHTH:.125}` (`main`).
3. Formato, orden y filtrado de filas.

Todo lo demás —proyecciones, tasas de acierto por ventana, ranking del rival,
las cuotas sin vig de los 7 métodos de devig, el EV, el Kelly completo, el ancho
y la variación— **llega ya calculado desde `api.outlier.bet`** como JSON
validado por Zod. Para Oddsy esto significa: **la parte difícil (el modelo) es
servidor**; la pantalla de Outlier es replicable, el modelo hay que construirlo.

## Modelo de datos de un prop (lo que el servidor entrega)

### Resumen estadístico por ventana (`lc`)

```
lc = { h2h, l5, l10, l20, curSeason, prevSeason, l5Results[], l10Results[] }
ci = { playerSummaryStat: lc, awaySummaryStat: lc, homeSummaryStat: lc }
```

- `h2h / l5 / l10 / l20 / curSeason / prevSeason`: **tasa de acierto** del prop en
  cada ventana (H2H, últimos 5/10/20, temporada actual, temporada anterior). Son
  las columnas L5/L10/L20/H2H/2026/2025 de la tabla.
- `l5Results[] / l10Results[]`: el **resultado partido a partido** (lista de
  acierto/fallo) que pinta la barra de 10 segmentos verde/rojo.
- `ci` trae el resumen del jugador y además separado en **local** y **visita**
  (`homeSummaryStat` / `awaySummaryStat`): así ofrece el split local/visita sin
  recalcular nada en el cliente.

Es decir: Outlier **no** envía "modelo probabilístico" por prop; envía la
**frecuencia histórica** (hit rate) por ventana y por split, ya calculada. La
"predicción" que muestra la tabla de props es una **tasa de acierto histórica
contra la línea**, no una probabilidad de un modelo bayesiano.

### Fila de outcome (lado Over/Under)

```
outcome = {
  outcomeId, outcomeLabel, lineLabel, teamId, position,
  summaryStat: ci,
  odds: { american, decimal, fraction },
  books: [...],                 // cuota por casa
  vig,                          // vig del mercado de esa casa
  deVigOdds: { american, decimal, fraction },
  evStatistics,  calculatedEV,  width
}
```

### Devig / valor justo (FV) — 7 métodos, todos del servidor

El esquema de resultados mapea **cada método de devig al mismo tipo de cuota**:

```
{ MULTIPLICATIVE, ADDITIVE, SHIN, POWER, PROBIT, AVERAGE, WORSTCASE } → {american, decimal, fraction}
```

El servidor calcula las 7 cuotas sin vig y las manda todas; el usuario solo
elige cuál mostrar (`devigMethod`). Etiquetas en la UI: Multiplicative,
Additive, Shin, Power, Probit, Average, Worst-case.

Estadística del consenso de devig (lo que alimenta "Variation"):

```
devigOddsStatistics = { books[], normalizedWeights[], weightedStandardDev, weightedCoefficientOfVariation }
```

- Se toma un conjunto de casas (`reqBooks` obligatorias + `optBooks` opcionales),
  con **pesos** (`weights`, p. ej. `100,25,25,25,25`) que se normalizan
  (`normalizedWeights`).
- El **valor justo** es el consenso ponderado de las cuotas sin vig de esas casas.
- `weightedStandardDev` / `weightedCoefficientOfVariation` = **desacuerdo entre
  casas** → la columna **Variation** ("hasta 3%"). Mucha variación = las casas no
  coinciden = menos confiable.

### EV y Kelly — también del servidor

```
calculatedEV[método] = { ev, kelly }          // EV% y Kelly COMPLETO por método de devig
evStatistics[método]  = { books[], normalizedWeights[], evWeightedStandardDev, evWeightedCoefficientOfVariation }
```

El cliente solo hace `kelly * OM[multiplicador]`. El EV se calcula contra la mejor
cuota disponible usando la probabilidad justa del consenso devig. `width` = ancho
del mercado (distancia entre los dos lados, en centavos americanos; filtro "hasta
40"). `vig` = margen de la casa.

### Ranking del rival (Opp Rank) — del servidor

```
favorability ∈ { FAVORABLE, NEUTRAL, UNFAVORABLE }
estado de datos ∈ { OK, NO_RESULTS_DATA, NO_DATA }
```

Campo `oppRank` por fila; filtro `OPP_RANK_FAVORABILITY`. El servidor manda el
ranking de la defensa del rival en esa estadística (p. ej. "25th") y el color
(favorable/neutral/desfavorable). El cliente solo lo pinta y filtra.

### AI Analysis (Beta, cuesta Outlier Tokens)

Panel `AiAnalysisCard`. Fases de la UI: "Gathering market data" → "Weighing the
case for and against" → "Composing analysis" → "AI analysis ready". Si no hay
saldo: "You ran out of Outlier Tokens." Aviso al pie: *"AI can make mistakes.
Check the numbers before you bet."* Es un explicador generado por LLM en el
servidor, por prop, bajo demanda y de pago. No hay prompt ni lógica en el cliente.

## Cómo se deriva cada estadística del box score

`leagueScheduleSelectors` contiene el mapa estadística → campo del box score (299
asignaciones). Así define Outlier cada prop a partir del log de partidos. Ejemplos
(NBA):

```
POINTS            → points            REBOUNDS         → rebounds
ASSISTS           → assists           STEALS           → steals
BLOCKS            → blocks            TURNOVERS        → turnovers
THREE_POINTERS    → threePointsMade   MADE_FIELD_GOALS → twoPointsMade + threePointsMade
FREE_THROWS       → ftMade            MINUTES_PLAYED   → minutes
POINTS_REBOUNDS_ASSISTS → points+rebounds+assists (combo)
DOUBLE_DOUBLE / TRIPLE_DOUBLE / QUADRUPLE_DOUBLE → (conteo de categorías ≥10)
FIRST_BASKET, FIRST_FIELD_GOAL, FIRST_ASSIST, ... → banderas booleanas del partido
```

NFL: `PASSING_YARDS→passing`, `RUSHING_YARDS→rushing`, `RECEIVING_YARDS→receiving`,
`RECEPTIONS`, `SACKS→defense`, `KICKING_POINTS` (field goals + extra points),
`PASSING_COMPLETION_PERCENTAGE = completions/attempts`, etc. También fantasy
points por operador: `FANTASY_SCORE_DK / _UD / _PP / _SLP`
(DraftKings/Underdog/PrizePicks/Sleeper) y combos `PASSING_RUSHING_YARDS`,
`RUSHING_RECEIVING_YARDS`.

La taxonomía completa extraída (≈237 proposiciones multideporte, NBA/WNBA/NFL/MLB/
NHL/NCAA/Soccer/PGA) está en `docs/outlier-props-taxonomy.txt`. Incluye combos,
props de tramo ("_EACH_HALF", "_FIRST_FIVE_MINUTES", "_EACH_QUARTER"),
primeros/últimos eventos (first basket, first goal, first TD) y props de resultado
de equipo (DOUBLE_RESULT, WINNING_MARGIN, MONEYLINE_THREE_WAY).

## Filtros de la vista de props (todos del servidor)

`filterId` observados: `ALT_LINES, BET_TYPES, COMPETITIONS, DATE_RANGE,
DEVIG_BOOKS, DEVIG_METHOD, GAMES, HIT_RATE, KELLY_MULTIPLIER, LEAGUES, MAX_BET,
MAX_VIG, MAX_WIDTH, MIN_EV, MIN_KELLY, NO_VIG_ODDS, ODDS, OPP_RANK_FAVORABILITY,
PLAYERS, POSITION, PROPOSITIONS, SHOW_HIDDEN, VARIATION`.

Columnas ordenables de la tabla: **EV, Best Odds, Implied Probability, Kelly,
Line, Opp Rank, Start time, Variation, Width** (orden por defecto L10 desc.).

## Endpoints y rutas observados

- **GraphQL** (solo lo público, del sistema de referidos): `ReferralDashboard`,
  `UpsertReferralUser`, `ReferralHistory`, `UpsertPaypalEmail`. La data de props
  va por REST bajo `/api` (bloqueado por robots.txt; no se tocó).
- **Rutas SPA** (20): `/`, `/:leagueId`, `games`, `games/:gameId`, `props`,
  `trending`, `insights`, `picks`, `picks/:pickId`, `/pro` → `ev`, `arbitrage`,
  `middle-bets`, `boosts`; más `login`, `logout`, `onboarding`,
  `onboarding-survey`, `choose-plan`, `upgrade`, `/tokens/checkout`,
  `/contests/:contestId?`.
- **Mapa de módulos** (144 chunks): rutas (`PropsRoute`, `PositiveEvRoute`,
  `InsightsRoute`, `GameDetailsRoute`, `ArbitrageRoute`…), lógica
  (`leagueScheduleSelectors`, `filterDefinitions`, `betslipMappers`,
  `useDevigBookFilterControl`, `useDefaultPropositionsViewParams`,
  `teammateInjuryCopy`), y componentes (`AiAnalysisCard`, `StatisticsView`).

## Qué significa para el modelo de Oddsy

1. **La tabla de props de Outlier es, en el fondo, frecuencias históricas contra
   la línea** (hit rate L5/L10/L20/H2H/temporada + splits local/visita + barra de
   resultados), no un modelo probabilístico. Oddsy ya hace esto con datos de ESPN
   (`lib/props.mjs`, `public/views/props.js`); el gap no es el modelo de acierto
   sino **la línea**: Outlier la toma de las casas y Oddsy no tiene precios
   (Ruling 11 → la línea la escribe el usuario o se estima por ritmo).
2. **El "valor" de Outlier = devig multi-casa ponderado + EV vs mejor cuota.** Eso
   exige cuotas de varias casas, que Oddsy no puede consumir. Lo reutilizable es
   el **marco conceptual**: valor justo = consenso sin vig; confianza = inverso de
   la variación entre fuentes; ancho del mercado como filtro de calidad.
3. **Opp Rank (defensa del rival por estadística) sí es replicable** con datos
   gratis: ranking de la defensa rival en la estadística del prop, con bandera
   favorable/neutral/desfavorable. Es de las señales más accionables y no depende
   de casas. **Implementado** (ver abajo).
4. **Los 7 métodos de devig (Multiplicative, Additive, Shin, Power, Probit,
   Average, Worst-case)** son estándar de la industria; si Oddsy algún día tiene
   dos o más fuentes de línea, aplicarlos del lado servidor es directo.
5. **El AI Analysis es un LLM por prop, de pago.** Oddsy puede ofrecer un
   explicador equivalente con sus propios insights (`lib/*` ya genera plantillas),
   sin tokens. **Implementado** como «A favor y en contra» (ver abajo).

## Implementado en Oddsy: Opp Rank del lado servidor

Oddsy ya trae `data/opp-<liga>.json` (`scripts/opp-snapshot.mjs`): por equipo y
estadística, `{ v: lo que permitió, e: lo que se esperaba }`. Con eso se añadió un
**Opp Rank** al estilo Outlier, pero con el cociente `v/e` (permitido/esperado),
que descuenta ritmo y calendario — más robusto que el total crudo de ESPN.

- `lib/opp-rank.mjs` (módulo puro, con tests en `test/opp-rank.test.mjs`):
  - `buildOppRankTable(snapshot, stats)` → por estadística, ranking de las defensas
    por `v/e`. **rank 1 = la que menos permite** (mejor defensa), `of` = equipos con
    datos; empates por ranking de competición.
  - `favorabilityOf(rank, of, side)` → `FAVORABLE/NEUTRAL/UNFAVORABLE` por tercios,
    relativo al lado: Over favorece a la defensa generosa (rank alto), Under al revés.
    Es `oppFavorability` de `public/betmath.js`: la misma función en el servidor, la
    lista, el detalle e Insights, así nunca muestran cosas distintas.
  - Combinadas (`COMBOS`, `rankStats`): PTS+REB+AST, PTS+REB, PTS+AST y REB+AST
    suman sus partes (`Σv/Σe`; `v` y `e` son sumas sobre los mismos partidos).
  - `oppRankOf(table, oppId, stat, side)` → `{ rank, of, ratio, favorability }`.
- `lib/props.mjs` adjunta `oppRank` a cada fila de prop en `getProps` (campo nuevo,
  no toca la proyección; la media la ajusta `oppFactor`). La tabla se arma una vez
  por tablero. `oppRank: null` cuando no hay datos (otras ligas, doble y triple-doble),
  para que `pack()` mantenga columnas uniformes.
- `public/views/props.js`: la columna "Defensa rival" usa el Opp Rank del servidor
  cuando viene (inmediato, sin cargar el detalle del partido) y cae al matchup del
  cliente (stats de ESPN) si no. Ordena y filtra por favorabilidad igual que antes.
  El panel **Enfrentamiento** del detalle muestra el mismo puesto («3° de 30 ·
  favorable para menos de · permite 8% menos de lo esperado»), con lo que publica
  ESPN como apoyo, y se invierte al cambiar de lado.
- `public/views/insights.js`: cada tendencia de jugador lleva su defensa rival y hay
  un filtro **Defensa rival** (el `OPP_RANK_FAVORABILITY` de Outlier).

Al principio cubría la NBA en `pts, reb, ast, 3pm` y sus combinadas (verificado en vivo
contra ESPN: de ~1480 props, ~762 con Opp Rank, ~1/3 favorable / 1/3 neutral / 1/3
desfavorable por lado). Desde el 2026-12-21 cubre las 15 estadísticas de `OPP.nba.stats`:
también robos, tapones, robos+tapones, pérdidas, tiros de campo anotados y tiros libres
anotados e intentados (ver abajo).

## Implementado en Oddsy: barra de los últimos 10 y «A favor y en contra»

- **Barra L10 en la lista** (la firma visual de Outlier): bajo cada prop, un segmento
  por partido de los últimos 10 (verde acierto, rojo fallo, gris push) con
  `ui.hitBar` y `betmath.hitSeq`. Sale del mismo game log que el % de «Últ. 10», así
  que siempre coinciden.
- **A favor y en contra** en el detalle (`public/propcase.js`, tests en
  `test/propcase.test.mjs`): el equivalente del *AI Analysis* de Outlier, pero
  determinista, sin LLM ni tokens y con cada razón a la vista. Junta forma (últimos
  10, promedio y racha), temporada, contra este rival, local/visita, defensa rival,
  minutos (últimos 5 contra los 15 anteriores), compañeros fuera (con y sin él) y la
  probabilidad del modelo; una razón por señal, con un peso por lo lejos que está del
  50 % y por su muestra, y dice hacia dónde se inclinan los datos. Usa todo el
  historial, sin los filtros del detalle. Es una lectura de los datos: no cambia la
  probabilidad ni la cuota.

## Reentrenamiento con las señales de Outlier (2026-12-21)

`scripts/props-outlier-backtest.mjs` (tests en `test/props-outlier.test.mjs`; resultado en
`docs/accuracy.json` → `props.nbaOutlier`) reconstruye cada partido de la NBA sin fuga con
la línea y la P(Más) de producción y prueba cada señal que Outlier muestra en un prop.
Datos: los game logs de ESPN de los 528 jugadores de las plantillas, 2025-26 y 2026-27;
jugadores de rotación (≥ 10 partidos previos y ≥ 20 min en los últimos 10), 15
estadísticas. Se ajusta en la 2025-26 (218 718 líneas) y se mide una sola vez en la
2026-27 hasta los partidos del 20 de diciembre (82 439 líneas, 424 partidos), con log-loss
pareado por partido. Entra solo lo que mejora en la prueba por más de 2 errores estándar y
en el ajuste por más de 1.

Adoptado, en cadena (cada paso contra el anterior; negativo = mejor):

| Paso | Qué cambia | Ajuste | Prueba | 1.ª / 2.ª mitad |
|---|---|---|---|---|
| Rival | lo permitido con vida media de 45 días (w 1.25, k 160) y en las 15 estadísticas | −0.00159 ± 0.00021 | −0.00185 ± 0.00040 | −0.00202 / −0.00168 |
| Ventanas | pesos de L5 / L10 / L20 / todo: normal 0.2 / 0.2 / 0.3 / 0.3, conteos 0.1 / 0.2 / 0.2 / 0.5 (antes 0.2 / 0.5 / 0 / 0.3) | −0.00470 ± 0.00039 | −0.00447 ± 0.00064 | −0.00472 / −0.00421 |
| Sesgo | la media × 0.98 en la normal y × 0.99 en los conteos | −0.00045 ± 0.00015 | −0.00049 ± 0.00020 | −0.00096 / −0.00002 |

Producción nueva (`OPP`, `PROP_MIX`, `PROP_BIAS`) contra la de antes: −0.0068 ± 0.0009 en
la prueba (−0.0077 y −0.0059 en cada mitad) y −0.0067 ± 0.0005 en el ajuste. Mejora en las
15 estadísticas; lo que más, robos, tapones, tiros libres y triples (−0.007 a −0.014), y en
PRA y REB+AST la mejora queda dentro del ruido. El rival de antes (dos temporadas por igual)
ya no servía en la 2026-27: quitarlo daba −0.00025 ± 0.00052.

En su propia línea, la prueba dice ~50 % y el Más sale (antes → ahora): puntos 43.6 →
46.5 %, PRA 44.2 → 48.5 %, rebotes 47.4 → 49.1 %, asistencias 48.5 → 49.8 %. Queda
sesgo hacia el Más en puntos y tiros libres (FTA: dice 49.0 %, sale 46.0 %).

Probado y descartado:

- **H2H** (lo que hizo contra este rival, encogido): +0.00015 en la prueba.
- **Local / visita**: +0.00121, peor.
- **Defensa contra la posición (DvP)**: −0.00004 ± 0.00005 en el ajuste, bajo 1 error estándar.
- **Tasa de acierto de la línea** (la barra L10 mezclada con la p): sola mejora, pero tras
  los pesos de las ventanas aporta −0.00002 ± 0.00010; esa información ya está en la media.
  La barra sigue en la lista como lectura, no entra al modelo.
- **Varianza** (× 0.9 en la normal): +0.00006; `PROP_VAR` queda igual.
- **Foto semanal del rival**: rinde 0.00051 ± 0.00021 menos que la diaria, así que
  `data/opp-nba.json` se regenera cada día (`.github/workflows/challenger.yml`).

## Props en dos pasos: minutos × producción por minuto (2026-12-26)

`scripts/props-minutes-backtest.mjs`, contra el modelo del 21 de diciembre: 530 jugadores, ajuste en la 2025-26 (218 351
líneas) y prueba en la 2026-27 hasta el 25 de diciembre (88 387). De 96 candidatos, elegidos solo en el ajuste, las dos
formas escogieron el mismo: 25 % de (minutos de los últimos 3 × tasa por minuto de todo el game log).

| Forma | Ajuste | Prueba | 1.ª / 2.ª mitad |
|---|---|---|---|
| Normal (puntos y combos con puntos) | −0.00256 ± 0.00053 | −0.00444 ± 0.00082 | −0.00652 / −0.00237 |
| Conteos | −0.00232 ± 0.00024 | −0.00313 ± 0.00039 | −0.00413 / −0.00214 |

**Adoptado** en la NBA (`MINUTES_MIX`, `twoStepMean` en `lib/props.mjs`). En tiros libres no mejora (FTM +0.0007 ± 0.0009,
FTA −0.0002 ± 0.0009). El candidato quedó en el borde de la rejilla (mix 0.25, últimos 3): un peso menor no se probó. La
prueba comparte temporada con la que ya eligió las ventanas del 21 de diciembre: `prop_log` dirá si aguanta en vivo.

## Límites de esta ingeniería inversa

- Solo bundle público sin sesión Pro; los números reales de props viajan por la
  API REST privada, que **no** se consultó.
- Los nombres de campo (`points`, `ftMade`, `passing.yards`…) son el **contrato
  interno** de Outlier con su backend; sirven para entender la taxonomía, no para
  llamar a su API.
- `inferences` de REA son de baja confianza por diseño (candidatos de endpoint
  por sintaxis, no ejecución). Las citas de esquema Zod sí son estructura real del
  bundle.
