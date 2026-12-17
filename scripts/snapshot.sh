#!/usr/bin/env bash
#
# Snapshot COMPLETO de Imagina Base (v0.1.179 — ADR-S20 "Copias y migración").
#
# UN solo archivo con TODO lo que hace falta para volver a levantar la app tal
# cual estaba — en este servidor (volver a una versión anterior) o en otro
# (migrar de servidor). El backup lógico de siempre (scripts/backup.sh) sólo
# guarda la base: sin los archivos subidos y sin los secretos del .env, un
# restore en otro servidor deja logos/adjuntos rotos y contraseñas SMTP y
# secretos 2FA ilegibles (están cifrados con SECRETS_KEY).
#
# Contenido del .tar (nombre imagina-snapshot-<UTC>-v<versión>.tar[.gpg]):
#   manifest.json        versión de la app, fecha, host, migraciones aplicadas,
#                        partes con tamaño y sha256
#   db.dump              pg_dump formato custom (comprimido), CON privilegios
#                        (los GRANT al rol imagina_app viajan en el dump)
#   uploads.tar.gz       archivos subidos (storage local). Con STORAGE_DRIVER=s3
#                        no viaja: los bytes ya viven en el bucket.
#   redis-platform.json  claves `platform:*` de Redis (SMTP de plataforma,
#                        ajustes de copias). Sesiones/colas NO: son efímeras.
#   env.production       el .env del servidor (SNAPSHOT_INCLUDE_ENV=0 lo omite)
#   checksums.sha256
#
# Uso:
#   BASE_PATH=/opt/imagina-base ./scripts/snapshot.sh            # producción
#   DATABASE_URL=postgres://… ./scripts/snapshot.sh ./backups    # a mano / dev
#
# Variables (todas opcionales salvo DATABASE_URL, que se lee del env file de
# BASE_PATH si no viene):
#   BASE_PATH               raíz del layout de releases (deriva defaults de todo lo demás)
#   DATABASE_URL            conexión a la base
#   REDIS_URL               conexión a Redis (default redis://localhost:6379)
#   UPLOADS_DIR             archivos subidos (default $BASE_PATH/shared/uploads)
#   ENV_FILE                .env a incluir (default $BASE_PATH/shared/.env.production)
#   APP_VERSION             versión (default $BASE_PATH/current/VERSION)
#   BACKUP_DIR              destino (default $BASE_PATH/shared/backups o ./backups). Arg 1 lo pisa.
#   BACKUP_GPG_RECIPIENT    si está, cifra el .tar → .tar.gpg y borra el plano.
#   SNAPSHOT_KEEP           conserva los N snapshots más nuevos (default 14; 0 = no podar)
#   SNAPSHOT_INCLUDE_ENV    1 (default) incluye el env; 0 lo omite
#   PG_CONTAINER            si no hay pg_dump en el PATH, se usa por `docker exec`
#                           (default imagina-base-prod-postgres-1). Redis NO
#                           necesita CLI: va por redis-kv.mjs (Node puro).
set -euo pipefail
# Auditoría 2026-12 — La copia lleva TODOS los datos (y el .env con los
# secretos): todo lo que se crea aquí es sólo del usuario que la hace.
umask 077

BASE_PATH="${BASE_PATH:-}"
ENV_FILE="${ENV_FILE:-${BASE_PATH:+$BASE_PATH/shared/.env.production}}"
# Lee un .env estilo dotenv SIN `source`: un valor sin comillas con espacios o
# `<>` (MAIL_FROM=Imagina Base <no-reply@…>, como trae el .env.production.example)
# hace que bash lo interprete como comando + redirección y aborte. Acepta
# comillas simples/dobles, `export KEY=`, comentarios y CRLF.
load_env_file() {
    local line key val
    while IFS= read -r line || [[ -n "$line" ]]; do
        line="${line%$'\r'}"
        [[ "$line" =~ ^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=(.*)$ ]] || continue
        key="${BASH_REMATCH[2]}"; val="${BASH_REMATCH[3]}"
        val="${val#"${val%%[![:space:]]*}"}"
        if [[ "$val" =~ ^\"(.*)\"[[:space:]]*$ ]]; then val="${BASH_REMATCH[1]}"
        elif [[ "$val" =~ ^\'(.*)\'[[:space:]]*$ ]]; then val="${BASH_REMATCH[1]}"
        else val="${val%"${val##*[![:space:]]}"}"; fi
        export "$key=$val"
    done < "$1"
}
if [[ -z "${DATABASE_URL:-}" && -n "$ENV_FILE" && -f "$ENV_FILE" ]]; then
    load_env_file "$ENV_FILE"
fi
: "${DATABASE_URL:?Falta DATABASE_URL (o BASE_PATH con shared/.env.production)}"
# Auditoría 2026-12 — La contraseña de la base NO va en la línea de comandos:
# `ps` muestra los argumentos de cada proceso a cualquier usuario del servidor.
# Viaja en PGPASSWORD (lo leen pg_dump/psql) y la dirección queda sin ella.
# Sin node o con una dirección que no se entiende, queda como vino.
split_db_password() {
    [[ -n "${PGPASSWORD:-}" ]] && return 0
    command -v node >/dev/null 2>&1 || return 0
    local out
    out="$(DATABASE_URL="$DATABASE_URL" node -e '
        try {
            const u = new URL(process.env.DATABASE_URL);
            const pw = decodeURIComponent(u.password);
            if (!pw || /[\r\n]/.test(pw)) process.exit(1);
            u.password = "";
            process.stdout.write(u.toString() + "\n" + pw);
        } catch { process.exit(1); }
    ' 2>/dev/null)" || return 0
    export PGPASSWORD="${out#*$'\n'}"
    DATABASE_URL="${out%%$'\n'*}"
}
split_db_password
REDIS_URL="${REDIS_URL:-redis://localhost:6379}"
UPLOADS_DIR="${UPLOADS_DIR:-${BASE_PATH:+$BASE_PATH/shared/uploads}}"
BACKUP_DIR="${1:-${BACKUP_DIR:-${BASE_PATH:+$BASE_PATH/shared/backups}}}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP="${SNAPSHOT_KEEP:-14}"
INCLUDE_ENV="${SNAPSHOT_INCLUDE_ENV:-1}"
STORAGE_DRIVER="${STORAGE_DRIVER:-local}"
if [[ -z "${APP_VERSION:-}" ]]; then
    if [[ -n "$BASE_PATH" && -f "$BASE_PATH/current/VERSION" ]]; then
        APP_VERSION="$(tr -d '[:space:]' < "$BASE_PATH/current/VERSION")"
    else
        APP_VERSION="dev"
    fi
fi

# ── herramientas: PATH o docker exec ────────────────────────────────────────
PG_CONTAINER="${PG_CONTAINER:-imagina-base-prod-postgres-1}"
if command -v pg_dump >/dev/null 2>&1; then
    pg_dump_cmd() { pg_dump "$@"; }
    psql_cmd() { psql "$@"; }
elif docker inspect "$PG_CONTAINER" >/dev/null 2>&1; then
    # Dentro del contenedor 127.0.0.1 ES Postgres: la misma DATABASE_URL sirve.
    # `-e PGPASSWORD` (sin valor) pasa la del entorno sin escribirla en la línea.
    pg_dump_cmd() { docker exec -i -e PGPASSWORD "$PG_CONTAINER" pg_dump "$@"; }
    psql_cmd() { docker exec -i -e PGPASSWORD "$PG_CONTAINER" psql "$@"; }
else
    echo "✗ no hay pg_dump en el PATH ni contenedor '$PG_CONTAINER' (setéa PG_CONTAINER)" >&2
    exit 1
fi
# Redis: cliente propio en Node (redis-kv.mjs, junto a este script) — no
# depende de redis-cli, que falta en muchos hosts (y en el runner de CI).
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REDIS_KV="$HERE/redis-kv.mjs"
# La dirección (con su contraseña) va por el entorno, no en la línea (`-`).
redis_kv() { local mode="$1"; shift; REDIS_URL="$REDIS_URL" node "$REDIS_KV" "$mode" - "$@"; }

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
NAME="imagina-snapshot-${STAMP}-v${APP_VERSION}"
mkdir -p "$BACKUP_DIR"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
PARTS="$WORK/$NAME"
mkdir -p "$PARTS"

echo "→ snapshot $NAME"

# 1. Base de datos (pg_dump custom, comprimido). SIN --no-privileges: los GRANT
#    al rol imagina_app deben viajar, si no el API restaurado no puede leer.
echo "  · base de datos (pg_dump)"
if command -v pg_dump >/dev/null 2>&1; then
    pg_dump --format=custom --no-owner --compress=9 --file="$PARTS/db.dump" "$DATABASE_URL"
else
    pg_dump_cmd --format=custom --no-owner --compress=9 "$DATABASE_URL" > "$PARTS/db.dump"
fi
MIGRATIONS="$(psql_cmd "$DATABASE_URL" -At -c 'select count(*) from drizzle.__drizzle_migrations' 2>/dev/null || echo 0)"

# 2. Archivos subidos.
UPLOADS_INCLUDED=false
if [[ "$STORAGE_DRIVER" == "s3" ]]; then
    echo "  · uploads: STORAGE_DRIVER=s3 → los bytes viven en el bucket, no viajan"
elif [[ -n "$UPLOADS_DIR" && -d "$UPLOADS_DIR" ]]; then
    echo "  · uploads ($UPLOADS_DIR)"
    tar -C "$UPLOADS_DIR" -czf "$PARTS/uploads.tar.gz" .
    UPLOADS_INCLUDED=true
else
    echo "  · uploads: sin directorio (${UPLOADS_DIR:-UPLOADS_DIR vacío}) — se omite"
fi

# 3. Claves platform:* de Redis → JSON {clave: valor-string}.
REDIS_INCLUDED=false
if redis_kv ping >/dev/null 2>&1; then
    echo "  · redis (platform:*)"
    redis_kv dump 'platform:*' > "$PARTS/redis-platform.json"
    REDIS_INCLUDED=true
else
    echo "  · redis: no accesible — se omite (sólo afecta SMTP de plataforma)"
    printf '{}\n' > "$PARTS/redis-platform.json"
fi

# 4. Env (secretos). Sin esto el snapshot NO es portable a otro servidor.
ENV_INCLUDED=false
if [[ "$INCLUDE_ENV" == "1" && -n "$ENV_FILE" && -f "$ENV_FILE" ]]; then
    echo "  · env ($ENV_FILE)"
    cp "$ENV_FILE" "$PARTS/env.production"
    chmod 600 "$PARTS/env.production"
    ENV_INCLUDED=true
else
    echo "  · env: omitido"
fi

# 5. Manifest + checksums.
part_line() { # nombre → {"name":…,"bytes":…,"sha256":…}
    local f="$PARTS/$1"
    [[ -f "$f" ]] || return 0
    printf '{"name":"%s","bytes":%s,"sha256":"%s"}' "$1" "$(stat -c %s "$f")" "$(sha256sum "$f" | cut -d' ' -f1)"
}
{
    printf '{"format":1,"app":"imagina-base","app_version":"%s","created_at":"%s","host":"%s","migrations_applied":%s,' \
        "$APP_VERSION" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(hostname)" "${MIGRATIONS:-0}"
    printf '"storage_driver":"%s","includes":{"uploads":%s,"redis":%s,"env":%s},"parts":[' \
        "$STORAGE_DRIVER" "$UPLOADS_INCLUDED" "$REDIS_INCLUDED" "$ENV_INCLUDED"
    sep=""
    for p in db.dump uploads.tar.gz redis-platform.json env.production; do
        line="$(part_line "$p")"
        [[ -z "$line" ]] && continue
        printf '%s%s' "$sep" "$line"; sep=","
    done
    printf ']}\n'
} > "$PARTS/manifest.json"
( cd "$PARTS" && sha256sum -- * > checksums.sha256 )

# 6. Empaquetar (manifest primero: se puede leer sin extraer todo).
OUT="$BACKUP_DIR/$NAME.tar"
tar -C "$WORK" -cf "$OUT" "$NAME/manifest.json" "$NAME/checksums.sha256" \
    $(cd "$WORK" && ls "$NAME"/* | grep -v -E 'manifest.json|checksums.sha256')
if [[ -n "${BACKUP_GPG_RECIPIENT:-}" ]]; then
    echo "  · cifrando con GPG para $BACKUP_GPG_RECIPIENT"
    gpg --batch --yes --encrypt --recipient "$BACKUP_GPG_RECIPIENT" --output "$OUT.gpg" "$OUT"
    rm -f "$OUT"
    OUT="$OUT.gpg"
elif [[ "$ENV_INCLUDED" == "true" ]]; then
    echo "  ⚠ el snapshot incluye el .env con SECRETOS y NO está cifrado: guárdalo como tal" >&2
    chmod 600 "$OUT"
fi
echo "✓ snapshot listo: $OUT ($(du -h "$OUT" | cut -f1); versión $APP_VERSION, migraciones ${MIGRATIONS:-0})"

# 7. Retención por cantidad (los N más nuevos).
if [[ "$KEEP" =~ ^[0-9]+$ && "$KEEP" -gt 0 ]]; then
    find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'imagina-snapshot-*.tar' -o -name 'imagina-snapshot-*.tar.gpg' \) -printf '%T@ %p\n' \
        | sort -rn | cut -d' ' -f2- | tail -n +"$((KEEP + 1))" | while read -r old; do
            echo "→ purgado (retención $KEEP): $old"
            rm -f "$old"
        done
fi
exit 0
