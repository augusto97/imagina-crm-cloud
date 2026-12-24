#!/usr/bin/env node
/**
 * Pruebas de pantallas (v0.1.436): recorren la app en un navegador real y
 * fallan si una pantalla se rompe. Corren en el CI de cada PR
 * (`scripts/e2e/ci.sh`) y en una máquina de desarrollo contra el entorno de
 * `scripts/dev/up.sh`:
 *
 *   DATABASE_URL=postgres://imagina:imagina@localhost:5432/imagina_base \
 *   node scripts/e2e/smoke.mjs --base http://localhost:5174 --api http://localhost:3001
 *
 * Qué se considera roto, en CADA pantalla:
 *   · un error de JavaScript sin atrapar (`pageerror`);
 *   · la pantalla de «Algo salió mal» o «Algo falló al mostrar esta parte»;
 *   · una respuesta 5xx del API;
 *   · un error de pantalla mandado a Diagnóstico (`/client-errors`);
 *   · una violación de la política de seguridad (CSP) del navegador
 *     (v0.1.465: Zod 4 prueba `new Function` si no se le apaga; con el build
 *     de producción, la CSP lo prohíbe y el navegador lo registra);
 *   · (al final) una clave de caché con el SLUG de una lista: regla de oro
 *     nº 7 (`lib/queryKeyAudit.ts`).
 *
 * Además: el alta de un registro desde la tabla, un formulario público que
 * crea un registro, el celular sin scroll lateral y, si se pasa
 * `--operator-email/--operator-password`, las pestañas de Plataforma.
 *
 * Cada corrida crea su PROPIA empresa (correo único): no toca datos de nadie.
 *
 * `--browser webkit|firefox` (v0.1.528): el mismo recorrido con el motor de
 * Safari o el de Firefox. El CI lo corre en los tres.
 */
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const req = createRequire(path.join(root, 'package.json'));
const playwright = req('playwright-core');

const arg = (n, d) => {
    const i = process.argv.indexOf(`--${n}`);
    return i > -1 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://localhost:5174').replace(/\/$/, '');
const API = arg('api', BASE).replace(/\/$/, '');
const OPERATOR_EMAIL = arg('operator-email', process.env.E2E_OPERATOR_EMAIL ?? '');
const OPERATOR_PASSWORD = arg('operator-password', process.env.E2E_OPERATOR_PASSWORD ?? '');
const SHOTS = arg('shots', '');
const ENGINE = arg('browser', process.env.E2E_BROWSER || 'chromium');
if (!['chromium', 'webkit', 'firefox'].includes(ENGINE)) throw new Error(`navegador desconocido: ${ENGINE}`);
/** El teléfono: Firefox no emula uno, así que va con la ventana angosta. */
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, ...(ENGINE === 'firefox' ? {} : { isMobile: true }) };
const RUN = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
const EMAIL = `pantallas-${RUN}@ejemplo.test`;
const PASSWORD = `Clave-de-prueba-${RUN}-1`;

const failures = [];
let passed = 0;
const check = (name, ok, extra = '') => {
    if (ok) passed += 1;
    else failures.push(`${name}${extra ? ` — ${extra}` : ''}`);
    console.log(`${ok ? '✓' : '✗'} ${name}${extra && !ok ? ` — ${extra}` : ''}`);
};

// ── Preparar: una empresa nueva con datos (por el API, como cualquiera) ──────

class ApiClient {
    constructor(base) {
        this.base = base;
        this.cookie = '';
        this.tenant = '';
    }
    async call(method, p, body) {
        const r = await fetch(`${this.base}/api/v1${p}`, {
            method,
            headers: {
                'content-type': 'application/json',
                ...(this.cookie ? { cookie: this.cookie } : {}),
                ...(this.tenant ? { 'x-tenant-id': this.tenant } : {}),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const set = r.headers.get('set-cookie');
        if (set) this.cookie = set.split(';')[0];
        const text = await r.text();
        let json = null;
        try {
            json = text ? JSON.parse(text) : null;
        } catch {
            /* texto */
        }
        if (!r.ok) throw new Error(`${method} ${p} → ${r.status} ${text.slice(0, 300)}`);
        return json;
    }
    /** Lo que viene en `data` (la forma de casi todo el API). */
    async data(method, p, body) {
        const json = await this.call(method, p, body);
        return json && typeof json === 'object' && 'data' in json ? json.data : json;
    }
    /** Cuántos registros tiene una lista (el total del listado). */
    async total(listId) {
        const json = await this.call('GET', `/lists/${listId}/records?limit=1&with_total=1`);
        return Number(json?.meta?.total ?? NaN);
    }
}

async function prepare() {
    const api = new ApiClient(API);
    // SEC-46 — el alta pide el sello anti-robots (y no acepta envíos de menos de 2 s).
    const opts = await api.call('GET', '/auth/register/options');
    await new Promise((r) => setTimeout(r, 2100));
    await api.call('POST', '/auth/register', { email: EMAIL, password: PASSWORD, name: 'Prueba de pantallas', workspace_name: `Pantallas ${RUN}`, stamp: opts.stamp });
    if (process.env.DATABASE_URL) {
        const { Client } = createRequire(path.join(root, 'apps/api/package.json'))('pg');
        const db = new Client({ connectionString: process.env.DATABASE_URL });
        await db.connect();
        await db.query('UPDATE users SET email_verified_at = now() WHERE lower(email) = lower($1)', [EMAIL]);
        await db.end();
    }
    await api.call('POST', '/auth/login', { email: EMAIL, password: PASSWORD });
    const me = await api.data('GET', '/auth/me');
    api.tenant = String(me.memberships[0].tenant_id);
    // Sin el ofrecimiento de la bienvenida (es un diálogo que tapa la pantalla).
    await api.call('PATCH', '/me/guides', { welcome_offered: true });
    // Plantillas del sistema con sus registros de ejemplo: listas vinculadas,
    // vistas (kanban, calendario, gantt), tableros, subtareas, agenda.
    for (const key of ['facturacion', 'proyectos-tareas', 'agenda-citas', 'soporte-tickets', 'pipeline-ventas']) {
        await api.call('POST', `/list-templates/sys:${key}/apply`, { include_records: true });
    }
    const lists = await api.data('GET', '/lists');
    const out = [];
    for (const l of lists) {
        const [views, records] = await Promise.all([
            api.data('GET', `/lists/${l.id}/views`),
            api.data('GET', `/lists/${l.id}/records?limit=1`),
        ]);
        const first = Array.isArray(records) ? records[0] : null;
        out.push({ id: l.id, slug: l.slug, name: l.name, views: (views ?? []).map((v) => v.id), recordId: first?.id ?? null });
    }
    const dashboards = await api.data('GET', '/dashboards');
    // Un formulario publicado en la primera lista (para la prueba pública).
    const target = out.find((l) => l.slug.includes('cliente')) ?? out[0];
    const form = await api.data('POST', `/lists/${target.id}/forms`, { name: 'Contacto de prueba' });
    const published = await api.data('PATCH', `/lists/${target.id}/forms/${form.id}`, { enabled: true });
    return { api, lists: out, dashboards: (dashboards ?? []).map((d) => d.id), form: { listId: target.id, path: published?.public_path ?? form.public_path } };
}

// ── Recorrer ────────────────────────────────────────────────────────────────

/**
 * Una pantalla con el hilo principal ocupado no contesta nunca: `evaluate` y
 * `count` esperan sin límite y la prueba entera se quedaba 30 minutos sin decir
 * dónde (v0.1.528). Con tope, se anota cuál fue y se sigue en otra pestaña.
 */
const HANG_MS = 40_000;
const HUNG = Symbol('no contesta');
function bounded(promise, ms = HANG_MS) {
    let timer;
    return Promise.race([promise, new Promise((resolve) => (timer = setTimeout(() => resolve(HUNG), ms)))]).finally(() => clearTimeout(timer));
}

/** Una pestaña vigilada: `state.page` es la vigente (cambia si una se congela). */
async function openTab(ctx, label) {
    const state = { label, ctx, page: null, errors: [], http5xx: [], clientErrors: [] };
    await freshPage(state);
    return state;
}

async function freshPage(state) {
    if (state.page) await bounded(state.page.close(), 5_000).catch(() => undefined);
    const page = await state.ctx.newPage();
    state.page = page;
    listen(page, state);
}

function listen(page, state) {
    page.on('pageerror', (e) => state.errors.push(e.message));
    // Una violación de CSP atrapada (p.ej. un `new Function` en un try) no
    // llega a la consola: sólo dispara `securitypolicyviolation`.
    void page.addInitScript(() => {
        window.__imcrmCsp = [];
        document.addEventListener('securitypolicyviolation', (e) => window.__imcrmCsp.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    page.on('response', (r) => {
        const u = r.url();
        if (u.includes('/api/') && r.status() >= 500) state.http5xx.push(`${r.status()} ${u.replace(/^https?:\/\/[^/]+/, '')}`);
    });
    page.on('request', (r) => {
        if (r.url().includes('/api/v1/client-errors')) state.clientErrors.push(r.postData() ?? '');
    });
}

/** Las violaciones de CSP desde la última lectura (y las vacía). */
async function takeCsp(page) {
    return page.evaluate(() => (Array.isArray(window.__imcrmCsp) ? window.__imcrmCsp.splice(0) : [])).catch(() => []);
}

async function settle(page) {
    await page.waitForLoadState('networkidle', { timeout: 12_000 }).catch(() => undefined);
    await page.waitForTimeout(250);
}

async function visit(state, hashRoute, name = hashRoute) {
    if ((await bounded(visitNow(state, hashRoute, name))) !== HUNG) return;
    check(`${state.label} ${name}`, false, `la pantalla dejó de responder (más de ${HANG_MS / 1000} s)`);
    await freshPage(state);
    await probe(state);
}

async function visitNow(state, hashRoute, name) {
    const page = state.page;
    const before = { e: state.errors.length, h: state.http5xx.length, c: state.clientErrors.length };
    try {
        await page.goto(`${BASE}/#${hashRoute}`, { waitUntil: 'domcontentloaded' });
        await settle(page);
    } catch (e) {
        if (state.page === page) check(`${state.label} ${name}`, false, `no cargó: ${e.message}`);
        return;
    }
    const crash = await page
        .getByText(/Algo salió mal|Algo falló al mostrar esta parte/)
        .count()
        .catch(() => 0);
    // Se dio por congelada y ya se anotó: esta pestaña es la vieja.
    if (state.page !== page) return;
    const errs = state.errors.slice(before.e);
    const http = state.http5xx.slice(before.h);
    const reported = state.clientErrors.slice(before.c);
    const csp = await takeCsp(page);
    const ok = crash === 0 && errs.length === 0 && http.length === 0 && reported.length === 0 && csp.length === 0;
    check(
        `${state.label} ${name}`,
        ok,
        [crash ? `pantalla de error (${crash})` : '', ...errs.map((e) => `JS: ${e}`), ...http, ...reported.map((r) => `reportado: ${r.slice(0, 200)}`), ...csp.map((c) => `CSP: ${c}`)]
            .filter(Boolean)
            .join(' · '),
    );
    if (!ok && SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name.replace(/[^a-z0-9]+/gi, '-')}.png`) }).catch(() => undefined);
}

/** TEMPORAL — qué llamada del navegador no vuelve. */
async function probe(state) {
    await bounded(state.page.goto(`${BASE}/`), 15_000);
    await state.page.waitForTimeout(2000);
    const calls = {
        permiso: () => Notification.permission,
        consulta: () => navigator.permissions.query({ name: 'notifications' }).then((x) => x.state),
        registro: () => navigator.serviceWorker.getRegistration().then((x) => (x ? x.scope : 'sin registro')),
        suscripcion: () => navigator.serviceWorker.getRegistration().then((x) => (x ? x.pushManager.getSubscription().then((y) => String(y)) : 'sin registro')),
    };
    for (const [k, fn] of Object.entries(calls)) {
        const out = await bounded(state.page.evaluate(fn).catch((e) => `error: ${e.message}`), 8_000);
        console.log(`  sonda ${k}: ${out === HUNG ? 'NO CONTESTA' : out}`);
        if (out === HUNG) {
            await freshPage(state);
            await bounded(state.page.goto(`${BASE}/`), 15_000);
            await state.page.waitForTimeout(1500);
        }
    }
}

async function login(page, email, password) {
    await page.goto(`${BASE}/login`);
    await page.fill('#email', email);
    await page.fill('#password', password);
    await page.click('button[type=submit]');
    await page.waitForFunction(() => location.hash.startsWith('#/'), null, { timeout: 20_000 });
    await settle(page);
}

const LIST_SECTIONS = ['campos', 'general', 'funciones', 'apariencia', 'permisos', 'compartir', 'formularios', 'agenda', 'tienda', 'correo', 'plantillas', 'aprobaciones', 'documentos', 'sla'];
const SETTINGS_SECTIONS = ['plan', 'suscripcion', 'marca', 'formato', 'horario', 'miembros', 'equipos', 'roles', 'accesos', 'conectores', 'correo', 'almacenamiento', 'asistente', 'portal', 'widgets', 'privacidad', 'problemas', 'auditoria', 'papelera', 'seguridad', 'avisos', 'calendario', 'firma', 'datos', 'apariencia', 'menu'];
const PLATFORM_TABS = ['tenants', 'users', 'plans', 'uso', 'cobros', 'audit', 'transfers', 'marca', 'novedades', 'ayuda', 'integraciones', 'ai', 'correo', 'dominios', 'updates', 'backups', 'diagnostico'];

const browser = await playwright[ENGINE].launch(ENGINE === 'chromium' && process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
let exitCode = 0;
try {
    const data = await prepare();
    console.log(`navegador: ${ENGINE} ${browser.version()}`);
    console.log(`empresa de prueba: ${data.lists.length} listas, ${data.dashboards.length} tableros`);

    // ── Escritorio ──
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 } });
    await ctx.addInitScript(() => {
        try {
            window.localStorage.setItem('imcrm:e2e', '1');
            window.localStorage.setItem('imcrm:install-offer', JSON.stringify({ dismissedAt: Date.now(), installed: true }));
        } catch {
            /* nada */
        }
    });
    const desk = await openTab(ctx, '[escritorio]');
    await login(desk.page, EMAIL, PASSWORD);
    check('[escritorio] entrar', true);

    for (const r of ['/lists', '/my-work', '/favorites', '/dashboards', '/agents', '/aprende', '/ideas', '/novedades', '/avisos', '/jobs']) await visit(desk, r);
    for (const id of data.dashboards) await visit(desk, `/dashboards/${id}`);
    for (const l of data.lists) {
        await visit(desk, `/lists/${l.slug}/records`);
        for (const v of l.views) await visit(desk, `/lists/${l.slug}/records?view=${v}`, `/lists/${l.slug} vista ${v}`);
        if (l.recordId) {
            await visit(desk, `/lists/${l.slug}/records?record=${l.recordId}`, `/lists/${l.slug} ficha (ventana)`);
            await visit(desk, `/lists/${l.slug}/records/${l.recordId}`, `/lists/${l.slug} ficha (página)`);
        }
        await visit(desk, `/lists/${l.slug}/automations`);
    }
    // La configuración de la lista, sección por sección (en una sola lista: es la misma pantalla).
    const deep = data.lists[0];
    for (const s of LIST_SECTIONS) await visit(desk, `/lists/${deep.slug}/edit?s=${s}`);
    for (const s of SETTINGS_SECTIONS) await visit(desk, `/settings?s=${s}`);

    // Alta de un registro desde la tabla.
    {
        const page = desk.page;
        const l = data.lists.find((x) => x.recordId) ?? deep;
        const before = await data.api.total(l.id);
        await page.goto(`${BASE}/#/lists/${l.slug}/records`);
        await settle(page);
        await page.locator('[data-tour="records-new"]').first().click();
        const dialog = page.getByRole('dialog').last();
        await dialog.waitFor({ timeout: 10_000 });
        // El título es un cuadro de varias líneas (v0.1.526): en el celular no se corta.
        const title = dialog.locator('input, textarea').first();
        await title.fill(`Registro de prueba ${RUN}`);
        await dialog.getByRole('button', { name: /^(Crear|Guardar|Crear registro)$/ }).last().click();
        await page.waitForTimeout(1500);
        const after = await data.api.total(l.id);
        check('[escritorio] alta de un registro desde la tabla', after - before === 1, `antes ${before}, después ${after}`);
    }

    // v0.1.528 — el menú de la empresa: agrega una lista, quita una sección y elige con qué abre la app.
    {
        const page = desk.page;
        const board = data.dashboards[0];
        await data.api.call('PUT', '/me/side-nav/team', { order: [], added: [`list:${deep.id}`, `dashboard:${board}`], hidden: ['favorites'], links: [], labels: null, start: `dashboard:${board}` });
        await page.goto('about:blank');
        await page.goto(`${BASE}/`);
        const opened = await page.waitForFunction((id) => location.hash === `#/dashboards/${id}`, board, { timeout: 15_000 }).then(() => true, () => false);
        check('[escritorio] la app abre en la pantalla elegida', opened, page.url());
        const rail = await page.locator('nav [data-rail-key]').evaluateAll((els) => els.map((e) => e.dataset.railKey));
        check('[escritorio] el menú de la empresa', rail.includes(`list:${deep.id}`) && rail.includes(`dashboard:${board}`) && !rail.includes('favorites'), rail.join(','));
        await data.api.call('DELETE', '/me/side-nav/team', {});
    }

    // Regla de oro nº 7: ninguna clave de caché con el slug de una lista.
    const violations = await desk.page.evaluate(() => (window.__imcrmQueryKeyAudit ? window.__imcrmQueryKeyAudit() : null));
    check('[escritorio] regla de oro nº 7: claves de caché sin slugs', Array.isArray(violations) && violations.length === 0, Array.isArray(violations) ? violations.slice(0, 12).join(' | ') : 'el auditor no está instalado');
    await ctx.close();

    // ── Formulario público: crea un registro ──
    if (data.form.path) {
        const pub = await browser.newContext(PHONE);
        const st = await openTab(pub, '[público]');
        const p = st.page;
        const before = await data.api.total(data.form.listId);
        // Por el origen de la app (en desarrollo, vite le pasa /api al API).
        await p.goto(`${BASE}${data.form.path}`);
        await p.waitForLoadState('networkidle').catch(() => undefined);
        // Sólo las preguntas (`.ib-input`): el campo trampa `website` está fuera de
        // la pantalla pero el navegador lo da por visible — llenarlo es lo que
        // hace un robot, y la respuesta se descarta en silencio.
        const inputs = p.locator('form input.ib-input[type=text]:not([inputmode]), form input.ib-input[type=email], form textarea.ib-input');
        const n = await inputs.count();
        for (let i = 0; i < n; i += 1) {
            const el = inputs.nth(i);
            if (!(await el.isVisible())) continue;
            const type = await el.getAttribute('type');
            await el.fill(type === 'email' ? `cliente-${RUN}@ejemplo.test` : `Respuesta ${RUN}`);
        }
        await p.waitForTimeout(3000); // el sello pide 2,5 s entre cargar y enviar
        await p.locator('button[type=submit]').last().click();
        await p.waitForTimeout(2500);
        const delta = (await data.api.total(data.form.listId)) - before;
        const csp = await takeCsp(p);
        const ok = delta === 1 && st.errors.length === 0 && csp.length === 0;
        check(
            '[público] el formulario crea un registro',
            ok,
            `diferencia ${delta}${st.errors.length ? ` · JS: ${st.errors.join(' | ')}` : ''}${csp.length ? ` · CSP: ${csp.join(' | ')}` : ''}`,
        );
        if (!ok && SHOTS) await p.screenshot({ path: path.join(SHOTS, 'formulario-publico.png') }).catch(() => undefined);
        await pub.close();
    }

    // ── Celular (modo oscuro): sin errores y sin scroll lateral ──
    {
        const mob = await browser.newContext({ ...PHONE, colorScheme: 'dark' });
        await mob.addInitScript(() => {
            try {
                window.localStorage.setItem('imcrm:e2e', '1');
                window.localStorage.setItem('imcrm:install-offer', JSON.stringify({ dismissedAt: Date.now(), installed: true }));
            } catch {
                /* nada */
            }
        });
        const st = await openTab(mob, '[celular]');
        await login(st.page, EMAIL, PASSWORD);
        const l = data.lists[0];
        for (const r of ['/lists', `/lists/${l.slug}/records`, `/lists/${l.slug}/edit`, '/my-work', '/menu', '/settings', '/dashboards']) {
            await visit(st, r);
            const wide = await st.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
            check(`[celular] ${r} sin scroll lateral`, !wide);
        }
        await mob.close();
    }

    // ── Plataforma (con el operador) ──
    if (OPERATOR_EMAIL && OPERATOR_PASSWORD) {
        const op = await browser.newContext({ viewport: { width: 1400, height: 950 } });
        const st = await openTab(op, '[plataforma]');
        await login(st.page, OPERATOR_EMAIL, OPERATOR_PASSWORD);
        for (const t of PLATFORM_TABS) await visit(st, `/platform?tab=${t}`);
        await op.close();
    }
} catch (e) {
    check('la prueba terminó sin excepciones', false, e.stack ?? e.message);
} finally {
    await bounded(browser.close(), 15_000).catch(() => undefined);
}

console.log(`\n${passed} bien · ${failures.length} mal`);
if (failures.length) {
    console.log('\nLo que falló:');
    for (const f of failures) console.log(`  ✗ ${f}`);
    exitCode = 1;
}
process.exit(exitCode);
