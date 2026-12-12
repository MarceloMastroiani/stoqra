<p align="center">
  <img src="./assets/stoqra-horizontal.svg" alt="Stoqra" width="420">
</p>

<p align="center">
  <strong>Tu asistente de IA en Telegram, con tu propia API key.</strong>
</p>

<p align="center">
  <a href="https://github.com/MarceloMastroiani/stoqra/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/MarceloMastroiani/stoqra/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://bun.com"><img alt="Bun" src="https://img.shields.io/badge/runtime-Bun-black"></a>
  <a href="https://grammy.dev"><img alt="grammY" src="https://img.shields.io/badge/bot-grammY-blue"></a>
  <a href="./LICENSE"><img alt="Licencia MIT" src="https://img.shields.io/badge/licencia-MIT-green"></a>
</p>

---

## ¿Qué es Stoqra?

Stoqra es un bot de Telegram que te conecta con el modelo de IA de tu preferencia. Cada persona configura **su propio proveedor y su propia API key**, y el bot conserva la memoria de cada conversación, incluso después de reiniciar el servidor.

Con este enfoque no hay costos compartidos: lo que consumas se factura en tu cuenta del proveedor, no en la del que hospeda el bot.

## Características

- **Multi-proveedor:** OpenAI, Anthropic, OpenRouter, Google, Groq y DeepSeek.
- **Tu propia API key:** se configura desde el chat con `/setapikey` y se guarda cifrada (AES-256-GCM).
- **Memoria persistente:** el historial de cada conversación se guarda en SQLite y sobrevive a los reinicios.
- **Planillas:** subí un `.xlsx`, `.xls` o `.csv` y el bot guarda las hojas, filas y columnas para consultarlas después.
- **Consultas sobre datos:** el agente busca, filtra, resume columnas y detecta celdas faltantes con herramientas, sin enviar la planilla completa al modelo.
- **Identidad y límites:** el system prompt vive en `src/config/system-prompt.ts`; el bot responde en español, se presenta como Stoqra y no pide ni repite credenciales.
- **Listo para producción:** `Dockerfile` sin root, volumen persistente para SQLite y backups automáticos con rotación.
- **Atención en paralelo:** los usuarios se atienden concurrentemente y los mensajes de un mismo chat se procesan en orden.
- **Configuración guiada:** selección del proveedor con botones y cancelación en cualquier momento con `/cancel`.
- **Agente extensible:** construido sobre LangChain y LangGraph, listo para sumar herramientas.

## Cómo se usa

1. Abre una conversación **privada** con el bot y envía `/start`.
2. Envía `/setapikey` **por privado**, elige tu proveedor y el modelo (o acepta el modelo por defecto), y pega tu API key. El bot verifica la key y que el modelo exista en el proveedor antes de guardar: si la key es rechazada, te pide otra; si el modelo no está disponible, te pide otro sin volver a pedir la key; si no puede verificar por un error de red o del proveedor, te ofrece guardar igual con `/guardar`. Usa una key dedicada para el bot: el mensaje se borra del chat apenas lo recibe y, si el borrado falla, te avisa para que la revoques.
3. Escribe cualquier mensaje y el bot responderá usando tu modelo.
4. Opcional: mandá una planilla `.xlsx`, `.xls` o `.csv` (hasta 20 MB). El bot valida el archivo, guarda la última planilla de tu usuario y te responde un resumen con hojas, filas y columnas.

### Planillas

- Se aceptan `.xlsx`, `.xls` y `.csv`; el límite de Telegram es de 20 MB por archivo.
- Se guarda **la última planilla de cada usuario**. Si subís otra, reemplaza a la anterior.
- Los límites por defecto son 5000 filas en total y 10 hojas por planilla; se configuran con `MAX_SPREADSHEET_ROWS` y `MAX_SPREADSHEET_SHEETS`.
- Los encabezados vacíos se completan como `Columna N` y los repetidos se renombran con sufijos (`Nombre_2`).
- Las fechas se normalizan a texto ISO y las filas se validan con Zod antes de guardarse.
- El contenido de la planilla se guarda en `stoqra.db` como JSON; `/borrarkey` también lo elimina.
- El agente consulta los datos con herramientas (`list_sheets`, `search_rows`, `filter_rows`, `summarize_column` y `find_missing_values`) y recibe solo las filas o estadísticas que necesita, no la planilla completa.

### Comandos

| Comando      | Descripción                                                             |
| ------------ | ----------------------------------------------------------------------- |
| `/start`     | Saluda e indica cómo configurar el bot                                  |
| `/setapikey` | Inicia la configuración de proveedor, modelo y API key (o la reemplaza) |
| `/reset`     | Borra la memoria de la conversación actual                              |
| `/borrarkey` | Elimina tu API key, conversaciones y datos (con confirmación)           |
| `/help`      | Lista los comandos disponibles                                          |
| `/guardar`   | Guarda la key aunque no se haya podido verificar con el proveedor       |
| `/cancel`    | Cancela la configuración en curso                                       |

### Formato de las respuestas

Las respuestas se envían como **texto plano** (sin `parse_mode`), para no romper el mensaje cuando el modelo devuelve Markdown, código o caracteres especiales. Si una respuesta supera los 4096 caracteres que acepta Telegram, se divide automáticamente en varios mensajes, cortando primero en párrafos y luego en líneas o espacios.

### Proveedores y modelos por defecto

| Proveedor    | Modelo por defecto        |
| ------------ | ------------------------- |
| `openai`     | `gpt-5-mini`              |
| `anthropic`  | `claude-sonnet-5-5`       |
| `openrouter` | `deepseek/deepseek-chat`  |
| `google`     | `gemini-2.5-flash`        |
| `groq`       | `llama-3.3-70b-versatile` |
| `deepseek`   | `deepseek-chat`           |

Los modelos por defecto y los parámetros (`temperature: 0`, `maxTokens: 1024`) se definen en [`src/config/index.ts`](./src/config/index.ts). Durante `/setapikey` podés aceptar el modelo por defecto o escribir otro; el bot comprueba que el modelo figure en la lista del proveedor antes de guardarlo.

### Estado de verificación de proveedores

Los seis proveedores usan `ChatOpenRouter` apuntando al `baseURL` de cada uno. Los headers de atribución de OpenRouter (`X-Title` y `HTTP-Referer`) solo se envían cuando el proveedor es `openrouter`.

| Proveedor    | Mensaje simple     | Key inválida       | Notas                                                       |
| ------------ | ------------------ | ------------------ | ----------------------------------------------------------- |
| `openai`     | ⏳ Smoke pendiente | ⏳ Smoke pendiente | API compatible con OpenAI                                   |
| `anthropic`  | ⏳ Smoke pendiente | ⏳ Smoke pendiente | Usa la capa de compatibilidad OpenAI de Anthropic en `/v1/` |
| `openrouter` | ⏳ Smoke pendiente | ⏳ Smoke pendiente | Proveedor nativo                                            |
| `google`     | ⏳ Smoke pendiente | ⏳ Smoke pendiente | Usa el endpoint compatible con OpenAI de Gemini             |
| `groq`       | ⏳ Smoke pendiente | ⏳ Smoke pendiente | API compatible con OpenAI                                   |
| `deepseek`   | ⏳ Smoke pendiente | ⏳ Smoke pendiente | API compatible con OpenAI                                   |

> La tabla se completa con el smoke manual usando una key real de cada proveedor. Si alguno falla, se migra a su paquete oficial (`@langchain/anthropic`, `@langchain/google-genai`) o se quita de la lista; hasta entonces no se declara soporte verificado.

## Puesta en marcha

### Requisitos

- [Bun](https://bun.com) instalado
- Un bot de Telegram y su token (créalo con [@BotFather](https://t.me/BotFather) usando `/newbot`)

### Instalación

```bash
git clone https://github.com/MarceloMastroiani/stoqra.git
cd stoqra
bun install
cp .env.example .env
```

Completá `BOT_TOKEN` y `MASTER_KEY` en `.env` antes de arrancar. El resto de las variables ya viene con valores por defecto.

### Variables de entorno

Creá un archivo `.env` en la raíz del proyecto (o copiá `.env.example`):

```env
BOT_TOKEN=tu_token_de_botfather
MASTER_KEY=tu_clave_en_base64
# Opcionales
DB_PATH=stoqra.db
HISTORY_MAX_MESSAGES=20
CHECKPOINTS_KEEP=200
RATE_LIMIT_MAX_MESSAGES=10
RATE_LIMIT_WINDOW_SECONDS=60
MAX_INPUT_CHARS=4000
MAX_SPREADSHEET_ROWS=5000
MAX_SPREADSHEET_SHEETS=10
BACKUP_DIR=./backups
BACKUP_INTERVAL_HOURS=24
BACKUP_KEEP=7
```

| Variable                    | Obligatoria | Descripción                                                                |
| --------------------------- | :---------: | -------------------------------------------------------------------------- |
| `BOT_TOKEN`                 |     Sí      | Token del bot, entregado por @BotFather                                    |
| `MASTER_KEY`                |     Sí      | Clave de 32 bytes codificada en base64, usada para cifrar las API keys     |
| `DB_PATH`                   |     No      | Ruta del archivo SQLite (por defecto `stoqra.db`)                          |
| `HISTORY_MAX_MESSAGES`      |     No      | Máximo de mensajes de historial que se envían al modelo (por defecto `20`) |
| `CHECKPOINTS_KEEP`          |     No      | Checkpoints que se conservan por conversación (por defecto `200`)          |
| `RATE_LIMIT_MAX_MESSAGES`   |     No      | Mensajes aceptados por usuario dentro de la ventana (por defecto `10`)     |
| `RATE_LIMIT_WINDOW_SECONDS` |     No      | Ventana del rate limit en segundos (por defecto `60`)                      |
| `MAX_INPUT_CHARS`           |     No      | Largo máximo de un mensaje de texto (por defecto `4000`)                   |
| `MAX_SPREADSHEET_ROWS`      |     No      | Filas totales máximas de una planilla (por defecto `5000`)                 |
| `MAX_SPREADSHEET_SHEETS`    |     No      | Hojas máximas de una planilla (por defecto `10`)                           |
| `BACKUP_DIR`                |     No      | Directorio de backups (por defecto `./backups`)                            |
| `BACKUP_INTERVAL_HOURS`     |     No      | Horas entre backups automáticos (por defecto `24`)                         |
| `BACKUP_KEEP`               |     No      | Backups que se conservan; los más viejos se borran (por defecto `7`)       |

El historial se recorta antes de cada llamada al modelo y los checkpoints más viejos se podan automáticamente al guardar uno nuevo, para que `stoqra.db` no crezca sin control.

Podés generar una `MASTER_KEY` válida con:

```bash
openssl rand -base64 32
```

> **Importante:** guardá la `MASTER_KEY` en un lugar seguro. Si la perdés, las API keys ya guardadas no se podrán descifrar y cada persona tendrá que volver a configurarlas con `/setapikey`. Si querés cambiarla, seguí el procedimiento de rotación de [`docs/deploy.md`](./docs/deploy.md#rotar-master_key).

### Ejecución

```bash
# Desarrollo (reinicia al detectar cambios)
bun run dev

# Producción
bun run start
```

Al iniciar correctamente verás en consola: `Bot @tu_bot is running...`. La base SQLite se crea automáticamente en `DB_PATH` (por defecto `stoqra.db` en el directorio actual).

### Deploy

Para producción se incluye `Dockerfile` (usuario no root) y `docker-compose.yml` con un volumen persistente en `/data`. El bot usa long polling, así que debe correr **una sola instancia por token**.

```bash
docker compose up -d --build
```

Los backups automáticos corren al arrancar, cada `BACKUP_INTERVAL_HOURS` y al apagarse. El procedimiento completo de deploy, restauración de backups y rotación de `MASTER_KEY` está en [`docs/deploy.md`](./docs/deploy.md).

## Seguridad y privacidad

- Las API keys se cifran con **AES-256-GCM** (IV aleatorio y etiqueta de autenticación) antes de guardarse; nunca se almacenan en texto plano.
- El mensaje con la API key se elimina del chat inmediatamente después de recibirlo.
- Antes de guardar la key, el bot hace una llamada de solo lectura al proveedor (por ejemplo, listar modelos) para descartar keys inválidas. Esa llamada no envía mensajes ni contenido del usuario.
- Las credenciales y el historial viven en `stoqra.db`, que está excluida del repositorio mediante `.gitignore`. Protegé ese archivo y tu `.env`.
- Los backups contienen las API keys cifradas, pero no la `MASTER_KEY`. Guardá los backups como secretos y mantené una copia de la `MASTER_KEY` fuera del servidor.
- Ten en cuenta que, como cualquier mensaje de Telegram, la API key pasa por los servidores de Telegram al enviarla. Usa una key dedicada para el bot y revócala desde tu proveedor si sospechas que se expuso.
- Configura tu API key **solo en chats privados**, nunca en grupos.
- `/borrarkey` (también solo por privado) elimina la fila del usuario, todas sus conversaciones en SQLite y el agente cacheado. Después de usarlo, revocá la key en el panel de tu proveedor.
- Cada usuario tiene un límite de mensajes por ventana y un largo máximo de entrada, configurables por entorno. Los mensajes que superan el límite no llegan al modelo.

## Cómo funciona

```
Telegram ──► grammY ──► Rutas ──► Controlador ──► AgentService ──► Proveedor de IA
                │                                     │
                └── Conversación /setapikey           └── Memoria (checkpointer SQLite)
```

1. **grammY** recibe los mensajes de Telegram mediante long polling.
2. Las **rutas** los dirigen al controlador o a la conversación de `/setapikey`.
3. `AgentService` crea (y cachea) un agente LangChain por persona, con las credenciales descifradas desde la base de datos.
4. El historial se guarda por conversación (`thread_id` = `usuario-chat`) usando un checkpointer propio sobre `bun:sqlite`.

### Estructura del proyecto

```
src/
├── index.ts                # Punto de entrada: crea el bot y arranca el polling
├── bot/
│   ├── context.ts          # Tipos del contexto de grammY
│   └── conversations/      # Flujos multi-paso (/setapikey)
├── config/
│   ├── envs.ts             # Validación de variables de entorno (Zod)
│   └── index.ts            # Proveedores, modelos y parámetros por defecto
├── controllers/            # Respuesta a cada evento del bot
├── routes/                 # Registro de comandos/eventos y composición de dependencias
├── services/               # Agente, cifrado, planillas, backups y usuarios
├── spreadsheet/            # Parseo y tipos de planillas
├── tools/                  # Tools del agente para consultar planillas
├── repository/             # Acceso a datos de usuarios y planillas
└── db/                     # SQLite y checkpointer de LangGraph

scripts/                    # Rotación de MASTER_KEY
docs/                       # Deploy, backups y restauración
```

## Documentación adicional

- [Deploy, backups y rotación de `MASTER_KEY`](./docs/deploy.md)
- [Notas de la migración de Telegraf a grammY](./docs/MIGRACION-GRAMMY.md)

## Licencia

Distribuido bajo la licencia [MIT](./LICENSE).
