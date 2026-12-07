# Tenis: Elo, saque/resto y primer set — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bajar el log-loss y acercar a 1 la pendiente de calibración del tenis (ATP, WTA, Challenger) sin romper nada de lo publicado, con cada cambio demostrado por un backtest sin fuga.

**Architecture:** Primero un laboratorio (`scripts/tennis-lab.mjs`) que corre variantes del modelo sobre los mismos tramos y decide con una regla fija si una variante entra. Después, una mejora por tarea dentro de `lib/tennis.mjs`, cada una detrás de una opción con el valor actual por defecto, para que el laboratorio compare "antes" y "después" en la misma corrida. Lo que no pasa la regla se borra.

**Tech Stack:** Node ESM, `node --test`, datos en `data/*-history.json`, métricas publicadas en `docs/accuracy.json`.

**Spec:** conversación del 2026-12-07 (ideas 1 «Elo», 3 «saque/resto» y 4 «primer set»), más el diagnóstico de `docs/accuracy.json`: pendiente ATP 0.82, Challenger 0.7, WTA 0.94; RPS del 1er set 0.0834 contra 0.0838 del histograma.

## Lo que este plan no promete

Ningún modelo de tenis acierta siempre. Un partido 80/20 lo gana el 20 % una vez de cada cinco, y eso no es un error del modelo. "Excelente" acá significa tres cosas medibles: (1) log-loss menor que hoy, (2) que cuando dice 70 % gane cerca del 70 % (pendiente cerca de 1), (3) acercarse al cierre de Pinnacle, que es la mejor estimación pública que existe. Cada número que entre al modelo tiene que haber ganado en datos que no vio al ajustarse.

## Global Constraints

- Ajuste en 2025, prueba en 2026 (ATP/WTA). Challenger: ajuste feb–abr 2026, prueba may–nov 2026. Igual que `scripts/backtest.mjs` hoy. Nunca ajustar con el tramo de prueba.
- `matchProb(elo, aId, bId, surface)` y `eloStep(elo, m)` conservan su firma: `lib/markets.mjs`, `scripts/*` y la API los llaman así.
- Los snapshots viejos (`data/atp-elo.json`, `wta-elo.json`, `wta125-elo.json`, `challenger-elo.json`) deben seguir cargando hasta que el workflow los regenere.
- Sin dependencias nuevas. Sin datos con licencia no comercial (excluye el repositorio de Sackmann).
- Solo fútbol, básquet y tenis; el LLM es Gemini gratis (no afecta a este plan, pero no se agrega otro).
- Commits en la rama `oddsy-2.0`; revisar `git diff --cached` antes de cada commit (otras sesiones comparten el índice). No desplegar: el push a `main` despliega.

## Tres tramos de datos, no dos

Si probamos 6 variantes con 50 combinaciones cada una contra 2026 y nos quedamos con la que mejor sale, 2026 deja de ser prueba: elegimos el ganador mirándolo. Por eso:

| Tramo | ATP / WTA | Challenger | Para qué |
|---|---|---|---|
| Ajuste | hasta 2025-12-31 | 2026-02-01 a 2026-04-30 | grillas de parámetros |
| Desarrollo | 2026-01-01 a 2026-09-30 | 2026-05-01 a 2026-08-31 | Regla de entrada de cada tarea |
| Sellado | 2026-10-01 a 2026-11-30 (≈ 517 ATP) | 2026-09-01 a 2026-11-30 | se abre **una sola vez**, en la Task 8 |

El laboratorio se niega a puntuar el tramo sellado salvo con `--sellado`, y la Task 8 es la única que lo pasa. Si el modelo final no mejora en el sellado, no se publica, aunque haya mejorado en desarrollo.

## Regla de entrada (la usan todas las tareas)

Una variante entra solo si, en el tramo de desarrollo:
1. baja el log-loss en ATP **y** en Challenger al menos 0.001 (menos que eso no se nota en una cuota), y no lo sube más de 0.0005 en WTA;
2. el intervalo bootstrap al 95 % de la diferencia de log-loss contra la versión actual queda entero por debajo de 0 en al menos un circuito. El remuestreo es **por semana de torneo** y no por partido: los partidos de una misma semana comparten jugadores y no son independientes, y remuestrear por partido da intervalos demasiado estrechos;
3. la pendiente ajustada queda igual o más cerca de 1.

Si no cumple, se borra el código de la variante y se anota el resultado en `docs/auditoria-modelos-2026-12-05.md`.

## Review Focus

- Snapshot viejo sin el campo nuevo `u`: `ratingOf` debe devolver el rating con la incertidumbre de un jugador nuevo, no `NaN`.
- Jugador que vuelve después de 9 meses lesionado: su probabilidad debe acercarse al 50 % respecto de la que tenía antes del parón.
- Dos partidos del mismo jugador el mismo día (qualy y cuadro): el orden por fecha debe ser estable y la inactividad entre ellos 0, no negativa.
- Partido con retiro: no cambia ni el rating ni la incertidumbre (hoy `eloStep` ya los ignora).
- Torneo con superficie mal deducida por el nombre: el resultado no debe depender de una superficie que el jugador nunca jugó (peso de superficie con 0 partidos = Elo general).

---

### Task 0: Empezar a guardar Pinnacle hoy (antes que todo)

La comparación contra Pinnacle necesita semanas de calendario, no de trabajo. Por eso va primero: mientras se hacen las Tasks 1 a 6, el reloj ya corre. El contenido es el de la Task 7 de abajo; se ejecuta acá y la Task 7 solo lee lo acumulado.

### Task 1: Laboratorio de comparación

**Files:**
- Create: `scripts/tennis-lab.mjs`
- Test: `test/tennis-lab.test.mjs`

**Interfaces:**
- Consumes: `finished`, `eloStep`, `matchProb` de `lib/tennis.mjs`; `slopeOf` de `scripts/backtest.mjs`; `calibrate` de `lib/challenger.mjs`.
- Produces: `predictWith(matches, { fitFrom, testFrom, testTo, opts }) -> Array<{ id, p, y }>` (p sin calibrar, y = 1 si gana A); `score(preds, slope) -> { n, logloss, brier, ece }`; `bootDiff(predsA, predsB, n = 1000, seed = 1) -> { mean, lo, hi }` (diferencia de log-loss B − A, mismos partidos por id, remuestreo por semana ISO del partido); `window(circuit, 'fit' | 'dev' | 'sealed')` con las fechas de la tabla de tramos; puntuar `'sealed'` sin la bandera `--sellado` lanza error; `passes(results) -> boolean` con la Regla de entrada. CLI: `node scripts/tennis-lab.mjs <variante>` imprime una tabla por circuito.

- [ ] **Step 1: Test que falla.** En `test/tennis-lab.test.mjs`:
  - `bootDiff` de dos listas idénticas da `mean === 0`, `lo === 0`, `hi === 0`.
  - `bootDiff` con la misma `seed` da el mismo resultado dos veces.
  - `score([{p:0.5,y:1},{p:0.5,y:0}], 1).logloss` ≈ `Math.log(2)` (0.6931).
  - `ece` de predicciones perfectamente calibradas (100 con p=0.7 y 70 aciertos) < 0.01.
  - `passes` rechaza una variante que mejora ATP y empeora Challenger.
  - `passes` rechaza una mejora de 0.0007 aunque su intervalo excluya 0.
  - `bootDiff` con dos partidos de la misma semana los mete o saca juntos (contar ids por remuestreo).
  - `window('atp', 'sealed')` sin la bandera lanza un error.
- [ ] **Step 2:** `node --test test/tennis-lab.test.mjs` → FAIL (módulo no existe).
- [ ] **Step 3:** Implementar. Bootstrap con un PRNG con semilla (mulberry32, 6 líneas), no `Math.random`. ECE con 10 bins iguales de p. `predictWith` pasa `opts` a `eloStep`/`matchProb` como tercer y quinto argumento opcional (ver Task 2).
- [ ] **Step 4:** `node --test test/tennis-lab.test.mjs` → PASS.
- [ ] **Step 5: Verificar que el laboratorio reproduce lo publicado.** `node scripts/tennis-lab.mjs actual --sellado --todo-2026` (el único uso de la bandera fuera de la Task 8, porque compara con números ya publicados y no elige nada) debe dar ATP 2026 log-loss 0.6292 ±0.0005 y pendiente 0.82, Challenger 0.658 ±0.001 y 0.7. Si no coincide, parar y encontrar la diferencia antes de seguir: es un bug del laboratorio o del backtest publicado, y cualquiera de los dos invalida lo que viene.
- [ ] **Step 6:** Commit `Laboratorio del tenis: compara variantes del Elo con bootstrap y la regla de entrada`.

### Task 2: Incertidumbre del rating (estilo Glicko)

**Files:**
- Modify: `lib/tennis.mjs:300-344` (bloque Elo)
- Test: `test/tennis.test.mjs`

**Interfaces:**
- Consumes: Task 1.
- Produces: cada rating gana `u` (desvío, en puntos Elo) y `t` (ms del último partido). `eloStep(elo, m, opts = ELO)`, `matchProb(elo, a, b, surface, opts = ELO)`. `export const ELO = { u0, uMin, c, glicko: false }`.

Modelo: antes de cada partido, `u² ← min(u0², u² + c² · días_inactivo)`. La probabilidad usa `pElo` con la diferencia dividida por `sqrt(1 + 3·q²·(ua² + ub²)/π²)`, `q = ln10/400`. K efectivo = `K(n) · (u / u0)` con piso `K(n) · uMin/u0`. Tras el partido, `u ← max(uMin, u · 0.97)`. Con `glicko: false` todo queda exactamente como hoy.

- [ ] **Step 1: Tests que fallan.**
  - Con `glicko: false`, `eloFrom` sobre `data/atp-history.json` da los mismos ratings que antes del cambio (comparar los 20 primeros jugadores al 1e-9).
  - Jugador con rating 1700 contra 1500: con `u` alto para ambos la p está más cerca de 0.5 que con `u = uMin`.
  - 270 días sin jugar suben `u` y nunca por encima de `u0`.
  - Rating cargado sin `u` (snapshot viejo) → `matchProb` devuelve un número finito.
  - Partido con `retired: true` no cambia `u` ni `t`.
- [ ] **Step 2:** `node --test test/tennis.test.mjs` → FAIL.
- [ ] **Step 3:** Implementar. Ajustar `u0`, `uMin`, `c` con una grilla (u0 ∈ {150, 200, 250, 350}, uMin ∈ {40, 60, 80}, c ∈ {2, 4, 6, 8}) **solo en el tramo de ajuste**; dejar los ganadores en `ELO`.
- [ ] **Step 4:** `node --test` completo → PASS.
- [ ] **Step 5:** `node scripts/tennis-lab.mjs glicko`. Si pasa la Regla de entrada, poner `glicko: true` por defecto, regenerar los snapshots (`node scripts/tennis-elo-snapshot.mjs`, `scripts/challenger-snapshot.mjs`) y correr `node scripts/backtest.mjs` para reescribir `docs/accuracy.json`. Si no pasa, revertir y anotar.
- [ ] **Step 6:** Commit.

### Task 3: Superficies con correlación aprendida

**Files:**
- Modify: `lib/tennis.mjs` (bloque Elo)
- Test: `test/tennis.test.mjs`

**Interfaces:**
- Consumes: Task 2 (`ELO`, opts).
- Produces: `ELO.rho = { 'hard-clay', 'hard-grass', 'clay-grass' }` y `ELO.surfW`. Con `rho` ausente se comporta como hoy.

Modelo: un partido en superficie `s` actualiza también el rating de `s'` con `K · rho[s,s']`. El peso de la superficie en `blend` sube con los partidos jugados en ella: `w = surfW · ns/(ns + 10)`; con 0 partidos en esa superficie se usa el Elo general.

- [ ] **Step 1: Tests que fallan.** Con `rho` todo en 0 y `surfW = 0.4` sin el factor de partidos, ratings idénticos a la Task 2. Un jugador con 0 partidos en césped: `matchProb` en césped = la del Elo general.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implementar; grilla rho ∈ {0, 0.2, 0.4, 0.6} por par, surfW ∈ {0.3, 0.4, 0.5, 0.6}, en el tramo de ajuste.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** `node scripts/tennis-lab.mjs superficies` con la Regla de entrada; si pasa, valores por defecto y regenerar snapshots y `docs/accuracy.json`.
- [ ] **Step 6:** Commit.

### Task 3b: Ajuste conjunto de las Tasks 2 y 3

La incertidumbre y las superficies se pisan: las dos cambian cuánto se mueve un rating por partido. Ajustadas por separado, la segunda se ajusta sobre la primera ya fija y puede quedar en un óptimo peor. Antes de cerrar la Task 3, si las dos entraron:

- [ ] Descenso por coordenadas sobre (u0, uMin, c, rho×3, surfW) en el tramo de ajuste, partiendo de los ganadores de cada tarea, hasta que una vuelta entera mejore el log-loss menos de 0.0002.
- [ ] Regla de entrada contra el modelo de la Task 3. Si no pasa, quedan los valores por separado.

### Task 4: Un solo Elo para Challenger y ATP

**Files:**
- Modify: `lib/challenger.mjs` (uso de `NEW_DROP` y del arranque), `scripts/backtest.mjs` (predicción ATP)
- Test: `test/challenger.test.mjs`

**Interfaces:**
- Consumes: historia ATP (`data/atp-history.json`) y Challenger (el snapshot de LiveScore).
- Produces: `mergedHistory(atp, challenger) -> matches[]` ordenada por fecha, sin duplicados por id de jugador; requiere un mapeo de ids de LiveScore a ESPN por nombre normalizado.

- [ ] **Step 1: Investigar antes de codificar.** Medir cuántos jugadores del ATP 2026 con menos de 20 partidos ATP aparecen en el Challenger. Si son menos del 10 % de los partidos de prueba, cerrar la tarea sin código y anotarlo: no puede mover el número.
- [ ] **Step 2: Tests que fallan.** `mergedHistory` une al mismo jugador con nombres "Cerúndolo, J.M." y "Juan Manuel Cerundolo" pero no confunde a dos hermanos con la misma inicial y apellido (caso real: Cerúndolo J.M. y F.).
- [ ] **Step 3:** Implementar el mapeo por apellido + nombre completo; si hay ambigüedad, no unir.
- [ ] **Step 4:** PASS; `node scripts/tennis-lab.mjs unido` con la Regla de entrada, midiendo aparte el subconjunto de jugadores nuevos en ATP.
- [ ] **Step 5:** Commit.

### Task 5: Saque/resto por jugador con los datos que hay

**Files:**
- Modify: `lib/tennis.mjs` (`matchDistFrom`, `setLengthFrom`)
- Test: `test/tennis.test.mjs`

**Interfaces:**
- Consumes: `fit.D` de `setLengthFrom` (estilo: sacador > 0, restador < 0).
- Produces: `matchDistFrom(p, bestOf, { c, sigma, styleA, styleB })`: hoy los dos jugadores comparten el centro `c`; con estilos, cada uno saca con `c + D_propio − D_rival·k` antes de sumar la brecha `d`.

Límite conocido: sin estadísticas de puntos (ESPN no las trae), el estilo sale de los marcadores de los sets. No es el saque/resto "de verdad"; es la mejor aproximación con datos libres. Si en el futuro aparece una fuente comercial con puntos de saque, se reemplaza `D` por esos datos sin cambiar la interfaz.

- [ ] **Step 1: Tests que fallan.** Con `styleA = styleB = 0`, `matchDistFrom` da lo mismo que hoy (al 1e-12). Dos sacadores fuertes (D = +0.03) dan más tie-breaks que dos restadores (D = −0.03) con la misma p.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implementar; ajustar `k` ∈ {0, 0.25, 0.5, 1} en el tramo de ajuste con `scripts/tennis-markets-backtest.mjs`.
- [ ] **Step 4:** PASS. Criterio: baja el log-loss de `ou_games`, `games_hcp` y `ou_sets` en ATP y Challenger 2026 sin subir el de `ml`.
- [ ] **Step 5:** Commit.

### Task 6: Primer set con su propia forma del día

**Files:**
- Modify: `lib/tennis.mjs` (`firstSetGames`, `SET_LEN`)
- Test: `test/tennis.test.mjs`

**Interfaces:**
- Produces: `SET_LEN.sigma1` (desvío del centro en el primer set). Ausente = `SET_LEN.sigma` (como hoy).

- [ ] **Step 1: Tests que fallan.** Con `sigma1 = sigma`, `firstSetGames` idéntico al actual. Con `sigma1` mayor, la masa en 13 (tie-break) y en 6 (6-0) sube.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implementar; grilla sigma1 ∈ {0.02, 0.03, 0.04, 0.05} en mar–dic 2025.
- [ ] **Step 4:** PASS; `node scripts/tennis-set1-backtest.mjs`. Entra si el RPS de 2026 baja de 0.0834 y no sube el Brier de ninguna de las cuatro líneas.
- [ ] **Step 5:** Commit.

### Task 7: Medirse contra Pinnacle

**Files:**
- Modify: `lib/picklog.mjs` (fila del pick), migración nueva en `supabase/migrations/`
- Test: `test/picklog.test.mjs`

**Interfaces:**
- Consumes: `pinnacleLine` de `lib/pinnacle.mjs`.
- Produces: columna `pinnacle_p` (probabilidad sin margen de Pinnacle al congelar el pick) en el registro de picks de tenis; en `docs/accuracy.json`, `tennis.vsPinnacle = { n, loglossModel, loglossPinnacle }` cuando haya ≥ 300 partidos.

Hoy no hay historia de Pinnacle guardada para el tenis, así que esta tarea solo empieza a guardar. El primer número confiable llega en unas 3–4 semanas. Ojo con la cuota de The Odds API: comprobar en el panel cuántas consultas sobran antes de activarla.

- [ ] **Step 1: Test que falla.** Un pick de tenis con línea de Pinnacle 1.50/2.70 guarda `pinnacle_p` ≈ 0.643 (sin margen, normalizado); sin línea, `null`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar + migración. **Step 4:** PASS.
- [ ] **Step 5:** Commit. Aplicar la migración en Supabase solo con el visto bueno del usuario.

### Task 8: Cierre

- [ ] `node scripts/tennis-lab.mjs final --sellado`: el modelo final contra el actual en el tramo sellado. Si el log-loss no baja en ATP y Challenger, no se publica nada y se anota por qué.
- [ ] `npm test` completo → PASS.
- [ ] `node scripts/backtest.mjs`, `node scripts/tennis-markets-backtest.mjs`, `node scripts/tennis-set1-backtest.mjs` → `docs/accuracy.json` actualizado; tabla antes/después en `docs/auditoria-modelos-2026-12-05.md`.
- [ ] Revisar a mano 10 partidos de la próxima jornada: probabilidades razonables, sin `NaN`, sin 0 % ni 100 %.
- [ ] No hacer push a `main` sin el visto bueno del usuario.
