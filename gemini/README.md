# Pedido para Gemini CLI

Abrir el CLI **dentro de esta carpeta** (lee `GEMINI.md` solo) y pegar un pedido por sesión:

    cd gemini
    gemini

1. Identificar anunciantes (prioridad, usa búsqueda web):

       Hacé la tarea de TAREA-1-anunciantes.md, desde el primer lote pendiente hasta terminar.

2. Segunda opinión sobre posturas (en una sesión nueva):

       Hacé la tarea de TAREA-2-posturas.md, desde el primer lote pendiente hasta terminar.

3. Clasificar avisos pendientes (en una sesión nueva):

       Hacé la tarea de TAREA-3-pendientes.md, desde el primer lote pendiente hasta terminar.

   Los lotes van de mayor a menor gasto: se puede parar en cualquiera. Anotar qué modelo muestra el CLI, porque cada clasificación publicada lo informa.

Si se corta, se repite el mismo pedido: retoma en el lote que falta. Estado y control de formato: `node revisar.mjs`.

Las respuestas quedan en `respuestas/`, que git ignora porque son afirmaciones sin revisar. Ninguna entra a la base ni a `data/entities.json` sin control humano.

`entrada/` se regenera con `pnpm export:review` (tareas 1 y 2) y `pnpm export:pending` (tarea 3). Eso cambia los lotes: vaciar antes las respuestas de esa tarea.
