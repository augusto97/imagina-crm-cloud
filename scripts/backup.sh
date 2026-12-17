#!/usr/bin/env bash
#
# Backup lógico de la base de Imagina Base (F5 — STANDALONE §14/§17).
# pg_dump en formato custom (comprimido, restaurable selectivamente). Si
# BACKUP_GPG_RECIPIENT está seteado, cifra el dump con GPG (backups cifrados).
#
# Uso:
#   DATABASE_URL=postgres://user:pass@host:5432/db ./scripts/backup.sh [destino_dir]
#
# Variables:
#   DATABASE_URL            (requerida) conexión a la base a respaldar.
#   BACKUP_DIR              destino (default: ./backups). Arg 1 lo sobreescribe.
#   BACKUP_GPG_RECIPIENT    si está, cifra el .dump → .dump.gpg y borra el plano.
#   BACKUP_RETENTION_DAYS   borra backups más viejos que N días (default: 30).
#   BACKUP_KEEP             además, deja sólo las N copias más nuevas (v0.1.278;
#                           el actualizador manda 5: una copia por actualización).
set -euo pipefail
# Auditoría 2026-12 — Las copias llevan TODOS los datos: sólo las lee el
# usuario que las hizo (antes quedaban legibles para cualquiera del servidor).
umask 077

: "${DATABASE_URL:?Falta DATABASE_URL}"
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
BACKUP_DIR="${1:-${BACKUP_DIR:-./backups}}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$BACKUP_DIR/imagina-base-$STAMP.dump"

echo "→ pg_dump (formato custom) → $OUT"
pg_dump --format=custom --no-owner --no-privileges --compress=9 --file="$OUT" "$DATABASE_URL"

if [[ -n "${BACKUP_GPG_RECIPIENT:-}" ]]; then
    echo "→ cifrando con GPG para $BACKUP_GPG_RECIPIENT"
    gpg --batch --yes --encrypt --recipient "$BACKUP_GPG_RECIPIENT" --output "$OUT.gpg" "$OUT"
    rm -f "$OUT"
    OUT="$OUT.gpg"
fi

echo "→ backup listo: $OUT ($(du -h "$OUT" | cut -f1))"

# Retención: borra backups viejos (por mtime).
find "$BACKUP_DIR" -name 'imagina-base-*.dump*' -type f -mtime "+$RETENTION_DAYS" -print -delete \
    | sed 's/^/→ purgado (retención): /' || true

# v0.1.278 — Retención por CANTIDAD (además de por días): el actualizador
# hace una copia en cada actualización y, con varias por día, 30 días eran
# cientos de copias llenando el disco.
if [[ -n "${BACKUP_KEEP:-}" && "${BACKUP_KEEP}" =~ ^[0-9]+$ && "${BACKUP_KEEP}" -gt 0 ]]; then
    ls -1t "$BACKUP_DIR"/imagina-base-*.dump* 2>/dev/null | tail -n +$((BACKUP_KEEP + 1)) | while read -r f; do
        rm -f "$f" && echo "→ purgado (cantidad): $f"
    done
fi
