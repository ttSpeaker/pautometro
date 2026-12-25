# Tarea 4: quién está detrás de cada cuenta

Entrada: `entrada/cuentas-NN.jsonl` (10 por lote, de mayor a menor gasto). Son páginas de Facebook o Instagram que pautan avisos políticos y declaran como financiador su propio nombre.

Para cada una: qué tipo de cuenta es y si se sabe públicamente quién es su titular.

**Límite: hasta 3 búsquedas y 3 páginas abiertas por cuenta.** Si con eso no aparece, es "desconocido" y seguís. No vuelvas atrás. Si la cuenta es evidente (una municipalidad, un partido, un dirigente conocido), alcanza con una sola fuente.

Respuesta, en `respuestas/cuentas-NN.jsonl`:

    {"id":"...","tipo":"desconocido","titular":null,"descripcion":"...","fuente_url":null,"cita":null,"confianza":"baja"}

- `tipo`: qué es la cuenta, según la fuente.
  - `dirigente`: página de una persona con cargo o candidatura, a su nombre.
  - `partido`: partido, alianza o agrupación política.
  - `gobierno`: municipio, ministerio, legislatura u otro organismo del Estado.
  - `medio`: medio con sitio propio y nombre de responsable, director o empresa editora.
  - `medio_sin_titular`: se presenta como medio o página de noticias, pero no encontraste quién lo edita.
  - `encuestadora`: hace encuestas o sondeos.
  - `organizacion`: ONG, sindicato, cámara, fundación o iglesia.
  - `empresa`: empresa o profesional que vende un producto o servicio.
  - `desconocido`: ninguna fuente lo aclara.
- `titular`: persona, empresa u organismo responsable, **solo si la fuente lo dice**; si no, null.
- `descripcion`: una frase neutra con lo que se sabe. Sin adjetivos ni hipótesis sobre intenciones, vínculos o quién podría financiarla.
- `fuente_url` y `cita`: la página que abriste y la frase textual que lo prueba. Las dos o ninguna.
- `confianza`: alta (sitio propio u oficial, inequívoca), media (medio reconocido) o baja.

Reglas:
1. Sin fuente: `titular` null, `confianza` "baja" y `tipo` "desconocido" o "medio_sin_titular".
2. Que una cuenta elogie a un dirigente no prueba que sea suya. Un nombre parecido, tampoco.
3. Puede haber páginas homónimas: verificá que coincidan la localidad y los temas de `textos`.
4. No inventes URLs ni citas. El resumen del buscador no alcanza: abrí la página.
5. No busques ni incluyas datos privados de personas (domicilio, teléfono, documento, familia).
