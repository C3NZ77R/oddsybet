# IA y razonamiento en los modelos: plan de implementación de las 40 ideas

**Meta:** que la IA lea lo que los números no ven (lesiones, alineaciones, noticias) y que cada dato demuestre que mejora la
predicción antes de tocar un pick.

## Reglas
- La IA no publica probabilidades. Sus lecturas se guardan en sombra, con hora anterior al partido.
- Un cambio al modelo se ajusta con datos viejos y se mide una vez con datos posteriores. Entra si mejora por más de 2
  errores estándar en la prueba y más de 1 en el ajuste. Si no, queda apagado y anotado.
- Gemini en su capa gratis. Nunca la API de Claude.
- Aplicar migraciones, crear crones y fusionar a `main` lo aprueba el dueño cada vez.

## Fase 0: publicar lo hecho
- [ ] Clonar el repositorio en el computador nuevo.
- [ ] Aplicar `20261226000000_shadow.sql` en Supabase.
- [ ] Fusionar la rama a `main`.
- [ ] Crear el cron `oddsy-shadow-tick` (comentado al final de esa migración).
- [ ] Comprobar la primera lectura real de Gemini y las primeras filas de `injury_log` y `ai_pick`.

## Fase 1: registro en sombra y minutos (código listo en la rama)
- [x] 27 props en dos pasos: adoptado en la NBA (`props.nbaMinutes` en `docs/accuracy.json`).
- [x] 1 y 4 lesiones, probabilidad de jugar y límite de minutos: se registran, no se aplican.
- [x] 9, 10, 14 y 16 lectura de la IA, veredicto y «sin información»: en sombra.
- [x] 31 ajuste de picks con línea: se mide cada noche, `LINE.on` sigue en `false`.
- [x] 22, 39 y 40 alarma de deriva, hora de cada dato y medida contra el modelo. Falta separar la medida por señal.

## Fase 2: medir con lo que ya hay (no espera a la IA)
- [ ] 28 reparto del uso cuando falta un titular, contra el modelo nuevo de minutos.
- [ ] 33 y 34 movimiento de línea y predicción del cierre, con `betano_history` y la apertura de ESPN.
- [ ] 35 valor contra una casa afilada: revisar cuánto cubre hoy `valueOf` y medirlo con el CLV.
- [ ] 20 y 21 lista única de pruebas descartadas y puerta más exigente según cuántas se prueben.
- [ ] 37 rangos en vez de un número exacto. 38 revisar qué falta: hoy ya se calibra por mercado y liga.

## Fase 3: más lectura (necesita la fase 0 en marcha)
- [ ] 2 y 3 alineaciones y rotación en fútbol. Las alineaciones ya llegan a la IA; falta pasarlas a goles esperados.
- [ ] 5, 6, 7 y 8 estado físico en tenis, motivación, cambio de técnico, clima y cancha.
- [ ] 11, 12, 13 y 15 diferencia con la línea, partidos comparables, varias lecturas y coherencia.

## Fase 4: aprender de los fallos (con unas semanas de registro)
- [ ] 17, 18 y 19 autopsia de cada fallo, causas agrupadas por semana e hipótesis para el laboratorio.
- [ ] Decidir con `shadow-report`: pesos por estado de lesión (mínimo 60 casos por estado) y si la IA aporta (mínimo 100 picks).

## Fase 5: modelos nuevos
- [ ] 29 y 36 simulación del partido completo, que también da la probabilidad real de las combinadas.
- [ ] 23, 24 y 25 mezcla de modelos, modelo jerárquico y ratings que cambian con el tiempo.
- [ ] 32 modelo del error de la línea. 30 estilos en tenis.
- [ ] 26 goles esperados: solo si aparece una fuente gratuita y fiable.
