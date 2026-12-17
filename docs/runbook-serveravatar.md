# Runbook — Instalar en un VPS Ubuntu 24 con ServerAvatar

> **Qué stack elegir en ServerAvatar:** **Nginx** + activa el toggle **"Install
> Node.js"**. NO uses el tipo PHP ni OpenLiteSpeed: Imagina Base es **Node.js +
> un SPA estático**, no PHP.
>
> **Ojo con la base de datos:** ningún stack de ServerAvatar trae PostgreSQL
> (todos traen MySQL/MariaDB, o MongoDB en el "Node Stack"). Imagina Base
> **requiere PostgreSQL 16** → lo instalamos por **Docker**. El MariaDB del stack
> queda sin usar (inofensivo). El **Redis** del stack **sí lo usamos**.

> **v0.1.283:** el instalador de un comando sirve también aquí: elige la
> opción **ServerAvatar** y no toca Nginx (te dice qué pegar). Usa puertos
> libres si el Redis del stack ocupa el 6379. Ver `docs/runbook-migration.md`
> → «Servidor nuevo en un comando».

## 1. Crear el servidor

1. VPS **Ubuntu 24.04** (2 vCPU / 4 GB) en tu proveedor.
2. ServerAvatar → **Create Server** → conecta el VPS.
3. **Tech Stack: Nginx.** Database: deja **MariaDB** (no lo vamos a usar).
   Activa **"Install Node.js"** (nos da Node + Nginx + Redis; PHP/MariaDB quedan
   de adorno).

## 2. DNS

Apunta `app.tu-dominio.com` (registro **A**) a la IP del VPS y espera a que
propague (necesario antes del SSL).

## 3. Crear la aplicación (dominio + SSL)

1. ServerAvatar → tu server → **Applications → Create Application**.
2. Tipo: **Static HTML**. Dominio: `app.tu-dominio.com`.
3. Emite el **SSL** (Let's Encrypt) para el dominio.
4. El **Document Root** lo apuntamos a `/opt/imagina-base/current/web` en el paso 6.

## 4. SSH: Postgres, Redis y el release

Entra por SSH o la Web Terminal. Node ya lo instaló el toggle; verifica:
`node -v` (debe ser ≥ 22). Instala Docker para Postgres:

```bash
curl -fsSL https://get.docker.com | sh
sudo mkdir -p /opt/imagina-base/shared/backups && sudo chown -R "$USER" /opt/imagina-base
```

**Traer el release v0.1.0** (el mismo bundle que usa la auto-actualización — ya
trae `node_modules` de prod con `argon2` compilado, así NO hace falta compilar en
el server):

```bash
BASE=/opt/imagina-base; VER=0.1.0
cd "$BASE/releases" 2>/dev/null || { mkdir -p "$BASE/releases"; cd "$BASE/releases"; }
BURL="https://github.com/augusto97/imagina-crm-cloud/releases/download/v${VER}"
curl -fL -o bundle.zip        "${BURL}/imagina-base-${VER}.zip"
curl -fL -o bundle.zip.sha256 "${BURL}/imagina-base-${VER}.zip.sha256"
echo "$(cat bundle.zip.sha256)  bundle.zip" | sha256sum -c -   # verificar integridad
TS=$(date -u +%Y%m%d%H%M%S); REL="$BASE/releases/${TS}_${VER}"
mkdir -p "$REL" && unzip -q bundle.zip -d "$REL" && rm bundle.zip bundle.zip.sha256
```

**Config** (el bundle trae el ejemplo y el compose en `deploy/`):

```bash
cp "$REL/deploy/.env.production.example" "$BASE/shared/.env.production"
nano "$BASE/shared/.env.production"     # ver "Config mínima" abajo
```

Config mínima en `/opt/imagina-base/shared/.env.production`:
```
NODE_ENV=production                                  # sin esto la app corre en modo desarrollo
SECRETS_KEY=<openssl rand -hex 48>                   # cifra contraseñas de correo, conexiones y 2FA
FILES_SIGNING_SECRET=<openssl rand -hex 48>          # firma los enlaces de archivos, logo y QR
POSTGRES_USER / POSTGRES_PASSWORD / POSTGRES_DB      # passwords fuertes
DATABASE_URL=postgres://<user>:<pass>@127.0.0.1:5432/<db>
# Redis del stack de ServerAvatar (ya corre en 127.0.0.1:6379). CON contraseña
# (pasos en §9.1): redis://:<pass>@127.0.0.1:6379
REDIS_URL=redis://:<pass>@127.0.0.1:6379
COOKIE_SECURE=true
APP_BASE_URL=https://app.tu-dominio.com
PLATFORM_SUPERADMINS=tu-correo@tu-dominio.com
UPDATER_BASE_PATH=/opt/imagina-base
```

> **v0.1.362** — Hasta esta versión esta lista no traía `NODE_ENV` ni los dos
> secretos, y un servidor armado así corría en modo desarrollo: los
> formularios públicos quedaban en blanco, `/metrics` abierto y las
> credenciales sin cifrar. Cada actualización corre `deploy/env-heal.sh`, que
> completa lo que falte en este archivo (primero los secretos, después
> `NODE_ENV=production`) sin tocar el resto. Si no puede escribirlo, lo dice
> Plataforma → Diagnóstico → «Configuración del servidor».

**Postgres por Docker** (sólo Postgres; el Redis lo pone el stack, así que NO
levantamos el de Docker para no chocar en el 6379):

```bash
docker compose -f "$REL/deploy/docker-compose.prod.yml" \
  --env-file "$BASE/shared/.env.production" up -d postgres
```

**Migraciones + FLIP inicial:**
```bash
set -a; . "$BASE/shared/.env.production"; set +a
( cd "$REL/apps/api" && node dist/db/migrate.js )    # schema + RLS + rol imagina_app
ln -sfn "$REL" "$BASE/current"
```

## 5. API como servicio (systemd)

```bash
sudo cp "$BASE/current/deploy/imagina-api.service" /etc/systemd/system/imagina-api.service
sudo nano /etc/systemd/system/imagina-api.service     # ajusta User= a tu usuario
sudo systemctl daemon-reload && sudo systemctl enable --now imagina-api
curl -s http://127.0.0.1:3001/api/v1/health/ready      # {"status":"ready",...}

# Auto-actualización: permitir reiniciar el API sin password.
echo "$USER ALL=(root) NOPASSWD: /usr/bin/systemctl restart imagina-api" | sudo tee /etc/sudoers.d/imagina
```

## 6. Nginx (servir SPA + proxy al API) en ServerAvatar

1. Applications → tu app → pon **Document Root** = `/opt/imagina-base/current/web`.
2. **Como root** (el usuario de la aplicación que crea ServerAvatar no tiene
   `sudo`), corre:

   ```bash
   bash /opt/imagina-base/current/deploy/serveravatar-nginx.sh app.tu-dominio.com
   ```

   El script encuentra el archivo de Nginx de la app, guarda una copia en
   `/var/backups/imagina-base-nginx`, deja los `location` de la app en
   `/etc/nginx/imagina-base.locations` (un archivo que el panel no toca),
   cambia el `location /` de la plantilla por un `include` hacia ese archivo,
   prueba con `nginx -t` (si falla, deja todo como estaba), recarga Nginx y
   comprueba la raíz y `/api`. **Córrelo otra vez cada vez que vuelvas a
   emitir el certificado**: ServerAvatar reescribe ese archivo y se pierden
   los `location` (la raíz da 403 y `/api` responde «File not found.»).

   **Mejor aún, instala una vez la reparación automática** (v0.1.431, como
   root): `bash /opt/imagina-base/current/deploy/install-guardian.sh`. Revisa
   cada minuto la app, Postgres, Redis, Nginx, la entrada por el dominio y el
   disco, y repone sola esta configuración si ServerAvatar la vuelve a
   reescribir. Detalle en `docs/runbook-guardian.md`. Desde v0.1.432 instala
   también los comandos `imagina-estado` / `imagina-reparar` y la **página de
   rescate** (`https://tu-dominio:8899`, con clave): abre el puerto `8899/tcp`
   en el **Firewall** del servidor en ServerAvatar para usarla.

   Lo mismo a mano: abre la **config Nginx** de la app y pega los bloques `location` de
   `deploy/nginx.conf` (API, `/.well-known/oauth-` —descubrimiento OAuth del
   MCP, v0.1.184—, socket.io, /assets, /portal, /). ServerAvatar ya pone el
   `server{}`, `listen 443 ssl` y `server_name`; tú solo agregas los
   `location`. Guarda → recarga Nginx. (El `location ^~ /.well-known/oauth-`
   es opcional desde v0.1.186: el deploy deja esos documentos como archivos
   estáticos en `web/.well-known/`, que Nginx sirve antes del fallback.)

   Las cabeceras de seguridad (`add_header` de `deploy/nginx.conf`) son
   opcionales desde v0.1.227: la CSP viaja en el HTML de la app, el HSTS lo
   manda el API y el anti-encuadre lo hace el cliente. Si las pegas, mejor
   (suman `frame-ancestors` real); si no, cada actualización ya trae lo
   necesario sin volver a tocar esta configuración.

Abre `https://app.tu-dominio.com` → login. Registra el primer usuario (crea el
workspace y su admin). Si su email está en `PLATFORM_SUPERADMINS`, ve **Ajustes →
Sistema · Actualizaciones**.

## 7. Auto-actualización

Etiquetas `vX.Y.Z` en GitHub → el workflow publica el bundle → en el panel
(superadmin) *Buscar* + *Actualizar*: descarga+verifica+flip atómico+health+
rollback. Detalle en `docs/runbook-updates.md`.

## 8. Dominios propios de las empresas (alias)

Cada empresa puede usar su propio dominio para el equipo (`crm.acme.com`) y otro
para el portal de sus clientes (`clientes.acme.com`). En este servidor se
habilitan **a mano, uno por uno**, como alias de la aplicación — el detalle y la
alternativa con Caddy están en `docs/runbook-custom-domains.md`.

Cómo te enteras: cuando una empresa verifica un dominio te llega un correo
(a los emails de `PLATFORM_SUPERADMINS`, por el SMTP de Plataforma) y aparece en
**Plataforma → Dominios → «Para habilitar»**. Ahí ves si el DNS ya apunta y si
el servidor ya lo atiende. Por cada uno:

1. Espera a que diga **«Apunta aquí»** (el CNAME de la empresa hacia
   `app.tu-dominio.com`). Sin eso, Let's Encrypt rechaza el certificado.
2. ServerAvatar → Applications → la app de Imagina Base → agrega el dominio
   como **alias** (dominio adicional).
3. **SSL** → vuelve a emitir el certificado de Let's Encrypt para que incluya
   el alias. El panel no deja sumarlo: hay que borrar el certificado y
   emitirlo con todos los dominios, y eso **reescribe el archivo de Nginx**.
   Después, como root, corre otra vez
   `bash /opt/imagina-base/current/deploy/serveravatar-nginx.sh app.tu-dominio.com`.
4. En la consola, **«Comprobar»** → cuando diga **«Responde»**, los enlaces de
   esa empresa ya salen por su dominio.

Cuando una empresa **deja** de usar su dominio te llega otro correo y aparece en
**«Para quitar del servidor»**: saca el alias, vuelve a emitir el SSL y toca
**«Ya lo saqué»**. Importa: todos los alias comparten UN certificado, y si queda
uno que ya no apunta aquí, la renovación automática falla para todos.

Con muchas empresas usando dominio propio conviene pasar a Caddy (cero pasos por
empresa, un certificado por dominio).

**Tiendas con dominio propio (v0.1.423)**: además, UNA sola vez, pega los dos
`location` de `docs/runbook-custom-domains.md` → «Tiendas con dominio propio»
(también en **Plataforma → Dominios**, con un botón para copiarlos). Sin ellos,
el dominio de una tienda abre la tienda pero sin direcciones por producto ni
nada para Google.

## 9. Endurecer el servidor (auditoría de seguridad, 2026-12)

Pasos a mano, una vez (la auto-actualización no toca Redis, el firewall ni
systemd). Plataforma → Diagnóstico → «Configuración del servidor» marca en
rojo lo que falte de Redis.

**9.1 Redis con contraseña.** Sin ella, cualquier programa del servidor (otro
sitio, un servicio mal configurado) que llegue al 6379 lee y cambia las
sesiones, las colas y las claves de la plataforma. Antes de ponerla, mira
quién más usa ese Redis (un WordPress con caché de objetos, por ejemplo): a
esos también hay que darles la contraseña.

```bash
# Como root. ¿Quién está conectado? (cada línea es un programa)
redis-cli CLIENT LIST | awk '{print $2, $NF}'
# Que escuche sólo en esta máquina y con modo protegido:
grep -E '^(bind|protected-mode|requirepass)' /etc/redis/redis.conf
#   bind 127.0.0.1 -::1
#   protected-mode yes
PASS=$(openssl rand -hex 32)
sed -i -E 's/^#?\s*requirepass .*/requirepass '"$PASS"'/' /etc/redis/redis.conf
grep -q '^requirepass ' /etc/redis/redis.conf || echo "requirepass $PASS" >> /etc/redis/redis.conf
systemctl restart redis-server        # o `redis`, según el servidor
REDISCLI_AUTH="$PASS" redis-cli ping   # → PONG (sin la clave: NOAUTH)
echo "REDIS_URL=redis://:$PASS@127.0.0.1:6379"   # copia esta línea
```

Pon esa línea en `/opt/imagina-base/shared/.env.production` (reemplaza la
`REDIS_URL` que había) y reinicia la app: `systemctl restart imagina-api` (y
`imagina-worker` si instalaste el guardián con los dos procesos). Con un
usuario propio en vez de la clave general (ACL de Redis 6+):
`ACL SETUSER imagina on >CLAVE ~* &* +@all` y
`REDIS_URL=redis://imagina:CLAVE@127.0.0.1:6379` — pero entonces el usuario
`default` también necesita clave (`ACL SETUSER default on >OTRA`), si no, no
protege nada. Si la clave tiene `@`, `:` o `/`, escríbela codificada
(`%40`, `%3A`, `%2F`); `openssl rand -hex` no los usa.

**9.2 El puerto del API cerrado.** Desde esta versión el API escucha sólo en
`127.0.0.1` cuando corre en producción (la actualización además agrega
`HOST=127.0.0.1` al `.env`). Comprobar: `ss -ltnp | grep 3001` tiene que decir
`127.0.0.1:3001`, no `0.0.0.0:3001`. En el Firewall de ServerAvatar no hace
falta abrir el 3001 (sí el 80, 443 y el 8899 de la página de rescate). Sólo si
el Nginx corre en OTRA máquina: `HOST=0.0.0.0` y el 3001 abierto sólo para ella.

**9.3 El usuario de la app y Docker.** Estar en el grupo `docker` equivale a
ser root. La app lo usa para las copias (`pg_dump` dentro del contenedor si no
está instalado en el servidor), probar una copia y reparar el archivo de WAL.
Si prefieres sacarlo (`gpasswd -d <usuario> docker`), instala antes
`postgresql-client-16` y ten en cuenta que esas dos reparaciones habrá que
hacerlas a mano.

## Alternativas / notas

- **Instalar compilando en el server (en vez del bundle):** necesitas
  `sudo apt-get install -y build-essential python3` (para compilar `argon2`) y
  seguir el bootstrap "desde el repo" de `docs/runbook-deploy.md` §4. El bundle
  del Release evita todo esto.
- **App Node de ServerAvatar (PM2) en vez de systemd:** pon en el env
  `RESTART_CMD="pm2 restart imagina-api"` (lo respeta `finalize.sh`).
- **Postgres administrado** en vez de Docker: cambia `DATABASE_URL` y, si el
  usuario no es superuser, `GRANT imagina_app TO <user>;` tras migrar.
- **Redis con password en el panel:** copia la credencial que muestre ServerAvatar
  en su sección de Redis y arma el `REDIS_URL` con ella.
