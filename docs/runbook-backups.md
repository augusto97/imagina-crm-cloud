# Runbook — Backups y restore drill (F5)

> Operación de respaldo y recuperación de Imagina Base. Cumple la promesa de
> ADR-S09 (los datos del cliente nunca se pierden) y STANDALONE §14
> ("backups cifrados; restore drill mensual").

> **v0.1.179**: además del dump lógico de este runbook existe el **snapshot
> completo** (base + archivos subidos + ajustes de plataforma + `.env`), que es
> lo que se usa para volver a un estado anterior o migrar de servidor, y se
> crea/programa/restaura desde Plataforma → Copias de seguridad. Ver
> **`docs/runbook-migration.md`**. Este runbook sigue vigente para el dump
> lógico y el drill.

> **v0.1.282**: las copias completas pueden subirse **cifradas a Google Drive**
> (copia fuera del servidor). Configuración y descifrado en
> `docs/runbook-migration.md` → «Copia fuera del servidor».

## Objetivos (RPO / RTO)

- **RPO** (pérdida máxima aceptable): ≤ 24 h con backup lógico diario; ≤ 5 min
  con PITR (WAL archiving) — ya implementado, ver **`docs/runbook-pitr.md`**.
- **RTO** (tiempo de recuperación): ≤ 1 h para restaurar el último dump en una
  instancia nueva.

## Qué se respalda

Backup lógico con `pg_dump` en **formato custom** (comprimido, restaurable de
forma selectiva). Incluye todo el schema `public`: `tenants`, `users`,
`memberships`, `lists`, `fields`, `records`, `saved_views`, `comments`,
`activity`, `automations`, `portal_links` — con sus políticas RLS y datos.

Redis **no** entra en este backup lógico, pero NO es efímero: guarda las
sesiones, las colas BullMQ (correos por salir, automatizaciones por correr),
los horarios de lo programado y los ajustes de plataforma (`platform:*`: SMTP,
copias, IA, cobros, llaves VAPID…). La copia completa del servidor
(`snapshot.sh`, ADR-S20) sí lleva `platform:*`. Para que un reinicio no borre
lo demás, Redis tiene que **guardar en disco** (AOF o fotos RDB) y tener
`maxmemory-policy noeviction`; desde v0.1.433 la consola avisa por correo si
no es así. Para revisarlo en el servidor (como root):

```bash
redis-cli CONFIG GET appendonly      # ideal: yes
redis-cli CONFIG GET save            # vacío = no guarda fotos
redis-cli CONFIG GET maxmemory-policy  # tiene que ser noeviction
# Para corregirlo y que quede así al reiniciar:
redis-cli CONFIG SET appendonly yes
redis-cli CONFIG SET maxmemory-policy noeviction
redis-cli CONFIG REWRITE
```

(Si el Redis tiene clave, agrega `-a TU_CLAVE` a cada comando.) **Con
ServerAvatar**, la regla de memoria se cambia en su panel (Settings → Security
→ Redis Settings → «Maxmemory Policy» = noeviction → Update): lo hecho por
consola el panel lo deshace cuando vuelve a aplicar su configuración (pasó en
producción, v0.1.516). `appendonly` no está en el panel: va por consola. Desde v0.1.433
los horarios de BullMQ NO se re-siembran al bootear si no cambiaron: así la
vuelta que quedó esperando durante un reinicio corre una vez al volver.

## Scripts

| Script | Qué hace |
|---|---|
| `scripts/backup.sh` | `pg_dump` custom + gzip, timestamp UTC, cifrado GPG opcional, retención por días. |
| `scripts/restore.sh` | Restaura un `.dump`/`.dump.gpg` en `TARGET_DATABASE_URL` (`--clean --if-exists`). |
| `scripts/backup-restore-drill.sh` | Backup → restore en base scratch efímera → verificación → limpieza. Falla si el backup no es restaurable. |

### Backup diario (cron)

```bash
DATABASE_URL=postgres://user:pass@host:5432/imagina_base \
BACKUP_DIR=/var/backups/imagina-base \
BACKUP_GPG_RECIPIENT=ops@imagina.base \
BACKUP_RETENTION_DAYS=30 \
  ./scripts/backup.sh
```

Recomendado: subir el `.dump.gpg` a almacenamiento off-site (S3/GCS) con
versionado y lifecycle. **Nunca** guardar la llave GPG privada junto a los
backups.

### Restore

```bash
TARGET_DATABASE_URL=postgres://user:pass@host:5432/imagina_base_restore \
  ./scripts/restore.sh /var/backups/imagina-base/imagina-base-XXXX.dump.gpg
```

⚠️ Verifica dos veces el `TARGET_DATABASE_URL`: `--clean` sobrescribe objetos.
Nunca apuntes a producción salvo en un DR real y planificado.

> **v0.1.440 — Prueba de cada copia completa.** Desde Plataforma → Copias de
> seguridad cada copia se puede **probar** (el escudo de su fila) y, con
> «Probar cada copia automática» (encendido de fábrica), cada copia programada
> se prueba sola justo después de crearse. Lo hace `scripts/snapshot-verify.sh`
> (viaja en cada release): restaura el snapshot en una base TEMPORAL
> `imagina_verify_<fecha>_<pid>` del mismo Postgres (la base de la app sólo se
> lee para comparar conteos), revisa sumas, migraciones contra el manifest,
> tablas, policies y permisos de `imagina_app`, cuenta empresas/personas/
> listas/campos/registros, lista el tar de archivos subidos y mira qué trae el
> `.env` (sólo si existen las claves, nunca sus valores); al terminar borra la
> base temporal y la carpeta de trabajo, incluso si falla. Necesita libre el
> tamaño del dump + 1,2 × el de la base + 512 MB (`VERIFY_MIN_FREE_MB`); sin
> eso, o con una copia cifrada, o sin permiso para `CREATE DATABASE`, la
> prueba queda «No se probó» con el motivo. Tope de 1 h (`VERIFY_TIMEOUT`).
> El resultado queda en Redis `backups:verify` y una copia que no se restaura
> abre el aviso crítico `backups:verify` (correo a los superadmins). A mano:
>
> ```bash
> BASE_PATH=/opt/imagina-base ./current/scripts/snapshot-verify.sh /ruta/imagina-snapshot-….tar
> ```
>
> Sale 0 si se restauró, 1 si no se puede restaurar y 2 si no se pudo probar;
> la última línea (`VERIFY_JSON {…}`) trae el detalle. Esto reemplaza al drill
> mensual de abajo para las copias completas; el drill sigue sirviendo para el
> dump lógico.

## Restore drill (mensual)

Un backup sin restore probado no es un backup. Correr **mensualmente** (cron o
CI):

```bash
DATABASE_URL=postgres://user:pass@host:5432/imagina_base \
  ./scripts/backup-restore-drill.sh
```

Verifica: (1) el dump se crea y no está vacío; (2) el restore en una base
scratch termina sin error; (3) coincide el set de tablas del schema public;
(4) coincide el conteo exacto de `users`; (5) el total estimado de tuplas
coincide ±2%. Sale con código ≠ 0 ante cualquier discrepancia y borra la base
scratch al terminar (incluso si falla).

## Post-restauración (checklist)

1. Correr migraciones pendientes: `pnpm --filter @imagina-base/api db:migrate`.
2. Verificar `GET /health/ready` → 200.
3. Revisar `GET /metrics` (errores/latencia) tras encender tráfico.
4. Confirmar que el worker de automatizaciones re-sembró los schedulers
   (los repeatable jobs de BullMQ viven en Redis, no en el dump).
