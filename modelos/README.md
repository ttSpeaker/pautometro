# Comparar modelos

Corre los mismos avisos de la tarea 5 (`gemini/TAREA-5-enfoque.md`) con distintos modelos y los compara. Solo necesita Node 20 o superior.

## En una Mac, con LM Studio

1. En LM Studio, descargar **Gemma 4 26B A4B** en 4 bits (el más liviano) o **Gemma 4 31B** en 4 bits (más preciso y más lento). Cargarlo con un contexto de 16.000 tokens o más.
2. En la pestaña Developer, iniciar el servidor (queda en `http://localhost:1234`). Si el modelo ofrece "thinking", desactivarlo.
3. Desde la carpeta del repo:

       node modelos/clasificar.mjs --url http://localhost:1234/v1
       node modelos/comparar.mjs

Usa el primer modelo descargado; para elegir otro, `--modelo "nombre que muestra LM Studio"`. Para una prueba corta, `--lotes 1-1`. Si se corta, el mismo comando sigue en el lote que falta.

## Procesar lo que falta, de noche

Con los dos modelos descargados, cargar a mano la 26B (contexto 16.000 y "thinking" apagado) y prender el servidor de LM Studio:

    git pull --rebase
    node modelos/noche.mjs

El script usa el modelo ya cargado tal como está y solo carga por su cuenta la 31B cuando le toca. Si hay tres lotes seguidos con bucles, se detiene. La 26B lee los lotes 51 a 117 y después la 31B relee solo los avisos donde la 26B no coincide con DeepSeek o citó mal. Sube los resultados cada 10 lotes, únicamente la carpeta de resultados. Evita que la Mac entre en reposo; conviene dejarla enchufada y abierta. Si se corta, el mismo comando sigue donde quedó.

## Con OpenRouter

    node modelos/clasificar.mjs --modelo google/gemma-4-31b-it --paralelo 3

Toma `LLM_API_KEY` del entorno o de `.env`. A un servidor local no le envía la clave.

## Qué mide

`referencia.json` tiene 148 decisiones de los lotes 1 a 3. No es una verdad absoluta: donde Haiku 5.5, DeepSeek V4.1 Flash y Gemini 3.8 Flash coincidieron, vale ese resultado; donde no, la lectura de Claude Opus 5.6. Favorece un poco a esos tres modelos.

- `al revés`: dijo favorable cuando era desfavorable, o al contrario. Es el error más grave.
- `citas malas`: la frase citada no está textual en el aviso.

## Tandas nuevas (lo recomendado)

DeepSeek y Gemma 31B leen todo por separado. Los pedidos se llenan con avisos de varios lotes y cada lote se guarda al terminar, así que se puede cortar y repetir el mismo comando.

```
node modelos/clasificar.mjs --modelo deepseek/deepseek-v4.1-flash --lotes 118-120 --paralelo 8 --nombre tarea5-deepseek
node modelos/clasificar.mjs --modelo google/gemma-4-31b-it --lotes 118-120 --paralelo 8 --nombre tarea5-gemma31
pnpm import:focus --reader tarea5-gemma31=google/gemma-4-31b-it --reader tarea5-deepseek=deepseek/deepseek-v4.1-flash
```

`--dudas a,b` relee solo donde dos carpetas de resultados no coinciden. El importador acepta un enfoque si coinciden dos modelos de empresas distintas y hay cita literal; sin `--write` solo simula.

Los lotes 51 a 117 se leyeron con Gemma 26B local y DeepSeek; las dudas, con Gemma 31B (local hasta el 88, OpenRouter desde el 89).

## Asuntos por semana (`/semanas`)

1. `leer-campana.mjs --tarea asuntos` con dos modelos de empresas distintas: el segundo solo lee los avisos donde el primero encontró un asunto.
2. Quedan los avisos donde los dos encontraron uno y sus citas están en el texto.
3. `agrupar-asuntos.mjs` une los nombres parecidos, en orden cronológico.
4. El resultado va a `data/asuntos.json`: por aviso, `issue` (o `null` si no trata un asunto concreto) y `quote`.

La primera tanda (4.309 textos, 5/10 al 27/12/2026, el 70% del gasto de Meta) costó USD 0,39.
