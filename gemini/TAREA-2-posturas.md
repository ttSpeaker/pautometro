# Tarea 2: postura de los avisos

Entrada: `entrada/posturas-NN.jsonl` (40 avisos por lote) y `entrada/entidades.json` (catálogo, con alias).

Decidí la postura del **anunciante** hacia cada actor político que el aviso nombra. No hace falta buscar en la web. Los lotes mezclan avisos con y sin postura, en orden aleatorio.

Respuesta, en `respuestas/posturas-NN.jsonl`:

    {"id":"...","actores":[{"entity_id":"id del catálogo o null","nombre":"...","postura":"a_favor|en_contra|neutral","cita":"..."}],"dudoso":false}

Un aviso sin actores políticos lleva `"actores":[]`.

Criterio:
1. La postura es "neutral" por defecto. Es "a_favor" o "en_contra" solo si se cumplen las tres condiciones:
   - lo dice el anunciante con su propia voz, no una persona citada o parafraseada;
   - el texto elogia, agradece, celebra o pide apoyo, o bien critica, culpa, ridiculiza o llama a derrotar, con palabras explícitas;
   - el juicio se dirige a ese actor, no al tema.
2. Es neutral informar medidas, obras, inversiones, cifras, fallos, encuestas o declaraciones ajenas, aunque beneficien o perjudiquen a alguien. Un medio que reproduce la crítica de un tercero es neutral.
3. La ironía del anunciante contra un dirigente cuenta como "en_contra".
4. Un municipio o intendente no es la provincia, y una provincia no es la Nación. "Argentina" no es el Gobierno.
5. `cita`: frase exacta del título o del texto, de hasta 180 caracteres, sin corregir ni unir fragmentos. Con postura, tiene que contener el juicio.
6. `entity_id`: id del catálogo; si el actor no está, null y completá `nombre`.
7. `dudoso`: true si dos personas razonables podrían discrepar.
