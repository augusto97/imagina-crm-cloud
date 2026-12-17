import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { resetWebBuildCache, runningFromRelease, serverConfigStatus, useWebBuild } from '../src/common/web-build';

/**
 * v0.1.362 — `deploy/env-heal.sh` completa el .env de un servidor instalado
 * (lo llama deploy.sh en cada actualización). El caso real: un servidor de
 * ServerAvatar con la «config mínima» del runbook — sin NODE_ENV ni secretos —
 * corría en modo desarrollo y los formularios públicos quedaban en blanco.
 */
const SCRIPT = resolve(__dirname, '../../../deploy/env-heal.sh');
const dirs: string[] = [];

function run(content: string, mode = 0o640): { out: string; text: string; file: string } {
    const dir = mkdtempSync(join(tmpdir(), 'ib-envheal-'));
    dirs.push(dir);
    const file = join(dir, '.env.production');
    writeFileSync(file, content);
    chmodSync(file, mode);
    const out = execFileSync('bash', [SCRIPT, file], { encoding: 'utf8', stdio: 'pipe' });
    return { out, text: readFileSync(file, 'utf8'), file };
}

/** Lo que leería systemd / el lector de deploy.sh: la última asignación gana. */
function parse(text: string): Record<string, string> {
    const env: Record<string, string> = {};
    for (const raw of text.split('\n')) {
        const line = raw.replace(/\r$/, '');
        const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(line);
        if (!m) continue;
        env[m[1]!] = m[2]!.trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
    }
    return env;
}

afterAll(() => {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

const MINIMAL = [
    'POSTGRES_USER=imagina',
    'DATABASE_URL=postgres://imagina:x@127.0.0.1:5432/imagina_base',
    'REDIS_URL=redis://127.0.0.1:6379',
    'COOKIE_SECURE=true',
    'APP_BASE_URL=https://base.example.com',
    'MAIL_FROM="Imagina Base <no-reply@example.com>"',
    '',
].join('\n');

describe('deploy/env-heal.sh', () => {
    it('config mínima del runbook: genera los dos secretos y agrega NODE_ENV=production', () => {
        const { out, text, file } = run(MINIMAL);
        const env = parse(text);
        expect(env.NODE_ENV).toBe('production');
        expect(env.SECRETS_KEY).toMatch(/^[0-9a-f]{96}$/);
        expect(env.FILES_SIGNING_SECRET).toMatch(/^[0-9a-f]{96}$/);
        expect(env.SECRETS_KEY).not.toBe(env.FILES_SIGNING_SECRET);
        // Lo que ya estaba queda igual, en su lugar.
        expect(text.startsWith(MINIMAL)).toBe(true);
        expect(env.MAIL_FROM).toBe('Imagina Base <no-reply@example.com>');
        // Nunca imprime un secreto, y no cambia los permisos del archivo.
        expect(out).not.toContain(env.SECRETS_KEY);
        expect(out).not.toContain(env.FILES_SIGNING_SECRET);
        expect(out).toContain('NODE_ENV=production');
        expect(statSync(file).mode & 0o777).toBe(0o640);
    });

    it('secretos vacíos: se reemplazan en su línea (sin duplicar); los que tienen valor no se tocan', () => {
        const { text } = run('SECRETS_KEY=\nFILES_SIGNING_SECRET=""\nexport OTRO=1\n');
        const lines = text.split('\n');
        expect(lines.filter((l) => l.startsWith('SECRETS_KEY=')).length).toBe(1);
        expect(lines.filter((l) => l.startsWith('FILES_SIGNING_SECRET=')).length).toBe(1);
        expect(lines[0]).toMatch(/^SECRETS_KEY=[0-9a-f]{96}$/);
        expect(lines[1]).toMatch(/^FILES_SIGNING_SECRET=[0-9a-f]{96}$/);
        expect(text).toContain('export OTRO=1');

        const kept = run('SECRETS_KEY=abc123\nexport FILES_SIGNING_SECRET="xyz"\n');
        const env = parse(kept.text);
        expect(env.SECRETS_KEY).toBe('abc123');
        expect(env.FILES_SIGNING_SECRET).toBe('xyz');
        expect(env.NODE_ENV).toBe('production');
    });

    it('un NODE_ENV puesto a mano se respeta (y se avisa)', () => {
        const { out, text } = run('NODE_ENV=development\nSECRETS_KEY=a\nFILES_SIGNING_SECRET=b\n');
        expect(parse(text).NODE_ENV).toBe('development');
        expect(out).toContain('NODE_ENV=development');
        expect(out).toContain('aviso');
    });

    it('ya completo: el archivo queda byte a byte igual', () => {
        const full = 'NODE_ENV=production\r\nSECRETS_KEY=a\r\nFILES_SIGNING_SECRET=b\r\nHOST=127.0.0.1\r\n';
        const { out, text } = run(full);
        expect(text).toBe(full);
        expect(out).toContain('completa');
    });

    it('archivo sin salto de línea final ni con CRLF: lo agregado queda en líneas propias', () => {
        const { text } = run('APP_BASE_URL=https://x.example\r\nCOOKIE_SECURE=true');
        const env = parse(text);
        expect(env.COOKIE_SECURE).toBe('true');
        expect(env.NODE_ENV).toBe('production');
        expect(env.SECRETS_KEY).toMatch(/^[0-9a-f]{96}$/);
    });

    it('auditoría 2026-12: sin HOST agrega HOST=127.0.0.1 (el API no queda abierto a internet); uno puesto a mano se respeta', () => {
        const { out, text } = run(MINIMAL);
        expect(parse(text).HOST).toBe('127.0.0.1');
        expect(out).toContain('HOST=127.0.0.1');
        const kept = run('NODE_ENV=production\nSECRETS_KEY=a\nFILES_SIGNING_SECRET=b\nHOST=0.0.0.0\n');
        expect(parse(kept.text).HOST).toBe('0.0.0.0');
        expect(kept.text.match(/^HOST=/gm)).toHaveLength(1);
    });

    it('SEC-48: la carpeta shared/ queda 700 en cada actualización (sin root); otra carpeta no se toca', () => {
        const base = mkdtempSync(join(tmpdir(), 'ib-envheal-'));
        dirs.push(base);
        const shared = join(base, 'shared');
        mkdirSync(shared);
        chmodSync(shared, 0o755);
        const file = join(shared, '.env.production');
        writeFileSync(file, 'NODE_ENV=production\nSECRETS_KEY=a\nFILES_SIGNING_SECRET=b\nHOST=127.0.0.1\n');
        chmodSync(file, 0o640);
        const out = execFileSync('bash', [SCRIPT, file], { encoding: 'utf8' });
        expect(statSync(shared).mode & 0o777).toBe(0o700);
        expect(statSync(file).mode & 0o777).toBe(0o640);
        expect(out).toContain('estaba en 755');
        // Ya cerrada: no hay nada que decir.
        expect(execFileSync('bash', [SCRIPT, file], { encoding: 'utf8' })).toContain('configuración de producción completa');
        // Un archivo que no está en shared/: su carpeta no se toca.
        const other = mkdtempSync(join(tmpdir(), 'ib-envheal-'));
        dirs.push(other);
        chmodSync(other, 0o755);
        const f2 = join(other, '.env.production');
        writeFileSync(f2, 'NODE_ENV=production\nSECRETS_KEY=a\nFILES_SIGNING_SECRET=b\nHOST=127.0.0.1\n');
        execFileSync('bash', [SCRIPT, f2], { encoding: 'utf8' });
        expect(statSync(other).mode & 0o777).toBe(0o755);
    });

    it('sin archivo: avisa y no falla (el deploy sigue)', () => {
        const out = execFileSync('bash', [SCRIPT, '/no/existe/.env.production'], { encoding: 'utf8' });
        expect(out).toContain('aviso');
    });
});

describe('serverConfigStatus (Plataforma → Diagnóstico)', () => {
    const base = {
        NODE_ENV: 'production' as const,
        SECRETS_KEY: 'k',
        FILES_SIGNING_SECRET: 's',
        COOKIE_SECURE: false,
        APP_BASE_URL: 'https://base.example.com',
        REDIS_URL: 'redis://:clave@127.0.0.1:6379',
    };

    it('un servidor bien configurado pasa todo', () => {
        const s = serverConfigStatus(base, true);
        expect(s.from_release).toBe(true);
        expect(s.checks.every((c) => c.ok)).toBe(true);
    });

    it('el servidor del reporte: sin NODE_ENV ni secretos', () => {
        const s = serverConfigStatus({ ...base, NODE_ENV: 'development', SECRETS_KEY: '', FILES_SIGNING_SECRET: ' ', COOKIE_SECURE: true }, true);
        const bad = s.checks.filter((c) => !c.ok).map((c) => c.key);
        expect(bad).toEqual(['production', 'secrets_key', 'files_signing_secret']);
        expect(s.node_env).toBe('development');
    });

    it('auditoría 2026-12: Redis sin contraseña se marca en producción (en desarrollo no)', () => {
        const bad = (REDIS_URL: string, NODE_ENV: 'production' | 'development' = 'production') =>
            serverConfigStatus({ ...base, NODE_ENV, REDIS_URL }, true)
                .checks.filter((c) => !c.ok)
                .map((c) => c.key);
        expect(bad('redis://127.0.0.1:6379')).toEqual(['redis_password']);
        expect(bad('redis://default@127.0.0.1:6379')).toEqual(['redis_password']);
        expect(bad('no es una url')).toEqual(['redis_password']);
        expect(bad('redis://:s3cr%40to@127.0.0.1:6379/0')).toEqual([]);
        expect(bad('redis://imagina:clave@127.0.0.1:6379')).toEqual([]);
        expect(bad('rediss://redis.example.com:6380?password=clave')).toEqual([]);
        expect(bad('redis://localhost:6379', 'development')).not.toContain('redis_password');
    });

    it('cookies sin Secure y una dirección http se marcan', () => {
        const s = serverConfigStatus({ ...base, NODE_ENV: 'development', APP_BASE_URL: 'http://1.2.3.4' }, true);
        const bad = s.checks.filter((c) => !c.ok).map((c) => c.key);
        expect(bad).toEqual(['production', 'cookie_secure', 'app_base_url']);
    });
});

describe('useWebBuild: las páginas públicas usan el build desde un release aunque falte NODE_ENV', () => {
    it('en el repo (sin release) y en desarrollo usa los módulos de vite', () => {
        resetWebBuildCache();
        expect(runningFromRelease()).toBe(false);
        expect(useWebBuild({ NODE_ENV: 'development', WEB_DIST_DIR: '' })).toBe(false);
        expect(useWebBuild({ NODE_ENV: 'production', WEB_DIST_DIR: '' })).toBe(true);
        expect(useWebBuild({ NODE_ENV: 'development', WEB_DIST_DIR: '/x' })).toBe(true);
    });

    it('corriendo desde <release>/apps/api con <release>/web/cloud/index.html usa el build', () => {
        const rel = mkdtempSync(join(tmpdir(), 'ib-rel-'));
        dirs.push(rel);
        mkdirSync(join(rel, 'apps', 'api'), { recursive: true });
        mkdirSync(join(rel, 'web', 'cloud'), { recursive: true });
        writeFileSync(join(rel, 'web', 'cloud', 'index.html'), '<!doctype html>');
        const before = process.cwd();
        try {
            process.chdir(join(rel, 'apps', 'api'));
            resetWebBuildCache();
            expect(runningFromRelease()).toBe(true);
            expect(useWebBuild({ NODE_ENV: 'development', WEB_DIST_DIR: '' })).toBe(true);
        } finally {
            process.chdir(before);
            resetWebBuildCache();
        }
    });
});
