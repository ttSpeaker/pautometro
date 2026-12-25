# Pedido para Gemini CLI

Abrir el CLI **dentro de esta carpeta** (lee `GEMINI.md` solo) y pegar un pedido por sesión:

    cd gemini
    gemini

1. Identificar anunciantes (prioridad, usa búsqueda web):

       Hacé la tarea de TAREA-1-anunciantes.md, desde el primer lote pendiente hasta terminar.

2. Segunda opinión sobre posturas (en una sesión nueva):

       Hacé la tarea de TAREA-2-posturas.md, desde el primer lote pendiente hasta terminar.

Si se corta, se repite el mismo pedido: retoma en el lote que falta. Estado y control de formato: `node revisar.mjs`.

Las respuestas quedan en `respuestas/`, que git ignora porque son afirmaciones sin revisar. Ninguna entra a la base ni a `data/entities.json` sin control humano.

`entrada/` se regenera con `pnpm export:review`. Eso cambia los lotes: vaciar antes `respuestas/`.
