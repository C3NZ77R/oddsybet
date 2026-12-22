# Draftea — qué ofrece y con qué reglas liquida

Fuente: `www.draftea.mx`, leído el 2026-12-22. REA (`morluto/rea`, `analyze-web-bundle`, v7.2.0) sobre el bundle público
de la portada, más el texto de las 50 páginas de su sitemap (robots.txt permite todo). No se abrió la app ni una cuenta,
no se llamó a ninguna API suya y no se copia código. Entre paréntesis, la fecha de "última actualización" de cada página.

## Hallazgo central: la web es solo la vitrina
`draftea.mx` es una landing hecha en **Framer**. REA analizó 18 scripts: 6 rutas (`/`, `/promos`, `/como-jugar`,
`/juego-responsable`, `/terminos-y-aviso`, `/page/:slug`), **ningún endpoint** y 9 candidatos de baja confianza, todos
falsos positivos (`pathLength`, `transform`, `locale`…). REA marcó el análisis como parcial
(límite de su evaluador) y no se cargaron `framer.com`, `events.framer.com` ni Google Tag Manager.

En esa web no aparecen cuotas, partidos ni modelo: el producto es la **app móvil**. Todos los botones llevan a
`onelink.draftea.com`. Por eso **desde aquí no se puede medir su margen** (como sí se hizo con Betano) ni ver cómo calcula
sus líneas. Lo útil son sus reglas, que sí están publicadas.

## El producto
- **Partidos + jugadores en el mismo ticket**, antes y en vivo. El momio se muestra como multiplicador ("2.40x").
- En las capturas de la portada: chips por mercado (Populares, Money line, Goles, T. de esquina), tarjetas de jugador con
  foto y escalera de líneas ("Tiros al arco", mayor o igual: 2.0+ a 1.61x), insignias `PA` (pago anticipado),
  `90'` y `BANCA+`, y una barra fija con número de picks, momio, monto y ganancia. Pestañas: Bets, Entradas, Gaming, Rewards.
- **Deportes con reglas propias:** fútbol, NBA, fútbol americano, MLB, tenis, hockey, box y MMA.
- **Crea tu apuesta** (2 mar 2026): el momio no es el producto de los momios; lleva un descuento por correlación que calcula
  Draftea. Si se anula una pata, se recalcula con las que quedan.
- **Cerrar apuesta** (31 mar 2026): el importe y la disponibilidad los decide Draftea en cada momento.
- Pago máximo por juego: 1,000,000 MXN (términos, 19 mar 2026).

### Props de jugador
| Deporte | Estadísticas |
|---|---|
| Fútbol | tiros, tiros al arco, pases intentados, tacleadas, despejes, faltas recibidas, atajadas, goles, goles + asistencias |
| NBA | puntos, rebotes, asistencias, bloqueos, robos, pérdidas, doble doble, triple doble |
| Fútbol americano | yardas, TD, intercepciones y completos por pase; yardas y acarreos; yardas y recepciones; goles de campo; anota TD |
| MLB, lanzador | ponches, hits, carreras limpias y bases por bolas permitidas, lanzamientos |
| MLB, bateador | sencillos, dobles, triples, HR, hits, carreras, RBI, H+R+RBI, bases por bolas, ponches, bases robadas, bases totales |

Es la lista de sus reglas; la app puede tener más o menos.

## Reglas de liquidación
| Caso | Regla |
|---|---|
| Línea entera, Más/Menos o hándicap | exacto = anulada |
| **Línea alternativa entera (solo Más)** | **exacto = ganada** |
| Tiempo | equipos en fútbol: 90' + añadido; jugadores: también la prórroga, sin penales. NBA, NFL y MLB: con prórroga |
| Jugador que no juega | NBA y NFL: anulada si no participa. Fútbol y MLB: anulada si **no es titular** |
| **Lesión en la 1.ª mitad (NBA, NFL)** | anulada si era Más, no vuelve y no cumplió |
| Sustitución en la 1.ª mitad (fútbol) | anulada si era Más, fue titular y no cumplió. No aplica al cambio de medio tiempo, la expulsión ni Banca+ |
| **Banca+** (fútbol) | lo que haga el suplente que entra sigue sumando |
| Aplazado o suspendido | espera 48 h y luego anula lo no decidido. Fútbol americano: la semana de la liga |
| Jugadores, partido suspendido | la regla general y la de MLB dicen 5 h, no 48 |
| Tenis, retiro | se anula todo lo no decidido, incluido el ganador |
| Hockey, penales | el ganador suma 1 gol, que cuenta en el total |
| Tarjetas (fútbol) | amarilla 1, roja 2, máximo 3 por jugador; en puntos: 10, 25 y 35 |

### Pago anticipado
El moneyline prepartido (sencilla o pata de parlay) se paga como ganado al alcanzar esta ventaja, aunque después pierda.
Solo en partidos marcados "P.A."; en fútbol no aplica al empate.

| Fútbol | NBA | NFL | MLB | NHL |
|---|---|---|---|---|
| 2 goles | 20 puntos | 17 puntos | 5 carreras | 3 goles |

## Promociones
- **Jugador promo**: línea rebajada a 0.5. **Súper jugador**: línea 0.5 a momio fijo 1.5, combinada con otra selección.
- **Boosters**: suben el momio del ticket un % (ejemplos suyos: 10 % y 20 %), con mínimo de selecciones y de momio.
- **4 apuestas gratis**: 100 % del primer depósito (100 a 1,000 MXN) en 4 free bets de 25 %, a usar en 30 días y con momio
  máximo de 8x. Si gana se cobra la ganancia, no el monto apostado.

### Contradicciones en su propia web
- Se anuncia "retiros inmediatos"; los términos dan hasta **120 horas** y la primera validación de CLABE, hasta 24 h.
- La portada sigue anunciando las 4 apuestas gratis, pero el cupón `4APUESTASGRATIS` venció el 31 dic 2025 según su página
  (actualizada el 30 ene 2026). Los Boosters también figuran con vigencia hasta el 31 dic 2025.
- "Cómo jugar" ofrece OXXO Pay y, en la nota siguiente, dice que no aceptan efectivo.

## Contra Oddsy hoy
Comprobado con `evaluateSelection` (`lib/track.mjs`), que sigue apuestas de la NBA. Un ticket de Draftea podría salir mal en:

| Caso | Draftea | Oddsy |
|---|---|---|
| "25+" guardado como Más de 25, termina en 25 | ganada | **devuelta** (con 24.5 sale bien) |
| Más de 30.5, el jugador se lesiona en la 1.ª mitad | anulada | **fallada** |
| Moneyline que llegó a ir +20 y pierde, con P.A. | ganada | **fallada** |
| Partido suspendido que se reanuda antes de 48 h | sigue viva | **anulada** de inmediato |

El primero no es solo de Draftea: Betano también publica escaleras "25+" (`docs/betano-audit.md`), y el lector de tickets
(`lib/ticket.mjs`) descarta el "+": `parseNum('25+')` da 25.

En combinadas, las dos cuidan la correlación: Draftea la cotiza con descuento; Oddsy no combina picks del mismo partido
(`slipModel`, `public/shell.js`).

### Qué valdría la pena, en orden
1. **Leer "N+" como Más de N − 0.5** en el ticket y el formulario. Es un error de liquidación, pequeño de arreglar.
2. **Reglas por casa al seguir una apuesta** (lesión en 1.ª mitad, pago anticipado, espera de 48 h), solo si se guarda la
   casa. La lesión hay que inferirla: el boxscore no dice por qué salió un jugador.
3. **P(ventaja de 20)** para valorar el pago anticipado: vale más que un moneyline normal y hoy no se mide.

No conviene copiar la línea regalada ni los boosters: son gasto comercial de una casa, y Oddsy no toma apuestas.
