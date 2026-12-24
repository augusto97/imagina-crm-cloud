/**
 * v0.1.351 (ADR-S94) — Página pública de un formulario (el visitante, sin
 * cuenta). Se compila aparte (`vite.form.config.ts`) a un script chico que el
 * API sirve EN LÍNEA dentro del HTML con el nonce de la CSP: un formulario
 * se abre una vez por visitante, y así llega todo en un solo viaje.
 *
 * Antes era una copia escrita a mano en ES5 de la lógica de shared; ahora la
 * IMPORTA (condiciones, páginas) desde `form-logic`, que no arrastra Zod.
 *
 * Todo se arma con `createElement`/`textContent`: ni una etiqueta, texto u
 * opción llega como HTML. Lo que decide qué se guarda es el servidor (vuelve
 * a evaluar las condiciones y valida cada valor); esto sólo arma la pantalla.
 *
 * El diseño: los colores y tamaños vienen en el CSS del tema (`#ib-theme`,
 * hecho por el servidor); lo que cambia la ESTRUCTURA (etiqueta dentro del
 * campo, estilo de las opciones, portada, panel dividido, avance) viene en
 * `meta.theme`. En la vista previa del constructor los dos llegan por
 * postMessage y se reemplazan en vivo.
 */
import { isDemoFrame } from './demoGate';
import { TRAP_ATTRS, randomSendId, trapValue } from './sending';
import type { ConversionResult, PublicFormFieldItem, PublicFormItem, PublicFormMeta, PublicThemeView } from '@imagina-base/shared';
import { FORM_DRAFT_TTL_DAYS, FORM_EDIT_CODE_RE, formStatSource, type FormStatDevice, type FormStatEvent, type PublicFormEdit } from '@imagina-base/shared/src/schemas/form-stats-logic';
import {
    FORM_CALC_VALUE_PREFIX,
    formAnswerText,
    formAnswered,
    formFlow,
    formPaymentAmount,
    formRecallText,
    formScaleValues,
    splitFormPages,
    subscriptionFrequencyText,
    subscriptionPlanExtras,
    type FormCalcLike,
    type FormFlow,
} from '@imagina-base/shared/src/schemas/form-logic';
import { sendIdKeeper } from '@imagina-base/shared/src/schemas/send-id';
import { attributionFromSearch, cleanAttribution, type AttributionData, type ImaginaConversionEvent, type PublicDirectTags } from '@imagina-base/shared/src/schemas/conversion-logic';
import { smoothScroll } from '../lib/motion';

type FieldItem = PublicFormFieldItem;
type ImageItem = Extract<PublicFormItem, { type: 'image' }>;
type MatrixItem = Extract<PublicFormItem, { type: 'matrix' }>;
type Item = PublicFormItem;

interface Boot {
    token: string;
    preview: boolean;
    meta: PublicFormMeta | null;
    scripts: Record<string, string>;
}

interface Upload {
    name: string;
    pending: boolean;
    token?: string;
}

const BOOT = JSON.parse(document.getElementById('boot')?.textContent ?? '{}') as Boot;
const API = '/api/v1/public/forms/' + encodeURIComponent(BOOT.token);
const app = document.getElementById('app') as HTMLElement;
let embedded = false;
try {
    embedded = window.self !== window.top;
} catch {
    embedded = true;
}
/** v0.1.369 — Abierto en la ventana o el panel de embed.js: ahí «Sin marco» no aplica. */
/** v0.1.394 (ADR-S99) — Abierto en el panel de un widget de contacto (como una ventana: sin «Sin marco»). */
const inWidget = embedded && window.name === 'imagina-widget';
const inPopup = embedded && (window.name === 'imagina-popup' || inWidget);

// v0.1.419 — En la ventana o el panel de un sitio (embed.js): Escape con nada
// abierto adentro (una lista, un selector) cierra la ventana, igual que la X.
if (embedded && window.name === 'imagina-popup') {
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) parent.postMessage({ type: 'imb-popup-close' }, '*');
    });
}
/**
 * v0.1.381 — La demostración de «Compartir» (dentro de la app): el formulario
 * se ve y se usa como de verdad, pero nada se envía, no cuenta en las
 * estadísticas ni manda correos. `imb_style` deja probar «Sin marco» antes de
 * guardar.
 */
const DEMO_PARAMS = new URLSearchParams(location.search);
// Sólo dentro de un marco de la propia app (ver demoGate.ts): el parámetro
// suelto en un enlace o en un sitio ajeno se ignora y el envío es real.
const DEMO = isDemoFrame(window);
const DEMO_STYLE = DEMO ? DEMO_PARAMS.get('imb_style') : null;
/**
 * v0.1.395 — Abierto como chat (lo pide el widget de contacto con
 * `?imb_chat=1`): una pregunta por burbuja, aunque el formulario esté armado
 * «todo a la vista». Sólo cambia cómo se ve; lo que se guarda es lo mismo.
 */
const CHAT_PARAM = DEMO_PARAMS.get('imb_chat') === '1';

const CONSENT = '__consent';
/** v0.1.368 — el error de «elige un plan» (no es una pregunta). */
const PLAN = '__plan';
/** Tipos cuya etiqueta puede ir DENTRO del campo (se sube al escribir). */
const FLOAT_TYPES = new Set(['text', 'long_text', 'email', 'url', 'phone', 'number', 'duration']);

let meta: PublicFormMeta | null = BOOT.meta;

// ─────────────── Medir conversiones (v0.1.374, ADR-S97) ───────────────
// Insertado en un sitio: el script del sitio (`embed.js`) le pasa al marco de
// dónde vino la persona (la campaña, el clic del anuncio, la página) y, al
// enviar, convierte el aviso en un evento DEL SITIO (Tag Manager, Google Ads,
// Meta). Sin ese script (un iframe pegado solo), se sigue como antes.
let hostAttribution: AttributionData | null = null;
/** v0.1.394 — De qué widget y de qué botón viene (lo dice el widget que lo abrió). */
let widgetCtx: { token: string; button: string; page_title?: string } | null = null;
/** v0.1.394 — «WhatsApp con datos primero»: el enlace que devolvió el servidor al enviar. */
let finalWhatsapp: { url: string; label: string } | null = null;
/** El origen del sitio que insertó el formulario (lo dice su primer mensaje). */
let hostOrigin: string | null = null;
const conversionAcks = new Set<string>();
const contextWaiters: Array<() => void> = [];
if (embedded && !BOOT.preview && !DEMO) {
    window.addEventListener('message', (e: MessageEvent) => {
        if (e.source !== parent) return;
        const d = e.data as { type?: string; attribution?: unknown; ref?: string; widget?: unknown } | null;
        if (!d || typeof d !== 'object') return;
        if (d.type === 'imb-context') {
            hostAttribution = cleanAttribution(d.attribution);
            widgetCtx = cleanWidgetCtx(d.widget);
            hostOrigin = typeof e.origin === 'string' && /^https?:\/\//.test(e.origin) ? e.origin : null;
            contextWaiters.splice(0).forEach((fn) => fn());
        } else if (d.type === 'imb-conversion-ack' && typeof d.ref === 'string') {
            conversionAcks.add(d.ref);
        } else if (d.type === 'imb-host-ready') {
            // v0.1.476 — El script del sitio llegó tarde (un plugin de
            // velocidad lo retrasó): se repiten el saludo y el alto.
            try {
                if (hostAttribution === null) parent.postMessage({ type: 'imb-hello' }, '*');
            } catch {
                // nada
            }
            reportHeight();
        }
    });
    try {
        parent.postMessage({ type: 'imb-hello' }, '*');
    } catch {
        // nada
    }
}

/** v0.1.394 — Sólo la forma esperada (el servidor igual lo valida contra el widget de verdad). */
function cleanWidgetCtx(raw: unknown): { token: string; button: string; page_title?: string } | null {
    if (!raw || typeof raw !== 'object') return null;
    const w = raw as { token?: unknown; button?: unknown; page_title?: unknown };
    if (typeof w.token !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(w.token)) return null;
    if (typeof w.button !== 'string' || !/^[a-z0-9]{1,16}$/.test(w.button)) return null;
    const out: { token: string; button: string; page_title?: string } = { token: w.token, button: w.button };
    if (typeof w.page_title === 'string' && w.page_title.trim()) out.page_title = w.page_title.slice(0, 300);
    return out;
}

/**
 * Lo que se sabe de dónde vino: lo del sitio (insertado) sobre lo de la propia
 * dirección. v0.1.386 — y la página desde donde se envió: la del sitio (la
 * dice el script de inserción); en un iframe pegado sin el script, la que
 * cargó el marco (`document.referrer`); en el enlace directo, el propio
 * enlace (con su `?origen=…`). El servidor la limpia.
 */
function attributionNow(): AttributionData {
    const own = attributionFromSearch(location.search);
    let outsideRef = '';
    try {
        if (document.referrer && new URL(document.referrer).host !== location.host) outsideRef = document.referrer.slice(0, 1000);
    } catch {
        // nada
    }
    if (!embedded) {
        if (outsideRef) own.referrer = outsideRef;
        own.page_url = location.href.slice(0, 1000);
    } else if (outsideRef) {
        own.page_url = outsideRef;
    }
    return { ...own, ...(hostAttribution ?? {}) };
}

/** Espera (un rato corto) a que el sitio diga de dónde vino la persona. */
function whenContext(ms: number): Promise<void> {
    if (!embedded || hostAttribution !== null) return Promise.resolve();
    return new Promise((ok) => {
        const t = window.setTimeout(ok, ms);
        contextWaiters.push(() => {
            window.clearTimeout(t);
            ok();
        });
    });
}

function targetOrigin(): string {
    if (hostOrigin) return hostOrigin;
    try {
        const anc = (location as Location & { ancestorOrigins?: DOMStringList }).ancestorOrigins;
        if (anc && anc.length > 0 && anc[0]) return anc[0];
    } catch {
        // nada
    }
    return '*';
}

let convSeq = 0;
/** Le avisa al sitio que hubo una conversión (y, si sigue una página de gracias, cuál). */
function postConversion(ev: ImaginaConversionEvent | null, redirect: string | null, delayMs: number): string | null {
    if (!ev || !embedded || BOOT.preview) return null;
    const ref = `c${++convSeq}${Date.now().toString(36)}`;
    try {
        parent.postMessage({ type: 'imb-conversion', ref, event: ev, redirect, delay_ms: delayMs }, targetOrigin());
    } catch {
        return null;
    }
    return ref;
}

function waitAck(ref: string | null, ms: number): Promise<boolean> {
    if (!ref) return Promise.resolve(false);
    return new Promise((ok) => {
        const t0 = Date.now();
        const tick = (): void => {
            if (conversionAcks.has(ref)) return ok(true);
            if (Date.now() - t0 >= ms) return ok(false);
            window.setTimeout(tick, 50);
        };
        tick();
    });
}

// ─────────────── Enlace directo: las etiquetas (v0.1.375) ───────────────
// Sin sitio de por medio, las etiquetas de la empresa (Google Ads, Google
// Analytics, el píxel de Meta) las carga la página por su ID —el código vive
// en un script aparte del servidor (`window.imbPixels`, ver direct-tags.ts)—.
// Nunca insertado (ahí manda el sitio), en la vista previa ni actualizando un
// registro.
interface DirectPixels {
    start(cfg: PublicDirectTags): boolean;
    conversion(ev: ImaginaConversionEvent | null, done: (() => void) | null): void;
}
let directTags: PublicDirectTags | null = null;
/** Se resuelve cuando las etiquetas registraron la conversión (o pasado el tope). */
let pixelsSettled: Promise<void> = Promise.resolve();

function pixelsApi(): DirectPixels | null {
    const p = (window as unknown as { imbPixels?: DirectPixels }).imbPixels;
    return p && typeof p.start === 'function' ? p : null;
}

function startDirectTags(): void {
    const t = meta?.conversion?.direct ?? null;
    const api = pixelsApi();
    if (!t || !api || embedded || BOOT.preview || meta?.closed || editLoading || editCode !== null) return;
    if (api.start(t)) directTags = t;
}

function firePixels(ev: ImaginaConversionEvent | null): Promise<void> {
    const api = pixelsApi();
    if (!directTags || !api || !ev) return Promise.resolve();
    return new Promise((ok) => api.conversion(ev, ok));
}

/** Espera a las etiquetas y, como mínimo, `minMs` (para que se vea el aviso). */
function afterPixels(minMs: number, fn: () => void): void {
    const t0 = Date.now();
    void pixelsSettled.then(() => window.setTimeout(fn, Math.max(0, minMs - (Date.now() - t0))));
}

// ─────────────────────── Sello anti-robots (v0.1.352) ───────────────────────
// La página ya no lo trae (así se puede guardar en caché): se pide la primera
// vez que la persona toca el formulario. Una persona tarda más de unos
// segundos en completarlo; si alguien envía muy rápido (un formulario de un
// solo clic), se espera lo que falta antes de mandarlo.
const MIN_FILL_MS = 2600;
let stampPromise: Promise<{ stamp: string; at: number }> | null = null;

function ensureStamp(): Promise<{ stamp: string; at: number }> {
    if (meta?.stamp) return Promise.resolve({ stamp: meta.stamp, at: 0 });
    if (!stampPromise) {
        stampPromise = fetch(`${API}/stamp`, { credentials: 'omit', cache: 'no-store' })
            .then((r) => (r.ok ? (r.json() as Promise<{ stamp?: string }>) : Promise.reject(new Error('stamp'))))
            .then((b) => {
                if (!b.stamp) throw new Error('stamp');
                return { stamp: b.stamp, at: Date.now() };
            })
            .catch((err: unknown) => {
                stampPromise = null;
                throw err;
            });
    }
    return stampPromise;
}

/** El sello, esperando lo que falte para que el envío no cuente como «demasiado rápido». */
function readyStamp(): Promise<string> {
    return ensureStamp().then(({ stamp, at }) => {
        const wait = at + MIN_FILL_MS - Date.now();
        return wait > 0 ? new Promise<string>((r) => setTimeout(() => r(stamp), wait)) : stamp;
    });
}

function kickStamp(): void {
    if (BOOT.preview || DEMO) return;
    void ensureStamp().catch(() => undefined);
}

// ─────────────────── Estadísticas (v0.1.358) ───────────────────
// Sólo contadores: «lo vi», «empecé», «llegué al paso N», «me fui en la
// pregunta X». Sin cookies ni datos de la persona. Van en lotes y, al cerrar
// la página, con sendBeacon (no frena nada).
const statQueue: FormStatEvent[] = [];
let statTimer: number | null = null;
/** Cuándo tocó el formulario por primera vez (para el tiempo promedio). */
let startedAt = 0;
let submittedOk = false;
/** La última pregunta que tocó (si se va sin enviar, es donde lo dejó). */
let lastItem: string | null = null;
let maxStep = 0;
let leaveSent = false;

function onceThisSession(kind: string): boolean {
    try {
        const k = `ib:${kind}:${BOOT.token}`;
        if (sessionStorage.getItem(k)) return false;
        sessionStorage.setItem(k, '1');
    } catch {
        // Sin sessionStorage (modo privado estricto) se cuenta igual.
    }
    return true;
}

function flushStats(beacon = false): void {
    if (statTimer !== null) {
        clearTimeout(statTimer);
        statTimer = null;
    }
    while (statQueue.length) {
        const body = JSON.stringify({ events: statQueue.splice(0, 12) });
        try {
            if (beacon && typeof navigator.sendBeacon === 'function' && navigator.sendBeacon(`${API}/events`, new Blob([body], { type: 'application/json' }))) continue;
        } catch {
            // cae al fetch
        }
        void fetch(`${API}/events`, { method: 'POST', credentials: 'omit', keepalive: true, headers: { 'Content-Type': 'application/json' }, body }).catch(() => undefined);
    }
}

function stat(e: FormStatEvent): void {
    if (BOOT.preview || DEMO) return;
    statQueue.push(e);
    if (statQueue.length >= 12) flushStats();
    else if (statTimer === null) statTimer = window.setTimeout(() => flushStats(), 1500);
}

function deviceKind(): FormStatDevice {
    const coarse = matchMedia('(pointer: coarse)').matches;
    if (!coarse) return 'desktop';
    return Math.min(screen.width, screen.height) >= 600 ? 'tablet' : 'mobile';
}

function trackView(): void {
    if (BOOT.preview || editMode() || !meta || meta.closed || !onceThisSession('v')) return;
    const params = new URLSearchParams(location.search);
    // v0.1.374 — insertado: la campaña con la que llegó al SITIO (si el script lo dice).
    void whenContext(700).then(() => {
        const utm = hostAttribution?.utm_source ?? params.get('utm_source');
        stat({ kind: 'view', src: formStatSource({ utm_source: utm, referrer: document.referrer, own_hosts: [location.hostname] }), dev: deviceKind() });
    });
}

function trackStart(): void {
    if (BOOT.preview || editMode() || startedAt) return;
    startedAt = Date.now();
    if (onceThisSession('s')) stat({ kind: 'start' });
    trackStep();
}

/** Llegó a un paso nuevo (con varias páginas o una pregunta por pantalla). */
function trackStep(): void {
    if (BOOT.preview || editMode() || !paged()) return;
    const step = visiblePages().indexOf(current) + 1;
    if (step <= maxStep || step < 1) return;
    maxStep = step;
    stat({ kind: 'step', step });
}

function trackLeave(): void {
    if (BOOT.preview || editMode() || leaveSent || submittedOk || !startedAt || !lastItem) return;
    leaveSent = true;
    stat({ kind: 'leave', item: lastItem });
}

// ─────────────────── Guardar el avance (v0.1.358) ───────────────────
const DRAFT_KEY = 'ib:d:' + BOOT.token;
const DRAFT_MAX_AGE = FORM_DRAFT_TTL_DAYS * 86_400_000;
/** El código del enlace «seguir después» con el que se está respondiendo. */
let draftCode: string | null = null;
let saveTimer: number | null = null;
/** Lo guardado en este navegador, a ofrecer al abrir (null = nada). */
let resumeOffer: { v: Record<string, unknown>; p: number } | null = null;
/** Aviso arriba del formulario (retomaste, venció el enlace…). */
let noteText: string | null = null;
/** Al dibujar, pintar los controles con lo que hay en `values` (al retomar). */
let restoring = false;

// ─────────────── Actualizar un registro (v0.1.360) ───────────────
const EDIT_KEY = 'ib:e:' + BOOT.token;
/** El enlace para actualizar con el que se está respondiendo (null = respuesta nueva). */
let editCode: string | null = null;
/** Los archivos que ya tiene cada pregunta de archivos (sólo el nombre). */
let editFiles: Record<string, string[]> = {};
/** Mientras llegan los datos del registro, no se muestra el formulario vacío. */
let editLoading = false;

function editing(): boolean {
    return editCode !== null;
}
/** Actualizando (o por empezar): no cuenta para las estadísticas ni guarda el avance. */
function editMode(): boolean {
    return editCode !== null || editLoading;
}

/** El código del enlace: de la dirección o, si recargó la página, de esta pestaña. */
function initialEditCode(): string | null {
    if (BOOT.preview || DEMO) return null;
    const p = new URLSearchParams(location.search).get('editar');
    if (p && FORM_EDIT_CODE_RE.test(p)) return p;
    try {
        const saved = sessionStorage.getItem(EDIT_KEY);
        return saved && FORM_EDIT_CODE_RE.test(saved) ? saved : null;
    } catch {
        return null;
    }
}

/** Las respuestas que se pueden guardar: no los archivos ni la firma. */
function draftValues(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const i of meta?.items ?? []) {
        if (i.type === 'matrix') {
            for (const r of i.rows) if (!empty(values[r.key])) out[r.key] = values[r.key];
            continue;
        }
        if (i.type !== 'field' || i.field_type === 'file' || i.display === 'signature') continue;
        if (!empty(values[i.key])) out[i.key] = values[i.key];
        if (i.other && !empty(values[i.other.key])) out[i.other.key] = values[i.other.key];
    }
    return out;
}

function persistLocal(): void {
    if (BOOT.preview || DEMO || editMode() || !meta?.save_progress?.device || submittedOk || resumeOffer) return;
    if (saveTimer !== null) clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
        saveTimer = null;
        try {
            const v = draftValues();
            if (!Object.keys(v).length) return;
            localStorage.setItem(DRAFT_KEY, JSON.stringify({ v, p: current, t: Date.now(), c: draftCode }));
        } catch {
            // Sin espacio o bloqueado: no se guarda, y está bien.
        }
    }, 500);
}

function readLocal(): { v: Record<string, unknown>; p: number; c: string | null } | null {
    try {
        const raw = localStorage.getItem(DRAFT_KEY);
        if (!raw) return null;
        const d = JSON.parse(raw) as { v?: unknown; p?: unknown; t?: unknown; c?: unknown };
        if (typeof d.t !== 'number' || Date.now() - d.t > DRAFT_MAX_AGE || !d.v || typeof d.v !== 'object') {
            localStorage.removeItem(DRAFT_KEY);
            return null;
        }
        const v = d.v as Record<string, unknown>;
        if (!Object.keys(v).length) return null;
        return { v, p: typeof d.p === 'number' ? d.p : 0, c: typeof d.c === 'string' ? d.c : null };
    } catch {
        return null;
    }
}

function clearLocal(): void {
    try {
        localStorage.removeItem(DRAFT_KEY);
    } catch {
        // nada
    }
}

/** Retoma unas respuestas guardadas: las pone en el formulario y vuelve al paso donde quedó. */
function applyDraft(v: Record<string, unknown>, page: number): void {
    values = { ...values, ...v };
    resumeOffer = null;
    started = true;
    restoring = true;
    current = Math.max(0, page);
    render(true);
    restoring = false;
    if (paged()) {
        const vis = visiblePages();
        if (!vis.includes(current)) current = vis.length ? vis[0]! : 0;
        goToPage(current, false);
    }
    reportHeight();
}

/** v0.1.360 — Un instante guardado (ISO) en el formato de `datetime-local`, en la hora de este dispositivo. */
function localDateTime(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const p2 = (n: number): string => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

/** Pinta cada control con su respuesta (al retomar lo guardado). */
function restoreControls(controls: Record<string, Control>): void {
    for (const f of fields()) {
        const v = values[f.key];
        const c = controls[f.id];
        if (v === undefined || !c || f.field_type === 'file' || f.display === 'signature') continue;
        if (Array.isArray(v)) {
            if (f.display !== 'ranking') c.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach((i) => (i.checked = v.map(String).includes(i.value)));
        } else if (typeof v === 'boolean') {
            const cb = c instanceof HTMLInputElement ? c : c.querySelector<HTMLInputElement>('input[type=checkbox]');
            if (cb) cb.checked = v;
        } else {
            const str =
                v === null
                    ? ''
                    : typeof v === 'number' && ['number', 'currency', 'percent'].includes(f.field_type)
                      ? fmtNum(v)
                      : f.field_type === 'datetime' && typeof v === 'string'
                        ? localDateTime(v)
                        : String(v);
            const inp =
                c instanceof HTMLInputElement || c instanceof HTMLTextAreaElement || c instanceof HTMLSelectElement
                    ? c
                    : c.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input:not([type=radio]):not([type=checkbox]):not([type=range]), textarea, select');
            if (inp && !(f.display === 'scale' || f.display === 'slider' || f.display === 'yes_no')) inp.value = str;
            c.querySelectorAll<HTMLInputElement>('input[type=radio]').forEach((i) => (i.checked = i.value === str));
        }
        c._paint?.();
        const other = f.other ? otherEls[f.id] : undefined;
        if (other && f.other && typeof values[f.other.key] === 'string') other.input.value = values[f.other.key] as string;
    }
    for (const m of (meta?.items ?? []).filter((i): i is MatrixItem => i.type === 'matrix')) controls[m.id]?._paint?.();
}
let values: Record<string, unknown> = {};
let uploads: Record<string, Upload[]> = {};
let itemEls: Record<string, HTMLElement> = {};
let errEls: Record<string, HTMLElement> = {};
let selectedId: string | null = null;
/**
 * Lo que se muestra de a una vez: una página del formulario o, en el modo
 * «una pregunta por pantalla» (v0.1.357), una pregunta (con los títulos y
 * textos que van antes). `page` = la página real a la que pertenece (los
 * saltos se deciden por páginas).
 */
interface Unit {
    break_id: string | null;
    title: string;
    items: Item[];
    page: number;
    /** ¿Es lo primero de su página? (ahí va el título de la página). */
    first: boolean;
}
let pages: Unit[] = [];
let pageEls: HTMLElement[] = [];
let current = 0;
let root: HTMLElement | null = null;
let stepsLabel: HTMLElement | null = null;
let barEl: HTMLElement | null = null;
let dotsEl: HTMLElement | null = null;
let prevBtn: HTMLButtonElement | null = null;
let nextBtn: HTMLButtonElement | null = null;
let submitBtn: HTMLButtonElement | null = null;
let captchaBox: HTMLElement | null = null;
let alertBox: HTMLElement | null = null;
let consentCb: HTMLInputElement | null = null;
let consentBox: HTMLElement | null = null;
/** v0.1.368 — Suscribir al enviar: el recuadro de planes y el elegido. */
let planBox: HTMLElement | null = null;
let chosenPlan: number | null = null;
let captchaToken: string | null = null;
let captchaWidget: unknown = null;
let captchaMounted = false;
/** v0.1.355 — El campo de texto del «Otro» de cada pregunta (se muestra al elegir esa opción). */
let otherEls: Record<string, { wrap: HTMLElement; input: HTMLInputElement }> = {};
/** v0.1.357 — Ya tocó «Empezar» en la bienvenida. */
let started = false;
/** v0.1.357 — En la vista previa, mostrar la bienvenida (la pide el constructor). */
let previewWelcome = false;
/** v0.1.369 — la vista previa «En tu sitio»: se dibuja como insertado. */
let previewEmbed = false;
/** v0.1.357 — El resultado de cada cálculo que mandó el servidor al enviar. */
let finalCalcs: Record<string, number> | null = null;
/** v0.1.361 — «Total a pagar» antes de enviar (cuando el formulario cobra). */
let payTotalEl: HTMLElement | null = null;

// ───────────────────────────── Utilidades ─────────────────────────────

type Attrs = Record<string, string | number | boolean | null | undefined> & { cls?: string; text?: string };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs | null, kids?: Array<Node | null | undefined | false>): HTMLElementTagNameMap[K] {
    const n = document.createElement(tag);
    if (attrs) {
        for (const [k, v] of Object.entries(attrs)) {
            if (v === undefined || v === null || v === false) continue;
            if (k === 'cls') n.className = String(v);
            else if (k === 'text') n.textContent = String(v);
            else if (v === true) n.setAttribute(k, '');
            else n.setAttribute(k, String(v));
        }
    }
    for (const c of kids ?? []) if (c) n.appendChild(c);
    return n;
}

function paragraphs(text: string, cls: string): HTMLElement {
    const box = el('div', { cls });
    for (const p of String(text || '').split(/\n{2,}/)) {
        if (!p.trim()) continue;
        const para = el('p');
        setRecall(para, p);
        box.appendChild(para);
    }
    return box;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS: Record<string, string> = {
    arrow: 'M5 12h14M13 6l6 6-6 6',
    send: 'M4 12l16-8-6 16-3-7-7-1z',
    check: 'M5 12.5l4.5 4.5L19 7.5',
};
function icon(name: string): SVGSVGElement | null {
    const d = ICONS[name];
    if (!d) return null;
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
    return svg;
}

function empty(v: unknown): boolean {
    if (v === null || v === undefined || v === false) return true;
    if (typeof v === 'string') return v.trim() === '';
    if (Array.isArray(v)) return v.length === 0;
    return false;
}

function view(): PublicThemeView | undefined {
    return meta?.theme;
}

function fields(): FieldItem[] {
    return (meta?.items ?? []).filter((i): i is FieldItem => i.type === 'field');
}

/**
 * v0.1.356 — El camino por las páginas con las respuestas actuales (con los
 * saltos): la MISMA función que usa el servidor para decidir qué acepta. Se
 * calcula una vez por cambio (`dirty()` lo invalida).
 */
let flowCache: FormFlow | null = null;
/** v0.1.357 — Los cálculos que la página puede hacer (los demás los hace el servidor al enviar). */
function liveCalcs(): FormCalcLike[] {
    return (meta?.calcs ?? []).filter((c) => c.parts !== null).map((c) => ({ key: c.key, start: c.start, parts: c.parts }));
}
function flow(): FormFlow {
    if (!flowCache) flowCache = formFlow((meta?.items ?? []) as never, values, meta?.jumps ?? [], liveCalcs());
    return flowCache;
}
function dirty(): void {
    flowCache = null;
}

/** ¿Se le muestra esta pregunta? (en una página del camino y con su condición cumplida). */
function visible(item: Item): boolean {
    return flow().shown(item.id);
}

// ─────────────── Recordar respuestas: «Hola {{nombre}}» (v0.1.356) ───────────────

let recallNodes: Array<{ node: Node; tpl: string }> = [];

/** La respuesta de `{{nombre}}` como la lee una persona (en la vista previa, sin respuesta, `[nombre]`). */
function recallValue(slug: string): string {
    const key = meta?.recall?.[slug];
    if (!key) return '';
    // v0.1.357 — un cálculo: el que mandó el servidor al enviar o el que va llevando la página.
    if (key.startsWith(FORM_CALC_VALUE_PREFIX)) {
        if (BOOT.preview) return `[${slug}]`;
        const ck = key.slice(FORM_CALC_VALUE_PREFIX.length);
        const v = finalCalcs?.[ck] ?? flow().calcs[ck];
        return typeof v === 'number' && Number.isFinite(v) ? fmtNum(v) : '';
    }
    const text = formAnswerText((meta?.items ?? []) as never, key, values, fmtNum);
    if (text || !BOOT.preview) return text;
    return `[${slug}]`;
}
function recall(tpl: string): string {
    return tpl.includes('{{') ? formRecallText(tpl, recallValue) : tpl;
}
/** Escribe un texto que puede llevar `{{nombre}}` y lo anota para reescribirlo al cambiar las respuestas. */
function setRecall(node: Node, tpl: string): void {
    node.textContent = recall(tpl);
    if (tpl.includes('{{')) recallNodes.push({ node, tpl });
}
function recallText(tpl: string): Text {
    const t = document.createTextNode('');
    setRecall(t, tpl);
    return t;
}
function paintRecall(): void {
    for (const r of recallNodes) {
        const next = recall(r.tpl);
        if (r.node.textContent !== next) r.node.textContent = next;
    }
}

/** v0.1.355 — ¿Eligió la opción «Otro» de esta pregunta? */
function choseOther(f: FieldItem): boolean {
    if (!f.other) return false;
    const v = values[f.key];
    return Array.isArray(v) ? v.map(String).includes(f.other.value) : v === f.other.value;
}

/** Un número con los separadores de la empresa. */
function fmtNum(n: number): string {
    const fmt = meta?.number_format ?? 'comma_dot';
    const [int, dec] = String(Math.abs(n)).split('.');
    const sep = fmt === 'comma_dot' ? ',' : fmt === 'dot_comma' ? '.' : '\u00a0';
    const grouped = (int ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, sep);
    const decSep = fmt === 'comma_dot' ? '.' : ',';
    return `${n < 0 ? '-' : ''}${grouped}${dec ? decSep + dec : ''}`;
}

function paged(): boolean {
    return pages.length > 1;
}
/** v0.1.357 — ¿Una pregunta por pantalla? (también como chat). */
function conversational(): boolean {
    return meta?.layout === 'conversational' || chatMode();
}
/** v0.1.395 — ¿Como un chat? (lo elige el formulario o lo pide el widget que lo abre). */
function chatMode(): boolean {
    return meta?.layout === 'chat' || (CHAT_PARAM && !BOOT.preview);
}
function isQuestion(i: Item): boolean {
    return (i.type === 'field' && !i.hidden) || i.type === 'matrix';
}
/** v0.1.357 — ¿Con una sola elección ya está respondida? (pasa sola a la siguiente). */
function autoAdvances(f: FieldItem): boolean {
    if (f.display === 'scale' || f.display === 'yes_no') return true;
    if (f.field_type === 'rating') return f.display !== 'slider';
    const single = f.field_type === 'select' || (f.field_type === 'team' && !f.multiple);
    return single && f.display !== 'dropdown' && f.display !== 'search';
}
/**
 * v0.1.357 — Parte el formulario en lo que se muestra de a una vez. Por
 * páginas (lo de siempre) o, una pregunta por pantalla: cada pregunta con los
 * títulos, textos e imágenes que van antes de ella; lo que queda al final de
 * una página va con su última pregunta.
 */
function buildUnits(items: Item[]): Unit[] {
    const real = splitFormPages(items as Array<Item & { title?: string }>) as Array<{ break_id: string | null; title: string; items: Item[] }>;
    if (!conversational()) return real.map((p, i) => ({ ...p, page: i, first: true }));
    const out: Unit[] = [];
    real.forEach((p, pi) => {
        let buf: Item[] = [];
        let first = true;
        const push = (list: Item[]): void => {
            out.push({ break_id: p.break_id, title: first ? p.title : '', items: list, page: pi, first });
            first = false;
        };
        for (const it of p.items) {
            buf.push(it);
            if (isQuestion(it)) {
                push(buf);
                buf = [];
            }
        }
        if (buf.length) {
            const last = out[out.length - 1];
            if (last && last.page === pi) last.items.push(...buf);
            else push(buf);
        }
    });
    return out;
}
/** v0.1.356 — Lo que ve la persona, en orden (las páginas del camino; con una pregunta por pantalla, las preguntas a la vista). */
function visiblePages(): number[] {
    // En la vista previa se puede ver cualquier página (sin respuestas, un salto no decide nada).
    if (BOOT.preview) return pages.map((_, i) => i);
    const path = new Set(flow().path);
    const out: number[] = [];
    pages.forEach((u, i) => {
        if (!path.has(u.page)) return;
        if (conversational()) {
            const qs = u.items.filter(isQuestion);
            if (qs.length ? !qs.some((q) => visible(q)) : !u.items.some((it) => visible(it))) return;
        }
        out.push(i);
    });
    return out;
}
function isLastPage(): boolean {
    const vis = visiblePages();
    return vis.length === 0 || vis[vis.length - 1]! <= current;
}
function pageOfItem(id: string): number {
    for (let i = 0; i < pages.length; i++) if (pages[i]!.items.some((it) => it.id === id)) return i;
    return 0;
}

function parseNumber(raw: string): number | null {
    let s = String(raw || '').trim();
    if (!s) return null;
    s = s.replace(/[^0-9.,-]/g, '');
    // Tolerante: «1.500.000» y «1,500,000» son miles en cualquier formato; con
    // los dos separadores el último es el decimal; uno suelto sigue el formato
    // de la empresa.
    const dots = (s.match(/\./g) || []).length;
    const commas = (s.match(/,/g) || []).length;
    if (dots && commas) {
        const dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
        s = s.split(dec === '.' ? ',' : '.').join('');
        if (dec === ',') s = s.replace(',', '.');
    } else if (dots > 1) s = s.replace(/\./g, '');
    else if (commas > 1) s = s.replace(/,/g, '');
    else if (meta?.number_format === 'comma_dot') s = s.replace(/,/g, '');
    else s = s.replace(/\./g, '').replace(',', '.');
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
}

function setErr(id: string, msg: string): void {
    const n = itemEls[id];
    const e = errEls[id];
    if (!n || !e) return;
    e.textContent = msg || '';
    e.hidden = !msg;
    n.classList.toggle('ib-invalid', !!msg);
}
function clearErrs(): void {
    for (const id of Object.keys(errEls)) setErr(id, '');
}

/** Revisa las preguntas a la vista de estos ítems; marca y devuelve si hay errores. */
function validate(items: Item[]): boolean {
    dirty();
    let bad = false;
    for (const i of items) {
        if (i.type === 'matrix') {
            if (!visible(i)) continue;
            setErr(i.id, '');
            if (i.required && i.rows.some((r) => empty(values[r.key]))) {
                setErr(i.id, 'Responde todas las filas.');
                bad = true;
            }
            continue;
        }
        if (i.type !== 'field' || i.hidden || !visible(i)) continue;
        setErr(i.id, '');
        const v = values[i.key];
        // v0.1.360 — al actualizar, los archivos que ya tenía cuentan como respuesta.
        const keeps = i.field_type === 'file' && editing() && (editFiles[i.key]?.length ?? 0) > 0;
        if (i.required && !keeps && !formAnswered(i.display, v)) {
            setErr(i.id, i.display === 'ranking' ? 'Ordena las opciones (o toca «Dejar este orden»).' : i.display === 'signature' ? 'Falta la firma.' : 'Esta pregunta es obligatoria.');
            bad = true;
        } else if (i.other && choseOther(i) && empty(values[i.other.key])) {
            setErr(i.id, 'Escribe cuál.');
            bad = true;
        } else if (i.field_type === 'email' && !empty(v) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v))) {
            setErr(i.id, 'Revisa el correo.');
            bad = true;
        } else if ((i.field_type === 'number' || i.field_type === 'currency' || i.field_type === 'percent') && typeof v === 'number' && Number.isNaN(v)) {
            setErr(i.id, 'Escribe un número.');
            bad = true;
        } else if (i.field_type === 'file' && (uploads[i.key] ?? []).some((u) => u.pending)) {
            setErr(i.id, i.display === 'signature' ? 'Espera a que termine de guardarse la firma.' : 'Espera a que termine de subir.');
            bad = true;
        }
    }
    return bad;
}

// ───────────────────────────── Captcha ─────────────────────────────

interface CaptchaApi {
    render: (el: HTMLElement, opts: Record<string, unknown>) => unknown;
    reset: (id?: unknown) => void;
}
function captchaApi(): CaptchaApi | null {
    const p = meta?.captcha?.provider;
    const w = window as unknown as Record<string, CaptchaApi | undefined>;
    return (p === 'turnstile' ? w.turnstile : p === 'hcaptcha' ? w.hcaptcha : w.grecaptcha) ?? null;
}
function mountCaptcha(): void {
    if (!meta?.captcha || BOOT.preview || DEMO || captchaMounted || !captchaBox) return;
    captchaMounted = true;
    const c = meta.captcha;
    const box = captchaBox;
    const w = window as unknown as Record<string, unknown>;
    w.__imbCaptchaReady = (): void => {
        const api = captchaApi();
        if (!api?.render) return;
        const opts: Record<string, unknown> = {
            sitekey: c.site_key,
            callback: (t: string) => {
                captchaToken = t;
                if (alertBox) alertBox.hidden = true;
            },
            'expired-callback': () => {
                captchaToken = null;
            },
            'error-callback': () => {
                captchaToken = null;
            },
        };
        if (c.provider === 'turnstile') opts.language = 'es';
        try {
            captchaWidget = api.render(box, opts);
        } catch {
            // el widget dirá qué pasó
        }
        reportHeight();
    };
    if (captchaApi()?.render) {
        (w.__imbCaptchaReady as () => void)();
        return;
    }
    const src = BOOT.scripts[c.provider];
    if (!src) return;
    const s = document.createElement('script');
    s.src = `${src}?render=explicit&onload=__imbCaptchaReady${c.provider === 'turnstile' ? '' : '&hl=es'}`;
    s.async = true;
    s.defer = true;
    document.head.appendChild(s);
}
function resetCaptcha(): void {
    captchaToken = null;
    const api = captchaApi();
    if (api && captchaWidget !== null) {
        try {
            api.reset(captchaWidget);
        } catch {
            // nada
        }
    }
}

// ───────────────────────────── Controles ─────────────────────────────

type Control = HTMLElement & { _paint?: () => void };

function control(f: FieldItem, float: boolean): Control {
    const key = f.key;
    const id = 'q_' + f.id;
    const cfg = f.config || {};
    // v0.1.407 — Sólo el texto de ejemplo escrito en la pregunta: vacío = sin
    // ejemplo (antes el correo, el enlace y la duración inventaban uno que no
    // se veía ni se podía borrar en el panel).
    const ph = float ? ' ' : f.placeholder || undefined;
    const bindText = <T extends HTMLInputElement | HTMLTextAreaElement>(input: T, transform?: (v: string) => unknown): T => {
        input.classList.add('ib-input');
        input.addEventListener('input', () => {
            values[key] = transform ? transform(input.value) : input.value;
            setErr(f.id, '');
            refresh();
        });
        return input;
    };
    // v0.1.355 — las formas propias (escala, deslizador, sí/no, firma, ordenar, buscador).
    switch (f.display) {
        case 'scale':
            return scaleControl(f);
        case 'slider':
            return sliderControl(f);
        case 'yes_no':
            return yesNoControl(f);
        case 'signature':
            return signatureControl(f);
        case 'ranking':
            return rankingControl(f);
        case 'search':
            return withOther(f, searchControl(f));
        default:
            break;
    }
    // C1 — un «Equipo» se dibuja como una selección (una o varias).
    const kind = f.field_type === 'team' ? (f.display === 'checkboxes' ? 'multi_select' : 'select') : f.field_type;
    switch (kind) {
        case 'long_text':
            return bindText(el('textarea', { id, placeholder: ph, maxlength: cfg.max_length }));
        case 'email':
            return bindText(el('input', { type: 'email', id, placeholder: ph, autocomplete: 'email' }));
        case 'url':
            return bindText(el('input', { type: 'text', inputmode: 'url', id, placeholder: ph }));
        case 'phone':
            return bindText(el('input', { type: 'tel', id, placeholder: ph, autocomplete: 'tel' }));
        case 'date':
            return bindText(el('input', { type: 'date', id }));
        case 'datetime':
            return bindText(el('input', { type: 'datetime-local', id }), (v) => {
                if (!v) return null;
                const d = new Date(v);
                return Number.isNaN(d.getTime()) ? v : d.toISOString();
            });
        case 'duration':
            return bindText(el('input', { type: 'text', id, placeholder: ph }));
        case 'number':
        case 'currency':
        case 'percent': {
            const input = bindText(el('input', { type: 'text', inputmode: 'decimal', id, placeholder: ph }), parseNumber);
            if (f.field_type === 'currency') {
                input.classList.add('ib-pre');
                return el('div', { cls: 'ib-affix' }, [el('span', { cls: 'ib-pre', text: cfg.currency || '$' }), input]);
            }
            if (f.field_type === 'percent') {
                input.classList.add('ib-suf');
                return el('div', { cls: 'ib-affix' }, [input, el('span', { cls: 'ib-suf', text: '%' })]);
            }
            return input;
        }
        case 'checkbox': {
            const cb = el('input', { type: 'checkbox', id });
            cb.addEventListener('change', () => {
                values[key] = cb.checked;
                setErr(f.id, '');
                refresh();
            });
            const text = el('span', { text: f.label });
            if (f.required) text.appendChild(el('span', { cls: 'ib-req', text: '*', 'aria-hidden': 'true' }));
            return el('label', { cls: 'ib-check', for: id }, [cb, text]);
        }
        case 'rating': {
            const max = Math.max(1, Math.min(10, cfg.max || 5));
            const box: Control = el('div', { cls: 'ib-stars', role: 'radiogroup', 'aria-label': f.label });
            const btns: HTMLButtonElement[] = [];
            const paint = (): void => btns.forEach((b, i) => b.classList.toggle('ib-on', (Number(values[key]) || 0) > i));
            for (let n = 1; n <= max; n++) {
                const b = el('button', { type: 'button', 'aria-label': `${n} de ${max}`, text: '★' });
                b.addEventListener('click', () => {
                    values[key] = values[key] === n ? null : n;
                    paint();
                    setErr(f.id, '');
                    refresh();
                });
                btns.push(b);
                box.appendChild(b);
            }
            box._paint = paint;
            return box;
        }
        case 'select': {
            const opts = f.options ?? [];
            if (f.display === 'dropdown') {
                const sel = el('select', { id, cls: 'ib-input' }, [
                    el('option', { value: '', text: f.placeholder || 'Elige una opción' }),
                    ...opts.map((o) => el('option', { value: o.value, text: o.label })),
                ]);
                sel.addEventListener('change', () => {
                    values[key] = sel.value || null;
                    setErr(f.id, '');
                    refresh();
                });
                return withOther(f, sel);
            }
            return withOther(f, choices(f, false));
        }
        case 'multi_select':
            return withOther(f, choices(f, true));
        case 'file':
            return filesControl(f, id);
        default:
            return bindText(el('input', { type: 'text', id, placeholder: ph, maxlength: cfg.max_length }));
    }
}

// ─────────────────────── Formas propias (v0.1.355) ───────────────────────

/** Mueve el foco entre botones de un grupo con las flechas (y elige al moverse). */
function arrowNav(btns: HTMLButtonElement[], onPick: (idx: number) => void): void {
    btns.forEach((b, idx) => {
        b.addEventListener('keydown', (e) => {
            const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
            if (!dir) return;
            e.preventDefault();
            const next = (idx + dir + btns.length) % btns.length;
            btns[next]!.focus();
            onPick(next);
        });
    });
}

/** Etiquetas debajo de una escala o un deslizador («Nada probable» · «Muy probable»). */
function rangeLabels(r: NonNullable<FieldItem['range']>, fallback: [string, string]): HTMLElement | null {
    const low = r.low_label || fallback[0];
    const high = r.high_label || fallback[1];
    if (!low && !high && !r.mid_label) return null;
    return el('div', { cls: 'ib-scale-labels', 'aria-hidden': 'true' }, [el('span', { text: low }), el('span', { text: r.mid_label }), el('span', { text: high })]);
}

/** Escala de botones numerados (NPS, 1 a 5…). Tocar el elegido lo quita. */
function scaleControl(f: FieldItem): Control {
    const key = f.key;
    const r = f.range!;
    const vals = formScaleValues(r);
    const group = el('div', { cls: `ib-scale${vals.length > 6 ? ' ib-scale-many' : ''}`, role: 'radiogroup', 'aria-labelledby': 'l_' + f.id });
    group.style.setProperty('--ib-n', String(vals.length));
    const btns: HTMLButtonElement[] = [];
    const paint = (): void =>
        btns.forEach((b, i) => {
            const on = values[key] === vals[i];
            b.setAttribute('aria-checked', String(on));
            b.tabIndex = on || ((values[key] === null || values[key] === undefined) && i === 0) ? 0 : -1;
        });
    const pick = (idx: number, toggle: boolean): void => {
        const v = vals[idx]!;
        values[key] = toggle && values[key] === v ? null : v;
        paint();
        setErr(f.id, '');
        kickStamp();
        refresh();
    };
    vals.forEach((v, idx) => {
        const b = el('button', { type: 'button', role: 'radio', 'aria-checked': 'false', 'aria-label': r.low_label && idx === 0 ? `${fmtNum(v)} · ${r.low_label}` : r.high_label && idx === vals.length - 1 ? `${fmtNum(v)} · ${r.high_label}` : fmtNum(v), text: fmtNum(v) });
        b.addEventListener('click', () => pick(idx, true));
        btns.push(b);
        group.appendChild(b);
    });
    arrowNav(btns, (idx) => pick(idx, false));
    paint();
    const box: Control = el('div', { cls: 'ib-scale-wrap' }, [group, rangeLabels(r, ['', ''])]);
    box._paint = paint;
    return box;
}

/** Cómo se lee el valor de un deslizador (con su moneda o su porcentaje). */
function sliderText(f: FieldItem, n: number): string {
    if (f.field_type === 'currency') return `${f.config.currency || '$'} ${fmtNum(n)}`;
    if (f.field_type === 'percent') return `${fmtNum(n)} %`;
    if (f.field_type === 'rating') return `${fmtNum(n)} de ${f.range!.max}`;
    return fmtNum(n);
}

/** Deslizador. Hasta que se mueve no hay respuesta (y lo dice). */
function sliderControl(f: FieldItem): Control {
    const key = f.key;
    const r = f.range!;
    const start = r.min + Math.round((r.max - r.min) / r.step / 2) * r.step;
    const input = el('input', { type: 'range', id: 'q_' + f.id, min: r.min, max: r.max, step: r.step, value: start });
    const out = el('output', { cls: 'ib-slider-value ib-unset', for: 'q_' + f.id, 'aria-live': 'polite', text: 'Mueve el control' });
    const paint = (): void => {
        const v = values[key];
        if (typeof v === 'number' && Number.isFinite(v)) {
            input.value = String(v);
            out.textContent = sliderText(f, v);
            out.classList.remove('ib-unset');
            input.setAttribute('aria-valuetext', sliderText(f, v));
        } else {
            out.textContent = 'Mueve el control';
            out.classList.add('ib-unset');
            input.removeAttribute('aria-valuetext');
        }
    };
    input.addEventListener('input', () => {
        values[key] = Number(input.value);
        paint();
        setErr(f.id, '');
        kickStamp();
        refresh();
    });
    const box: Control = el('div', { cls: 'ib-slider' }, [
        el('div', { cls: 'ib-slider-row' }, [input, out]),
        rangeLabels(r, [sliderText(f, r.min), sliderText(f, r.max)]),
    ]);
    box._paint = paint;
    return box;
}

/** Dos botones «Sí» y «No». Tocar el elegido lo quita. */
function yesNoControl(f: FieldItem): Control {
    const key = f.key;
    const group: Control = el('div', { cls: 'ib-yesno', role: 'radiogroup', 'aria-labelledby': 'l_' + f.id });
    const opts: Array<[boolean, string]> = [
        [true, f.yes_label || 'Sí'],
        [false, f.no_label || 'No'],
    ];
    const btns = opts.map(([, text]) => el('button', { type: 'button', role: 'radio', 'aria-checked': 'false', text }));
    const paint = (): void =>
        btns.forEach((b, i) => {
            const on = values[key] === opts[i]![0];
            b.setAttribute('aria-checked', String(on));
            b.tabIndex = on || (values[key] !== true && values[key] !== false && i === 0) ? 0 : -1;
        });
    const pick = (idx: number, toggle: boolean): void => {
        const v = opts[idx]![0];
        values[key] = toggle && values[key] === v ? null : v;
        paint();
        setErr(f.id, '');
        kickStamp();
        refresh();
    };
    btns.forEach((b, idx) => {
        b.addEventListener('click', () => pick(idx, true));
        group.appendChild(b);
    });
    arrowNav(btns, (idx) => pick(idx, false));
    paint();
    group._paint = paint;
    return group;
}

/** Sube un archivo (o la firma) para una pregunta; devuelve su comprobante. */
function uploadBlob(key: string, blob: Blob, name: string): Promise<{ token: string; name: string }> {
    const fd = new FormData();
    fd.append('file', blob, name);
    return ensureStamp()
        .then(({ stamp }) =>
            fetch(`${API}/files?field=${encodeURIComponent(key)}`, { method: 'POST', body: fd, credentials: 'omit', headers: { 'X-Form-Stamp': stamp } }),
        )
        .then((r) => r.json().then((b: { message?: string; token?: string; name?: string }) => ({ ok: r.ok, b })))
        .then((res) => {
            if (!res.ok || !res.b.token) throw new Error(res.b?.message || 'No se pudo subir el archivo.');
            return { token: res.b.token, name: res.b.name || name };
        });
}

/**
 * Firma dibujada con el dedo o el mouse, sobre «papel» blanco (se ve igual en
 * modo oscuro y en el registro). Se guarda como PNG un momento después de
 * dejar de firmar: se sube como cualquier archivo de la pregunta.
 */
function signatureControl(f: FieldItem): Control {
    const key = f.key;
    uploads[key] = [];
    const canvas = el('canvas', { cls: 'ib-sign-canvas', id: 'q_' + f.id, role: 'img', 'aria-label': 'Espacio para firmar' });
    const hint = el('div', { cls: 'ib-sign-hint', text: editing() && editFiles[key]?.length ? 'Ya firmaste. Firma de nuevo sólo si quieres cambiarla.' : 'Firma aquí con el dedo o el mouse' });
    const pad = el('div', { cls: 'ib-sign' }, [canvas, el('div', { cls: 'ib-sign-line', 'aria-hidden': 'true' }), hint]);
    const status = el('span', { cls: 'ib-sign-status', 'aria-live': 'polite' });
    const clear = el('button', { type: 'button', text: 'Borrar y volver a firmar', hidden: true });
    let ctx: CanvasRenderingContext2D | null = null;
    let drawing = false;
    let dirty = false;
    let last: { x: number; y: number } | null = null;
    let timer: number | undefined;
    let seq = 0;
    const fit = (): void => {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width) return;
        const dpr = Math.min(3, window.devicePixelRatio || 1);
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
        ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, rect.width, rect.height);
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#111827';
    };
    const point = (e: PointerEvent): { x: number; y: number } => {
        const rect = canvas.getBoundingClientRect();
        return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const reset = (): void => {
        dirty = false;
        uploads[key] = [];
        values[key] = null;
        hint.hidden = false;
        clear.hidden = true;
        status.textContent = '';
        seq++;
        fit();
        refresh();
    };
    const save = (): void => {
        if (!dirty) return;
        values[key] = ['x'];
        if (BOOT.preview) {
            status.textContent = 'Firma lista';
            refresh();
            return;
        }
        const mine = ++seq;
        const u: Upload = { name: 'firma.png', pending: true };
        uploads[key] = [u];
        status.textContent = 'Guardando la firma…';
        refresh();
        canvas.toBlob((blob) => {
            if (!blob || mine !== seq) return;
            uploadBlob(key, blob, 'firma.png')
                .then((res) => {
                    if (mine !== seq) return;
                    u.pending = false;
                    u.token = res.token;
                    status.textContent = 'Firma lista ✓';
                    setErr(f.id, '');
                    refresh();
                })
                .catch((err: Error) => {
                    if (mine !== seq) return;
                    uploads[key] = [];
                    values[key] = null;
                    status.textContent = '';
                    setErr(f.id, err.message || 'No se pudo guardar la firma.');
                    refresh();
                });
        }, 'image/png');
    };
    canvas.addEventListener('pointerdown', (e) => {
        if (!ctx || canvas.width === 0 || (!dirty && Math.abs(canvas.getBoundingClientRect().width * Math.min(3, window.devicePixelRatio || 1) - canvas.width) > 2)) fit();
        if (!ctx) return;
        e.preventDefault();
        canvas.setPointerCapture(e.pointerId);
        drawing = true;
        last = point(e);
        ctx.beginPath();
        ctx.arc(last.x, last.y, 1.2, 0, Math.PI * 2);
        ctx.fillStyle = '#111827';
        ctx.fill();
        dirty = true;
        hint.hidden = true;
        clear.hidden = false;
        window.clearTimeout(timer);
        kickStamp();
    });
    canvas.addEventListener('pointermove', (e) => {
        if (!drawing || !ctx || !last) return;
        const p = point(e);
        ctx.beginPath();
        ctx.moveTo(last.x, last.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        last = p;
    });
    const end = (): void => {
        if (!drawing) return;
        drawing = false;
        last = null;
        window.clearTimeout(timer);
        timer = window.setTimeout(save, 600);
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    clear.addEventListener('click', reset);
    window.addEventListener('resize', () => {
        if (!dirty) fit();
    });
    requestAnimationFrame(fit);
    return el('div', { cls: 'ib-sign-box' }, [pad, el('div', { cls: 'ib-sign-bar' }, [status, clear])]);
}

/**
 * Ordenar opciones: se arrastran (con el dedo o el mouse) o se mueven con las
 * flechas. Hasta que se toca, no hay respuesta («Dejar este orden» la da).
 */
function rankingControl(f: FieldItem): Control {
    const key = f.key;
    const opts = f.ranking ?? [];
    const labelOf = new Map(opts.map((o) => [o.value, o.label]));
    let order = opts.map((o) => o.value);
    const list = el('ol', { cls: 'ib-rank ib-untouched', 'aria-labelledby': 'l_' + f.id });
    const keep = el('button', { type: 'button', cls: 'ib-rank-keep', text: 'Dejar este orden' });
    const commit = (): void => {
        values[key] = [...order];
        list.classList.remove('ib-untouched');
        keep.hidden = true;
        setErr(f.id, '');
        kickStamp();
        refresh();
    };
    const draw = (focus?: { value: string; dir: 'up' | 'down' }): void => {
        list.textContent = '';
        order.forEach((v, idx) => {
            const up = el('button', { type: 'button', 'aria-label': `Subir «${labelOf.get(v) ?? v}»`, text: '↑', disabled: idx === 0 });
            const down = el('button', { type: 'button', 'aria-label': `Bajar «${labelOf.get(v) ?? v}»`, text: '↓', disabled: idx === order.length - 1 });
            const move = (delta: number, dir: 'up' | 'down'): void => {
                const to = idx + delta;
                if (to < 0 || to >= order.length) return;
                const next = [...order];
                [next[idx], next[to]] = [next[to]!, next[idx]!];
                order = next;
                draw({ value: v, dir });
                commit();
            };
            up.addEventListener('click', () => move(-1, 'up'));
            down.addEventListener('click', () => move(1, 'down'));
            const grip = el('span', { cls: 'ib-rank-grip', 'aria-hidden': 'true', text: '⋮⋮' });
            const li = el('li', { 'data-value': v }, [
                grip,
                el('span', { cls: 'ib-rank-n', text: String(idx + 1) }),
                el('span', { cls: 'ib-rank-label', text: labelOf.get(v) ?? v }),
                el('span', { cls: 'ib-rank-move' }, [up, down]),
            ]);
            // Arrastrar: el renglón sigue al dedo y los demás se reacomodan.
            grip.addEventListener('pointerdown', (e) => startDrag(e, li, v));
            li.querySelector('.ib-rank-label')!.addEventListener('pointerdown', (e) => startDrag(e as PointerEvent, li, v));
            list.appendChild(li);
            if (focus && focus.value === v) {
                const btn = focus.dir === 'up' ? (idx === 0 ? down : up) : idx === order.length - 1 ? up : down;
                btn.focus();
            }
        });
        reportHeight();
    };
    const startDrag = (e: PointerEvent, li: HTMLElement, value: string): void => {
        if (e.button !== 0) return;
        e.preventDefault();
        li.setPointerCapture(e.pointerId);
        li.classList.add('ib-dragging');
        let moved = false;
        const onMove = (ev: PointerEvent): void => {
            const items = Array.from(list.children) as HTMLElement[];
            const from = order.indexOf(value);
            let to = from;
            items.forEach((node, idx) => {
                const r = node.getBoundingClientRect();
                if (ev.clientY > r.top + r.height / 2) to = idx >= from ? idx : idx + 1;
            });
            to = Math.max(0, Math.min(order.length - 1, ev.clientY < (items[0]?.getBoundingClientRect().top ?? 0) ? 0 : to));
            if (to !== from) {
                const next = order.filter((x) => x !== value);
                next.splice(to, 0, value);
                order = next;
                moved = true;
                const ref = (Array.from(list.children) as HTMLElement[]).filter((n) => n !== li)[to] ?? null;
                list.insertBefore(li, ref);
                (Array.from(list.children) as HTMLElement[]).forEach((n, i) => {
                    const num = n.querySelector('.ib-rank-n');
                    if (num) num.textContent = String(i + 1);
                });
            }
        };
        const onUp = (): void => {
            li.removeEventListener('pointermove', onMove);
            li.removeEventListener('pointerup', onUp);
            li.removeEventListener('pointercancel', onUp);
            li.classList.remove('ib-dragging');
            if (moved) {
                draw();
                commit();
            }
        };
        li.addEventListener('pointermove', onMove);
        li.addEventListener('pointerup', onUp);
        li.addEventListener('pointercancel', onUp);
    };
    keep.addEventListener('click', commit);
    draw();
    const box: Control = el('div', { cls: 'ib-rank-box' }, [
        el('p', { cls: 'ib-help', text: 'Arrastra o usa las flechas: lo primero es lo más importante.' }),
        list,
        keep,
    ]);
    box._paint = () => {
        const v = values[key];
        if (Array.isArray(v) && v.length === order.length) {
            order = v.map(String);
            list.classList.remove('ib-untouched');
            keep.hidden = true;
            draw();
        }
    };
    return box;
}

/** Sin tildes ni mayúsculas, para buscar. */
function fold(s: string): string {
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Lista con buscador (una opción o varias), para listas largas de opciones. */
function searchControl(f: FieldItem): Control {
    const key = f.key;
    const multiple = !!f.multiple;
    const opts = f.options ?? [];
    const listId = 'lb_' + f.id;
    const input = el('input', {
        type: 'text',
        id: 'q_' + f.id,
        cls: 'ib-input',
        role: 'combobox',
        'aria-expanded': 'false',
        'aria-controls': listId,
        'aria-autocomplete': 'list',
        autocomplete: 'off',
        placeholder: f.placeholder || (multiple ? 'Escribe para buscar y elegir…' : 'Escribe para buscar…'),
    });
    const list = el('ul', { cls: 'ib-combo-list', id: listId, role: 'listbox', hidden: true, 'aria-multiselectable': multiple ? 'true' : null });
    const chips = el('div', { cls: 'ib-chips', hidden: true });
    let shown: typeof opts = [];
    let active = -1;
    const selected = (): string[] => {
        const v = values[key];
        return multiple ? (Array.isArray(v) ? v.map(String) : []) : typeof v === 'string' && v ? [v] : [];
    };
    const labelOf = (v: string): string => opts.find((o) => o.value === v)?.label ?? v;
    const paintChips = (): void => {
        chips.textContent = '';
        const sel = selected();
        chips.hidden = !multiple || sel.length === 0;
        for (const v of sel) {
            const x = el('button', { type: 'button', 'aria-label': `Quitar «${labelOf(v)}»`, text: '×' });
            x.addEventListener('click', () => {
                values[key] = selected().filter((s) => s !== v);
                paintChips();
                setErr(f.id, '');
                refresh();
            });
            chips.appendChild(el('span', { cls: 'ib-chip' }, [el('span', { text: labelOf(v) }), x]));
        }
    };
    const setActive = (idx: number): void => {
        active = idx;
        Array.from(list.children).forEach((li, i) => li.setAttribute('aria-selected', String(i === idx)));
        const node = list.children[idx] as HTMLElement | undefined;
        if (node) {
            input.setAttribute('aria-activedescendant', node.id);
            node.scrollIntoView({ block: 'nearest' });
        } else input.removeAttribute('aria-activedescendant');
    };
    const close = (): void => {
        list.hidden = true;
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
        active = -1;
        reportHeight();
    };
    const open = (): void => {
        const q = fold(input.value.trim());
        const sel = selected();
        // Con una opción elegida y su nombre escrito, se ven todas otra vez.
        const typed = !multiple && sel.length === 1 && input.value === labelOf(sel[0]!) ? '' : q;
        shown = opts.filter((o) => !typed || fold(o.label).includes(typed)).slice(0, 80);
        list.textContent = '';
        if (shown.length === 0) list.appendChild(el('li', { cls: 'ib-combo-empty', role: 'presentation', text: 'No hay opciones con ese nombre.' }));
        shown.forEach((o, i) => {
            const li = el('li', { id: `${listId}_${i}`, role: 'option', 'aria-selected': 'false', cls: sel.includes(o.value) ? 'ib-chosen' : '', text: o.label });
            li.addEventListener('mousedown', (e) => e.preventDefault());
            li.addEventListener('click', () => choose(o.value));
            list.appendChild(li);
        });
        list.hidden = false;
        input.setAttribute('aria-expanded', 'true');
        active = -1;
        reportHeight();
    };
    const choose = (v: string): void => {
        if (multiple) {
            const sel = selected();
            values[key] = sel.includes(v) ? sel.filter((s) => s !== v) : [...sel, v];
            input.value = '';
            paintChips();
            open();
        } else {
            values[key] = v;
            input.value = labelOf(v);
            close();
        }
        setErr(f.id, '');
        kickStamp();
        refresh();
    };
    input.addEventListener('focus', open);
    input.addEventListener('input', () => {
        if (!multiple && input.value.trim() === '') values[key] = null;
        open();
    });
    input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (list.hidden) open();
            const n = shown.length;
            if (!n) return;
            setActive(e.key === 'ArrowDown' ? (active + 1) % n : (active - 1 + n) % n);
        } else if (e.key === 'Enter') {
            if (!list.hidden && active >= 0 && shown[active]) {
                e.preventDefault();
                choose(shown[active]!.value);
            }
        } else if (e.key === 'Escape') {
            if (!list.hidden) {
                e.preventDefault();
                close();
            }
        }
    });
    input.addEventListener('blur', () => {
        window.setTimeout(() => {
            close();
            // Una opción a medio escribir no queda: vuelve el nombre de la elegida.
            if (!multiple) {
                const sel = selected();
                input.value = sel.length ? labelOf(sel[0]!) : '';
            } else input.value = '';
        }, 120);
    });
    const box: Control = el('div', { cls: 'ib-combo' }, [chips, input, list]);
    box._paint = () => {
        const sel = selected();
        if (!multiple) input.value = sel.length ? labelOf(sel[0]!) : '';
        paintChips();
    };
    return box;
}

/** «Otro»: al elegir esa opción aparece un campo para escribir cuál. */
function withOther(f: FieldItem, ctl: Control): Control {
    if (!f.other) return ctl;
    const o = f.other;
    const input = el('input', { type: 'text', cls: 'ib-input', id: `q_${f.id}_otro`, placeholder: o.placeholder, 'aria-label': o.placeholder, maxlength: 500 });
    input.addEventListener('input', () => {
        values[o.key] = input.value;
        setErr(f.id, '');
    });
    const wrap = el('div', { cls: 'ib-other', hidden: true }, [input]);
    otherEls[f.id] = { wrap, input };
    const box: Control = el('div', { cls: 'ib-with-other' }, [ctl, wrap]);
    box._paint = () => ctl._paint?.();
    return box;
}

/** Matriz: una fila por campo, una columna por respuesta (en el celular, cada fila en su tarjeta). */
function matrixNode(i: MatrixItem): HTMLElement {
    const node = el('div', { cls: 'ib-item ib-matrix-item' });
    const label = el('div', { cls: 'ib-label', id: 'l_' + i.id });
    label.appendChild(recallText(i.label || 'Responde cada fila'));
    if (i.required) label.appendChild(el('span', { cls: 'ib-req', text: '*', 'aria-hidden': 'true' }));
    node.appendChild(label);
    if (i.help) {
        const h = el('div', { cls: 'ib-help' });
        setRecall(h, i.help);
        node.appendChild(h);
    }
    const table = el('table', { cls: 'ib-matrix', 'aria-labelledby': 'l_' + i.id });
    const headRow = el('tr', null, [el('td', { 'aria-hidden': 'true' })]);
    i.columns.forEach((c) => headRow.appendChild(el('th', { scope: 'col', text: c.label })));
    table.appendChild(el('thead', null, [headRow]));
    const body = el('tbody');
    const cells: Array<{ row: MatrixItem['rows'][number]; value: string | number; input: HTMLInputElement; cell: HTMLElement }> = [];
    const sync = (): void =>
        cells.forEach((c) => {
            const v = values[c.row.key];
            const on = Array.isArray(v) ? v.map(String).includes(String(c.value)) : String(v ?? '') === String(c.value);
            c.input.checked = on;
            c.cell.classList.toggle('ib-checked', on);
        });
    i.rows.forEach((row, ri) => {
        const tr = el('tr', null, [el('th', { scope: 'row', text: row.label })]);
        row.values.forEach((value, ci) => {
            const td = el('td');
            if (value === null) {
                td.setAttribute('aria-hidden', 'true');
                tr.appendChild(td);
                return;
            }
            const col = i.columns[ci]?.label ?? String(value);
            const input = el('input', { type: i.multiple ? 'checkbox' : 'radio', name: `m_${i.id}_${ri}`, value: String(value), 'aria-label': `${row.label}: ${col}` });
            const cell = el('label', { cls: 'ib-matrix-cell', 'data-col': col }, [input]);
            input.addEventListener('change', () => {
                if (i.multiple) {
                    const cur = Array.isArray(values[row.key]) ? [...(values[row.key] as Array<string | number>)] : [];
                    const has = cur.map(String).includes(String(value));
                    values[row.key] = input.checked ? (has ? cur : [...cur, value]) : cur.filter((x) => String(x) !== String(value));
                } else values[row.key] = value;
                sync();
                setErr(i.id, '');
                kickStamp();
                refresh();
            });
            cells.push({ row, value, input, cell });
            td.appendChild(cell);
            tr.appendChild(td);
        });
        body.appendChild(tr);
    });
    table.appendChild(body);
    node.appendChild(el('div', { cls: 'ib-matrix-scroll' }, [table]));
    const err = el('div', { cls: 'ib-error', role: 'alert', hidden: true });
    errEls[i.id] = err;
    node.appendChild(err);
    (node as Control)._paint = sync;
    return node;
}

function choices(f: FieldItem, multiple: boolean): Control {
    const key = f.key;
    const id = 'q_' + f.id;
    const style = f.choice_style ?? view()?.choice_style ?? 'list';
    const cols = style === 'buttons' ? 1 : Math.max(1, Math.min(4, f.columns ?? view()?.choice_columns ?? 1));
    const group: Control = el('div', {
        cls: `ib-choices ib-choices-${style}${cols > 1 ? ` ib-cols-${cols}` : ''}`,
        role: multiple ? 'group' : 'radiogroup',
        'aria-labelledby': 'l_' + f.id,
    });
    const labels: HTMLLabelElement[] = [];
    const inputs: HTMLInputElement[] = [];
    const sync = (): void => labels.forEach((l, i) => l.classList.toggle('ib-checked', inputs[i]!.checked));
    (f.options ?? []).forEach((o, idx) => {
        const inp = el('input', { type: multiple ? 'checkbox' : 'radio', name: id, value: o.value, id: `${id}_${idx}`, cls: 'ib-choice-input' });
        inp.addEventListener('change', () => {
            if (multiple) {
                let cur = Array.isArray(values[key]) ? [...(values[key] as string[])] : [];
                if (inp.checked) {
                    if (!cur.includes(o.value)) cur.push(o.value);
                } else cur = cur.filter((v) => v !== o.value);
                values[key] = cur;
            } else values[key] = o.value;
            sync();
            setErr(f.id, '');
            refresh();
        });
        const img =
            style === 'cards' && o.image_url
                ? el('span', { cls: 'ib-choice-img' }, [el('img', { src: o.image_url, alt: '', loading: 'lazy', decoding: 'async' })])
                : null;
        const lab = el('label', { cls: 'ib-choice', for: `${id}_${idx}` }, [inp, img, el('span', { cls: 'ib-choice-label', text: o.label })]);
        labels.push(lab);
        inputs.push(inp);
        group.appendChild(lab);
    });
    group._paint = sync;
    return group;
}

function filesControl(f: FieldItem, id: string): Control {
    const key = f.key;
    const cfg = f.config || {};
    const maxFiles = Math.max(1, Math.min(10, cfg.max_files || 10));
    uploads[key] = [];
    const picker = el('input', { type: 'file', id, multiple: maxFiles > 1, hidden: true, accept: cfg.accept || null });
    const drop = el('div', { cls: 'ib-drop', role: 'button', tabindex: '0', text: `Elige ${maxFiles > 1 ? 'archivos' : 'un archivo'} para subir` });
    const mb = Math.max(1, Math.round((meta?.max_upload_bytes ?? 0) / (1024 * 1024)));
    const limits = el('p', {
        cls: 'ib-help',
        text: `${maxFiles > 1 ? `Hasta ${maxFiles} archivos` : 'Un archivo'} de hasta ${mb} MB${cfg.accept_label ? ` · ${cfg.accept_label}` : ''}.`,
    });
    const ul = el('ul');
    const render = (): void => {
        ul.textContent = '';
        (uploads[key] ?? []).forEach((u, idx) => {
            const rm = el('button', { type: 'button', text: u.pending ? 'Subiendo…' : 'Quitar', disabled: u.pending });
            rm.addEventListener('click', () => {
                uploads[key]!.splice(idx, 1);
                render();
            });
            ul.appendChild(el('li', null, [el('span', { text: u.name }), rm]));
        });
        values[key] = (uploads[key] ?? []).filter((u) => !u.pending).length ? ['x'] : null;
        refresh();
    };
    const open = (): void => {
        if (!BOOT.preview) picker.click();
    };
    drop.addEventListener('click', open);
    drop.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            open();
        }
    });
    picker.addEventListener('change', () => {
        const chosen = Array.from(picker.files ?? []);
        picker.value = '';
        for (const file of chosen.slice(0, Math.max(0, maxFiles - (uploads[key]?.length ?? 0)))) {
            if (file.size > (meta?.max_upload_bytes ?? 0)) {
                setErr(f.id, `El archivo «${file.name}» es demasiado grande.`);
                continue;
            }
            const u: Upload = { name: file.name, pending: true };
            uploads[key]!.push(u);
            render();
            uploadBlob(key, file, file.name)
                .then((res) => {
                    u.pending = false;
                    u.token = res.token;
                    u.name = res.name || u.name;
                    render();
                    setErr(f.id, '');
                })
                .catch((err: Error) => {
                    uploads[key] = (uploads[key] ?? []).filter((x) => x !== u);
                    render();
                    setErr(f.id, err.message || 'No se pudo subir el archivo.');
                });
        }
    });
    // v0.1.360 — al actualizar: lo que ya tiene (si sube otros, los reemplazan).
    const current = editing() ? (editFiles[key] ?? []) : [];
    const had = current.length
        ? el('p', { cls: 'ib-help ib-files-current', 'data-testid': 'form-files-current', text: `Ya tienes: ${current.join(', ')}. Si subes otros, reemplazan a éstos.` })
        : null;
    return el('div', { cls: 'ib-files' }, [had, drop, limits, picker, ul]);
}

function prefill(controls: Record<string, Control>): void {
    // v0.1.360 — al actualizar, manda lo que tiene el registro (no la dirección).
    if (!meta?.allow_prefill || BOOT.preview || editMode()) return;
    const params = new URLSearchParams(location.search);
    for (const f of fields()) {
        if (!params.has(f.slug)) continue;
        const raw = params.get(f.slug) ?? '';
        const c = controls[f.id];
        // v0.1.355 — las formas propias se completan por su valor.
        if (f.display === 'yes_no') {
            values[f.key] = /^(1|true|si|sí|yes)$/i.test(raw) ? true : /^(0|false|no)$/i.test(raw) ? false : null;
            c?._paint?.();
            continue;
        }
        if (f.display === 'scale' || f.display === 'slider') {
            const n = parseNumber(raw);
            values[f.key] = n !== null && !Number.isNaN(n) ? n : null;
            c?._paint?.();
            continue;
        }
        if (f.display === 'ranking' || f.display === 'signature') continue;
        const kind = f.field_type === 'team' ? (f.multiple ? 'multi_select' : 'select') : f.field_type;
        switch (kind) {
            case 'multi_select': {
                const vals = raw
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);
                values[f.key] = vals;
                c?.querySelectorAll('input').forEach((i) => (i.checked = vals.includes(i.value)));
                c?._paint?.();
                break;
            }
            case 'checkbox': {
                const on = /^(1|true|si|sí|yes)$/i.test(raw);
                values[f.key] = on;
                const cb = c?.querySelector('input');
                if (cb) cb.checked = on;
                break;
            }
            case 'select': {
                values[f.key] = raw;
                const sel = c instanceof HTMLSelectElement ? c : c?.querySelector('select');
                if (sel) sel.value = raw;
                else c?.querySelectorAll('input').forEach((i) => (i.checked = i.value === raw));
                (c as Control | undefined)?._paint?.();
                break;
            }
            case 'rating':
                values[f.key] = Number(raw) || null;
                c?._paint?.();
                break;
            case 'file':
                break;
            case 'number':
            case 'currency':
            case 'percent': {
                values[f.key] = parseNumber(raw);
                const inp = c instanceof HTMLInputElement ? c : c?.querySelector('input');
                if (inp) inp.value = raw;
                break;
            }
            default:
                values[f.key] = raw;
                if (c instanceof HTMLInputElement || c instanceof HTMLTextAreaElement) c.value = raw;
        }
    }
    // v0.1.355 — una fila de una matriz, por su campo: `?atencion=bueno`.
    for (const m of (meta.items ?? []).filter((i): i is MatrixItem => i.type === 'matrix')) {
        for (const row of m.rows) {
            if (!params.has(row.slug)) continue;
            const raw = (params.get(row.slug) ?? '').trim().toLowerCase();
            const pick = (txt: string): string | number | null => {
                const idx = row.values.findIndex((v, ci) => v !== null && (String(v).toLowerCase() === txt || (m.columns[ci]?.label ?? '').toLowerCase() === txt));
                return idx >= 0 ? row.values[idx]! : null;
            };
            if (m.multiple) values[row.key] = raw.split(',').map((t) => pick(t.trim())).filter((v) => v !== null);
            else values[row.key] = pick(raw);
        }
        controls[m.id]?._paint?.();
    }
}

// ───────────────────────────── Ítems ─────────────────────────────

function pvTag(text: string): HTMLElement {
    return el('span', { cls: 'ib-pv-tag', text });
}

/**
 * v0.1.377 — En la vista previa del constructor TODO lo que se ve se puede
 * tocar: preguntas, y también el logo, el título, la descripción, el botón, el
 * avance, la franja… (ids que empiezan con `@`). Al pasar el mouse se ve su
 * nombre, así queda claro qué se edita.
 */
function previewable(node: HTMLElement, id: string, label?: string): void {
    if (!BOOT.preview) return;
    node.classList.add('ib-pv-item');
    if (label) node.setAttribute('data-pv-label', label);
    if (id === selectedId) node.classList.add('ib-selected');
    node.addEventListener(
        'click',
        (e) => {
            e.preventDefault();
            parent.postMessage({ type: 'imb-form-select', id }, location.origin);
        },
        true,
    );
}

// ─────────────── v0.1.407 — Mover y cambiar el ancho arrastrando ───────────────
//
// Sólo en la vista previa del constructor. La página no cambia nada: avisa a la
// app qué se soltó dónde (`imb-form-move` / `imb-form-width`) y la app lo guarda
// en el formulario (con «deshacer») y vuelve a mandar la vista previa.

const PV_WIDTHS: ReadonlyArray<{ width: 'third' | 'half' | 'two_thirds' | 'full'; span: number; label: string }> = [
    { width: 'third', span: 2, label: 'Un tercio' },
    { width: 'half', span: 3, label: 'Mitad' },
    { width: 'two_thirds', span: 4, label: 'Dos tercios' },
    { width: 'full', span: 6, label: 'Ancho completo' },
];

const PV_ARRANGE_CSS = `
.ib-pv-move{position:absolute;top:-6px;right:10px;transform:translateY(-50%);z-index:8;display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 8px 0 6px;border:0;border-radius:999px;background:var(--ib-pv,#6366f1);color:#fff;font:600 10.5px/1 system-ui,-apple-system,sans-serif;letter-spacing:0;text-transform:none;cursor:grab;touch-action:none;opacity:0;box-shadow:0 1px 3px rgba(0,0,0,.18)}
.ib-pv-move svg{width:11px;height:11px;flex:none}
.ib-pv-item:hover>.ib-pv-move,.ib-pv-item.ib-selected>.ib-pv-move,.ib-pv-move:focus-visible{opacity:1}
.ib-pv-move:focus-visible{outline:2px solid var(--ib-text);outline-offset:2px}
.ib-pv-size{position:absolute;top:0;bottom:0;right:-13px;width:14px;z-index:8;cursor:ew-resize;touch-action:none;opacity:0}
.ib-pv-size::before{content:'';position:absolute;top:50%;left:5px;width:4px;height:min(36px,70%);transform:translateY(-50%);border-radius:4px;background:var(--ib-pv,#6366f1);box-shadow:0 0 0 2px var(--ib-card)}
.ib-pv-item:hover>.ib-pv-size,.ib-pv-item.ib-selected>.ib-pv-size,.ib-pv-sizing>.ib-pv-size{opacity:1}
.ib-pv-size:focus{outline:none}
.ib-pv-sizing{outline:2px solid var(--ib-accent)!important}
.ib-pv-width{position:absolute;top:50%;right:6px;transform:translateY(-50%);z-index:9;padding:3px 8px;border-radius:6px;background:var(--ib-text);color:var(--ib-card);font:600 11px/1.3 system-ui,-apple-system,sans-serif;white-space:nowrap;pointer-events:none}
.ib-pv-dragging{opacity:.35}
.ib-pv-drop{position:fixed;z-index:60;border-radius:3px;background:var(--ib-pv,#6366f1);pointer-events:none;box-shadow:0 0 0 2px var(--ib-card)}
body.ib-pv-busy,body.ib-pv-busy *{user-select:none!important;-webkit-user-select:none!important}
body.ib-pv-grabbing,body.ib-pv-grabbing *{cursor:grabbing!important}
body.ib-pv-resizing,body.ib-pv-resizing *{cursor:ew-resize!important}
@media (max-width:560px){.ib-pv-size{display:none}}
@media (hover:none){.ib-pv-item.ib-selected>.ib-pv-move{height:26px;padding:0 10px 0 8px;font-size:12px}}
`;

function pvStyles(): void {
    if (document.getElementById('ib-pv-arrange')) return;
    const st = document.createElement('style');
    st.id = 'ib-pv-arrange';
    st.textContent = PV_ARRANGE_CSS;
    document.head.appendChild(st);
}

/** Seis puntos: lo que se agarra. */
function gripIcon(): SVGSVGElement {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 12 12');
    svg.setAttribute('aria-hidden', 'true');
    for (const [cx, cy] of [[4, 2.5], [8, 2.5], [4, 6], [8, 6], [4, 9.5], [8, 9.5]] as const) {
        const c = document.createElementNS(ns, 'circle');
        c.setAttribute('cx', String(cx));
        c.setAttribute('cy', String(cy));
        c.setAttribute('r', '1.15');
        c.setAttribute('fill', 'currentColor');
        svg.appendChild(c);
    }
    return svg;
}

function pvArrange(node: HTMLElement, i: Item): void {
    if (!BOOT.preview) return;
    pvStyles();
    node.setAttribute('data-pv-id', i.id);
    const move = el('button', { type: 'button', cls: 'ib-pv-move', 'aria-label': 'Mover: arrastra o usa las flechas', title: 'Arrastra para mover (o elige y usa ↑ ↓)', 'data-testid': 'form-pv-move' });
    move.appendChild(gripIcon());
    move.appendChild(document.createTextNode('Mover'));
    move.addEventListener('pointerdown', (e) => pvStartMove(e, move, node, i.id));
    // Con el teclado: ↑ ↓ mueven una posición.
    move.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        const nodes = pvNodes(null);
        const k = nodes.indexOf(node);
        const other = nodes[k + (e.key === 'ArrowUp' ? -1 : 1)];
        const otherId = other?.getAttribute('data-pv-id');
        if (otherId) parent.postMessage({ type: 'imb-form-move', id: i.id, target: otherId, place: e.key === 'ArrowUp' ? 'before' : 'after' }, location.origin);
    });
    node.appendChild(move);
    const sized = (i.type === 'field' || i.type === 'image') && !chatMode() && !conversational();
    if (sized) {
        const grip = el('div', { cls: 'ib-pv-size', title: 'Arrastra para cambiar el ancho', 'data-testid': 'form-pv-size' });
        grip.addEventListener('pointerdown', (e) => pvStartSize(e, grip, node, i.id, (i as FieldItem | ImageItem).width ?? 'full'));
        node.appendChild(grip);
    }
}

/** Las preguntas que se ven ahora (la página actual), en orden. */
function pvNodes(except: HTMLElement | null): HTMLElement[] {
    return Array.from(document.querySelectorAll<HTMLElement>('[data-pv-id]')).filter((n) => n !== except && n.offsetParent !== null);
}

interface PvDrop {
    target: string;
    place: 'before' | 'after';
    rect: DOMRect;
    across: boolean;
}

/** Dónde caería: la pregunta más cercana al puntero, y de qué lado. */
function pvDropAt(x: number, y: number, dragged: HTMLElement): PvDrop | null {
    let best: { n: HTMLElement; r: DOMRect; d: number } | null = null;
    for (const n of pvNodes(dragged)) {
        const r = n.getBoundingClientRect();
        const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
        const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
        const d = dx * dx + dy * dy * 4;
        if (!best || d < best.d) best = { n, r, d };
    }
    if (!best) return null;
    const grid = best.n.parentElement?.getBoundingClientRect();
    // Lado a lado (mitad, tercio): se decide por izquierda/derecha; a lo ancho, por arriba/abajo.
    const across = !!grid && best.r.width < grid.width * 0.9;
    const before = across ? x < best.r.left + best.r.width / 2 : y < best.r.top + best.r.height / 2;
    return { target: best.n.getAttribute('data-pv-id')!, place: before ? 'before' : 'after', rect: best.r, across };
}

function pvPaintDrop(line: HTMLElement, drop: PvDrop | null): void {
    if (!drop) {
        line.hidden = true;
        return;
    }
    line.hidden = false;
    const r = drop.rect;
    if (drop.across) {
        line.style.width = '4px';
        line.style.height = `${r.height}px`;
        line.style.top = `${r.top}px`;
        line.style.left = `${(drop.place === 'before' ? r.left - 8 : r.right + 8) - 2}px`;
    } else {
        line.style.height = '4px';
        line.style.width = `${r.width}px`;
        line.style.left = `${r.left}px`;
        line.style.top = `${(drop.place === 'before' ? r.top - 8 : r.bottom + 8) - 2}px`;
    }
}

function pvStartMove(e: PointerEvent, handle: HTMLElement, node: HTMLElement, id: string): void {
    if (e.button !== 0) return;
    e.preventDefault();
    // El foco a la vista previa: así Escape (cancelar) llega aquí y no al editor.
    handle.focus({ preventScroll: true });
    try {
        handle.setPointerCapture(e.pointerId);
    } catch {
        // nada
    }
    const sx = e.clientX;
    const sy = e.clientY;
    let x = sx;
    let y = sy;
    let active = false;
    let drop: PvDrop | null = null;
    let raf = 0;
    const line = el('div', { cls: 'ib-pv-drop', hidden: true, 'data-testid': 'form-pv-drop' });
    document.body.appendChild(line);
    // Cerca del borde de arriba o de abajo, la vista previa se desplaza sola.
    const tick = (): void => {
        const edge = 56;
        const dy = y < edge ? -Math.ceil((edge - y) / 4) : y > window.innerHeight - edge ? Math.ceil((y - (window.innerHeight - edge)) / 4) : 0;
        if (dy) {
            window.scrollBy(0, dy);
            drop = pvDropAt(x, y, node);
            pvPaintDrop(line, drop);
        }
        raf = requestAnimationFrame(tick);
    };
    const onMove = (ev: PointerEvent): void => {
        x = ev.clientX;
        y = ev.clientY;
        if (!active) {
            if (Math.hypot(x - sx, y - sy) < 4) return;
            active = true;
            node.classList.add('ib-pv-dragging');
            document.body.classList.add('ib-pv-busy', 'ib-pv-grabbing');
            raf = requestAnimationFrame(tick);
        }
        drop = pvDropAt(x, y, node);
        pvPaintDrop(line, drop);
    };
    const finish = (commit: boolean): void => {
        cancelAnimationFrame(raf);
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
        handle.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('keydown', onKey, true);
        node.classList.remove('ib-pv-dragging');
        document.body.classList.remove('ib-pv-busy', 'ib-pv-grabbing');
        line.remove();
        if (commit && active && drop) parent.postMessage({ type: 'imb-form-move', id, target: drop.target, place: drop.place }, location.origin);
    };
    const onUp = (): void => finish(true);
    const onCancel = (): void => finish(false);
    const onKey = (ev: KeyboardEvent): void => {
        if (ev.key !== 'Escape') return;
        ev.preventDefault();
        ev.stopPropagation();
        finish(false);
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, true);
}

function pvStartSize(e: PointerEvent, grip: HTMLElement, node: HTMLElement, id: string, from: string): void {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const grid = node.parentElement;
    if (!grid) return;
    grip.setAttribute('tabindex', '-1');
    grip.focus({ preventScroll: true });
    try {
        grip.setPointerCapture(e.pointerId);
    } catch {
        // nada
    }
    const g = grid.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 16;
    const col = (g.width - gap * 5) / 6;
    const left = node.getBoundingClientRect().left;
    let chosen = from;
    const badge = el('div', { cls: 'ib-pv-width', 'data-testid': 'form-pv-width' });
    node.appendChild(badge);
    node.classList.add('ib-pv-sizing');
    document.body.classList.add('ib-pv-busy', 'ib-pv-resizing');
    const paint = (w: string): void => {
        for (const o of PV_WIDTHS) node.classList.toggle(`ib-w-${o.width}`, o.width === w);
        badge.textContent = PV_WIDTHS.find((o) => o.width === w)?.label ?? '';
    };
    paint(from);
    const onMove = (ev: PointerEvent): void => {
        const span = (ev.clientX - left + gap) / (col + gap);
        let best = PV_WIDTHS[PV_WIDTHS.length - 1]!;
        for (const o of PV_WIDTHS) if (Math.abs(o.span - span) < Math.abs(best.span - span)) best = o;
        if (best.width !== chosen) {
            chosen = best.width;
            paint(chosen);
        }
    };
    const finish = (commit: boolean): void => {
        grip.removeEventListener('pointermove', onMove);
        grip.removeEventListener('pointerup', onUp);
        grip.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('keydown', onKey, true);
        badge.remove();
        node.classList.remove('ib-pv-sizing');
        document.body.classList.remove('ib-pv-busy', 'ib-pv-resizing');
        if (!commit) paint(from);
        if (commit && chosen !== from) parent.postMessage({ type: 'imb-form-width', id, width: chosen }, location.origin);
    };
    const onUp = (): void => finish(true);
    const onCancel = (): void => finish(false);
    const onKey = (ev: KeyboardEvent): void => {
        if (ev.key !== 'Escape') return;
        ev.preventDefault();
        ev.stopPropagation();
        finish(false);
    };
    grip.addEventListener('pointermove', onMove);
    grip.addEventListener('pointerup', onUp);
    grip.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKey, true);
}

function fieldNode(i: FieldItem, controls: Record<string, Control>): HTMLElement {
    // En el chat la pregunta va en su burbuja (nunca dentro del campo).
    const float = view()?.label_position === 'floating' && FLOAT_TYPES.has(i.field_type) && !i.hide_label && !chatMode();
    const c = control(i, float);
    controls[i.id] = c;
    const node = el('div', { cls: `ib-item ib-field ib-type-${i.field_type} ib-show-${i.display} ib-w-${i.width ?? 'full'}${float ? ' ib-float' : ''}` });
    const err = el('div', { cls: 'ib-error', role: 'alert', hidden: true });
    errEls[i.id] = err;
    let label: HTMLElement | null = null;
    if (i.field_type !== 'checkbox' || i.display === 'yes_no') {
        const own = i.display === 'scale' || i.display === 'yes_no' || i.display === 'ranking' || i.display === 'signature';
        const labelFor = i.display === 'search' || i.display === 'slider';
        const isGroup =
            own ||
            (!labelFor &&
                ((i.field_type === 'select' && i.display !== 'dropdown') ||
                    i.field_type === 'multi_select' ||
                    i.field_type === 'rating' ||
                    (i.field_type === 'team' && i.display !== 'dropdown')));
        label = isGroup ? el('div', { cls: 'ib-label', id: 'l_' + i.id }) : el('label', { cls: 'ib-label', for: 'q_' + i.id, id: 'l_' + i.id });
        label.appendChild(recallText(i.label));
        if (i.required) label.appendChild(el('span', { cls: 'ib-req', text: '*', 'aria-hidden': 'true' }));
        if (i.hide_label) label.classList.add('ib-sr');
    }
    const help = i.help ? el('div', { cls: 'ib-help' }) : null;
    if (help) setRecall(help, i.help);
    if (float && label) {
        node.appendChild(el('div', { cls: 'ib-control' }, [c, label]));
        if (help) node.appendChild(help);
    } else {
        if (label) node.appendChild(label);
        if (help) node.appendChild(help);
        node.appendChild(el('div', { cls: 'ib-control' }, [c]));
    }
    node.appendChild(err);
    if (BOOT.preview && i.hidden) {
        node.style.opacity = '.55';
        node.insertBefore(pvTag('Oculta · se completa desde la dirección'), node.firstChild);
    }
    return node;
}

function imageNode(i: ImageItem): HTMLElement {
    const node = el('figure', { cls: `ib-item ib-image ib-w-${i.width}` });
    if (i.url) {
        const img = el('img', { src: i.url, alt: i.alt || '', loading: 'lazy', decoding: 'async' });
        if (i.max_height) img.style.maxHeight = `${i.max_height}px`;
        node.appendChild(img);
    } else if (BOOT.preview) {
        node.appendChild(el('div', { cls: 'ib-pv-empty', text: 'Elige una imagen en el panel de la derecha.' }));
    }
    if (i.caption) {
        const cap = el('figcaption');
        setRecall(cap, i.caption);
        node.appendChild(cap);
    }
    return node;
}

function itemNode(i: Item, controls: Record<string, Control>): HTMLElement {
    let node: HTMLElement;
    if (i.type === 'heading') {
        node = el('div', { cls: 'ib-item ib-heading' });
        setRecall(node, i.text);
    }
    else if (i.type === 'text') {
        node = paragraphs(i.text, 'ib-item ib-text');
    } else if (i.type === 'image') node = imageNode(i);
    else if (i.type === 'matrix') {
        node = matrixNode(i);
        controls[i.id] = node as Control;
    } else node = fieldNode(i as FieldItem, controls);
    if (BOOT.preview && i.show_if) node.insertBefore(pvTag('Condicional · sólo aparece si se cumple su condición'), node.firstChild);
    const kindLabel: Record<string, string> = { heading: 'Título de sección', text: 'Texto', image: 'Imagen', matrix: 'Matriz' };
    previewable(node, i.id, kindLabel[i.type] ?? 'Pregunta');
    pvArrange(node, i);
    // v0.1.358 — para saber en qué pregunta lo dejó (estadísticas).
    if (i.type === 'field' || i.type === 'matrix') node.setAttribute('data-q', i.id);
    itemEls[i.id] = node;
    return node;
}

// ───────────────────────────── Pantalla ─────────────────────────────

function refresh(): void {
    dirty();
    persistLocal();
    paintRecall();
    for (const i of meta?.items ?? []) {
        const n = itemEls[i.id];
        if (!n) continue;
        // En la vista previa se ve todo (atenuado lo condicional y lo oculto).
        n.hidden = BOOT.preview ? false : i.type === 'field' && i.hidden ? true : !visible(i);
        // v0.1.355 — el «Otro» aparece al elegir esa opción.
        if (i.type === 'field' && i.other && otherEls[i.id]) {
            const { wrap, input } = otherEls[i.id]!;
            const on = choseOther(i);
            const opened = on && wrap.hidden;
            wrap.hidden = !on;
            if (opened && !BOOT.preview) input.focus();
        }
    }
    if (paged()) paintPages();
    paintPayTotal();
    reportHeight();
}

/** v0.1.361 — Cuánto se va a cobrar con lo respondido hasta ahora (el servidor lo vuelve a calcular). */
function payAmountNow(): number {
    const p = meta?.payment;
    if (!p) return 0;
    const out = formPaymentAmount(p, { calcs: flow().calcs, fieldValue: p.field_id !== null ? values[String(p.field_id)] : undefined });
    return 'amount' in out ? out.amount : 0;
}

function paintPayTotal(): void {
    if (!payTotalEl || !meta?.payment) return;
    const amount = payAmountNow();
    // En la vista previa del constructor se ve siempre (un clic ahí elige la pregunta, no la responde).
    payTotalEl.hidden = amount <= 0 && !BOOT.preview;
    payTotalEl.querySelector('strong')!.textContent = amount > 0 ? `${fmtNum(amount)} ${meta.payment.currency}` : '—';
}

/** v0.1.361 — El total y el botón para pagar (en la pantalla de gracias). */
function payNodes(pay: { url: string; amount: number; currency: string; button_label: string }): HTMLElement[] {
    const link = el('a', { cls: 'ib-btn ib-btn-primary ib-pay-btn', href: pay.url, rel: 'noopener', 'data-testid': 'form-pay-go', text: pay.button_label || 'Ir a pagar' });
    // Insertado en otro sitio, el pago se abre en una pestaña nueva (los checkouts no se dejan abrir dentro de un marco).
    if (embedded) link.setAttribute('target', '_blank');
    return [
        el('p', { cls: 'ib-pay-total', 'data-testid': 'form-pay-amount' }, [document.createTextNode('Total a pagar: '), el('strong', { text: `${fmtNum(pay.amount)} ${pay.currency}` })]),
        link,
    ];
}

function paintPages(): void {
    const vis = visiblePages();
    // La página actual dejó de aplicar (cambió una respuesta anterior): a la siguiente que sí.
    if (vis.length && !vis.includes(current)) {
        const next = vis.filter((i) => i > current)[0];
        current = next ?? vis[vis.length - 1]!;
    }
    pageEls.forEach((n, idx) => (n.hidden = idx !== current));
    const pos = Math.max(0, vis.indexOf(current)) + 1;
    const total = Math.max(1, vis.length);
    if (stepsLabel) stepsLabel.textContent = conversational() ? `Pregunta ${pos} de ${total}` : `Paso ${pos} de ${total}`;
    if (barEl) barEl.style.width = `${Math.round((pos / total) * 100)}%`;
    if (dotsEl) {
        dotsEl.textContent = '';
        for (let k = 1; k <= total; k++) dotsEl.appendChild(el('span', { cls: k <= pos ? 'ib-on' : '' }));
    }
    paintChatLog(vis);
    const last = isLastPage();
    // En el chat se vuelve tocando una respuesta de arriba.
    if (prevBtn) prevBtn.hidden = pos <= 1 || chatMode();
    if (nextBtn) nextBtn.hidden = last;
    if (submitBtn) submitBtn.hidden = !last;
    if (captchaBox) captchaBox.hidden = !last;
    if (consentBox) consentBox.hidden = !last;
    if (planBox) planBox.hidden = !last;
    if (last) mountCaptcha();
}

function goToPage(idx: number, focus = true): void {
    const forward = idx > current;
    current = idx;
    paintPages();
    if (startedAt) trackStep();
    persistLocal();
    if (alertBox) alertBox.hidden = true;
    if (chatMode()) {
        chatReveal(forward && focus);
        reportHeight();
        return;
    }
    if (focus) {
        const target = stepsLabel?.parentElement?.parentElement ?? root;
        try {
            target?.scrollIntoView({ behavior: smoothScroll(), block: 'start' });
        } catch {
            target?.scrollIntoView();
        }
        focusCurrent();
    }
    reportHeight();
}

// ───────────────────────────── Chat (v0.1.395) ─────────────────────────────

let chatLog: HTMLElement | null = null;
let chatTimer = 0;

/** La respuesta de una pregunta como la lee la persona (en su burbuja). */
function chatAnswer(i: Item): string {
    if (!meta) return '';
    if (i.type === 'matrix') {
        return i.rows
            .map((r) => {
                const t = formAnswerText(meta!.items as never, r.key, values, fmtNum);
                return t ? `${r.label}: ${t}` : '';
            })
            .filter(Boolean)
            .join('\n');
    }
    if (i.type !== 'field') return '';
    if (i.field_type === 'file') return (uploads[i.key] ?? []).map((u) => u.name).join(', ');
    if (i.display === 'signature') return empty(values[i.key]) ? '' : 'Firmado ✓';
    let text = formAnswerText(meta.items as never, i.key, values, fmtNum);
    if (i.other && choseOther(i)) {
        const o = values[i.other.key];
        if (typeof o === 'string' && o.trim()) text = `${text}: ${o.trim()}`;
    }
    return text;
}

function chatBubble(text: string, cls = 'ib-chat-bot'): HTMLElement {
    return el('div', { cls, text });
}

/**
 * Lo ya respondido, arriba: cada pregunta en una burbuja y su respuesta en
 * otra. Tocar una respuesta vuelve a esa pregunta (como «Anterior»).
 */
function paintChatLog(vis: number[]): void {
    if (!chatLog || !meta) return;
    chatLog.textContent = '';
    const before = vis.filter((i) => i < current);
    for (const vi of before) {
        for (const it of pages[vi]!.items) {
            if (!BOOT.preview && !visible(it)) continue;
            if (it.type === 'heading' || it.type === 'text') {
                const t = recall(it.text).trim();
                if (t) chatLog.appendChild(chatBubble(t));
                continue;
            }
            if (it.type !== 'field' && it.type !== 'matrix') continue;
            if (it.type === 'field' && it.hidden) continue;
            chatLog.appendChild(chatBubble(recall(it.label)));
            const answer = chatAnswer(it);
            const me = el('button', { type: 'button', cls: answer ? 'ib-chat-me' : 'ib-chat-me ib-chat-empty', text: answer || 'Sin responder' });
            me.setAttribute('aria-label', `Cambiar tu respuesta a «${recall(it.label)}»: ${answer || 'sin responder'}`);
            me.setAttribute('data-testid', 'form-chat-answer');
            me.addEventListener('click', () => {
                if (!BOOT.preview) goToPage(vi);
            });
            chatLog.appendChild(me);
        }
    }
    chatLog.hidden = chatLog.childElementCount === 0;
}

/** La pregunta nueva aparece después de «escribiendo…» (salvo con «reducir movimiento»). */
function chatReveal(typing: boolean): void {
    const box = pageEls[current];
    window.clearTimeout(chatTimer);
    pageEls.forEach((n) => n.classList.remove('ib-chat-typing'));
    const finish = (): void => {
        box?.classList.remove('ib-chat-typing');
        try {
            window.scrollTo({ top: document.documentElement.scrollHeight, behavior: smoothScroll() });
        } catch {
            window.scrollTo(0, document.documentElement.scrollHeight);
        }
        focusCurrent();
        reportHeight();
    };
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!typing || reduced || BOOT.preview || !box) return finish();
    box.classList.add('ib-chat-typing');
    chatTimer = window.setTimeout(finish, 520);
}

/**
 * Lleva el foco a lo que se está viendo: el «Paso 2 de 3» (lo anuncian los
 * lectores de pantalla) o el título de la página. v0.1.357 — con una
 * pregunta por pantalla, en una compu, directo a la respuesta (en el celular
 * no: abriría el teclado sin que la persona lo pida).
 */
function focusCurrent(): void {
    const box = pageEls[current];
    const answer =
        conversational() && matchMedia('(hover: hover) and (pointer: fine)').matches
            ? box?.querySelector<HTMLElement>('input:not([type=hidden]):not([type=radio]):not([type=checkbox]), textarea, select')
            : null;
    const title = box?.querySelector<HTMLElement>('.ib-page-title');
    (answer ?? stepsLabel ?? title)?.focus({ preventScroll: true });
}

function primaryButton(text: string, type: 'submit' | 'button'): HTMLButtonElement {
    const b = el('button', { type, cls: 'ib-btn ib-btn-primary' });
    b.appendChild(document.createTextNode(text));
    const ic = icon(view()?.button_icon ?? 'none');
    if (ic) b.appendChild(ic);
    return b;
}

function shell(): HTMLElement {
    const v = view();
    const card = el('div', { cls: 'ib-card' });
    if (v?.cover) {
        const cover = el('div', { cls: 'ib-cover', role: 'presentation' });
        previewable(cover, '@cover', 'Portada');
        card.appendChild(cover);
    } else if (v?.band ?? true) {
        const band = el('div', { cls: 'ib-band' });
        previewable(band, '@band', 'Franja de color');
        card.appendChild(band);
    }
    if (BOOT.preview && selectedId === '@card') card.classList.add('ib-pv-sel');
    root = el('div', { cls: 'ib-inner', id: 'root' });
    card.appendChild(root);
    const main = el('main', { cls: 'ib-wrap' }, [card]);
    // v0.1.375 — el aviso de cookies de medición (sólo con las etiquetas cargadas).
    if (directTags?.notice) main.appendChild(el('p', { cls: 'ib-pixels-note', 'data-testid': 'form-pixels-note', text: directTags.notice }));
    const kids: HTMLElement[] = [];
    if (v?.split) {
        const media = el('aside', { cls: 'ib-split-media', 'aria-hidden': v.split.headline ? null : 'true' });
        if (v.split.headline) media.appendChild(el('div', { cls: 'ib-split-headline', text: v.split.headline }));
        kids.push(media);
    }
    kids.push(main);
    const shellEl = el('div', { cls: BOOT.preview && selectedId === '@page' ? 'ib-shell ib-pv-sel-page' : 'ib-shell' }, kids);
    return shellEl;
}

function applyBodyClasses(): void {
    const v = view();
    const cls = ['ib-body', ...(v?.classes ?? [])];
    if (conversational()) cls.push('ib-layout-conv');
    if (chatMode()) cls.push('ib-layout-chat');
    // Insertado de verdad, o la vista previa «En tu sitio» del constructor.
    const asEmbed = (embedded && !BOOT.preview) || (BOOT.preview && previewEmbed);
    if (asEmbed) cls.push('ib-embedded');
    if (asEmbed && inWidget) cls.push('ib-in-widget');
    const bare = DEMO_STYLE === 'bare' ? true : DEMO_STYLE === 'card' ? false : !!v?.embed_bare;
    if (asEmbed && bare && !inPopup) cls.push('ib-embed-bare');
    else if (asEmbed && v?.embed_background) cls.push('ib-embed-bg');
    // v0.1.407 — en el editor, el fondo de trabajo se ve siempre (publicado, sólo si se eligió publicarlo).
    if (BOOT.preview && v?.preview_bg && !cls.includes('ib-solid-bg')) cls.push('ib-solid-bg');
    document.body.className = cls.join(' ');
}

/** v0.1.357 — La bienvenida: imagen, título, mensaje, cuánto toma y «Empezar». */
function welcomeNode(w: NonNullable<PublicFormMeta['welcome']>): HTMLElement {
    const kids: HTMLElement[] = [];
    if (w.image_url) kids.push(el('div', { cls: 'ib-welcome-img' }, [el('img', { src: w.image_url, alt: '', decoding: 'async', fetchpriority: 'high' })]));
    if (w.title) {
        const h = el('h2');
        setRecall(h, w.title);
        kids.push(h);
    }
    if (w.message) kids.push(paragraphs(w.message, 'ib-welcome-msg'));
    if (w.minutes) kids.push(el('div', { cls: 'ib-welcome-time', text: w.minutes === 1 ? '⏱ Toma 1 minuto' : `⏱ Toma unos ${w.minutes} minutos` }));
    const btn = primaryButton(w.button_label || 'Empezar', 'button');
    btn.setAttribute('data-testid', 'form-welcome-start');
    btn.addEventListener('click', () => {
        if (BOOT.preview) return;
        started = true;
        render(false);
        try {
            root?.scrollIntoView({ block: 'start' });
        } catch {
            // nada
        }
        focusCurrent();
        reportHeight();
    });
    kids.push(btn);
    const box = el('div', { cls: 'ib-welcome', 'data-testid': 'form-welcome' }, kids);
    if (BOOT.preview) box.insertBefore(pvTag('Bienvenida · lo primero que ve la persona'), box.firstChild);
    previewable(box, '@welcome', 'Bienvenida');
    return box;
}

function header(): HTMLElement {
    const m = meta!;
    const classes = view()?.classes ?? [];
    // v0.1.369 — sin logo, sin título y sin descripción visibles, el encabezado
    // no deja su margen arriba (insertado «sin marco», el primer campo va al borde).
    const showsTitle = !!m.title && !classes.includes('ib-no-title');
    const showsDesc = !!m.description && !classes.includes('ib-no-desc');
    const box = el('header', { cls: m.logo_url || showsTitle || showsDesc ? 'ib-header' : 'ib-header ib-header-empty' });
    if (m.logo_url) {
        const logo = el('div', { cls: 'ib-logo' }, [el('img', { src: m.logo_url, alt: m.company || 'Logo', decoding: 'async', fetchpriority: 'high' })]);
        previewable(logo, '@logo', 'Logo');
        box.appendChild(logo);
    }
    const h1 = el('h1', { cls: 'ib-title' });
    setRecall(h1, m.title);
    previewable(h1, '@title', 'Título');
    box.appendChild(h1);
    if (m.description) {
        const desc = paragraphs(m.description, 'ib-desc');
        previewable(desc, '@description', 'Descripción');
        box.appendChild(desc);
    } else if (BOOT.preview && !classes.includes('ib-no-desc')) {
        // En el constructor, un lugar para tocar y escribirla.
        const add = el('div', { cls: 'ib-desc ib-pv-placeholder', text: '+ Agregar una descripción' });
        previewable(add, '@description', 'Descripción');
        box.appendChild(add);
    }
    return box;
}

function render(keepPage: boolean): void {
    itemEls = {};
    recallNodes = [];
    dirty();
    errEls = {};
    otherEls = {};
    pageEls = [];
    stepsLabel = barEl = dotsEl = null;
    prevBtn = nextBtn = submitBtn = null;
    captchaBox = alertBox = null;
    consentCb = null;
    consentBox = null;
    planBox = null;
    chatLog = null;
    captchaMounted = false;
    captchaWidget = null;
    captchaToken = null;
    applyBodyClasses();
    app.textContent = '';
    app.appendChild(shell());
    const r = root!;
    if (!meta) {
        r.appendChild(el('div', { cls: 'ib-pv-empty', text: 'Cargando vista previa…' }));
        return;
    }
    if (!BOOT.preview) document.title = meta.title;
    r.appendChild(header());

    if (meta.closed && !BOOT.preview) {
        r.appendChild(el('div', { cls: 'ib-closed', text: meta.closed }));
        return;
    }

    // v0.1.360 — llegan los datos del registro a actualizar.
    if (editLoading) {
        r.appendChild(el('div', { cls: 'ib-note', role: 'status', text: 'Cargando tus datos…', 'data-testid': 'form-edit-loading' }));
        return;
    }

    // v0.1.358 — lo guardado de la última vez (en este navegador) o un aviso.
    if (noteText && !BOOT.preview) r.appendChild(el('div', { cls: 'ib-note', role: 'status', text: noteText, 'data-testid': 'form-note' }));
    if (resumeOffer && !BOOT.preview) r.appendChild(resumeNode(resumeOffer));

    // v0.1.357 — la bienvenida: lo primero que ve, con «Empezar». Las
    // respuestas que llegan en la dirección ya cuentan (su texto puede decir
    // «Hola, {{nombre}}»).
    const w = meta.welcome;
    if (w && !editing() && (BOOT.preview ? previewWelcome : !started)) {
        prefill({});
        r.appendChild(welcomeNode(w));
        if (w.title) r.classList.add('ib-welcome-hide');
        return;
    }

    pages = buildUnits(meta.items);
    if (!keepPage || current >= pages.length) current = 0;

    const form = el('form', { cls: 'ib-form', novalidate: true });
    const controls: Record<string, Control> = {};
    const progress = view()?.progress ?? 'bar';
    // v0.1.395 — en el chat el avance ya se ve (lo respondido queda arriba).
    if (chatMode()) {
        chatLog = el('div', { cls: 'ib-chat-log', 'aria-live': 'polite', hidden: true });
        form.appendChild(chatLog);
    } else if (paged() && progress !== 'none') {
        stepsLabel = el('strong', { tabindex: '-1' });
        const top = el('div', { cls: 'ib-steps-top' }, [stepsLabel]);
        if (progress === 'steps' && !(conversational() && pages.length > 12)) {
            dotsEl = el('div', { cls: 'ib-dots', role: 'presentation' });
            const steps = el('div', { cls: 'ib-steps', 'aria-live': 'polite' }, [top, dotsEl]);
            previewable(steps, '@progress', 'Avance');
            form.appendChild(steps);
        } else {
            barEl = el('span');
            const steps = el('div', { cls: 'ib-steps', 'aria-live': 'polite' }, [top, el('div', { cls: 'ib-progress', role: 'presentation' }, [barEl])]);
            previewable(steps, '@progress', 'Avance');
            form.appendChild(steps);
        }
    }
    pages.forEach((p) => {
        const box = el('div', { cls: 'ib-page' });
        if (paged() && p.first && (p.title || (BOOT.preview && p.break_id))) {
            const t = p.title ? el('h2', { cls: 'ib-page-title' }) : pvTag(`Página ${p.page + 1} · sin título`);
            if (p.title) setRecall(t, p.title);
            if (p.break_id) previewable(t, p.break_id);
            box.appendChild(t);
        }
        const grid = el('div', { cls: 'ib-grid' });
        for (const i of p.items) grid.appendChild(itemNode(i, controls));
        if (BOOT.preview && !p.items.length && !meta!.items.length) grid.appendChild(el('div', { cls: 'ib-item ib-pv-empty', text: 'Agrega preguntas desde el panel de la izquierda.' }));
        box.appendChild(grid);
        pageEls.push(box);
        form.appendChild(box);
    });

    const hp = el('div', { cls: 'ib-hp', 'aria-hidden': 'true' }, [el('label', { text: 'No completar' }), el('input', { ...TRAP_ATTRS })]);
    form.appendChild(hp);
    if (meta.captcha && !editing()) {
        if (BOOT.preview) {
            const names: Record<string, string> = { turnstile: 'Cloudflare Turnstile', hcaptcha: 'hCaptcha', recaptcha: 'Google reCAPTCHA' };
            const ph = el('div', { cls: 'ib-captcha-ph', text: `Aquí aparece la verificación anti-robots (${names[meta.captcha.provider] ?? meta.captcha.provider}).` });
            previewable(ph, '@captcha', 'Verificación anti-robots');
            form.appendChild(ph);
        } else {
            captchaBox = el('div', { cls: 'ib-captcha', 'data-provider': meta.captcha.provider });
            form.appendChild(captchaBox);
        }
    }
    // v0.1.368 — suscribir al enviar: el plan (al final, antes de la autorización y el botón).
    if (meta.subscription && meta.subscription.plans.length && !editing()) {
        const plans = planNode(meta.subscription);
        previewable(plans, '@subscription', 'Planes');
        form.appendChild(plans);
    }
    if (meta.data_consent) {
        const consent = consentNode(meta.data_consent);
        previewable(consent, '@consent', 'Autorización de datos');
        form.appendChild(consent);
    }
    alertBox = el('div', { cls: 'ib-alert', role: 'alert', hidden: true });
    form.appendChild(alertBox);
    // v0.1.361 — el total a pagar, al lado del botón.
    payTotalEl = null;
    if (meta.payment && !editing()) {
        payTotalEl = el('p', { cls: 'ib-pay-total', 'data-testid': 'form-pay-total', hidden: true }, [document.createTextNode('Total a pagar: '), el('strong')]);
        previewable(payTotalEl, '@payment', 'Cobro');
        form.appendChild(payTotalEl);
    }
    submitBtn = primaryButton(editing() ? 'Guardar cambios' : submitLabel(), 'submit');
    previewable(submitBtn, '@submit', 'Botón');
    if (paged()) {
        prevBtn = el('button', { type: 'button', cls: 'ib-btn ib-btn-secondary', text: 'Anterior' });
        nextBtn = primaryButton('Siguiente', 'button');
        previewable(nextBtn, '@submit', 'Botón');
        prevBtn.addEventListener('click', () => {
            const before = visiblePages().filter((i) => i < current);
            if (before.length) goToPage(before[before.length - 1]!);
        });
        nextBtn.addEventListener('click', () => advance());
        // v0.1.357 — una pregunta por pantalla: Enter también sigue.
        const hint = conversational() ? el('span', { cls: 'ib-conv-hint', text: 'o pulsa Enter ↵', 'aria-hidden': 'true' }) : null;
        form.appendChild(el('div', { cls: 'ib-actions ib-paged' }, [prevBtn, el('span', { cls: 'ib-grow' }), hint, nextBtn, submitBtn]));
    } else {
        form.appendChild(el('div', { cls: 'ib-actions' }, [submitBtn]));
    }
    // v0.1.358 — «Guardar y seguir después» (un enlace al correo).
    if (meta.save_progress?.email && !editing()) {
        const later = saveLater(() => trapValue(hp.querySelector('input')));
        form.appendChild(el('div', { cls: 'ib-save-line' }, [later.btn]));
        form.appendChild(later.box);
    }
    r.appendChild(form);
    prefill(controls);
    // v0.1.358 — al retomar lo guardado, cada control muestra su respuesta.
    if (restoring) restoreControls(controls);
    refresh();
    if (!paged() && meta.captcha && !editing() && !BOOT.preview) mountCaptcha();

    function advance(): void {
        if (!BOOT.preview) {
            alertBox!.hidden = true;
            if (validate(pages[current]!.items)) {
                focusFirstError();
                return;
            }
        }
        const after = visiblePages().filter((i) => i > current);
        if (after.length) goToPage(after[0]!);
    }

    // v0.1.357 — una pregunta por pantalla: elegir una opción de una
    // selección, una escala o Sí/No pasa sola a la siguiente (como al tocar
    // «Siguiente»). Con el teclado (flechas) no: ahí se confirma con Enter.
    if (conversational() && paged() && !BOOT.preview) {
        form.addEventListener('click', (e) => {
            const unit = pages[current];
            const box = pageEls[current];
            if (!unit || !box || !(e.target instanceof Node) || !box.contains(e.target)) return;
            const q = unit.items.find(isQuestion);
            if (!q || q.type !== 'field' || !autoAdvances(q)) return;
            if (!(e.target as Element).closest?.('.ib-choice,.ib-scale button,.ib-yesno button,.ib-stars button')) return;
            const at = current;
            setTimeout(() => {
                if (current !== at || isLastPage() || empty(values[q.key]) || choseOther(q)) return;
                advance();
            }, 380);
        });
    }

    form.addEventListener('submit', (e) => {
        e.preventDefault();
        // Enter en una página que no es la última = «Siguiente».
        if (paged() && !isLastPage()) {
            advance();
            return;
        }
        if (BOOT.preview || !meta) return;
        submit(trapValue(hp.querySelector('input')));
    });
}

const sendIds = sendIdKeeper(randomSendId);

function submit(hpValue: string): void {
    const m = meta!;
    clearErrs();
    alertBox!.hidden = true;
    const badConsent = !!(m.data_consent && consentCb && !consentCb.checked);
    if (badConsent) setErr(CONSENT, 'Para enviar, acepta la autorización para el tratamiento de tus datos personales.');
    const badPlan = !editing() && !!m.subscription && m.subscription.plans.length > 1 && chosenPlan === null;
    if (badPlan) setErr(PLAN, 'Elige un plan.');
    if (validate(m.items) || badConsent || badPlan) {
        const firstBad = m.items.find((i) => itemEls[i.id]?.classList.contains('ib-invalid'));
        if (firstBad && paged()) goToPage(pageOfItem(firstBad.id), false);
        focusFirstError();
        return;
    }
    // v0.1.381 — En la demostración se ve la pantalla de gracias, sin enviar nada.
    if (DEMO) {
        submittedOk = true;
        return done(null);
    }
    if (m.captcha && !editing() && !captchaToken) {
        alertBox!.textContent = 'Completa la verificación para enviar.';
        alertBox!.hidden = false;
        return;
    }
    const outValues: Record<string, unknown> = {};
    const outUploads: Record<string, string[]> = {};
    for (const i of m.items) {
        if (i.type === 'matrix') {
            for (const r of i.rows) if (values[r.key] !== undefined) outValues[r.key] = values[r.key];
            continue;
        }
        if (i.type !== 'field') continue;
        if (i.field_type === 'file') {
            outUploads[i.key] = (uploads[i.key] ?? []).filter((u) => u.token).map((u) => u.token!);
            continue;
        }
        if (values[i.key] !== undefined) outValues[i.key] = values[i.key];
        if (i.other && choseOther(i) && values[i.other.key] !== undefined) outValues[i.other.key] = values[i.other.key];
    }
    const label = editing() ? 'Guardar cambios' : submitLabel();
    setBusy(true, label);
    const body: Record<string, unknown> = { values: outValues, uploads: outUploads, hp: hpValue };
    if (m.captcha && !editing()) body.captcha = captchaToken;
    // v0.1.360 — actualiza el registro del enlace en vez de crear otro.
    if (editCode) body.edit = editCode;
    if (m.data_consent && consentCb) {
        body.consent = consentCb.checked;
        body.consent_version = m.data_consent.version;
    }
    // v0.1.368 — el plan elegido (con uno solo, ése).
    const planPick = !editing() && m.subscription ? (chosenPlan ?? (m.subscription.plans.length === 1 ? m.subscription.plans[0]!.id : null)) : null;
    if (planPick !== null) body.plan_id = planPick;
    // v0.1.358 — cuánto tardó (para el tiempo promedio) y el avance que termina.
    if (startedAt && !editing()) body.elapsed_ms = Math.min(7 * 86_400_000, Date.now() - startedAt);
    if (draftCode && !editing()) body.draft = draftCode;
    // v0.1.374 — de dónde vino (sólo si el formulario lo guarda).
    // v0.1.386 — siempre (aunque no vaya a columnas): las automatizaciones
    // filtran por la página y la usan como {{formulario.pagina}}.
    if (!editing()) {
        const a = attributionNow();
        if (Object.keys(a).length) body.attribution = a;
        // v0.1.394 — abierto desde un widget de contacto.
        if (widgetCtx) body.widget = widgetCtx;
    }
    // v0.1.520 — reintentar lo mismo no lo guarda dos veces.
    body.send_id = sendIds.idFor(JSON.stringify([outValues, outUploads, editCode, planPick]));
    readyStamp()
        .then((stamp) => {
            body.stamp = stamp;
            return fetch(`${API}/submit`, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        })
        .then((r) =>
            r.json().then(
                (b: Record<string, unknown>) => ({ ok: r.ok, b }),
                () => ({ ok: r.ok, b: {} as Record<string, unknown> }),
            ),
        )
        .then((res) => {
            const b = res.b as {
                pending_confirmation?: boolean;
                email_hint?: string;
                redirect_url?: string;
                ending_id?: string | null;
                calcs?: Record<string, number>;
                message?: string;
                updated?: boolean;
                conversion?: { submission_id: string; value: number | null; currency: string | null; user_data?: { email?: string; phone_number?: string } | null } | null;
                payment?: { url: string; amount: number; currency: string; after: 'redirect' | 'button'; button_label: string } | null;
                payment_error?: string;
                subscription?: SubResult | null;
                subscription_error?: string;
                whatsapp?: { url: string; label: string } | null;
                code?: string;
                data?: { errors?: Record<string, string> };
            };
            if (res.ok && b.updated) {
                submittedOk = true;
                return editDone();
            }
            if (!res.ok && b.code === 'form_edit_expired') return editGone(b.message);
            if (res.ok) {
                // v0.1.358 — enviado: lo guardado ya no hace falta.
                submittedOk = true;
                clearLocal();
                flushStats();
                // v0.1.357 — el puntaje lo dice el servidor (la pantalla final lo puede mostrar).
                if (b.calcs && typeof b.calcs === 'object') finalCalcs = b.calcs;
                // v0.1.374 — la conversión, para el sitio donde está insertado.
                const conv = conversionEvent(b, b.ending_id ?? null);
                // v0.1.375 — en el enlace directo, las etiquetas de la empresa.
                pixelsSettled = firePixels(conv);
                // v0.1.394 — «WhatsApp con datos primero»: la pantalla final lleva a WhatsApp (gana a la página de gracias).
                if (b.whatsapp && /^https:\/\/wa\.me\//.test(b.whatsapp.url)) finalWhatsapp = { url: b.whatsapp.url, label: b.whatsapp.label || 'Continuar en WhatsApp' };
                if (b.redirect_url && !b.pending_confirmation && !b.payment && !b.subscription && !finalWhatsapp) return goTo(b.redirect_url, conv, b.ending_id ?? null);
                postConversion(conv, null, 0);
                if (b.pending_confirmation) return checkEmail(b.email_hint);
                // v0.1.361 — cobrar al enviar: a pagar (o el botón en la pantalla de gracias).
                if (b.payment && /^https?:\/\//.test(b.payment.url)) {
                    if (b.payment.after === 'redirect' && !embedded) return goPay(b.payment);
                    return done(b.ending_id ?? null, b.payment);
                }
                if (b.payment_error) return done(b.ending_id ?? null, null, b.payment_error);
                // v0.1.368 — suscribir al enviar: a autorizar el pago (Mercado Pago o PayPal).
                if (b.subscription && /^https?:\/\//.test(b.subscription.url)) {
                    if (b.subscription.after === 'redirect' && !embedded) return goSubscribe(b.subscription);
                    return done(b.ending_id ?? null, null, undefined, b.subscription);
                }
                if (b.subscription_error) return done(b.ending_id ?? null, null, b.subscription_error);
                return done(b.ending_id ?? null);
            }
            // El token del captcha ya se usó (el servidor lo verifica una vez).
            if (m.captcha && !editing()) resetCaptcha();
            // Un sello vencido (la pestaña quedó abierta un día): el próximo intento pide otro.
            if ((res.b as { code?: string }).code === 'form_stale') stampPromise = null;
            const errs = b.data?.errors;
            if (errs) {
                const ids = Object.keys(errs);
                for (const id of ids) setErr(id, errs[id]!);
                // La casilla de la autorización (y el plan) están en la última página.
                const target = ids.find((id) => id !== CONSENT && id !== PLAN);
                if (paged() && ids.length) {
                    if (target) goToPage(pageOfItem(target), false);
                    else {
                        const vis = visiblePages();
                        if (vis.length) goToPage(vis[vis.length - 1]!, false);
                    }
                }
                focusFirstError();
            }
            alertBox!.textContent = b.message || 'No se pudo enviar. Prueba de nuevo.';
            alertBox!.hidden = false;
            setBusy(false, label);
        })
        .catch(() => {
            if (m.captcha) resetCaptcha();
            alertBox!.textContent = 'No hay conexión. Revisa tu internet y vuelve a enviar: si ya había llegado, no se repite.';
            alertBox!.hidden = false;
            setBusy(false, label);
        });
}

function setBusy(busy: boolean, label: string): void {
    if (!submitBtn) return;
    submitBtn.disabled = busy;
    submitBtn.firstChild!.textContent = busy ? 'Enviando…' : label;
    if (prevBtn) prevBtn.disabled = busy;
}

// Ley 1581 — la casilla de la autorización con su resumen, el texto completo
// desplegable y el enlace a la política. Sin marcarla no se envía (y el
// servidor lo vuelve a exigir).
function consentNode(dc: NonNullable<PublicFormMeta['data_consent']>): HTMLElement {
    const cb = el('input', { type: 'checkbox', id: 'q_' + CONSENT, 'aria-describedby': 'consent_err' });
    consentCb = cb;
    cb.addEventListener('change', () => setErr(CONSENT, ''));
    const full = el('div', { cls: 'ib-consent-text', id: 'consent_text', hidden: true, tabindex: '0', text: dc.text, 'data-testid': 'form-consent-text' });
    const toggle = el('button', {
        type: 'button',
        cls: 'ib-linkbtn',
        text: 'Ver la autorización completa',
        'aria-expanded': 'false',
        'aria-controls': 'consent_text',
        'data-testid': 'form-consent-toggle',
    });
    toggle.addEventListener('click', () => {
        const open = full.hidden;
        full.hidden = !open;
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        toggle.textContent = open ? 'Ocultar la autorización' : 'Ver la autorización completa';
        reportHeight();
    });
    const links: HTMLElement[] = [toggle];
    if (dc.policy_url && /^https:\/\//i.test(dc.policy_url)) {
        links.push(el('a', { href: dc.policy_url, target: '_blank', rel: 'noopener noreferrer', text: 'Política de tratamiento de datos' }));
    }
    const err = el('div', { cls: 'ib-error', id: 'consent_err', role: 'alert', hidden: true });
    const kids: HTMLElement[] = [el('label', { cls: 'ib-check', for: 'q_' + CONSENT }, [cb, el('span', { text: dc.label })]), el('div', { cls: 'ib-consent-links' }, links), full, err];
    if (BOOT.preview) kids.unshift(pvTag('Autorización de datos · el texto se edita en Ajustes → Datos personales'));
    const box = el('div', { cls: 'ib-item ib-consent', 'data-testid': 'form-consent' }, kids);
    consentBox = box;
    itemEls[CONSENT] = box;
    errEls[CONSENT] = err;
    return box;
}

/** v0.1.374 — La conversión de este envío, como la lee el sitio. */
function conversionEvent(
    b: { conversion?: ConversionResult | null; pending_confirmation?: boolean },
    endingId: string | null,
): ImaginaConversionEvent | null {
    const c = b.conversion;
    if (!c || !meta || BOOT.preview) return null;
    const ending = endingId ? meta.endings?.find((e) => e.id === endingId) : undefined;
    return {
        kind: 'form',
        id: BOOT.token,
        name: meta.title,
        submission_id: c.submission_id,
        value: c.value,
        currency: c.currency,
        ending: ending ? ending.title : null,
        pending_confirmation: b.pending_confirmation === true,
        // v0.1.388 — lo que corresponde a la página desde donde se envió (lo elige el servidor).
        google_ads: c.google_ads !== undefined ? c.google_ads : (meta.conversion?.google_ads ?? null),
        meta_event: (c.meta_event !== undefined ? c.meta_event : meta.conversion?.meta_event) ? 'Lead' : null,
        rule: c.rule ?? null,
        user_data: c.user_data ?? null,
        platforms: c.platforms !== undefined ? c.platforms : (meta.conversion?.platforms ?? null),
    };
}

/**
 * La página de gracias. Insertado en otro sitio, la redirección lleva a
 * TODA la página (no al marco): la hace el script del sitio después de que
 * sus etiquetas registraron la conversión. Sin ese script (o con uno viejo)
 * se pide como antes. v0.1.374: con «esperar N segundos», se ve el
 * «¡Gracias!» con un enlace para ir ya.
 */
function goTo(url: string, conv: ImaginaConversionEvent | null = null, endingId: string | null = null): void {
    const delay = Math.max(0, Math.min(10, meta?.redirect_delay ?? 0)) * 1000;
    redirecting(url, endingId, delay);
    if (!embedded) {
        afterPixels(delay, () => {
            location.href = url;
        });
        return;
    }
    const ref = postConversion(conv, url, delay);
    void waitAck(ref, 500).then((handled) => {
        if (handled) return;
        window.setTimeout(() => {
            try {
                parent.postMessage({ type: 'imb-form-redirect', url }, '*');
            } catch {
                // nada
            }
            window.setTimeout(() => {
                try {
                    window.open(url, '_top');
                } catch {
                    location.href = url;
                }
            }, 200);
        }, Math.max(0, delay - 500));
    });
}

/** El «¡Gracias!» mientras se va a la página de gracias (con un enlace para ir ya). */
function redirecting(url: string, endingId: string | null, delay: number): void {
    const kids = endingKids(endingId);
    kids.push(
        el('p', { cls: 'ib-small', 'data-testid': 'form-redirecting', text: delay > 0 ? `Te llevamos en ${Math.round(delay / 1000)} segundos…` : 'Te llevamos a la siguiente página…' }),
        el('a', { cls: 'ib-btn ib-btn-secondary', href: url, target: '_top', rel: 'noopener', text: 'Ir ahora' }),
    );
    finalScreen(kids, 'form-done');
}

// Insertado: avisa su alto al sitio para que el marco no corte ni sobre.
/**
 * v0.1.369 — El alto del CONTENIDO. `documentElement.scrollHeight` nunca baja
 * del alto del iframe (es como mínimo el de la ventana), así que un formulario
 * corto dejaba el espacio inicial (640 px) vacío debajo; se mide la caja de la
 * página, que insertada no tiene alto mínimo.
 */
function contentHeight(): number {
    const shell = document.querySelector('.ib-shell');
    const h = shell ? shell.getBoundingClientRect().height : 0;
    return Math.ceil(h > 0 ? h : document.documentElement.scrollHeight);
}

function reportHeight(): void {
    if (!embedded || BOOT.preview) return;
    try {
        parent.postMessage({ type: 'imb-form-height', height: contentHeight() }, '*');
    } catch {
        // nada
    }
}

function focusFirstError(): void {
    const first = root?.querySelector<HTMLElement>('.ib-item.ib-invalid');
    if (!first) return;
    first.scrollIntoView({ behavior: smoothScroll(), block: 'center' });
    first.querySelector<HTMLElement>('input,select,textarea,button')?.focus({ preventScroll: true });
}

function finalScreen(kids: HTMLElement[], testid?: string): void {
    const r = root!;
    r.textContent = '';
    if (finalWhatsapp) kids.push(...whatsappNodes(finalWhatsapp));
    r.appendChild(el('div', { cls: 'ib-done', 'data-testid': testid }, kids));
    if (finalWhatsapp) openWhatsappOnce(finalWhatsapp.url);
    try {
        parent.postMessage({ type: 'imb-form-submitted' }, '*');
    } catch {
        // nada
    }
    reportHeight();
}

/** v0.1.394 — El botón para seguir en WhatsApp (por si el navegador no abrió la pestaña solo). */
function whatsappNodes(w: { url: string; label: string }): HTMLElement[] {
    const a = el('a', { cls: 'ib-btn ib-btn-primary ib-btn-whatsapp', href: w.url, target: '_blank', rel: 'noopener', 'data-testid': 'form-whatsapp', text: w.label });
    return [el('p', { cls: 'ib-wa-note', text: 'Sigue la conversación con nosotros por WhatsApp.' }), a];
}

let whatsappOpened = false;
/** Lo intenta UNA vez (el clic de «Enviar» todavía cuenta como gesto); si el navegador lo frena, queda el botón. */
function openWhatsappOnce(url: string): void {
    if (whatsappOpened || DEMO || BOOT.preview) return;
    whatsappOpened = true;
    try {
        window.open(url, '_blank', 'noopener');
    } catch {
        // queda el botón
    }
}

/** v0.1.356 — Lo que muestra una pantalla final (la que corresponde, o el «¡Gracias!» de siempre). */
function endingKids(endingId: string | null): HTMLElement[] {
    const m = meta!;
    const ending = endingId ? m.endings?.find((e) => e.id === endingId) : undefined;
    const title = ending ? ending.title : m.success_title;
    const message = ending ? ending.message : m.success_message;
    return [
        el('div', { cls: 'ib-tick', text: '✓', 'aria-hidden': 'true' }),
        el('h2', { text: recall(title || '¡Gracias!'), 'aria-level': '1', 'data-ending': ending?.id ?? null }),
        ...(message ? [paragraphs(recall(message), 'ib-done-msg')] : []),
    ];
}

function done(
    endingId: string | null = null,
    pay: { url: string; amount: number; currency: string; button_label: string } | null = null,
    payError?: string,
    sub: SubResult | null = null,
): void {
    const m = meta!;
    const kids = endingKids(endingId);
    if (pay) kids.push(...payNodes(pay));
    if (sub) kids.push(...subNodes(sub));
    if (payError) kids.push(el('p', { cls: 'ib-pay-error', role: 'alert', 'data-testid': 'form-pay-error', text: payError }));
    // Con WhatsApp después del envío, ése es el paso siguiente: «Enviar otra respuesta» sobra.
    if (m.allow_another && !pay && !sub && !finalWhatsapp) {
        const again = el('button', { type: 'button', cls: 'ib-btn ib-btn-secondary', text: 'Enviar otra respuesta' });
        again.addEventListener('click', () => location.reload());
        kids.push(again);
    }
    finalScreen(kids, 'form-done');
}

/** v0.1.361 — El botón de enviar: con cobro directo, dice que lleva a pagar (si la empresa no eligió otro texto). */
function submitLabel(): string {
    const m = meta!;
    const label = m.submit_label || 'Enviar';
    if (m.subscription?.after === 'redirect' && label === 'Enviar') return 'Enviar y suscribirme';
    return m.payment?.after === 'redirect' && label === 'Enviar' ? 'Enviar y pagar' : label;
}

/** v0.1.361 — Respuesta guardada: a pagar (con el botón por si el navegador no redirige). */
function goPay(pay: { url: string; amount: number; currency: string; button_label: string }): void {
    finalScreen(
        [
            el('div', { cls: 'ib-tick', text: '✓', 'aria-hidden': 'true' }),
            el('h2', { text: 'Te llevamos a pagar…' }),
            el('p', { cls: 'ib-done-msg', text: 'Recibimos tu respuesta. Termina el pago en la página que se abre.' }),
            ...payNodes(pay),
        ],
        'form-pay-redirect',
    );
    if (!BOOT.preview) afterPixels(600, () => location.assign(pay.url));
}

/** v0.1.368 — Lo que devuelve el servidor al suscribir. */
interface SubResult {
    url: string;
    plan: string;
    amount: number;
    currency: string;
    frequency: number;
    frequency_type: 'months' | 'days';
    after: 'redirect' | 'button';
    button_label: string;
    provider?: 'mercadopago' | 'paypal';
}

/** v0.1.373 — Quién cobra la suscripción, dicho por su nombre. */
function provName(provider: 'mercadopago' | 'paypal' | undefined): string {
    return provider === 'paypal' ? 'PayPal' : 'Mercado Pago';
}

/** La nota bajo los planes: dónde se autoriza (si hay planes de los dos, el del elegido). */
function planNoteText(plans: readonly { id: number; provider?: 'mercadopago' | 'paypal' }[], chosen: number | null): string {
    const providers = new Set(plans.map((p) => p.provider ?? 'mercadopago'));
    const picked = plans.find((p) => p.id === chosen);
    const where =
        providers.size === 1
            ? provName([...providers][0])
            : picked
              ? provName(picked.provider)
              : 'Mercado Pago o PayPal (según el plan)';
    return `Al enviar, autorizas el débito automático en ${where}. Puedes cancelarlo cuando quieras.`;
}

type PlanView = NonNullable<PublicFormMeta['subscription']>['plans'][number];

/** «150.000 COP cada mes». */
function planPrice(p: { amount: number; currency: string; frequency: number; frequency_type: 'months' | 'days' }): string {
    return `${fmtNum(p.amount)} ${p.currency} ${subscriptionFrequencyText(p.frequency, p.frequency_type)}`;
}

/**
 * v0.1.368 — Los planes de «Suscribir al enviar». Con uno solo se muestra como
 * resumen (no hay nada que elegir); con varios, una tarjeta por plan.
 */
function planNode(sub: NonNullable<PublicFormMeta['subscription']>): HTMLElement {
    const single = sub.plans.length === 1;
    if (single) chosenPlan = sub.plans[0]!.id;
    else if (chosenPlan !== null && !sub.plans.some((p) => p.id === chosenPlan)) chosenPlan = null;
    const title = el('div', { cls: 'ib-label', id: 'plan_title', text: sub.plan_label });
    const err = el('div', { cls: 'ib-error', id: 'plan_err', role: 'alert', hidden: true });
    const cards: HTMLElement[] = [];
    const note = el('p', { cls: 'ib-plan-note', 'data-testid': 'form-plan-note' });
    const body = (p: PlanView): HTMLElement => {
        const extras = subscriptionPlanExtras(p);
        const head = el('span', { cls: 'ib-plan-head' }, [
            el('span', { cls: 'ib-plan-name', text: p.name }),
            el('span', { cls: 'ib-plan-price' }, [
                document.createTextNode(`${fmtNum(p.amount)} ${p.currency}`),
                el('small', { text: subscriptionFrequencyText(p.frequency, p.frequency_type) }),
            ]),
        ]);
        const kids: HTMLElement[] = [head];
        if (p.description) kids.push(el('span', { cls: 'ib-plan-desc', text: p.description }));
        if (extras) kids.push(el('span', { cls: 'ib-plan-extra', text: extras }));
        return el('span', { cls: 'ib-plan-body' }, kids);
    };
    for (const p of sub.plans) {
        if (single) {
            cards.push(el('div', { cls: 'ib-plan ib-plan-single ib-checked', 'data-testid': 'form-plan', 'data-plan': String(p.id) }, [body(p)]));
            continue;
        }
        const input = el('input', { type: 'radio', name: 'ib_plan', value: String(p.id), 'aria-describedby': 'plan_err' }) as HTMLInputElement;
        input.checked = chosenPlan === p.id;
        const card = el('label', { cls: 'ib-plan' + (input.checked ? ' ib-checked' : ''), 'data-testid': 'form-plan', 'data-plan': String(p.id) }, [input, body(p)]);
        input.addEventListener('change', () => {
            chosenPlan = p.id;
            for (const c of cards) c.classList.toggle('ib-checked', c === card);
            note.textContent = planNoteText(sub.plans, chosenPlan);
            setErr(PLAN, '');
        });
        cards.push(card);
    }
    const list = el('div', { cls: 'ib-plans', role: single ? null : 'radiogroup', 'aria-labelledby': 'plan_title' }, cards);
    note.textContent = planNoteText(sub.plans, chosenPlan);
    const kids: HTMLElement[] = [title, list, note, err];
    if (BOOT.preview) kids.unshift(pvTag('Suscripción · los planes se eligen en Ajustes → Suscribir al enviar'));
    const box = el('div', { cls: 'ib-item ib-plan-pick', 'data-testid': 'form-plans' }, kids);
    planBox = box;
    itemEls[PLAN] = box;
    errEls[PLAN] = err;
    return box;
}

/** v0.1.368 — El plan y el botón para autorizar (en la pantalla de gracias). */
function subNodes(sub: SubResult): HTMLElement[] {
    const link = el('a', { cls: 'ib-btn ib-btn-primary ib-pay-btn', href: sub.url, rel: 'noopener', 'data-testid': 'form-sub-go', text: sub.button_label || 'Autorizar el débito automático' });
    // Insertado en otro sitio, Mercado Pago o PayPal se abre en una pestaña nueva.
    if (embedded) link.setAttribute('target', '_blank');
    return [
        el('p', { cls: 'ib-pay-total', 'data-testid': 'form-sub-amount' }, [
            document.createTextNode(`${sub.plan}: `),
            el('strong', { text: planPrice(sub) }),
        ]),
        link,
    ];
}

/** v0.1.368 — Respuesta guardada: a autorizar la tarjeta (con el botón por si el navegador no redirige). */
function goSubscribe(sub: SubResult): void {
    finalScreen(
        [
            el('div', { cls: 'ib-tick', text: '✓', 'aria-hidden': 'true' }),
            el('h2', { text: `Te llevamos a ${provName(sub.provider)}…` }),
            el('p', { cls: 'ib-done-msg', text: 'Recibimos tu respuesta. Autoriza el débito automático en la página que se abre.' }),
            ...subNodes(sub),
        ],
        'form-sub-redirect',
    );
    if (!BOOT.preview) afterPixels(600, () => location.assign(sub.url));
}

/**
 * v0.1.368 — Al volver de Mercado Pago o PayPal (`?suscripcion=<referencia>`):
 * si quedó activa. Mientras siga «por autorizar» se vuelve a preguntar un rato
 * (el aviso del proveedor a veces llega unos segundos después que la persona).
 */
function subscriptionReturn(ref: string, tries = 0, cancelled = false): void {
    fetch(`${API}/subscription/${encodeURIComponent(ref)}`, { credentials: 'omit', cache: 'no-store' })
        .then((r) =>
            r.ok
                ? (r.json() as Promise<{ state: string; plan: string; amount: number; currency: string; frequency: number; frequency_type: 'months' | 'days'; url: string | null; provider?: 'mercadopago' | 'paypal' }>)
                : Promise.reject(new Error(String(r.status))),
        )
        .then((p) => {
            const price = planPrice(p);
            const pn = provName(p.provider);
            const retry = (label: string): HTMLElement[] =>
                p.url ? [el('a', { cls: 'ib-btn ib-btn-primary ib-pay-btn', href: p.url, rel: 'noopener', 'data-testid': 'form-sub-retry', text: label })] : [];
            const next = meta?.redirect_url && p.state === 'active' ? [el('a', { cls: 'ib-btn ib-btn-secondary', href: meta.redirect_url, text: 'Continuar' })] : [];
            const screens: Record<string, [string, string, string, HTMLElement[]]> = {
                abandoned: ['!', 'No se completó la suscripción', `Volviste sin autorizar el pago en ${pn}. Tu respuesta quedó guardada: puedes intentarlo de nuevo cuando quieras.`, retry(`Volver a ${pn}`)],
                active: ['✓', '¡Listo! Tu suscripción quedó activa', `Autorizaste el débito automático de ${price} («${p.plan}»). ¡Gracias!`, next],
                pending:
                    tries < 30
                        ? ['…', 'Estamos confirmando tu suscripción', 'Esto puede tardar unos segundos. No cierres esta página.', retry(`Volver a ${pn}`)]
                        : [
                              '…',
                              'Todavía no vemos la autorización',
                              'Si ya autorizaste el pago, la confirmación puede tardar un poco más. Si no terminaste, puedes intentarlo de nuevo.',
                              retry('Autorizar el débito automático'),
                          ],
                failed: ['!', 'Tu suscripción está activa, pero el cobro no pasó', `${pn} no pudo cobrar ${price}. Lo volverá a intentar; revisa tu medio de pago o escríbele a la empresa.`, []],
                cancelled: ['!', 'Esta suscripción no está activa', 'Si crees que es un error, escríbele a la empresa.', []],
            };
            const key = cancelled && p.state === 'pending' ? 'abandoned' : p.state;
            const [mark, title, msg, extra] = screens[key] ?? screens.cancelled!;
            const r = root!;
            r.textContent = '';
            r.appendChild(
                el('div', { cls: 'ib-done', 'data-testid': 'form-sub-status', 'data-state': key }, [
                    el('div', { cls: mark === '✓' ? 'ib-tick' : 'ib-tick ib-tick-error', text: mark, 'aria-hidden': 'true' }),
                    el('h2', { text: title }),
                    el('p', { cls: 'ib-done-msg', role: 'status', text: msg }),
                    ...extra,
                ]),
            );
            reportHeight();
            if (key === 'pending' && tries < 30) setTimeout(() => subscriptionReturn(ref, tries + 1), 4000);
        })
        .catch(() => {
            const r = root!;
            r.textContent = '';
            r.appendChild(
                el('div', { cls: 'ib-done', 'data-testid': 'form-sub-status', 'data-state': 'unknown' }, [
                    el('div', { cls: 'ib-tick ib-tick-error', text: '!', 'aria-hidden': 'true' }),
                    el('h2', { text: 'No encontramos esa suscripción' }),
                    el('p', { cls: 'ib-done-msg', text: 'Si ya autorizaste tu tarjeta, la empresa recibirá la confirmación igual.' }),
                ]),
            );
        });
}

/**
 * v0.1.361 — Al volver del pago (`?pago=<referencia>`): cómo quedó. Mientras
 * siga pendiente se vuelve a preguntar un rato (el aviso del medio de pago a
 * veces llega unos segundos después que la persona).
 */
function paymentReturn(ref: string, tries = 0): void {
    fetch(`${API}/payment/${encodeURIComponent(ref)}`, { credentials: 'omit', cache: 'no-store' })
        .then((r) => (r.ok ? (r.json() as Promise<{ status: string; title: string; amount: number; currency: string; url: string | null }>) : Promise.reject(new Error(String(r.status)))))
        .then((p) => {
            const amount = `${fmtNum(p.amount)} ${p.currency}`;
            const retry = (label: string): HTMLElement[] =>
                p.url ? [el('a', { cls: 'ib-btn ib-btn-primary ib-pay-btn', href: p.url, rel: 'noopener', 'data-testid': 'form-pay-retry', text: label })] : [];
            const next = meta?.redirect_url && p.status === 'paid' ? [el('a', { cls: 'ib-btn ib-btn-secondary', href: meta.redirect_url, text: 'Continuar' })] : [];
            const screens: Record<string, [string, string, string, HTMLElement[]]> = {
                paid: ['✓', '¡Pago recibido!', `Recibimos tu pago de ${amount} por «${p.title}». ¡Gracias!`, next],
                pending:
                    tries < 30
                        ? ['…', 'Estamos confirmando tu pago', 'Esto puede tardar unos segundos. No cierres esta página.', retry('Volver a pagar')]
                        : ['…', 'Todavía no vemos el pago', 'Si ya pagaste, la confirmación puede tardar un poco más. Si no terminaste, puedes intentarlo de nuevo.', retry('Ir a pagar')],
                failed: ['!', 'El pago no se completó', `No recibimos el pago de ${amount}. Puedes intentarlo de nuevo con otro medio de pago.`, retry('Intentar de nuevo')],
                expired: ['!', 'El link de pago venció', 'Escríbele a la empresa para que te envíe uno nuevo.', []],
                cancelled: ['!', 'Este pago se anuló', 'Si crees que es un error, escríbele a la empresa.', []],
            };
            const [mark, title, msg, extra] = screens[p.status] ?? screens.failed!;
            const r = root!;
            r.textContent = '';
            const box = el('div', { cls: 'ib-done', 'data-testid': 'form-pay-status', 'data-state': p.status }, [
                el('div', { cls: mark === '✓' ? 'ib-tick' : 'ib-tick ib-tick-error', text: mark, 'aria-hidden': 'true' }),
                el('h2', { text: title }),
                el('p', { cls: 'ib-done-msg', role: 'status', text: msg }),
                ...extra,
            ]);
            r.appendChild(box);
            reportHeight();
            if (p.status === 'pending' && tries < 30) setTimeout(() => paymentReturn(ref, tries + 1), 4000);
        })
        .catch(() => {
            const r = root!;
            r.textContent = '';
            r.appendChild(
                el('div', { cls: 'ib-done', 'data-testid': 'form-pay-status', 'data-state': 'unknown' }, [
                    el('div', { cls: 'ib-tick ib-tick-error', text: '!', 'aria-hidden': 'true' }),
                    el('h2', { text: 'No encontramos ese pago' }),
                    el('p', { cls: 'ib-done-msg', text: 'Si ya pagaste, la empresa recibirá la confirmación igual.' }),
                ]),
            );
        });
}

// v0.1.360 — los cambios del enlace «actualizar mis datos» quedaron guardados.
function editDone(): void {
    try {
        sessionStorage.removeItem(EDIT_KEY);
    } catch {
        // nada
    }
    finalScreen(
        [
            el('div', { cls: 'ib-tick', text: '✓', 'aria-hidden': 'true' }),
            el('h2', { text: '¡Listo!' }),
            paragraphs(meta?.edit_links?.message || 'Guardamos tus cambios.', 'ib-done-msg'),
        ],
        'form-edit-done',
    );
}

/** v0.1.360 — El enlace para actualizar ya no sirve (vencido, invalidado o el registro ya no existe). */
function editGone(message?: string): void {
    try {
        sessionStorage.removeItem(EDIT_KEY);
    } catch {
        // nada
    }
    editCode = null;
    editLoading = false;
    finalScreen(
        [
            el('div', { cls: 'ib-tick', text: '!', 'aria-hidden': 'true' }),
            el('h2', { text: 'Este enlace ya no sirve' }),
            el('p', { text: message || 'Este enlace para actualizar tus datos venció o ya no está disponible. Pide uno nuevo a quien te lo envió.' }),
        ],
        'form-edit-gone',
    );
}

// Doble opt-in: la respuesta quedó pendiente hasta que abra el enlace.
function checkEmail(hint?: string): void {
    finalScreen(
        [
            el('div', { cls: 'ib-tick', text: '✉', 'aria-hidden': 'true' }),
            el('h2', { text: 'Revisa tu correo' }),
            el('p', { text: `Te enviamos un enlace${hint ? ` a ${hint}` : ''} para confirmar tu respuesta. Hasta que lo abras, no queda registrada.` }),
            el('p', { cls: 'ib-small', text: '¿No te llegó? Revisa la carpeta de spam. El enlace vence en 48 horas.' }),
        ],
        'form-check-email',
    );
}

// ─────────────────── Guardar el avance: pantalla (v0.1.358) ───────────────────

/** «Tienes respuestas sin enviar»: seguir donde quedó o empezar de nuevo. */
function resumeNode(offer: { v: Record<string, unknown>; p: number }): HTMLElement {
    const cont = el('button', { type: 'button', cls: 'ib-btn ib-btn-primary', text: 'Continuar', 'data-testid': 'form-resume-continue' });
    const fresh = el('button', { type: 'button', cls: 'ib-btn ib-btn-secondary', text: 'Empezar de nuevo', 'data-testid': 'form-resume-fresh' });
    cont.addEventListener('click', () => applyDraft(offer.v, offer.p));
    fresh.addEventListener('click', () => {
        clearLocal();
        resumeOffer = null;
        draftCode = null;
        render(false);
        reportHeight();
    });
    return el('div', { cls: 'ib-resume', role: 'region', 'aria-label': 'Respuestas guardadas', 'data-testid': 'form-resume' }, [
        el('p', { text: 'Tienes respuestas sin enviar de la última vez. ¿Sigues donde quedaste?' }),
        cont,
        fresh,
    ]);
}

/** El correo que ya escribió en el formulario (para no pedirlo dos veces). */
function guessEmail(): string {
    for (const f of fields()) {
        const v = values[f.key];
        if (f.field_type === 'email' && typeof v === 'string' && /.+@.+\..+/.test(v)) return v.trim();
    }
    return '';
}

/** «Guardar y seguir después»: el botón y el panel con el correo. */
function saveLater(honeypot: () => string): { btn: HTMLButtonElement; box: HTMLElement } {
    const btn = el('button', { type: 'button', cls: 'ib-linkbtn ib-save-later', text: 'Guardar y seguir después', 'aria-expanded': 'false', 'data-testid': 'form-save-later' });
    const email = el('input', { type: 'email', cls: 'ib-input', placeholder: 'tu@correo.com', autocomplete: 'email', 'aria-label': 'Tu correo', 'data-testid': 'form-save-email' });
    const send = primaryButton('Enviarme el enlace', 'button');
    send.setAttribute('data-testid', 'form-save-send');
    const msg = el('p', { cls: 'ib-save-msg', role: 'status', hidden: true, 'data-testid': 'form-save-msg' });
    const box = el('div', { cls: 'ib-save-box', hidden: true, 'data-testid': 'form-save-box' }, [
        el('p', {
            text: `Te mandamos un enlace para que sigas donde quedaste, en este o en otro dispositivo. Dura ${FORM_DRAFT_TTL_DAYS} días. Los archivos y la firma hay que volver a subirlos.`,
        }),
        el('div', { cls: 'ib-save-row' }, [email, send]),
        msg,
    ]);
    const say = (text: string, error = false): void => {
        msg.textContent = text;
        msg.hidden = false;
        msg.classList.toggle('ib-save-err', error);
        reportHeight();
    };
    btn.addEventListener('click', () => {
        if (BOOT.preview || DEMO) return;
        box.hidden = !box.hidden;
        btn.setAttribute('aria-expanded', box.hidden ? 'false' : 'true');
        if (!box.hidden) {
            if (!email.value) email.value = guessEmail();
            email.focus();
        }
        reportHeight();
    });
    const go = (): void => {
        const addr = email.value.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) {
            say('Escribe un correo válido para mandarte el enlace.', true);
            email.focus();
            return;
        }
        send.disabled = true;
        ensureStamp()
            .then(({ stamp }) =>
                fetch(`${API}/drafts`, {
                    method: 'POST',
                    credentials: 'omit',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ stamp, hp: honeypot(), email: addr, values: draftValues(), page: current, ...(draftCode ? { code: draftCode } : {}) }),
                }),
            )
            .then((r) => r.json().then((b: Record<string, unknown>) => ({ ok: r.ok, b }), () => ({ ok: r.ok, b: {} as Record<string, unknown> })))
            .then(({ ok, b }) => {
                send.disabled = false;
                if (!ok) {
                    say(typeof b.message === 'string' ? b.message : 'No se pudo guardar. Prueba de nuevo.', true);
                    return;
                }
                if (typeof b.code === 'string') draftCode = b.code;
                persistLocal();
                say(b.email_sent ? `Listo: te enviamos el enlace a ${addr}. Ya puedes cerrar esta página.` : 'Guardamos tus cambios: el enlace que ya tienes en el correo te lleva a esta versión.');
            })
            .catch(() => {
                send.disabled = false;
                say('No hay conexión. Revisa tu internet y prueba de nuevo.', true);
            });
    };
    send.addEventListener('click', go);
    email.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            go();
        }
    });
    return { btn, box };
}

// ───────────────────────────── Arranque ─────────────────────────────

if (embedded && !BOOT.preview) {
    if ('ResizeObserver' in window) new ResizeObserver(() => reportHeight()).observe(document.body);
    window.addEventListener('load', reportHeight);
}

if (BOOT.preview) {
    window.addEventListener('message', (e: MessageEvent) => {
        const d = e.data as {
            type?: string;
            meta?: PublicFormMeta;
            selected?: string | null;
            css?: string;
            scheme?: 'light' | 'dark' | null;
            /** v0.1.356 — ver una pantalla final (`''` = el «¡Gracias!» del formulario). */
            ending?: string | null;
            /** v0.1.357 — ver la bienvenida. */
            welcome?: boolean;
            /** v0.1.369 — ver cómo queda insertado en un sitio. */
            embed?: boolean;
        } | null;
        if (e.origin !== location.origin || !d || d.type !== 'imb-form-preview') return;
        const keep = window.scrollY;
        meta = d.meta ?? null;
        selectedId = d.selected ?? null;
        if (typeof d.css === 'string') {
            const style = document.getElementById('ib-theme');
            if (style) style.textContent = d.css;
        }
        if (d.scheme) document.documentElement.setAttribute('data-scheme', d.scheme);
        else document.documentElement.removeAttribute('data-scheme');
        values = {};
        uploads = {};
        previewWelcome = d.welcome === true;
        previewEmbed = d.embed === true;
        if (meta && typeof d.ending === 'string') {
            recallNodes = [];
            const r = root!;
            r.textContent = '';
            r.appendChild(header());
            const done = el('div', { cls: 'ib-done', 'data-testid': 'form-ending-preview' }, endingKids(d.ending || null));
            previewable(done, '@thanks', 'Pantalla final');
            r.appendChild(done);
            window.scrollTo(0, 0);
            return;
        }
        render(true);
        // Elegir una pregunta en el constructor lleva a su página.
        if (selectedId && paged()) {
            const p = pageOfItem(selectedId);
            if (p !== current) {
                current = p;
                paintPages();
            }
        }
        window.scrollTo(0, keep);
    });
    // v0.1.377 — Tocar la tarjeta (fuera de cualquier elemento) o el fondo de la
    // página también se edita: su diseño (bordes, sombra, fondo…).
    document.addEventListener('click', (e) => {
        if (e.defaultPrevented) return;
        const target = e.target as HTMLElement | null;
        if (!target || target.closest('input,select,textarea,button,a,label')) return;
        const id = target.closest('.ib-card') ? '@card' : '@page';
        parent.postMessage({ type: 'imb-form-select', id }, location.origin);
    });
    // v0.1.407 — con el foco en la vista previa (tras arrastrar), deshacer y rehacer siguen andando.
    window.addEventListener('keydown', (e) => {
        if (!(e.metaKey || e.ctrlKey)) return;
        const k = e.key.toLowerCase();
        if (k !== 'z' && k !== 'y') return;
        e.preventDefault();
        parent.postMessage({ type: 'imb-form-key', key: k === 'y' || e.shiftKey ? 'redo' : 'undo' }, location.origin);
    });
    parent.postMessage({ type: 'imb-form-ready' }, location.origin);
}

// v0.1.360 — un enlace para actualizar un registro: el formulario espera sus datos.
const pendingEdit = initialEditCode();
if (pendingEdit && meta?.edit_links && !meta.closed) editLoading = true;
// v0.1.375 — antes de pintar, así el aviso de cookies sale con la página.
startDirectTags();

render(false);

// v0.1.352 — el sello se pide al primer contacto con el formulario (no al cargarlo).
if (!BOOT.preview) {
    for (const ev of ['pointerdown', 'focusin', 'keydown', 'touchstart'] as const) {
        app.addEventListener(ev, kickStamp, { once: true, passive: true });
    }
}

// v0.1.358 — estadísticas y guardar el avance.
if (!BOOT.preview && meta && !meta.closed) {
    // Empezó a responder: la primera vez que toca algo DENTRO de una pregunta
    // (o «Empezar» en la bienvenida); y la última que tocó es donde lo dejó.
    const touch = (e: Event): void => {
        const t = e.target as Element | null;
        const q = t?.closest?.('[data-q]')?.getAttribute('data-q');
        if (q) lastItem = q;
        if (q || t?.closest?.('[data-testid="form-welcome-start"]')) trackStart();
        // Empezó a responder sin elegir «Continuar»: lo nuevo reemplaza lo guardado.
        if (q && resumeOffer && e.type !== 'focusin') {
            resumeOffer = null;
            document.querySelector('[data-testid="form-resume"]')?.remove();
            persistLocal();
        }
    };
    for (const ev of ['input', 'change', 'click', 'focusin'] as const) app.addEventListener(ev, touch, { passive: true });
    window.addEventListener('pagehide', () => {
        trackLeave();
        flushStats(true);
    });
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flushStats(true);
    });

    const params = new URLSearchParams(location.search);
    const code = params.get('seguir');
    // v0.1.361 — vuelve del pago: se muestra cómo quedó (la referencia sale de la barra).
    const payRef = params.get('pago');
    if (payRef && !BOOT.preview) {
        for (const k of ['pago', 'collection_id', 'collection_status', 'payment_id', 'status', 'external_reference', 'payment_type', 'merchant_order_id', 'preference_id', 'site_id', 'processing_mode', 'merchant_account_id', 'id', 'env']) params.delete(k);
        try {
            history.replaceState(null, '', location.pathname + (params.toString() ? `?${params.toString()}` : '') + location.hash);
        } catch {
            // nada
        }
        paymentReturn(payRef);
    } else if (params.get('suscripcion') && !BOOT.preview) {
        // v0.1.368 — vuelve de autorizar el pago en Mercado Pago (o PayPal, v0.1.373).
        const subRef = params.get('suscripcion')!;
        // v0.1.373 — PayPal vuelve con `cancelado=1` si la persona se arrepintió.
        const subCancelled = params.get('cancelado') === '1';
        for (const k of ['suscripcion', 'cancelado', 'preapproval_id', 'status', 'external_reference', 'subscription_id', 'ba_token', 'token']) params.delete(k);
        try {
            history.replaceState(null, '', location.pathname + (params.toString() ? `?${params.toString()}` : '') + location.hash);
        } catch {
            // nada
        }
        subscriptionReturn(subRef, 0, subCancelled);
    } else if (editLoading && pendingEdit) {
        // El código no queda en la barra (se copia o se comparte sin querer):
        // esta pestaña lo recuerda si se recarga.
        if (params.has('editar')) {
            params.delete('editar');
            try {
                history.replaceState(null, '', location.pathname + (params.toString() ? `?${params.toString()}` : '') + location.hash);
            } catch {
                // nada
            }
        }
        try {
            sessionStorage.setItem(EDIT_KEY, pendingEdit);
        } catch {
            // nada
        }
        fetch(`${API}/edit/${encodeURIComponent(pendingEdit)}`, { credentials: 'omit', cache: 'no-store' })
            .then((r) =>
                r.ok
                    ? (r.json() as Promise<PublicFormEdit>)
                    : r.json().then(
                          (b: { message?: string; code?: string }) => Promise.reject(new Error(r.status === 403 && b.message ? b.message : '')),
                          () => Promise.reject(new Error('')),
                      ),
            )
            .then((d) => {
                editCode = pendingEdit;
                editFiles = d.files ?? {};
                editLoading = false;
                noteText = 'Estás actualizando tus datos. Cambia lo que haga falta y toca «Guardar cambios».';
                applyDraft(d.values ?? {}, 0);
            })
            .catch((err: Error) => editGone(err.message || undefined));
    } else if (code && meta.save_progress?.email) {
        // El enlace del correo: lo guardado se retoma en el paso donde quedó.
        params.delete('seguir');
        const clean = location.pathname + (params.toString() ? `?${params.toString()}` : '') + location.hash;
        try {
            history.replaceState(null, '', clean);
        } catch {
            // nada
        }
        fetch(`${API}/drafts/${encodeURIComponent(code)}`, { credentials: 'omit', cache: 'no-store' })
            .then((r) => (r.ok ? (r.json() as Promise<{ values?: Record<string, unknown>; page?: number }>) : Promise.reject(new Error(String(r.status)))))
            .then((d) => {
                draftCode = code;
                noteText = 'Retomaste tus respuestas guardadas. Sigue donde quedaste.';
                applyDraft(d.values ?? {}, typeof d.page === 'number' ? d.page : 0);
            })
            .catch(() => {
                noteText = 'Ese enlace para seguir venció o ya se usó. Puedes empezar de nuevo aquí.';
                render(false);
            });
    } else if (meta.save_progress?.device && !DEMO) {
        const local = readLocal();
        if (local) {
            resumeOffer = { v: local.v, p: local.p };
            draftCode = local.c;
            render(false);
        }
    }
    // Volver del pago no es otra visita.
    if (!payRef) trackView();
}
