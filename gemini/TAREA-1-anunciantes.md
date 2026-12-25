# Tarea 1: identificar a los 100 mayores anunciantes

Entrada: `entrada/anunciantes-NN.jsonl` (10 por lote, de mayor a menor gasto) y `entrada/entidades.json` (catálogo actual).

Para cada anunciante, buscá en la web quién es y quién está detrás de la cuenta. Fuentes, en orden de preferencia: sitio oficial, Boletín Oficial, registros de proveedores del Estado, Cámara Nacional Electoral, organismos públicos, medios reconocidos. Abrí la página antes de citarla: el resumen del buscador no alcanza.

Campos de entrada:
- `financiador`: lo que el anunciante declaró en Meta. Es una declaración propia, no una prueba.
- `entidad_actual` con `verificada: true`: ya está vinculada; confirmala o señalá el error en `descripcion`.
- `rango_usd`: gasto oficial mínimo y máximo.
- `textos`: hasta 3 avisos. Los de Google no traen texto.

Respuesta, en `respuestas/anunciantes-NN.jsonl`:

    {"id":"...","tipo":"...","entity_id":null,"descripcion":"...","fuente_url":null,"cita":null,"confianza":"baja"}

- `tipo`: partido, dirigente, organismo_estatal, medio, agencia, encuestadora, ong, empresa, otro o desconocido.
- `entity_id`: id del catálogo, solo si el anunciante **es** esa entidad; si no, null.
- `descripcion`: una frase neutra, sin adjetivos ni hipótesis sobre intenciones. Si encontrás razón social, CUIT de la empresa o titular publicado por la fuente, incluilo.
- `fuente_url`: la página que abriste, o null.
- `cita`: frase textual de esa página que prueba la identificación, o null.
- `confianza`: alta (fuente oficial o del propio anunciante, inequívoca), media (medio reconocido) o baja.

Reglas:
1. Sin una fuente que lo pruebe: `entity_id` null y `confianza` "baja". Un nombre parecido no es prueba.
2. No inventes URLs ni citas.
3. Una agencia que pauta para un cliente no es ese cliente: tipo "agencia", y mencioná al cliente solo si la fuente lo dice.
4. Un municipio o un ministerio no es la provincia, y una provincia no es la Nación.
5. No busques ni incluyas datos privados de personas (domicilio, teléfono, documento, familia).

Dedicá más búsquedas a "Ratio oficial" y a los demás anunciantes con `verificada: false` y gasto alto.
