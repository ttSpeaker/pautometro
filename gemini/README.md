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

4. Quién está detrás de cada cuenta (en una sesión nueva, usa búsqueda web):

       Hacé la tarea de TAREA-4-cuentas.md, desde el primer lote pendiente hasta terminar.

5. Qué noticia se paga por difundir (en una sesión nueva, sin búsqueda web):

       Hacé la tarea de TAREA-5-enfoque.md, desde el primer lote pendiente hasta terminar.

Si se corta, se repite el mismo pedido: retoma en el lote que falta. Estado y control de formato: `node revisar.mjs`.

Las respuestas quedan en `respuestas/` y son afirmaciones sin revisar. Ninguna entra a la base ni a `data/entities.json` sin control humano.

`entrada/` se regenera con `pnpm export:review` (tareas 1 y 2) , `pnpm export:pending` (tarea 3), `pnpm export:accounts` (tarea 4) y `pnpm export:focus` (tarea 5). Eso cambia los lotes: vaciar antes las respuestas de esa tarea.

Cargar la tarea 3: `pnpm import:gemini` simula y deja en `data/review/` las posturas que hay que leer; con `--write --model "..."` guarda en la base.
