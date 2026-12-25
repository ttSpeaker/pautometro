# Tarea 3: clasificar avisos pendientes

Entrada: `entrada/pendientes-NN.jsonl` (40 avisos por lote, de mayor a menor gasto) y `entrada/entidades.json` (catálogo, con alias).

Para cada aviso: la categoría, los temas y la postura del **anunciante** hacia cada actor político que el texto nombra. No hace falta buscar en la web.

Respuesta, en `respuestas/pendientes-NN.jsonl`:

    {"id":"...","categoria":"news_coverage","temas":["economia"],"actores":[{"entity_id":"id del catálogo o null","nombre":"...","postura":"a_favor|en_contra|neutral","cita":"..."}],"dudoso":false}

- `categoria`: `campaign` (proselitismo o apoyo), `attack` (crítica u oposición), `news_coverage` (nota o contenido informativo), `institutional` (gestión pública) u `other` (sin contenido político claro).
- `temas`: de uno a tres, el principal primero, solo de esta lista: `economia`, `trabajo`, `energia`, `ambiente`, `seguridad`, `justicia`, `corrupcion`, `salud`, `educacion`, `obra_publica`, `produccion`, `politica_social`, `derechos_humanos`, `migracion`, `defensa_soberania`, `relaciones_exteriores`, `elecciones`, `gestion`, `encuesta`, `cultura`, `tecnologia`, `otro`.
- `actores`, `cita`, `entity_id` y `dudoso`: mismo formato y mismo criterio que en `TAREA-2-posturas.md`. Leé ese criterio antes de empezar. Un aviso sin actores políticos lleva `"actores":[]`.
