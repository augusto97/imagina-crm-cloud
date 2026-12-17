import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * Auditoría 2026-12 — `scripts/backup.sh` y `scripts/snapshot.sh`:
 * - la contraseña de la base no va en la línea de comandos de pg_dump/psql
 *   (`ps` la muestra a cualquier usuario del servidor): viaja en PGPASSWORD;
 * - lo que crean (la copia, con TODOS los datos) es sólo de su usuario (umask 077).
 *
 * pg_dump y psql son de mentira (anotan con qué los llamaron); node, el real.
 */
const SCRIPTS = resolve(__dirname, '../../../scripts');
const dirs: string[] = [];

afterAll(() => {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

function fakeTools(): { bin: string; log: string } {
    const root = mkdtempSync(join(tmpdir(), 'ib-backup-'));
    dirs.push(root);
    const bin = join(root, 'bin');
    mkdirSync(bin);
    const log = join(root, 'calls.log');
    // pg_dump: anota argumentos y PGPASSWORD; escribe el archivo de --file=… (o a stdout).
    writeFileSync(
        join(bin, 'pg_dump'),
        `#!/usr/bin/env bash
printf 'pg_dump %s | PGPASSWORD=%s\\n' "$*" "\${PGPASSWORD:-}" >> ${JSON.stringify(log)}
for a in "$@"; do case "$a" in --file=*) printf 'DUMP' > "\${a#--file=}"; exit 0;; esac; done
printf 'DUMP'
`,
    );
    writeFileSync(
        join(bin, 'psql'),
        `#!/usr/bin/env bash
printf 'psql %s | PGPASSWORD=%s\\n' "$*" "\${PGPASSWORD:-}" >> ${JSON.stringify(log)}
echo 7
`,
    );
    chmodSync(join(bin, 'pg_dump'), 0o755);
    chmodSync(join(bin, 'psql'), 0o755);
    return { bin, log };
}

const URL_WITH_PASSWORD = 'postgres://imagina:s3cr%40to@127.0.0.1:5432/imagina_base?sslmode=disable';

function envFor(bin: string, extra: Record<string, string>): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, HOME: tmpdir(), ...extra };
    return env;
}

describe('copias: la contraseña no va en la línea de comandos y el archivo es privado', () => {
    it('backup.sh', () => {
        const { bin, log } = fakeTools();
        const out = mkdtempSync(join(tmpdir(), 'ib-backup-out-'));
        dirs.push(out);
        execFileSync('bash', [join(SCRIPTS, 'backup.sh'), out], {
            env: envFor(bin, { DATABASE_URL: URL_WITH_PASSWORD }),
            encoding: 'utf8',
            stdio: 'pipe',
        });
        const calls = readFileSync(log, 'utf8');
        expect(calls).toContain('postgres://imagina@127.0.0.1:5432/imagina_base?sslmode=disable');
        expect(calls).toContain('| PGPASSWORD=s3cr@to');
        expect(calls.replace(/PGPASSWORD=s3cr@to/g, '')).not.toContain('s3cr');
        const [file] = readdirSync(out).filter((f) => f.endsWith('.dump'));
        expect(file).toBeDefined();
        expect(statSync(join(out, file!)).mode & 0o777).toBe(0o600);
    });

    it('snapshot.sh (sin Redis a mano y sin el .env)', () => {
        const { bin, log } = fakeTools();
        const out = mkdtempSync(join(tmpdir(), 'ib-snap-out-'));
        dirs.push(out);
        const stdout = execFileSync('bash', [join(SCRIPTS, 'snapshot.sh'), out], {
            env: envFor(bin, {
                DATABASE_URL: URL_WITH_PASSWORD,
                // Nadie escucha ahí: la parte de Redis se omite, sin mostrar la dirección.
                REDIS_URL: 'redis://:clave-redis@127.0.0.1:1',
                SNAPSHOT_INCLUDE_ENV: '0',
                UPLOADS_DIR: '',
                APP_VERSION: 'test',
            }),
            encoding: 'utf8',
            stdio: 'pipe',
        });
        expect(stdout).not.toContain('clave-redis');
        const calls = readFileSync(log, 'utf8');
        expect(calls).toMatch(/^pg_dump .*postgres:\/\/imagina@127\.0\.0\.1:5432\/imagina_base\?sslmode=disable \| PGPASSWORD=s3cr@to$/m);
        expect(calls).toMatch(/^psql postgres:\/\/imagina@127\.0\.0\.1/m);
        expect(calls.replace(/PGPASSWORD=s3cr@to/g, '')).not.toContain('s3cr');
        const [file] = readdirSync(out).filter((f) => f.startsWith('imagina-snapshot-'));
        expect(file).toBeDefined();
        expect(statSync(join(out, file!)).mode & 0o777).toBe(0o600);
    });
});
