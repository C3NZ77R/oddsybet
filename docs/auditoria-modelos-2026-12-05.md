# Auditoría de modelos · 5 de diciembre de 2026

Qué se midió con el registro de picks del primer mes, qué se cambió, con qué evidencia y qué se dejó igual. Rama `claude/modelos-2-a21cb3` (la `modelos-2` del plan `docs/superpowers/plans/2026-12-05-oddsybet-2.0.md`).

## 1. Lo más importante

1. **El tenis subestimaba el Menos de games y de sets por diez puntos.** El modelo trataba cada set como independiente y daba un 2-0 o 0-2 en el 52–54 % de los partidos a tres sets; en la ATP y el Challenger pasa el 63–64 %. Por eso el Menos de games y de sets se cumplía 60–64 % cuando el modelo decía 51–52 %, en 8.000 picks del registro. Se corrigió en el modelo base con una «forma del día» compartida entre sets, medida fuera de muestra.
2. **El aprendizaje automático lleva dos semanas apagado en fútbol y básquet, y eso está bien.** Desde el 23 de noviembre casi todos los picks de esos deportes se cotizan con la línea de la casa, que el aprendizaje no usa por diseño. El único ajuste aprendido que seguía vivo era el del tenis, y tapaba justo el fallo del punto 1.
3. **Dos mercados no aguantaron el mes.** El total de puntos de la NBA mezclaba 20 % de modelo con la línea y el lado que elegía acertó 73 de 173 (42 %). Ambos marcan con el modelo solo prometió 57 % y cumplió 49 % en 452 picks. El primero queda con la línea sola; el segundo deja de salir como pick cuando el partido no tiene línea.
4. **No hay un solo dato de Betano.** `betano_odds`, `close_odds` y `clv` están vacíos en las 33.941 filas, y `betano_read` y `betano_history` no tienen filas. El retorno a la cuota de Betano y el CLV no se pueden medir, y el «valor contra Betano» está trabajando a ciegas. Es lo primero que hay que arreglar para poder reforzar las cuotas con datos.
5. **El acierto histórico que se mostraba junto a cada pick salía del backtest, no de lo que pasó.** En el Ganador de la NBA prometía 88 % para picks de 70–80 % que en el registro acertaron 75 %. Ahora sale del registro cuando el tramo junta 100 picks.

## 2. Datos

| Fuente | Qué es | Filas cerradas | Fechas |
|---|---|---:|---|
| `pick_log`, `source = backfill` | Relleno hacia atrás con el modelo solo: sin línea de la casa, sin ajuste aprendido (`p = p_raw`) | 27.109 | 7 jul – 4 nov 2026 |
| `pick_log`, `source = live` | Lo que la app publicó de verdad | 4.879 | 4 nov – 5 dic 2026 |
| `pick_model` | Un modelo aprendido por día | | 5 nov – 5 dic |
| `pick_state` | Estado del relleno | terminado | |

Por deporte, cerradas (ganada o perdida): tenis 24.121 de relleno y 3.726 en vivo; fútbol 1.872 y 514; básquet 1.116 y 639. Además hay 1.932 anuladas (devoluciones, retiros) y 21 pendientes.

Lo que **no** hay: ninguna cuota de Betano ni de cierre (0 de 33.941 filas), ni lecturas en `betano_read` o `betano_history`. `/api/picks?league=nba` en producción responde `betano: null`. Los modelos de props, córners, tarjetas y en vivo no escriben en el registro, así que de ellos no hay mes que medir (sección 10).

Todo se consultó con agregados SQL de solo lectura. No se escribió nada en la base.

## 3. Cómo se midió

- **Dijo** es el promedio de la probabilidad publicada; **cumplió**, la fracción de picks ganados, con su intervalo de Wilson al 95 %. Un ⚠ marca las celdas donde lo dicho queda fuera del intervalo.
- **Brier** y **log-loss** del pick (menor es mejor; una moneda da 0,25 y 0,693).
- **Retorno a cuota mínima**: ganancia por peso apostado si cada pick mostrado (p ≥ 50 %) se hubiera jugado justo a su `min_odds`. Como `min_odds = 1,05 / p`, un modelo calibrado da +5 % por construcción. No es dinero real: nadie sabe si Betano ofreció esa cuota. Sirve para ver dónde la cuota mínima pedía de más (retorno muy por encima de +5 %: el modelo se quedaba corto) o de menos.
- **Retorno a la cuota de Betano y CLV**: no medibles, no hay datos (sección 9).
- Se miraron unas 100 celdas. Con tantas comparaciones, dos o tres ⚠ salen por azar; solo se actuó donde el desvío era grande, coherente entre ligas o periodos, y tenía una causa.
- Ningún parámetro se ajustó con menos de 200 picks cerrados. Los cambios se ajustaron en un periodo y se midieron en otro posterior, o con el backtest histórico. Los picks de un mismo partido en varios mercados no son independientes; cuando importa, se dice.

## 4. Tenis

### 4.1 Modelo solo (relleno, jul–nov)

| Liga · mercado | n | Dijo | Cumplió (Wilson 95 %) | Brier | Log-loss | Retorno a cuota mínima |
|---|---:|---:|---:|---:|---:|---:|
| ATP · Primer set | 1317 | 60,8 % | 61,9 % (59,2–64,5 %) | 0,2301 | 0,6521 | +7,2 % |
| ATP · Hándicap de games | 1317 | 56,9 % | 56,9 % (54,2–59,5 %) | 0,2424 | 0,6777 | +5,0 % |
| ATP · Ganador | 1312 | 65,8 % | 63,9 % (61,2–66,4 %) | 0,2232 | 0,6387 | +2,6 % |
| ATP · Total de games | 1317 | 52,3 % | 59,3 % (56,6–61,9 %) ⚠ | 0,2448 | 0,6828 | +19,2 % |
| ATP · Games del 1er set | 1317 | 55,2 % | 55,7 % (53,0–58,4 %) | 0,2455 | 0,6842 | +6,4 % |
| ATP · Total de sets | 1317 | 54,5 % | 61,7 % (59,0–64,2 %) ⚠ | 0,2402 | 0,6732 | +19,4 % |
| Challenger · Primer set | 2704 | 57,6 % | 58,8 % (56,9–60,6 %) | 0,2391 | 0,6709 | +7,4 % |
| Challenger · Hándicap de games | 2704 | 55,6 % | 58,0 % (56,1–59,8 %) ⚠ | 0,2435 | 0,6800 | +10,0 % |
| Challenger · Ganador | 2704 | 61,1 % | 61,1 % (59,2–62,9 %) | 0,2338 | 0,6600 | +5,6 % |
| Challenger · Total de games | 2704 | 51,4 % | 60,9 % (59,1–62,8 %) ⚠ | 0,2455 | 0,6841 | +24,6 % |
| Challenger · Games del 1er set | 2704 | 53,0 % | 55,7 % (53,9–57,6 %) ⚠ | 0,2460 | 0,6851 | +10,6 % |
| Challenger · Total de sets | 2704 | 51,8 % | 64,2 % (62,3–66,0 %) ⚠ | 0,2443 | 0,6817 | +30,4 % |

El ganador, el primer set y el hándicap de games estaban bien calibrados (el ganador de la ATP algo confiado: 65,8 % dicho, 63,9 % cumplido). Los totales no: el Menos de games y de sets se cumplía entre 7 y 12 puntos más de lo dicho, en las dos ligas, con muestras de miles. Por lado, el sesgo es de una sola dirección: en el Challenger el pick de Más games acertó 158 de 471 (33,5 %) y el de Menos 1.490 de 2.233 (66,7 %, dicho 51,7 %).

### 4.2 Lo publicado (en vivo, nov–dic), con el ajuste aprendido

| Liga · mercado | n | Dijo (ajustada) | Cumplió (Wilson 95 %) | Brier | Log-loss | Dijo el modelo solo | Brier solo | Log-loss solo | Retorno a cuota mínima |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| ATP · Primer set | 69 | 63,3 % | 69,6 % (57,9–79,2 %) | 0,2108 | 0,6112 | 63,3 % | 0,2106 | 0,6110 | +16,1 % |
| ATP · Hándicap de games | 69 | 57,9 % | 66,7 % (54,9–76,6 %) | 0,2263 | 0,6452 | 57,8 % | 0,2266 | 0,6457 | +21,0 % |
| ATP · Ganador | 68 | 67,7 % | 77,9 % (66,7–86,2 %) | 0,1741 | 0,5278 | 68,9 % | 0,1715 | 0,5219 | +21,9 % |
| ATP · Total de games | 69 | 58,1 % | 69,6 % (57,9–79,2 %) | 0,2288 | 0,6499 | 53,2 % | 0,2413 | 0,6756 | +25,4 % |
| ATP · Games del 1er set | 58 | 56,0 % | 58,6 % (45,8–70,4 %) | 0,2383 | 0,6693 | 56,2 % | 0,2396 | 0,6721 | +7,7 % |
| ATP · Total de sets | 58 | 57,9 % | 69,0 % (56,2–79,4 %) | 0,2346 | 0,6621 | 54,8 % | 0,2388 | 0,6706 | +27,3 % |
| Challenger · Primer set | 735 | 59,2 % | 57,6 % (53,9–61,1 %) | 0,2381 | 0,6687 | 57,4 % | 0,2381 | 0,6688 | +1,2 % |
| Challenger · Hándicap de games | 735 | 58,6 % | 58,6 % (55,0–62,1 %) | 0,2386 | 0,6698 | 55,6 % | 0,2393 | 0,6715 | +5,0 % |
| Challenger · Ganador | 732 | 61,7 % | 62,4 % (58,9–65,9 %) | 0,2283 | 0,6482 | 60,7 % | 0,2275 | 0,6464 | +6,3 % |
| Challenger · Total de games | 735 | 60,8 % | 61,6 % (58,1–65,1 %) | 0,2119 | 0,6148 | 51,3 % | 0,2443 | 0,6817 | +9,3 % |
| Challenger · Games del 1er set | 199 | 54,8 % | 48,7 % (41,9–55,6 %) | 0,2571 | 0,7075 | 52,7 % | 0,2537 | 0,7006 | -10,4 % |
| Challenger · Total de sets | 199 | 62,5 % | 61,3 % (54,4–67,8 %) | 0,2322 | 0,6569 | 51,5 % | 0,2444 | 0,6820 | +2,8 % |

El ajuste aprendido del tenis (en uso desde el 10 de noviembre) corrigió casi todo ese sesgo: en el total de games del Challenger el Brier bajó de 0,2443 a 0,2119. Lo hizo con un parche por lado (`s = −0,63` en total de games, `−0,44` en total de sets), sin arreglar la causa. Efectos secundarios: 136 picks de Más games del Challenger quedaron en 36 % y se escondieron, mientras el Menos de esos mismos partidos se cumplió 70,6 %; y en ganador y games del primer set el ajuste empeoró un poco al modelo solo (ganador del Challenger 0,2275 → 0,2283; games del primer set 0,2537 → 0,2571).

Total de sets y games del primer set dejaron de publicarse el 16 de noviembre porque Betano no los ofrece (`NOT_AT_BETANO`).

### 4.3 La causa y el arreglo: forma del día

La cadena de Markov (punto → game → set → partido) usaba la misma brecha de saque en todos los sets y puntos independientes. Eso hace los sets independientes entre sí. En la realidad, quien llega mejor ese día lo está en todos los sets, y los partidos se resuelven en dos sets mucho más de lo que la cadena cree.

`matchDistFrom` (`lib/tennis.mjs`) mezcla la cadena sobre una brecha del día `d ~ N(d0, DAY_FORM²)` con tres nodos de Gauss-Hermite, y busca el `d0` que deja la mezcla exactamente en la probabilidad de ganar del partido. `DAY_FORM = 0,045`: el ajuste en ATP 2025 dio 0,04 y en Challenger feb–abr 2026, 0,05–0,06; las dos quedan dentro del ruido de 0,045.

Fuera de muestra (ATP 2026 y Challenger may–nov 2026, partidos a tres sets, línea fija):

| Medida | ATP antes | ATP después | Challenger antes | Challenger después |
|---|---:|---:|---:|---:|
| Log-loss de «termina en dos sets» | 0,6758 | 0,6554 | 0,6837 | 0,6537 |
| Total de games, RPS | 0,1269 | 0,1216 | 0,1311 | 0,1199 |
| Total de games, log-loss en líneas 20,5–24,5 | 0,7105 | 0,6816 | 0,7346 | 0,6804 |
| Media de games del modelo (real: 23,5 y 22,9) | 25,13 | 23,27 | 25,44 | 23,63 |
| Diferencia de games, RPS | 0,0931 | 0,0926 | 0,1040 | 0,1012 |
| Primer set, log-loss | 0,6560 | 0,6573 | 0,6723 | 0,6719 |

Con el camino de producción completo (`scripts/tennis-markets-backtest.mjs`: Elo previo → calibración → `matchDistFrom` → `marketsFor` → `picksOf`, calificado con `gradePick`):

| Mercado | ATP antes: dijo / cumplió / log-loss | ATP después | Challenger antes | Challenger después |
|---|---|---|---|---|
| Total de sets | 55,1 % / 64,1 % / 0,6681 | 62,3 % / 62,5 % / 0,6600 | 51,6 % / 63,8 % / 0,6837 | 62,5 % / 63,8 % / 0,6537 |
| Total de games | 52,3 % / 59,7 % / 0,6839 | 57,9 % / 58,5 % / 0,6772 | 51,2 % / 59,8 % / 0,6852 | 58,2 % / 60,7 % / 0,6709 |
| Ganador | 62,8 % / 61,8 % / 0,6528 | 61,8 % / 62,6 % / 0,6479 | 60,1 % / 60,0 % / 0,6634 | igual |
| Primer set | 60,1 % / 61,9 % / 0,6562 | 59,6 % / 61,7 % / 0,6567 | 57,1 % / 58,1 % / 0,6723 | 58,0 % / 57,9 % / 0,6732 |
| Hándicap de games | 56,9 % / 57,2 % / 0,6797 | 57,1 % / 56,9 % / 0,6794 | 55,4 % / 57,5 % / 0,6791 | 56,1 % / 56,4 % / 0,6823 |

n: 3.151 partidos de ATP y 4.174 de Challenger. En total de games y hándicap el log-loss «en su propia línea» no se compara limpio entre antes y después porque la línea principal cambia con el modelo; ahí manda la calibración (dijo contra cumplió) y las medidas en línea fija de la tabla anterior. Primer set y hándicap de games quedan igual dentro del ruido.

Un efecto que se verá en la app: la línea principal de total de games baja unas dos unidades (de 24,5 a 22,5 en un partido parejo), que es donde la ponen las casas. El pick típico pasa de «Menos de 24,5 a 66 %» a «Menos de 22,5 a 58 %». Los dos son honestos; el segundo se parece a lo que Betano ofrece.

### 4.4 Pendiente de la ATP

El Elo de la ATP era confiado: en 2026 el favorito decía 65,5 % y ganó 62,7 % (3.152 partidos), y el registro dice lo mismo (65,8 % contra 63,9 %). El Challenger ya llevaba una pendiente de calibración (0,70). `scripts/backtest.mjs` ahora ajusta la de la ATP en la temporada anterior: 0,82 con 2025. En 2026 el log-loss baja de 0,6303 a 0,6292 y el Brier de 0,2202 a 0,2199. Es poco, va en la dirección del registro y corrige también todos los mercados que salen de esa probabilidad.

## 5. Básquet

### 5.1 Modelo solo (relleno)

| Liga · mercado | n | Dijo | Cumplió (Wilson 95 %) | Brier | Log-loss | Retorno a cuota mínima |
|---|---:|---:|---:|---:|---:|---:|
| NBA · Ganador | 174 | 65,7 % | 60,3 % (52,9–67,3 %) | 0,2417 | 0,6816 | -2,0 % |
| NBA · Total | 174 | 50,5 % | 55,7 % (48,3–62,9 %) | 0,2491 | 0,6914 | +16,2 % |
| NBA · Hándicap | 174 | 50,8 % | 45,4 % (38,2–52,8 %) | 0,2508 | 0,6947 | -6,0 % |
| WNBA · Ganador | 198 | 63,4 % | 70,7 % (64,0–76,6 %) ⚠ | 0,1910 | 0,5680 | +15,8 % |
| WNBA · Total | 198 | 50,6 % | 49,5 % (42,6–56,4 %) | 0,2502 | 0,6936 | +2,9 % |
| WNBA · Hándicap | 198 | 50,7 % | 53,0 % (46,1–59,9 %) | 0,2494 | 0,6920 | +10,0 % |

Juntas las dos ligas, el ganador dijo 64,5 % y cumplió 65,9 % (245 de 372). La WNBA se quedó corta y la NBA larga, las dos dentro de lo que da el azar con menos de 200 partidos por liga. No se toca el modelo normal.

### 5.2 Lo publicado (en vivo)

| Liga · mercado | n | Dijo | Cumplió (Wilson 95 %) | Brier | Log-loss | Retorno a cuota mínima |
|---|---:|---:|---:|---:|---:|---:|
| NBA · Ganador · modelo solo | 47 | 69,3 % | 78,7 % (65,1–88,0 %) | 0,1748 | 0,5321 | +20,8 % |
| NBA · Ganador · con línea | 152 | 67,8 % | 59,9 % (51,9–67,3 %) ⚠ | 0,2340 | 0,6610 | -7,7 % |
| NBA · Total · modelo solo | 47 | 50,5 % | 55,3 % (41,2–68,6 %) | 0,2484 | 0,6899 | +15,0 % |
| NBA · Total · con línea | 173 | 51,3 % | 42,2 % (35,1–49,6 %) ⚠ | 0,2531 | 0,6993 | -13,2 % |
| NBA · Hándicap · modelo solo | 47 | 51,3 % | 63,8 % (49,5–76,0 %) | 0,2451 | 0,6833 | +30,8 % |
| NBA · Hándicap · con línea | 173 | 51,3 % | 47,4 % (40,1–54,8 %) | 0,2513 | 0,6958 | -2,7 % |

**Ganador con línea, 59,9 % contra 67,8 %.** Es el dato más incómodo del mes y se revisó a fondo, porque con la línea el modelo casi no opina: la probabilidad sale del hándicap de la casa.

- El hándicap y el total anclados no tienen sesgo: el margen real del local menos la línea promedia −0,33 puntos (desvío 13,1; el modelo usa σ = 12,5) y el total real menos la línea, −0,57 (desvío 18,4; el modelo usa 19,2). 173 partidos.
- No hay asimetría local/visitante (47 de 82 y 44 de 70).
- En la temporada 2025-26 (244 partidos con línea guardada) el mismo cálculo dijo 70,1 % y cumplió 68,4 %.
- Usar el precio del ganador de la casa en vez de derivarlo del hándicap da log-loss 0,5671 contra 0,5676, y cada mitad de la temporada prefiere una opción distinta. Subir σ a 13,5 empeora (0,5689).

Conclusión: los favoritos de noviembre ganaron menos de lo normal (16–22 nov: 26 de 44; 23–29 nov: 18 de 41) con líneas que en margen estaban bien puestas. Es una racha de dos desvíos estándar en una celda entre cien. **No se cambia el anclaje del ganador.** Queda como lo primero que hay que volver a mirar en la próxima auditoría: si en 300 picks más sigue por debajo de 62 %, ya no es azar.

**Total con línea, 42,2 %.** Aquí sí había una decisión del modelo: `MODEL_WEIGHT.basketball.total = 0,2` mezclaba 20 % del total del modelo con la línea. Ese 0,2 se eligió en el backtest de 2025-26 con una ganancia de 0,001 en log-loss (0,6924 contra 0,6936) y las dos mitades de esa temporada pedían pesos opuestos (0 y 0,9). Fuera de muestra, el lado que el modelo empujaba acertó 73 de 173 (Wilson 35–50 %) con log-loss 0,6993, peor que una moneda. Sumando backtest y registro, 202 de 418 (48,3 %). El modelo no aporta nada al total de la casa: **el peso pasa a 0**.

## 6. Fútbol

### 6.1 Modelo solo (relleno), por mercado

| Liga · mercado | n | Dijo | Cumplió (Wilson 95 %) | Brier | Log-loss | Retorno a cuota mínima |
|---|---:|---:|---:|---:|---:|---:|
| Todas · 1X2 | 188 | 61,3 % | 64,4 % (57,3–70,9 %) | 0,2200 | 0,6300 | +10,2 % |
| Todas · Ambos marcan | 452 | 57,5 % | 48,9 % (44,3–53,5 %) ⚠ | 0,2558 | 0,7058 | -10,4 % |
| Todas · Doble oportunidad | 452 | 77,9 % | 77,9 % (73,8–81,5 %) | 0,1667 | 0,5105 | +5,2 % |
| Todas · Sin empate | 328 | 68,4 % | 69,5 % (64,3–74,2 %) | 0,1972 | 0,5779 | +6,8 % |
| Todas · Total | 452 | 56,2 % | 56,4 % (51,8–60,9 %) | 0,2433 | 0,6796 | +5,4 % |

1X2, doble oportunidad, sin empate y total de goles están calibrados. Ambos marcan no:

| Liga · mercado | n | Dijo | Cumplió (Wilson 95 %) | Brier | Log-loss | Retorno a cuota mínima |
|---|---:|---:|---:|---:|---:|---:|
| Liga BetPlay · Ambos marcan | 168 | 54,6 % | 44,0 % (36,8–51,6 %) ⚠ | 0,2576 | 0,7084 | -15,0 % |
| Premier · Ambos marcan | 90 | 56,3 % | 47,8 % (37,8–58,0 %) | 0,2565 | 0,7070 | -10,6 % |
| LaLiga · Ambos marcan | 109 | 57,5 % | 50,5 % (41,2–59,7 %) | 0,2464 | 0,6857 | -8,7 % |
| Libertadores · Ambos marcan | 22 | 60,5 % | 45,5 % (26,9–65,3 %) | 0,2696 | 0,7332 | -20,6 % |
| Champions · Ambos marcan | 63 | 65,4 % | 61,9 % (49,6–72,9 %) | 0,2613 | 0,7225 | +3,0 % |

Por debajo de lo dicho en las cinco ligas, peor que una moneda en tres, y los tramos altos tampoco se salvan (60–70 %: 59 de 108; 70–80 %: 7 de 16). El backtest de anclaje ya lo insinuaba: en LaLiga, Premier y Libertadores la línea le gana al modelo en Ambos marcan.

Por liga, el resto de mercados juntos:

| Liga · mercado | n | Dijo | Cumplió (Wilson 95 %) | Brier | Log-loss | Retorno a cuota mínima |
|---|---:|---:|---:|---:|---:|---:|
| Liga BetPlay · todos menos Ambos marcan | 528 | 67,2 % | 65,9 % (61,8–69,8 %) | 0,2074 | 0,6006 | +2,8 % |
| Premier · todos menos Ambos marcan | 272 | 65,0 % | 62,5 % (56,6–68,0 %) | 0,2218 | 0,6333 | +1,0 % |
| LaLiga · todos menos Ambos marcan | 344 | 66,5 % | 66,0 % (60,8–70,8 %) | 0,2070 | 0,5981 | +4,1 % |
| Libertadores · todos menos Ambos marcan | 62 | 66,2 % | 71,0 % (58,7–80,8 %) | 0,2071 | 0,5994 | +14,5 % |
| Champions · todos menos Ambos marcan | 214 | 67,6 % | 78,0 % (72,0–83,1 %) ⚠ | 0,1749 | 0,5308 | +23,0 % |

La Champions sale por encima (78 % contra 68 %), pero son 63 partidos con hasta cuatro picks cada uno que ganan o pierden juntos: el intervalo real es mucho más ancho que el de la tabla. Sin cambio.

### 6.2 Lo publicado (en vivo)

| Liga · mercado | n | Dijo (ajustada) | Cumplió (Wilson 95 %) | Brier | Log-loss | Dijo el modelo solo | Brier solo | Log-loss solo | Retorno a cuota mínima |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Todas · 1X2 · modelo solo | 14 | 67,1 % | 78,6 % (52,4–92,4 %) | 0,1648 | 0,5060 | 58,2 % | 0,1958 | 0,5799 | +22,8 % |
| Todas · 1X2 · con línea | 47 | 63,1 % | 61,7 % (47,4–74,2 %) | 0,2328 | 0,6569 | 63,1 % | 0,2328 | 0,6569 | +3,4 % |
| Todas · Ambos marcan · modelo solo | 40 | 50,1 % | 60,0 % (44,6–73,7 %) | 0,2220 | 0,6337 | 58,6 % | 0,2141 | 0,6171 | +38,5 % |
| Todas · Ambos marcan · con línea | 107 | 57,2 % | 55,1 % (45,7–64,2 %) | 0,2450 | 0,6832 | 57,2 % | 0,2450 | 0,6832 | +1,5 % |
| Todas · Doble oportunidad · modelo solo | 40 | 74,9 % | 85,0 % (70,9–92,9 %) | 0,1290 | 0,4252 | 76,9 % | 0,1260 | 0,4168 | +19,2 % |
| Todas · Doble oportunidad · con línea | 32 | 75,3 % | 65,6 % (48,3–79,6 %) | 0,2221 | 0,6326 | 75,3 % | 0,2221 | 0,6326 | -9,0 % |
| Todas · Sin empate · modelo solo | 33 | 64,5 % | 75,8 % (59,0–87,2 %) | 0,1878 | 0,5559 | 66,2 % | 0,1824 | 0,5438 | +22,6 % |
| Todas · Sin empate · con línea | 54 | 65,9 % | 66,7 % (53,4–77,8 %) | 0,2175 | 0,6254 | 65,9 % | 0,2175 | 0,6254 | +7,1 % |
| Todas · Total · modelo solo | 40 | 52,3 % | 57,5 % (42,2–71,5 %) | 0,2422 | 0,6776 | 55,5 % | 0,2394 | 0,6717 | +24,2 % |
| Todas · Total · con línea | 107 | 55,4 % | 52,3 % (43,0–61,6 %) | 0,2507 | 0,6945 | 55,4 % | 0,2507 | 0,6945 | -0,3 % |

El retorno de las filas «modelo solo» cuenta solo los picks que quedaron visibles (p ≥ 50 %); en Ambos marcan son 4 de 40, así que ese +38,5 % no significa nada.

Por liga, todos los mercados:

| Liga · mercado | n | Dijo | Cumplió (Wilson 95 %) | Brier | Log-loss | Retorno a cuota mínima |
|---|---:|---:|---:|---:|---:|---:|
| Liga BetPlay · todos los mercados | 140 | 61,7 % | 60,0 % (51,7–67,7 %) | 0,2131 | 0,6082 | +1,9 % |
| Premier · todos los mercados | 157 | 59,0 % | 64,3 % (56,6–71,4 %) | 0,2339 | 0,6591 | +14,5 % |
| LaLiga · todos los mercados | 121 | 59,3 % | 62,0 % (53,1–70,1 %) | 0,2275 | 0,6499 | +10,1 % |
| Libertadores · todos los mercados | 3 | 62,6 % | 66,7 % (20,8–93,9 %) | 0,2043 | 0,5982 | +9,7 % |
| Champions · todos los mercados | 93 | 62,9 % | 60,2 % (50,1–69,6 %) | 0,2190 | 0,6251 | -0,8 % |

Con línea, los cinco mercados quedan dentro de su intervalo, incluido Ambos marcan (59 de 107, dicho 57 %). Las muestras por liga y mercado son de 1 a 36 picks: no alcanzan para afinar nada por liga, y no se afinó.

**Cambio:** Ambos marcan solo se publica como pick cuando el partido se cotizó con la línea de la casa. El mercado se sigue mostrando en la pestaña de mercados; lo que se quita es recomendarlo cuando el modelo va solo.

## 7. Calibración aprendida (`lib/learn.mjs`)

Historia de `pick_model`:

| Deporte | Estado |
|---|---|
| Tenis | En uso desde el 10 nov. El 5 dic: log-loss en los últimos 14 días 0,6681 del modelo solo contra 0,6425 con el ajuste (21.136 filas, 1.480 de prueba) |
| Fútbol | En uso del 5 al 9 nov; «sin mejora» del 10 al 22; «pocos datos» desde el 23, con 0 filas de prueba |
| Básquet | Intermitente; «pocos datos» desde el 23 nov, con 0 filas de prueba |

`runLearn` deja fuera los picks cotizados con la línea de la casa (`x.mkt`), porque el ajuste corrige al modelo solo y a esos picks no se les aplica. Desde que casi todo fútbol y básquet se ancla a la línea, la ventana de prueba de 14 días se queda vacía. No es un fallo: no hay nada que aprender sobre una probabilidad que ya viene del mercado. No se extendió el aprendizaje a los picks con línea; con 150 picks por mercado no hay con qué validar un ajuste encima de la casa.

Tres cambios:

1. **Versión del modelo base** (`MODEL_V = { tennis: 2 }`). Lo aprendido corrige a un modelo concreto. Con el tenis nuevo, el ajuste viejo subiría otra vez el Menos de games: doble corrección. Cada pick guarda la versión del modelo que lo hizo (`x.v`), el aprendizaje solo mira filas de la versión vigente y un ajuste de otra versión no se aplica. Consecuencia: el tenis arranca sin ajuste aprendido y lo recupera solo cuando junte 100 picks de la versión 2 con 14 días de antigüedad y 40 recientes (con la temporada parada, hacia finales de enero). Mientras tanto vale el backtest de la sección 4.3, que ya da el modelo base calibrado.
2. **El lado del pick se elige después del ajuste.** Antes se escogía el lado más probable según el modelo solo y luego se ajustaba, y así se escondieron los 136 picks de Más games (40 de 136 acertados, mientras el Menos de esos partidos acertó 96). Ahora, con un ajuste en uso, gana el lado más probable ya ajustado.
3. **Acierto del registro por tramo** (sección 8).

## 8. Pick del partido y acierto prometido

El pick del partido (★) es el más probable de cada partido con p ≥ 50 % y cuota de 1,25 o más. En vivo:

| Liga | n | Dijo | Cumplió (Wilson 95 %) | Retorno a cuota mínima |
|---|---:|---:|---:|---:|
| NBA | 210 | 66,8 % | 63,3 % (56,6–69,6 %) | −0,7 % |
| Fútbol, las cinco ligas | 135 | 71,4 % | 71,1 % (63,0–78,1 %) | +4,1 % |
| ATP | 63 | 70,4 % | 76,2 % (64,4–85,0 %) | +13,1 % |
| Challenger | 735 | 65,5 % | 66,1 % (62,6–69,5 %) | +5,9 % |

Escoger el más probable entre varios mercados podría inflar lo prometido (el máximo de varias estimaciones tiende a ser la más optimista). No se ve: lo dicho y lo cumplido coinciden en fútbol y tenis. La regla se queda.

Por semana, la NBA explica su número: 21 de 24, 43 de 53, 26 de 49, 23 de 51 y 20 de 33. Las dos primeras semanas (modelo solo y primeros días con línea) fueron muy buenas y las tres siguientes malas; es la racha de la sección 5.2.

**Acierto histórico junto al pick.** Salía de `_bins` en `docs/accuracy.json`, que es el backtest del modelo solo sobre todas las selecciones. Contra el registro:

| Ganador de básquet, tramo | Prometía el backtest | Registro (n) |
|---|---:|---:|
| 50–60 % | 60,7 % | 50,8 % (189) |
| 60–70 % | 70,1 % | 69,3 % (192) |
| 70–80 % | 87,7 % | 74,8 % (139) |
| 80–90 % | 87,5 % | 78,7 % (47) |

Ahora `runLearn` calcula cada día el acierto real del registro por deporte, mercado y tramo de la probabilidad mostrada, lo guarda con el modelo (`bins`) y `pickOf` lo usa cuando el tramo junta 100 picks (`LEARN.minBin`). Si no, sigue el del backtest. El tenis no tenía tramos para ningún mercado publicado: se añadieron los del backtest nuevo.

Todo el registro, por tramo de la probabilidad mostrada:

| Deporte · mercado | Tramo | n | Dijo | Cumplió (Wilson 95 %) |
|---|---:|---:|---:|---:|
| Básquet · Ganador | 50–60 % | 189 | 54,9 % | 50,8 % (43,7–57,8 %) |
| Básquet · Ganador | 60–70 % | 192 | 64,7 % | 69,3 % (62,4–75,4 %) |
| Básquet · Ganador | 70–80 % | 139 | 74,9 % | 74,8 % (67,0–81,3 %) |
| Básquet · Ganador | 80–90 % | 47 | 84,5 % | 78,7 % (65,1–88,0 %) |
| Básquet · Total | 50–60 % | 592 | 50,8 % | 49,7 % (45,6–53,7 %) |
| Básquet · Hándicap | 50–60 % | 592 | 51,0 % | 50,0 % (46,0–54,0 %) |
| Fútbol · 1X2 | 50–60 % | 116 | 54,8 % | 56,9 % (47,8–65,5 %) |
| Fútbol · 1X2 | 60–70 % | 84 | 64,3 % | 65,5 % (54,8–74,8 %) |
| Fútbol · 1X2 | 70–80 % | 44 | 73,8 % | 79,5 % (65,5–88,8 %) |
| Fútbol · Ambos marcan | 50–60 % | 409 | 54,5 % | 48,7 % (43,8–53,5 %) ⚠ |
| Fútbol · Ambos marcan | 60–70 % | 141 | 64,0 % | 56,7 % (48,5–64,6 %) |
| Fútbol · Ambos marcan | 70–80 % | 22 | 72,9 % | 54,5 % (34,7–73,1 %) |
| Fútbol · Doble oportunidad | 60–70 % | 39 | 68,9 % | 66,7 % (51,0–79,4 %) |
| Fútbol · Doble oportunidad | 70–80 % | 323 | 74,4 % | 73,4 % (68,3–77,9 %) |
| Fútbol · Doble oportunidad | 80–90 % | 130 | 84,4 % | 88,5 % (81,8–92,9 %) |
| Fútbol · Doble oportunidad | 90–100 % | 32 | 91,7 % | 90,6 % (75,8–96,8 %) |
| Fútbol · Sin empate | 50–60 % | 114 | 54,9 % | 56,1 % (47,0–64,9 %) |
| Fútbol · Sin empate | 60–70 % | 135 | 64,9 % | 66,7 % (58,4–74,1 %) |
| Fútbol · Sin empate | 70–80 % | 96 | 74,9 % | 76,0 % (66,6–83,5 %) |
| Fútbol · Sin empate | 80–90 % | 53 | 84,6 % | 88,7 % (77,4–94,7 %) |
| Fútbol · Total | 50–60 % | 486 | 54,9 % | 55,1 % (50,7–59,5 %) |
| Fútbol · Total | 60–70 % | 101 | 61,4 % | 60,4 % (50,6–69,4 %) |
| Tenis · Primer set | 50–60 % | 3047 | 54,8 % | 55,3 % (53,5–57,0 %) |
| Tenis · Primer set | 60–70 % | 1437 | 64,1 % | 65,7 % (63,2–68,1 %) |
| Tenis · Primer set | 70–80 % | 291 | 73,4 % | 72,9 % (67,5–77,6 %) |
| Tenis · Hándicap de games | 50–60 % | 3844 | 54,8 % | 55,7 % (54,2–57,3 %) |
| Tenis · Hándicap de games | 60–70 % | 978 | 62,7 % | 66,3 % (63,2–69,2 %) ⚠ |
| Tenis · Ganador | 50–60 % | 2221 | 55,0 % | 54,9 % (52,9–57,0 %) |
| Tenis · Ganador | 60–70 % | 1605 | 64,5 % | 65,5 % (63,2–67,8 %) |
| Tenis · Ganador | 70–80 % | 778 | 74,1 % | 71,6 % (68,3–74,7 %) |
| Tenis · Ganador | 80–90 % | 191 | 84,0 % | 80,6 % (74,4–85,6 %) |
| Tenis · Total de games | 50–60 % | 4023 | 51,6 % | 60,3 % (58,8–61,8 %) ⚠ |
| Tenis · Total de games | 60–70 % | 649 | 66,1 % | 69,3 % (65,7–72,8 %) |
| Tenis · Games del 1er set | 50–60 % | 4016 | 53,3 % | 55,2 % (53,6–56,7 %) ⚠ |
| Tenis · Games del 1er set | 60–70 % | 240 | 61,6 % | 58,8 % (52,4–64,8 %) |
| Tenis · Total de sets | 50–60 % | 3801 | 51,9 % | 62,8 % (61,3–64,3 %) ⚠ |
| Tenis · Total de sets | 60–70 % | 464 | 63,6 % | 67,5 % (63,1–71,6 %) |

Los tramos del tenis de esta tabla son del modelo de antes (versión 1). Con la versión 2 el registro del tenis empieza de cero y, mientras junta picks, el acierto mostrado sale del backtest nuevo.

## 9. Cuotas

- **Margen y cuota mínima** (`MARGIN = 0,05`, `minOdds = 1,05 / p`). La cuota mínima es tan buena como la probabilidad. Donde el modelo estaba calibrado, el retorno a cuota mínima ronda el +5 % que promete la fórmula (ganador del Challenger +5,6 %, doble oportunidad +5,2 %, total de goles +5,4 %). Donde se quedaba corto pedía cuotas imposibles: 2,05 para un Menos de games que salía 61 % y cuya cuota justa era 1,64. Eso es lo que arregla la sección 4, y es el refuerzo de cuotas que sí se pudo sustentar con datos: las cuotas justas y mínimas de total de games, hándicap y sets del tenis, y las del total de la NBA, salen ahora de probabilidades que se cumplen. La fórmula no se toca.
- **Margen por mercado** (`MARGINS`, método de potencias): reproduce lo que cobra Betano según `docs/betano-audit.md`. Sin lecturas de Betano en la base no hay con qué contrastarlo. Sin cambio.
- **Valor contra Betano y retorno a `betano_odds`**: sin `betano_odds` en ninguna fila no se puede saber si los picks marcados con valor ganaron más, ni cuánto habrían pagado. El lector (`scripts/betano-reader.mjs`, que manda a `/api/betano/ingest`) no ha dejado ninguna fila en producción. Está fuera de mi zona; lo dejo como pendiente número uno.
- **CLV**: `close_odds` y `clv` vacíos por la misma razón. No medido.
- **Consenso de casas** (`consensusLine`, sin activar): para decidir si la mediana de diez casas le gana a Pinnacle sola hacen falta las dos líneas guardadas y el resultado. No existe ese histórico. Sigue sin activar. Para empezar a juntarlo sin migración, cada pick anclado guarda ahora en `x.pin` si la línea fue la de Pinnacle y no la de ESPN.

## 10. Modelos que no pasan por el registro

De estos no hay mes que medir. Lo que sigue sale de los backtests ya guardados en `docs/accuracy.json`; no se volvieron a correr.

| Modelo | Evidencia guardada | Lectura |
|---|---|---|
| Props de la NBA (`lib/props.mjs`) | 13.707 líneas, 308 partidos de 2025-26. Puntos: dice 54,7 % / cumple 51,9 % en el tramo 50–60 (n 1.474) y 64,1 % / 61,7 % en 60–70 | Algo confiado en el Más, 2–3 puntos. La variante «mejor» del backtest gana 0,0004 de log-loss: ruido. Sin cambio |
| En vivo, total de la NBA (`public/live.js`) | 1.231 partidos, cortes al final de cada cuarto. P(Más) promedio 51,1 %, Más real 47,4 % | El sesgo viene sobre todo de la línea previa del modelo solo, que quedó alta esa temporada. En producción la línea previa ya es la de la casa. El peso del promedio previo (8) empata con el mejor del backtest (3): diferencia 0,0005 ± 0,0008. Sin cambio |
| En vivo, props | 41.121 cortes. Calibrado entre 30 y 60 %, 3 puntos confiado entre 60 y 90 % | Sin cambio |
| Bajas de la NBA (`lib/absences.mjs`) | Brier 0,1814 con bajas contra 0,1948 sin ellas (616 partidos) | Aporta. Sin cambio |
| Games del primer set | Mejor que la referencia histórica por 0,0004 de RPS | No se publica (Betano no lo ofrece) |
| Córners y tarjetas (`lib/corners.mjs`) | Sin backtest guardado ni filas en el registro | No medido. Ver pendientes |
| Anclaje a la línea, fútbol | La línea gana al modelo en 1X2 y total en las cuatro ligas con datos; peso 0 salvo Champions 0,3 (96 partidos) | El registro con línea lo confirma dentro del ruido. Sin cambio |

## 11. Cambios

| Cambio | Archivos | Evidencia |
|---|---|---|
| Forma del día en el tenis (`matchDistFrom`, `DAY_FORM = 0,045`) | `lib/tennis.mjs`, `lib/markets.mjs` (`tennisDist`) | 4.3: fuera de muestra, total de sets 0,668 → 0,660 y 0,684 → 0,654; total de games 0,684 → 0,677 y 0,685 → 0,671 |
| Pendiente de calibración de la ATP (0,82) | `scripts/backtest.mjs`, `docs/accuracy.json` | 4.4: ajustada en 2025, log-loss de 2026 0,6303 → 0,6292 |
| Backtest de los mercados de tenis que salen como pick, con sus tramos de acierto | `scripts/tennis-markets-backtest.mjs` (nuevo), `docs/accuracy.json` | 4.3 |
| Versión del modelo base en el aprendizaje (`MODEL_V`, `x.v`) | `lib/learn.mjs`, `lib/picklog.mjs`, `lib/markets.mjs` | 7: evita aplicar al tenis nuevo el ajuste aprendido del viejo |
| Lado del pick después del ajuste aprendido | `lib/markets.mjs` (`picksOf`) | 7: 136 picks escondidos a 36 % cuyo lado contrario acertó 70,6 % |
| Acierto histórico desde el registro (`binsOf`, `model.bins`) | `lib/learn.mjs`, `lib/picklog.mjs`, `lib/markets.mjs` (`pickOf`) | 8: el backtest prometía 88 % donde el registro da 75 % |
| Total de la NBA con la línea sola (peso 0,2 → 0) | `lib/book.mjs` | 5.2: 73 de 173 en el registro; ganancia de 0,001 en el backtest con mitades opuestas |
| Ambos marcan no sale como pick sin línea | `lib/markets.mjs` (`picksOf`) | 6.1: 221 de 452 (Wilson 44–54 %) con 57 % prometido |
| Marca de la fuente de la línea (`x.pin`) | `lib/markets.mjs` | 9: para poder medir Pinnacle contra ESPN más adelante. Sin prueba propia: es una marca de una línea |

Nada cambia la forma de lo que devuelven `getPicks`, `getMarkets`, `picksOf`, `minOdds`, `price`, `findPicks` ni `currentModel`: solo se añaden campos (`x.v`, `x.pin`, `model.bins`, `sports.<deporte>.v`). No hay migración de base: todo lo nuevo viaja en columnas `jsonb` que ya existen.

Tres de los cambios no tienen un «antes y después fuera de muestra» propio, y conviene decirlo: la versión del modelo, el lado del pick tras el ajuste y el acierto desde el registro son correcciones de lógica sustentadas en lo que muestra el registro, no parámetros ajustados.

## 12. Lo que queda igual y por qué

- **Poisson del fútbol** (`lib/ratings.mjs`): calibrado en 1X2, doble oportunidad, sin empate y total, en relleno y en vivo.
- **Normal del básquet** (σ, ventaja de local, `MU_SHRINK`): 245 de 372 con 64,5 % dicho.
- **Anclaje del ganador y del hándicap de la NBA a la línea**: sección 5.2.
- **Anclaje del fútbol**: sección 10.
- **`MARGIN`, `minOdds`, `MARGINS`, `MIN_ODDS`, `FEATURED_MIN`**: sección 9.
- **Regla del pick del partido**: sección 8.
- **Aprendizaje sobre picks con línea**: no se extendió (sección 7).
- **Ajuste del saque por superficie** en el tenis: se probó un centro de saque por superficie y la mejora quedó dentro del ruido.
- **Props, en vivo, bajas**: sección 10.
- **Constantes del Challenger** (`NEW_DROP`, pendiente 0,70): el ganador dijo 61,1 % y cumplió 61,1 % en 2.704 picks.

## 13. Sin medir, pendientes y recomendaciones

Sin medir: retorno a la cuota de Betano, CLV, valor contra Betano, margen por mercado y consenso de casas (no hay datos); córners y tarjetas (ni backtest ni registro); props y en vivo con datos del mes (no escriben en el registro). Tampoco se verificó el cambio en un servidor local ni en producción: la evidencia son las pruebas y los backtests.

1. **Poner a funcionar el lector de Betano** y comprobar que `betano_read` recibe filas. Sin eso no hay retorno real, ni CLV, ni forma de validar el valor contra Betano o el margen por mercado. Fuera de mi zona.
2. **Volver a mirar el ganador de la NBA con línea** cuando junte unos 300 picks más (sección 5.2).
3. **Córners y tarjetas** no tienen backtest ni registro. Hasta que lo tengan, sus probabilidades no están auditadas.
4. **Guardar la línea de cada casa** por partido para poder decidir el consenso de casas. Hace falta una tabla nueva; no se creó ninguna migración porque sin el lector de Betano arreglado tampoco habría con qué cruzarla.
5. **Rellenar el tenis con la versión 2** aceleraría la vuelta del ajuste aprendido, pero exige borrar o reetiquetar filas del relleno en la base compartida. No se hizo; el backtest ya cubre esa evidencia.
6. **El acierto del registro mezcla relleno y en vivo** (y picks con y sin línea) en cada tramo. Es lo que de verdad pasó con los picks a esa probabilidad, pero cuando los picks con línea junten 100 por tramo convendría separarlos.
7. El aprendizaje de fútbol y básquet se irá quedando sin filas a medida que el relleno salga de la ventana de 120 días. Es lo esperado mientras esos deportes vayan anclados a la línea.

## 14. Cómo reproducir

```bash
node scripts/backtest.mjs atp challenger
```

```bash
node scripts/tennis-markets-backtest.mjs
```

```bash
node --test
```

Los dos primeros no usan red (leen `data/atp-elo.json`, `data/atp-history.json` y `data/challenger-elo.json`) y reescriben `docs/accuracy.json`; el segundo necesita la pendiente que deja el primero. Las tablas de las secciones 4 a 8 salen de agregados sobre `pick_log` agrupados por `source`, deporte, liga, mercado y `x->>'mkt'`, con `status in ('ganada','perdida')`.

## Anexo 2026-12-07: experimentos del Elo de tenis (plan `docs/superpowers/plans/2026-12-07-tenis-elo-excelente.md`)

Laboratorio: `scripts/tennis-lab.mjs`. Ajuste 2025 (Challenger feb–abr 2026), desarrollo ene–sep 2026 (Challenger may–ago), sellado oct–nov sin abrir. Δ = log-loss variante − actual, con la pendiente de cada uno ajustada en su tramo; intervalo bootstrap 95 % por semana.

| Variante (parámetros del ajuste) | ATP Δ | Challenger Δ | WTA Δ | Pendiente ATP / CH / WTA | ¿Entra? |
|---|---|---|---|---|---|
| K × 1.5 | −0.0017 [−0.0036, 0.0004] | −0.0016 [−0.0033, 0.0003] | −0.0011 [−0.0027, 0.0003] | 0.82→0.72 / 0.70→0.54 / 0.94→0.80 | No: ningún intervalo bajo 0 y las pendientes se alejan de 1 |
| Glicko (u0 200, uMin 40, c 16, K × 1.5) | −0.0016 [−0.0030, 0.0002] | −0.0016 [−0.0031, 0.0000] | −0.0016 [−0.0030, −0.0004] | 0.82→0.96 / 0.70→0.74 / 0.94→1.08 | No: la pendiente WTA queda a 0.08 de 1 (antes 0.06) |

Lectura: el K actual es bajo (el Elo reacciona poco) y la incertidumbre corrige casi toda la sobreconfianza de ATP. Falló solo por la regla de la pendiente en WTA, que no se cambió después de ver el resultado. Para volver a probarlo, la variante tiene que declararse antes de mirar el tramo de desarrollo (por ejemplo, parámetros por circuito ajustados solo en el tramo de ajuste).

Referencia ATP: `docs/accuracy.json` decía 3152 partidos y log-loss 0.6292; con los datos de hoy el backtest oficial da 3757 y 0.6269, y el laboratorio reproduce eso exacto.
| Superficies (rho dura–arcilla 0.8, dura–césped 0.8, arcilla–césped 0; peso superficie 0.8) | +0.0005 [−0.0023, 0.0033] | −0.0007 [−0.0022, 0.0010] | +0.0021 [−0.0003, 0.0049] | 0.82→0.74 / 0.70→0.64 / 0.94→0.86 | No: mejoró en el ajuste (1.9254→1.9227) y empeoró en 2026; sobreajuste a 2025 |

Task 3b (ajuste conjunto) no se corre: necesitaba que las Tasks 2 y 3 entraran.
| Un solo Elo (el ATP ve los partidos del Challenger; jugadores unidos por nombre completo) | **−0.0062 [−0.0106, −0.0015]** | 0 (no aplica) | 0 (no aplica) | 0.82→0.82 | **Sí**. En los jugadores con < 20 partidos ATP: 0.6292 → 0.6101; en el resto 0.6272 → 0.6246. Backtest oficial ATP 2026: 0.6269 → 0.6213 |

La regla pedía bajar ATP y Challenger, pero esta variante solo toca el Elo ATP (el del Challenger ya veía el ATP). Se aplicó en el circuito que cambia, con los otros sin empeorar; el tramo sellado decide al final.

**Task 5, saque/resto por partido.** Producción arma ganador, sets, games y hándicap con el centro del saque fijo en 0.64; el ajuste por superficie, torneo y estilo de los jugadores (`setLengthFrom`) solo se usa para el total del 1er set. Se probó pasar ese centro (reajustado cada semana, sin fuga) a todo el partido, en el tramo de desarrollo, con los picks de producción:

| Mercado | ATP ene–sep 2026 | Challenger may–ago 2026 |
|---|---|---|
| ou_games | 0.6754 → 0.6792 | 0.6741 → 0.6799 |
| games_hcp | 0.6738 → 0.6738 | 0.6862 → 0.6868 |
| ou_sets | 0.6581 → 0.6586 | 0.6593 → 0.6592 |
| first_set / ml | sin cambio | sin cambio |

No entra: empeora el total de games en los dos circuitos. Hipótesis sin probar: la forma del día (DAY_FORM) se eligió con el centro fijo y absorbe parte de lo que el centro ajustado agrega; probarlas juntas exige declarar la variante antes de mirar desarrollo.

**Task 6, forma del día del 1er set.** Grilla sigma1 ∈ {0.02, 0.03, 0.04, 0.05} en mar–dic 2025: RPS 0.0828 en todas, log-loss mínimo en 0.02 (el valor actual). No hay nada que cambiar; el 1er set sigue ganándole al histograma en ene–sep 2026 (RPS 0.0834 contra 0.0838, log-loss 1.7594 contra 1.7697).

**Task 8, tramo sellado (oct–nov 2026, abierto una vez).** Un solo Elo: ATP 0.6221 → 0.6199 (Δ −0.0021, intervalo [−0.0091, 0.0061] con 494 partidos), Brier 0.2160 → 0.2153, ECE 0.0478 → 0.0406. Mismo sentido que en desarrollo; con tan pocos partidos el intervalo no excluye 0. Challenger y WTA sin cambio. Queda en producción.

**Reintento declarado antes de correrlo (2026-12-07).** Glicko falló solo por la pendiente WTA con los mismos parámetros para los tres circuitos. Variante única: Glicko sobre la base nueva (Elo ATP unido), con u0, uMin, c y k elegidos **por circuito** en su propio tramo de ajuste (misma grilla de antes). Se evalúa una vez en desarrollo con la regla de entrada completa, pendiente incluida. Es la segunda mirada al tramo de desarrollo para Glicko: si pasa por poco, pesa menos que la primera.

Resultado del reintento (base: Elo ATP unido). Parámetros del ajuste: ATP u0 150, uMin 40, c 16, k 1.25; Challenger y WTA u0 200, uMin 40, c 16, k 1.5.

| | ATP | Challenger | WTA |
|---|---|---|---|
| Δ log-loss | −0.0011 [−0.0019, −0.0002] | −0.0016 [−0.0031, 0.0000] | −0.0016 [−0.0030, −0.0004] |
| Pendiente | 0.82 → 0.92 | 0.70 → 0.74 | 0.94 → 1.08 |

No entra: la WTA eligió los mismos parámetros que antes y su pendiente vuelve a alejarse de 1. ATP y Challenger solos sí cumplirían, pero adoptarlos ahora sería decidir después de mirar. Para hacerlo bien: probar "Glicko solo en ATP y Challenger" contra un tramo nuevo (diciembre de 2026 en adelante, ≥ 1 mes de partidos).

## Anexo 2026-12-07: experimentos de fútbol y básquet (plan `docs/superpowers/plans/2026-12-07-futbol-basquet-laboratorio.md`)

Laboratorio: `scripts/team-lab.mjs`, solo con la caché de ESPN (sin red). `node scripts/team-lab.mjs reproducir` da exactamente lo publicado antes de tocar nada (NBA 0.5740, WNBA 0.6283, LaLiga 1.0003, Premier 1.0638, Champions 0.9417, Libertadores 0.9555, BetPlay 1.0225). Cada variante eligió su valor en el tramo de ajuste y miró desarrollo una sola vez; el sellado se abrió una vez, solo para lo que entró en desarrollo. Las cifras se reproducen en el commit 234206f: desde que `HALF_LIFE.basketball` es 365, el brazo publicado del laboratorio ya trae la vida media (B1 da Δ 0 y `reproducir` da NBA 0.5722).

| Variante | Ajuste (log-loss del tramo) | Elegido | Desarrollo | Sellado | Resultado |
|---|---|---|---|---|---|
| S1 ρ de Dixon-Coles (objetivo Ambos marcan) | −0.2, −0.15 y −0.1 empatan en 0.7013; 0 da 0.7019, 0.1 da 0.7031 | −0.1 (empate → el actual) | no se corre | — | se queda −0.1 |
| S2 vida media del fútbol | 120: 0.9979 · 365: 0.9914 · 540: 0.9910 · 730: 0.9909 | 730 | 1X2 1.0247 → 1.0242 (Δ −0.0004 [−0.0027, 0.0017]) | — | no entra |
| S3 prior del fútbol | 2: 0.9937 · 3: 0.9917 · 5: 0.9914 · 8: 0.9933 · 12: 0.9964 | 5 (el actual) | no se corre | — | se queda 5 |
| B1 vida media del básquet | 30: 0.6209 · 90: 0.6180 · 180: 0.6178 · 365: 0.6177 · sin vida media: 0.6178 | 365 | ganador 0.6117 → 0.6101 (Δ −0.0015 [−0.0025, −0.0007]), ECE 0.0168 → 0.0118; total 0.6928 → 0.6938 (Δ +0.00098 [+0.00028, +0.00166]: empeora de verdad y pasa la tolerancia de 0.001 por 0.00002) | ganador 0.6027 → 0.6016 (Δ −0.0010 [−0.0018, −0.0003]), ECE 0.0288 → 0.0272; total Δ 0.0002 [−0.0006, 0.0010] | **entra** |
| B2 descanso (noches seguidas) | mínimos cuadrados: 2.8 puntos (317 de 1492 partidos con back-to-back) | 2.8 | ganador 0.6117 → 0.6079 (Δ −0.0038 [−0.0075, 0.0003]) | — | no entra (el intervalo toca 0) |
| B3 prior del básquet | 2: 0.6168 · 3: 0.6169 · 5: 0.6178 · 8: 0.6193 · 12: 0.6215 | 2 | ganador 0.6117 → 0.6116 (Δ −0.0000 [−0.0009, 0.0009]) | — | no entra |

Lo que cambió en producción:

- `HALF_LIFE.basketball = 365`. Con la vida media, `scripts/backtest.mjs nba wnba` (corrido solo contra la caché) recalibra k 0.81 → 0.83 y σ_T 19.2 → 19.1; σ queda en 12.5 y el σ_T de la WNBA en 16.4 (fitNormal sobre la WNBA 2025 completa: 16.41 sin vida media, 16.40 con ella). Lo publicado queda NBA 0.5740 → 0.5722 y WNBA 0.6283 → 0.6262. `public/live.js` copia el σ_T nuevo.
- `RHO = -0.1` queda exportado en `lib/pricing.mjs` y el modelo de fútbol puede traer su ρ; el factor de Dixon-Coles no baja de 0 (un ρ positivo con λ altos daba celdas negativas).
- `expected()` acepta `{ rest, b2b }` con b2b = 0 por defecto: no cambia nada hasta que B2 entre.

Hallazgos:

- El exceso de confianza en Ambos marcan del registro (dijo 57.5 %, acertó 48.9 % en 452 picks) no viene de ρ: ningún ρ de la grilla mejora Ambos marcan en ajuste. Queda abierto; hay que buscarlo en cómo se elige el pick (o en la línea de la casa), no en la grilla de marcadores.
- B2 es la variante con más señal (Δ −0.0038) y falla solo por el intervalo. Ojo con las unidades: el laboratorio pasa b2b a `expected()` y después `adjust()` multiplica todo mu por kRel (≈ 1.14), así que el 2.8 medido eran ≈ 3.2 puntos efectivos, y el kRel del brazo absorbe parte del efecto; producción suma b2b tal cual. Reintento declarado: primero el laboratorio suma b2b a mu después de `adjust()` (mismas unidades que producción, kRel ajustado sin él), se reajusta el coeficiente en el tramo de ajuste y se mide con la temporada NBA 2026-27 completa como desarrollo nuevo; no con otro valor sobre el mismo desarrollo.
- En el fútbol la temporada 2025 partida 50/30/20 deja ~460 partidos en desarrollo: los intervalos son anchos (±0.002) y ninguna variante de la grilla los supera. Más ligas o más temporadas antes de volver a intentar.
- B1 entra, pero el total empeora en desarrollo (arriba). En producción el total con línea de la casa usa solo la línea (`MODEL_WEIGHT.basketball.total = 0`): el modelo pesa en partidos sin línea y en la señal en vivo del total.
- Revisión independiente, pendientes menores: con `asOf` infinito (partidos por jugar) la edad de los partidos se cuenta desde el último terminado y no desde hoy, lo que en pretemporada y las dos primeras semanas pesa la temporada anterior distinto de lo medido (antes de octubre en la NBA y de mayo en la WNBA conviene contar desde `now`); `lib/book.mjs` (`gridProbs`) no recibe el ρ del modelo; el total del laboratorio compara cada brazo en su propia línea; `loadSport` no avisa si falta una temporada en la caché.
- `MODEL_V.basketball` no sube: el cambio mueve las probabilidades décimas y subir la versión tira 120 días de aprendizaje del registro.
