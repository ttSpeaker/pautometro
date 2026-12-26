# Tarea 5: qué noticia se paga por difundir

Entrada: `entrada/enfoque-NN.jsonl` (40 avisos por lote). En estos avisos el anunciante no opina con su propia voz: informa. La pregunta es otra: **lo que el aviso difunde, ¿deja al actor bien o mal parado?** No hace falta buscar en la web.

Cada aviso trae en `actores` la lista a evaluar. Respondé por todos, en el mismo orden, sin agregar ni quitar.

Respuesta, en `respuestas/enfoque-NN.jsonl`:

    {"id":"...","actores":[{"entity_id":"...","enfoque":"favorable|desfavorable|otro","cita":"..."}],"dudoso":false}

Evaluá el contenido, no la intención de quien paga:

- `favorable`: el aviso difunde una obra, anuncio, medida, resultado o reconocimiento del actor; un elogio de otra persona hacia él; o sus declaraciones sin cuestionarlas.
- `desfavorable`: el aviso difunde un problema, conflicto, mal resultado, denuncia o causa judicial que el texto atribuye al actor, o la crítica de otra persona hacia él.
- `otro`: el actor aparece de paso, como contexto o como lugar; el texto trae las dos cosas sin que una predomine; es una encuesta o un dato que no lo deja bien ni mal; o no se entiende.

Reglas:
1. Juzgá cada actor por separado. Si Pullaro critica a la Nación, es `favorable` para Pullaro (difunde su voz) y `desfavorable` para el Gobierno nacional.
2. Un anuncio es `favorable` aunque a vos la medida te parezca mala. No uses lo que sepas de afuera: solo lo que dice el texto.
3. Un paro, un reclamo o un delito es `desfavorable` solo si el texto lo atribuye al actor o le reclama a él. Que ocurra en su provincia no alcanza.
4. No decidas por el nombre del anunciante ni por lo que respondiste en otros avisos suyos.
5. `cita`: frase exacta del título o del texto, de hasta 180 caracteres, sin corregir ni unir fragmentos. Tiene que mostrar por qué elegiste ese enfoque.
6. `dudoso`: true si dos personas razonables podrían discrepar.
