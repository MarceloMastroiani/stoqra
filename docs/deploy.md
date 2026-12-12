# Deploy y backups

La plataforma elegida es un **VPS con Docker Compose**. El bot usa long polling
(no abre puertos), así que solo necesita salida a internet y un volumen
persistente para SQLite.

## Requisitos

- Docker Engine con el plugin `docker compose`.
- Un token de [@BotFather](https://t.me/BotFather).
- Una `MASTER_KEY` de 32 bytes en base64: `openssl rand -base64 32`.
- **Una sola instancia por token.** Con long polling, dos procesos con el mismo
  token provocan errores `409 Conflict`. No escales horizontalmente el servicio.

## Primer despliegue

1. Cloná el repositorio en el VPS y entrá al directorio:

   ```bash
   git clone https://github.com/MarceloMastroiani/stoqra.git
   cd stoqra
   ```

2. Creá el archivo `.env` (nunca lo subas al repositorio):

   ```env
   BOT_TOKEN=tu_token_de_botfather
   MASTER_KEY=tu_clave_en_base64
   DB_PATH=/data/stoqra.db
   BACKUP_DIR=/data/backups
   BACKUP_INTERVAL_HOURS=24
   BACKUP_KEEP=7
   ```

3. Construí la imagen y levantá el servicio:

   ```bash
   docker compose up -d --build
   docker compose logs -f stoqra
   ```

4. Verificá en Telegram que `/start` responde y que `/help` lista los comandos.

La imagen corre con el usuario `bun` (no root). El volumen `stoqra-data` se
monta en `/data` y conserva `stoqra.db` y `backups/` entre redeploys.

## Persistencia

- `stoqra.db` guarda usuarios, API keys cifradas, historial y planillas.
- `docker compose down` detiene el servicio pero **no borra** el volumen.
- `docker compose down -v` elimina el volumen y todos los datos. Usalo solo si
  querés empezar de cero.

## Actualizaciones

```bash
git pull
docker compose up -d --build
```

El volumen se mantiene. Al recibir `SIGTERM`, el bot frena el runner y hace un
backup final antes de salir.

## Backups

`BackupService` usa `VACUUM INTO` sobre una conexión de solo lectura, así que el
backup es consistente aunque el bot esté escribiendo. Se ejecuta:

- al arrancar;
- cada `BACKUP_INTERVAL_HOURS` horas (por defecto `24`);
- al apagarse con `SIGINT` o `SIGTERM`.

Los archivos quedan en `BACKUP_DIR` (`/data/backups` en Docker) con el formato
`stoqra-YYYY-MM-DDTHH-MM-SS-SSSZ.db`. Se conservan los últimos `BACKUP_KEEP`
(por defecto `7`) y se borran los más viejos.

Para copiarlos fuera del VPS:

```bash
mkdir -p backups
docker compose cp stoqra:/data/backups/. ./backups/
```

Los backups contienen las API keys **cifradas**. No incluyen `MASTER_KEY`, así
que sin esa clave no se pueden descifrar. Guardá una copia segura de
`MASTER_KEY` fuera del servidor y protegé los backups como si fueran secretos.

## Restaurar un backup

1. Detené el bot:

   ```bash
   docker compose stop
   ```

2. Guardá la base actual por las dudas y copiá el backup elegido sobre
   `stoqra.db` dentro del volumen. El nombre del archivo de backup tiene que ser
   el que aparece en `backups/`:

   ```bash
   docker run --rm --user 1000:1000 \
     -v stoqra-data:/data \
     oven/bun:1.3.14 \
     sh -c 'cp /data/stoqra.db /data/stoqra.db.antes-de-restaurar'
   docker run --rm --user 1000:1000 \
     -v stoqra-data:/data \
     -v "$PWD/backups:/backups:ro" \
     oven/bun:1.3.14 \
     sh -c 'cp /backups/stoqra-2026-01-01T00-00-00-000Z.db /data/stoqra.db'
   ```

3. Arrancá de nuevo y verificá que el historial y los usuarios estén:

   ```bash
   docker compose start
   docker compose logs -f stoqra
   ```

## Rotar `MASTER_KEY`

Rotar la clave implica volver a cifrar todas las API keys guardadas. El script
lo hace en una única transacción: si una fila falla, no deja la base mezclada.

1. Hacé un backup y detené el bot:

   ```bash
   docker compose stop
   ```

2. Generá la clave nueva:

   ```bash
   openssl rand -base64 32
   ```

3. Ejecutá la rotación con la clave vieja (la del `.env`) y la nueva:

   ```bash
   docker compose run --rm \
     -e OLD_MASTER_KEY="la_clave_vieja" \
     -e NEW_MASTER_KEY="la_clave_nueva" \
     stoqra bun run rotate-master-key
   ```

   El comando imprime cuántas keys rotó. No muestra claves ni contenido de
   usuarios.

4. Actualizá `MASTER_KEY` en `.env` con la clave nueva y levantá el bot:

   ```bash
   docker compose up -d
   ```

5. Verificá que una persona con key guardada pueda conversar sin volver a
   configurar nada.

Si se pierde la `MASTER_KEY` vieja, las keys guardadas no se pueden descifrar:
hay que generar una clave nueva y pedir a cada usuario que vuelva a ejecutar
`/setapikey`. Por eso conviene guardar una copia de `MASTER_KEY` en un gestor de
secretos.
