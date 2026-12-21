# Outlier — herramientas Pro (EV+, Arbitraje) e Insights

Ingeniería inversa del bundle público de `app.outlier.bet` con REA
(`morluto/rea`, `analyze-web-bundle`) el 2026-12-21. Complementa
`docs/outlier-models.md` (props) y `docs/outlier-spec.md` (funcional). No se copia
código ni datos ni se llama a la API privada (`/api`, bloqueada por robots.txt).

Como con los props: **el cliente solo presenta; el cálculo vive en el servidor.**
EV+, arbitraje e insights reciben oportunidades ya calculadas y las muestran,
ordenan y filtran. Lo único que el cliente computa es el reparto de stake, la
fracción de Kelly y el formato de cuotas.

## Cambio actual importante: Middles y Boosts están retirados

En el bundle de hoy, el router hace:

```
case "boosts": case "middle": case "ev":  → redirect("/pro/ev")
```

`/pro/boosts` y `/pro/middle-bets` **ya no son funciones vivas**: redirigen a EV+.
La superficie Pro actual es solo **EV+ y Arbitraje** (más Insights y Trending, que
son gratuitos). La descripción de Middles/Boosts en `docs/outlier-spec.md` quedó
del recorrido del 2026-10-18 y hoy es histórica.

## EV+ ( /pro/ev )

### En sus propias palabras (del diálogo "What is EV+?")

> "Positive expected value (EV+) simply refers to situations where the potential
> payout from a bet is higher than the risk involved. Sharp bettors look for these
> scenarios since the bet is expected to be profitable in the long run as variances
> play out."
>
> "Calculating expected value is actually a simple concept, but hard to do without
> all the right data points from sportsbooks. Outlier helps to simplify for you and
> alert you to opportunities quickly."
>
> Ejemplo que usan (citado): "if a bettor places a $100 bet … with a $200 payout,
> and the probability of that team winning is 60% …". Concluyen: "Since the
> expected value of the bet is positive ($80), the bettor should strongly consider
> placing this bet … Note that even consistent EV+ betting may result in losses in
> the short run."

La idea general: `EV = p · ganancia − (1−p) · riesgo`, con `p` = probabilidad justa
del consenso sin vig. (No capturé la línea aritmética intermedia de su ejemplo, así
que cito sus cifras tal cual sin reconstruir la cuenta.)

El valor de todo EV+ es: **una probabilidad justa buena** (la del consenso sin vig
de casas afiladas) comparada con **la mejor cuota disponible**. Si la cuota paga
más que la probabilidad justa, hay EV+.

### El motor de devig (lo que hace la probabilidad "justa")

- El usuario elige un conjunto de **casas de devig**: marcadas **OBLIGATORIA**
  (`reqBooks`) u **OPCIONAL** (`optBooks`), con **pesos** (`weights`, p. ej.
  `100,25,25,25,25`) que se normalizan, y un **mínimo de casas** (`minBooks`).
  Casas disponibles en el bundle: **Pinnacle, Circa, FanDuel, DraftKings, BetMGM,
  Caesars, Fanatics, Novig, ProphetX, PrizePicks, Underdog**.
- Por cada lado del mercado se quita el vig con el **método elegido** y se combina
  entre casas con los pesos → **valor justo (FV)**.
- **7 métodos de devig**, todos calculados en el servidor y enviados juntos:
  `MULTIPLICATIVE` (por defecto), `ADDITIVE`, `SHIN`, `POWER`, `PROBIT`, `AVERAGE`,
  `WORSTCASE` (Worst-case).
- Avisos de la UI: "Please select at least one devig book", "To use this filter,
  please select at least two devig books" (para Variación), "Set Devig books to all
  optional", "Sort by devig book count".

### Columnas y filtros

- Columnas ordenables: **EV, Best Odds, Implied Probability, FV, Kelly, Width,
  Variation, Start time**. Orden por defecto: EV desc.
- **FV** = valor justo en americano (con su vig%). **Width** = ancho del mercado
  (distancia entre los dos lados, centavos americanos; filtro "hasta 40"):
  mercados anchos = menos fiables. **Variation** = desacuerdo entre las casas de
  devig (`weightedCoefficientOfVariation`; filtro "hasta 3%").
- Filtros (`filterId`): `MIN_EV`, `MIN_KELLY`, `KELLY_MULTIPLIER`, `DEVIG_BOOKS`,
  `DEVIG_METHOD`, `MAX_WIDTH`, `VARIATION`, `MAX_VIG`, `MAX_BET`, `ODDS`,
  `NO_VIG_ODDS`, `BET_TYPES`, `LEAGUES`, `DATE_RANGE`, `ALT_LINES`, `SHOW_HIDDEN`.
- **Presets** guardados (NBA/NFL/MLB Player Props, Pinnacle, Outlier Odds, Sharp
  Gamelines) se cargan del servidor ("Setting default filter preset").
- **EvOddsMovement**: muestra el movimiento de la cuota sin vig en el tiempo
  (`DevigDetails` por fila).

### Lo que el servidor manda por oportunidad

```
calculatedEV[método] = { ev, kelly }              // EV% y Kelly completo por método
evStatistics[método]  = { books[], normalizedWeights[], evWeightedStandardDev, evWeightedCoefficientOfVariation }
devigOddsStatistics   = { books[], normalizedWeights[], weightedStandardDev, weightedCoefficientOfVariation }
+ noVigOdds por método, vig, width, odds{american,decimal,fraction}
```

El cliente solo hace: `stake = calculatedEV[método].kelly * OM[mult]` con
`OM = {FULL:1, HALF:.5, QUARTER:.25, EIGHTH:.125}`, y convierte cuotas
(`decimal = a>0 ? a/100+1 : 100/(-a)+1`; `prob = 1/decimal`).

## Arbitraje ( /pro/arbitrage )

### En sus palabras

> "Betting on opposite outcomes ensures one of the bets will win."
> "Enter the bet amount to calculate your profit."
> "There are currently no arbitrage opportunities available." /
> "This arbitrage opportunity is no longer available."

### Cómo funciona

- El **servidor** entrega las oportunidades ya detectadas: cada una con
  `arbitragePercent` (el % de arbitraje) y las **patas** (`bets`/`books`): lado,
  cuota y casa de cada pata.
- El **cliente** solo: filtra por **Arbitraje % mínimo** (`minArb`), deja escribir
  el **monto** y **reparte el stake** entre las patas para igualar el retorno, y
  calcula el `profit`.
- Marco (estándar de la industria, que es lo que implementa): con cuotas decimales
  `d₁,d₂` de lados opuestos, `arbSum = 1/d₁ + 1/d₂`. Hay arbitraje si `arbSum < 1`;
  el margen es `arbitragePercent = (1/arbSum − 1)`. Reparto para banca `B`:
  `stakeᵢ = B·(1/dᵢ)/arbSum`, profit garantizado `= B·(1/arbSum − 1)`.
- Incluye props, totales de partido y líneas alternativas. Flujo de colocación:
  checkout por casa con deeplink / **QR** ("Scan QR code to continue on …"),
  casilla "I have already placed this bet".

## Insights ( /:league/trending/insights ) — gratuito

- Es un **feed de rachas/tendencias** ya calculadas por el servidor. El **texto de
  cada insight se genera en el servidor** (no está en el bundle); el cliente solo
  arma la fila.
- Columnas/campos por fila (`id`): `subjectType` (TEAM / PLAYER / TEAM_PLAYER),
  `playerId`, `teamId`, `eventId`, `competitionId`, `date`, `position`,
  `period_proposition` (la estadística + tramo), `hitRate` (+ barra de aciertos),
  `bestOdds` (mejor cuota/casa), `positiveEv` (bandera EV+), `splits`.
- Orden: **Date** o **Hit rate**. Tipos de filtro (`SINGLE/MULTI/RANGE/BOOL`):
  `BOOKS, COMPETITIONS, GAMES, HIT_RATE, ODDS, OVER/UNDER, PLAYERS, POSITION,
  PROPOSITIONS, SPLITS, TEAMS`. `MULTI` agrupa (p. ej. varios insights por jugador
  o partido).
- Plantillas de frase observadas en vivo (2026-10-18, ver `outlier-spec.md`):
  rachas seguidas, "k de los últimos n", ATS local/visita, como favorito/no
  favorito, over/under vs. defensas flojas. Equivalentes en español ya existen en
  Oddsy (`lib/*`, `insightsFor`/`teamInsights`).

## Qué toma Oddsy de aquí

1. **EV+ es replicable como *marco*, no como dato**: valor justo = consenso sin
   vig ponderado entre fuentes afiladas; confianza = inverso de la variación;
   ancho del mercado como filtro de calidad; EV = cuota mejor vs. prob. justa;
   stake por Kelly fraccionado. Falta la materia prima (cuotas multi-casa) que
   Oddsy no consume; si algún día hay ≥2 fuentes de línea, el motor de devig (7
   métodos) y el EV son directos del lado servidor.
2. **Arbitraje/Middles dependen 100% de precios de varias casas** → fuera del
   alcance de Oddsy con datos gratis; además Outlier ya **retiró Middles y Boosts**.
3. **Insights sí es terreno de Oddsy**: feed de rachas con hit rate + bandera de
   valor; Oddsy ya genera las plantillas y puede añadir la bandera "valor" cuando
   tenga una línea de referencia.
4. **Lección de diseño**: Outlier concentra el modelo en el servidor y mantiene el
   cliente como capa de presentación/calculadora. Oddsy debería hacer igual: el
   modelo (ratings, proyecciones, hit rates, Opp Rank) en `lib/`+API, y las vistas
   solo formatean.
