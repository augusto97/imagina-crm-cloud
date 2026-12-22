import { useEffect, useMemo, useRef } from 'react';
import { EMAIL_DARK_MEDIA, localizeGoogleFonts } from '@imagina-base/shared';

import { cn } from '@/lib/utils';

import type { DragSource, DropTarget } from './emailDesignOps';
import type { DropGeometry, DropResolution } from './emailDnd';
import type { InlineKind } from './emailInline';
import { INLINE_CSS, openInlineHost, type InlineHost } from './emailInlineDom';

/**
 * v0.1.265 — Vista previa del correo en un iframe aislado (ADR-S34).
 *
 * El HTML es EXACTAMENTE el que sale por correo (lo arma `renderEmailHtml`
 * de packages/shared): así lo que se ve aquí es lo que recibe Gmail/Outlook,
 * sin que los estilos de la app lo contaminen. `sandbox` sin `allow-scripts`
 * — nada adentro ejecuta código (la firma y el bloque «HTML propio» los
 * escribe una persona) — pero con `allow-same-origin` para que la app pueda
 * escuchar los eventos y marcar el bloque elegido.
 *
 * v0.1.270 — Además:
 *  - ARRASTRAR Y SOLTAR: los bloques se arrastran para reordenarlos (también
 *    dentro y fuera de las columnas) y los del panel de la izquierda se sueltan
 *    donde se quieran; una línea muestra dónde caen. Los listeners viven en la
 *    app (el iframe no ejecuta scripts) y se vuelven a poner tras cada escritura.
 *  - Barra flotante del bloque elegido (subir, bajar, duplicar, eliminar).
 *  - Vista en MODO OSCURO: con colores propios del tema, se muestran esos
 *    (el `@media (prefers-color-scheme: dark)` pasa a `@media all`); sin ellos,
 *    se simula lo que hacen Gmail/Outlook (invierten los colores claros).
 *  - Los atajos del teclado funcionan también con el foco dentro del iframe.
 *
 * v0.1.524 — Además:
 *  - «+» ENTRE BLOQUES: aparece al pasar cerca de un borde y, siempre, debajo
 *    del bloque elegido (en el celular no hay puntero que pase por encima).
 *  - ESCRIBIR SOBRE EL CORREO: clic en un bloque ya elegido (o doble clic) →
 *    `onEditRequest`; con `editing`, el texto del bloque se cambia por un
 *    lugar donde la app monta su editor (`onEditHost`). El documento queda
 *    congelado mientras se escribe y el aislamiento es el de siempre: el
 *    editor corre en la app, adentro del iframe no se ejecuta nada.
 */
const EDITOR_CSS = `
:root{--ib-ui:#0e7490;--ib-ink:#fff;}
[data-ib-block]{cursor:pointer;outline:1px solid transparent;outline-offset:-1px;transition:outline-color .12s;}
[data-ib-block]:hover{outline-color:color-mix(in srgb,var(--ib-ui) 45%,transparent);}
[data-ib-block][draggable="true"]{cursor:grab;}
[data-ib-selected]{outline:2px solid var(--ib-ui) !important;outline-offset:-2px;}
[data-ib-dragging]{opacity:.35;}
a{pointer-events:none;}
img{-webkit-user-drag:none;}
#ib-drop-line{position:absolute;height:4px;margin-top:-2px;background:var(--ib-ui);border-radius:2px;pointer-events:none;z-index:2147483646;box-shadow:0 0 0 2px rgba(255,255,255,.85);}
#ib-drop-line::before,#ib-drop-line::after{content:"";position:absolute;top:-3px;width:10px;height:10px;border-radius:50%;background:var(--ib-ui);}
#ib-drop-line::before{left:-5px;}#ib-drop-line::after{right:-5px;}
#ib-toolbar{position:absolute;z-index:2147483647;display:flex;align-items:center;gap:1px;padding:3px;background:#111827;border-radius:9px;box-shadow:0 1px 2px rgba(0,0,0,.2),0 8px 20px -6px rgba(0,0,0,.4);font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;}
#ib-toolbar span{color:#fff;font-size:11px;font-weight:600;padding:0 6px 0 7px;white-space:nowrap;}
#ib-toolbar button{all:unset;display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:6px;color:#e5e7eb;cursor:pointer;}
#ib-toolbar button:hover{background:rgba(255,255,255,.16);color:#fff;}
#ib-toolbar button:focus-visible{outline:2px solid #fff;outline-offset:-2px;}
#ib-toolbar button[disabled]{opacity:.35;cursor:default;background:none;}
#ib-toolbar svg,#ib-plus svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;}
#ib-plus{position:absolute;height:0;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:2147483645;}
#ib-plus[data-hot]::before{content:"";position:absolute;left:0;right:0;top:-1px;height:2px;border-radius:2px;background:var(--ib-ui);}
#ib-plus button{all:unset;position:relative;pointer-events:auto;display:flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:var(--ib-ui);color:var(--ib-ink);cursor:pointer;box-shadow:0 0 0 2px #fff,0 3px 8px rgba(0,0,0,.28);transition:transform .12s;}
#ib-plus button:hover{transform:scale(1.12);}
#ib-plus button:focus-visible{outline:2px solid #111827;outline-offset:3px;}
@media (pointer:coarse){#ib-toolbar button{width:32px;height:32px;}#ib-plus button{width:30px;height:30px;}}
@media (prefers-reduced-motion:reduce){#ib-plus button,[data-ib-block]{transition:none;}}
${INLINE_CSS}`;

/** Simulación del modo oscuro de Gmail/Outlook (invierten los claros). */
const SIMULATED_DARK_CSS = `html{filter:invert(1) hue-rotate(180deg);background:#fff;}img,[data-ib-keep],#ib-drop-line{filter:invert(1) hue-rotate(180deg);}`;

const ICONS: Record<string, string> = {
    edit: '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.4 3.6a2 2 0 0 1 3 3L7.4 18.6 3 20l1.4-4.4Z"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M5 12h14"/><path d="M12 5v14"/></svg>',
    up: '<svg viewBox="0 0 24 24"><path d="m5 12 7-7 7 7"/><path d="M12 19V5"/></svg>',
    down: '<svg viewBox="0 0 24 24"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>',
    duplicate: '<svg viewBox="0 0 24 24"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>',
    remove: '<svg viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>',
};

export type BlockAction = 'edit' | 'up' | 'down' | 'duplicate' | 'remove';

export interface PreviewDnd {
    /** Lo que se está arrastrando ahora (del panel, del esquema o de la vista previa). */
    current: () => DragSource | null;
    start: (src: DragSource) => void;
    end: () => void;
    resolve: (x: number, y: number, g: DropGeometry) => DropResolution | null;
    drop: (target: DropTarget) => void;
}

export interface ToolbarInfo {
    label: string;
    canUp: boolean;
    canDown: boolean;
    /** Se puede escribir sobre él: muestra el lápiz. */
    canEdit?: boolean;
}

/** Punto dentro de la vista previa (coordenadas de SU ventana). */
export interface FramePoint {
    x: number;
    y: number;
}

/** v0.1.524 — Insertar entre bloques: la app dice dónde hay un borde y qué hacer al tocar el «+». */
export interface PreviewInsert {
    /** El borde más cercano al puntero, si hay uno cerca. */
    near: (x: number, y: number, g: DropGeometry) => DropResolution | null;
    /** El de debajo del bloque elegido. */
    below: (g: DropGeometry) => DropResolution | null;
    /** El menú está abierto: el «+» se queda quieto. */
    open: boolean;
    onPick: (target: DropTarget, at: FramePoint) => void;
}

/** El borde del color de la app (la marca de la empresa), que adentro del iframe no se hereda. */
function appColor(name: string, fallback: string): string {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v ? `hsl(${v})` : fallback;
}

/** Aplica el modo de color de la vista previa al HTML del correo. */
export function previewHtmlFor(source: string, dark: boolean): string {
    // v0.1.272 — Las fuentes web, servidas por la app (la CSP no deja pedirlas
    // a Google Fonts): se ve exactamente la letra que verá quien lo reciba.
    const html = source ? localizeGoogleFonts(source, typeof window === 'undefined' ? '' : window.location.origin) : source;
    if (!dark || !html) return html;
    if (html.includes(EMAIL_DARK_MEDIA)) return html.split(EMAIL_DARK_MEDIA).join('@media all');
    return html.replace('</head>', `<style data-ib-sim>${SIMULATED_DARK_CSS}</style></head>`);
}

export function EmailPreviewFrame({
    html,
    onSelect,
    width,
    className,
    interactive = true,
    dark = false,
    dnd,
    toolbar,
    onAction,
    onKeyDown,
    insert,
    editing = null,
    onEditRequest,
    onEditHost,
    title = 'Vista previa del correo',
}: {
    html: string;
    onSelect?: (id: string | null) => void;
    /** Ancho del "dispositivo" (px) o null = todo el espacio. */
    width?: number | null;
    className?: string;
    interactive?: boolean;
    /** Ver el correo como en un programa en modo oscuro. */
    dark?: boolean;
    dnd?: PreviewDnd;
    /** Barra del bloque elegido (null = sin barra). */
    toolbar?: ToolbarInfo | null;
    onAction?: (action: BlockAction) => void;
    onKeyDown?: (e: KeyboardEvent) => void;
    /** v0.1.524 — el «+» entre bloques. */
    insert?: PreviewInsert;
    /** v0.1.524 — bloque que se está escribiendo sobre el correo. */
    editing?: { id: string; kind: InlineKind } | null;
    /** Clic en el bloque ya elegido (o doble clic): quiere escribir ahí. */
    onEditRequest?: (id: string, at: FramePoint) => void;
    /** El lugar donde la app monta su editor (null al terminar, o si ese bloque no se pudo abrir). */
    onEditHost?: (host: InlineHost | null, id: string) => void;
    title?: string;
}): JSX.Element {
    const ref = useRef<HTMLIFrameElement | null>(null);
    const editingId = editing?.id ?? null;
    const editingKind = editing?.kind ?? null;
    const cb = useRef({ onSelect, dnd, onAction, onKeyDown, toolbar, insert, editingId, onEditRequest, onEditHost });
    cb.current = { onSelect, dnd, onAction, onKeyDown, toolbar, insert, editingId, onEditRequest, onEditHost };
    const latestHtml = useMemo(() => previewHtmlFor(html, dark), [html, dark]);
    // Mientras se escribe, el documento no se reescribe (se perdería el
    // cursor): lo escrito ya se ve. Al terminar se dibuja el correo de verdad.
    const frozen = useRef(latestHtml);
    if (!editingId) frozen.current = latestHtml;
    const finalHtml = frozen.current;
    /** Vuelve a ubicar la barra y el «+» (tras cada escritura y al dejar de escribir). */
    const decorate = useRef<() => void>(() => undefined);
    const shownSelection = useRef<string | null>(null);

    useEffect(() => {
        const frame = ref.current;
        const doc = frame?.contentDocument;
        const win = frame?.contentWindow;
        if (!frame || !doc || !win) return;
        const scrollY = win.scrollY ?? 0;
        // `document.open()` borra los listeners del documento Y de su ventana
        // (spec HTML): se vuelven a poner después de cada escritura.
        doc.open();
        doc.write(finalHtml);
        doc.close();
        win.scrollTo(0, scrollY);
        if (!interactive) return;

        const style = doc.createElement('style');
        style.textContent = EDITOR_CSS;
        doc.head?.appendChild(style);
        doc.documentElement.style.setProperty('--ib-ui', appColor('--imcrm-primary', '#0e7490'));
        doc.documentElement.style.setProperty('--ib-ink', appColor('--imcrm-primary-foreground', '#ffffff'));
        // Elegido desde la estructura o recién agregado: que quede a la vista.
        const chosen = doc.querySelector<HTMLElement>('[data-ib-selected]');
        const chosenId = chosen?.getAttribute('data-ib-block') ?? null;
        if (chosen && chosenId !== shownSelection.current) {
            const r = chosen.getBoundingClientRect();
            if (r.top < 40 || r.top > win.innerHeight - 60) win.scrollBy(0, r.top - Math.min(120, win.innerHeight / 4));
        }
        shownSelection.current = chosenId;

        const canDrag = Boolean(cb.current.dnd);
        if (canDrag) {
            doc.querySelectorAll<HTMLElement>('[data-ib-block]').forEach((el) => {
                if (el.getAttribute('data-ib-block') !== '__signature') el.setAttribute('draggable', 'true');
            });
            doc.querySelectorAll('img').forEach((img) => img.setAttribute('draggable', 'false'));
        }

        // --- Barra flotante del bloque elegido -------------------------------
        const placeToolbar = (): void => {
            doc.getElementById('ib-toolbar')?.remove();
            const info = cb.current.toolbar;
            const el = doc.querySelector<HTMLElement>('[data-ib-selected]');
            if (!info || !el || !doc.body || cb.current.editingId) return;
            const r = el.getBoundingClientRect();
            const bar = doc.createElement('div');
            bar.id = 'ib-toolbar';
            bar.setAttribute('data-ib-keep', '');
            const btn = (action: BlockAction, label: string, disabled = false): string =>
                `<button type="button" data-ib-action="${action}" title="${label}" aria-label="${label}"${disabled ? ' disabled' : ''}>${ICONS[action]}</button>`;
            const label = doc.createElement('span');
            label.textContent = info.label;
            bar.appendChild(label);
            bar.insertAdjacentHTML(
                'beforeend',
                (info.canEdit ? btn('edit', 'Escribir aquí') : '') + btn('up', 'Subir', !info.canUp) + btn('down', 'Bajar', !info.canDown) + btn('duplicate', 'Duplicar') + btn('remove', 'Eliminar'),
            );
            doc.body.appendChild(bar);
            const top = Math.max(win.scrollY + 2, r.top + win.scrollY - bar.offsetHeight - 2);
            const left = Math.max(2, Math.min(r.right + win.scrollX - bar.offsetWidth, win.innerWidth - bar.offsetWidth - 2));
            bar.style.top = `${top}px`;
            bar.style.left = `${left}px`;
        };

        // --- Arrastrar y soltar --------------------------------------------
        const box = (el: Element): { top: number; bottom: number; left: number; right: number } => {
            const r = el.getBoundingClientRect();
            return { top: r.top + win.scrollY, bottom: r.bottom + win.scrollY, left: r.left + win.scrollX, right: r.right + win.scrollX };
        };
        const geometry = (): DropGeometry | null => {
            const sheet = doc.querySelector('.ib-container');
            if (!sheet) return null;
            const top = Array.from(doc.querySelectorAll('.ib-container > tbody > tr > td[data-ib-block]')).map((el) => ({
                id: el.getAttribute('data-ib-block') ?? '',
                box: box(el),
            }));
            const columns = Array.from(doc.querySelectorAll('[data-ib-col]')).map((el) => {
                const raw = el.getAttribute('data-ib-col') ?? '';
                const cut = raw.lastIndexOf(':');
                return {
                    parentId: raw.slice(0, cut),
                    columnIndex: Number(raw.slice(cut + 1)),
                    box: box(el),
                    blocks: Array.from(el.querySelectorAll('[data-ib-block]')).map((b) => ({ id: b.getAttribute('data-ib-block') ?? '', box: box(b) })),
                };
            });
            return { sheet: box(sheet), top, columns };
        };

        // --- El «+» entre bloques --------------------------------------------
        let gap: DropResolution | null = null;
        const placePlus = (next: DropResolution | null, hot: boolean): void => {
            gap = next;
            let el = doc.getElementById('ib-plus');
            if (!next || !doc.body) {
                el?.remove();
                return;
            }
            if (!el) {
                el = doc.createElement('div');
                el.id = 'ib-plus';
                el.setAttribute('data-ib-keep', '');
                el.innerHTML = `<button type="button" title="Agregar aquí" aria-label="Agregar un bloque aquí">${ICONS.plus}</button>`;
                doc.body.appendChild(el);
            }
            el.toggleAttribute('data-hot', hot);
            el.style.top = `${next.line.top}px`;
            el.style.left = `${next.line.left}px`;
            el.style.width = `${next.line.width}px`;
        };
        const restPlus = (): void => {
            const ins = cb.current.insert;
            const g = ins && !cb.current.editingId ? geometry() : null;
            placePlus(ins && g ? ins.below(g) : null, false);
        };
        const onMouseMove = (e: MouseEvent): void => {
            const ins = cb.current.insert;
            if (!ins || ins.open || cb.current.editingId || cb.current.dnd?.current() || e.buttons !== 0) return;
            if ((e.target as Element | null)?.closest?.('#ib-plus, #ib-toolbar')) return;
            const g = geometry();
            const near = g ? ins.near(e.clientX + win.scrollX, e.clientY + win.scrollY, g) : null;
            if (near) placePlus(near, true);
            else if (doc.getElementById('ib-plus')?.hasAttribute('data-hot')) restPlus();
        };
        const onMouseLeave = (): void => {
            if (!cb.current.insert?.open) restPlus();
        };
        decorate.current = () => {
            placeToolbar();
            restPlus();
        };
        decorate.current();

        const line = (): HTMLElement => {
            let el = doc.getElementById('ib-drop-line');
            if (!el) {
                el = doc.createElement('div');
                el.id = 'ib-drop-line';
                doc.body?.appendChild(el);
            }
            return el;
        };
        const hideLine = (): void => doc.getElementById('ib-drop-line')?.remove();
        let pending: DropResolution | null = null;

        const onDragStart = (e: DragEvent): void => {
            const el = (e.target as Element | null)?.closest?.('[data-ib-block]');
            const id = el?.getAttribute('data-ib-block');
            const d = cb.current.dnd;
            if (!el || !id || !d || id === '__signature') {
                e.preventDefault();
                return;
            }
            e.stopPropagation();
            e.dataTransfer?.setData('text/plain', '');
            if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
            d.start({ kind: 'move', id });
            doc.getElementById('ib-toolbar')?.remove();
            placePlus(null, false);
            // El "fantasma" del arrastre se saca ANTES de atenuar el bloque.
            window.setTimeout(() => el.setAttribute('data-ib-dragging', ''), 0);
        };
        const onDragOver = (e: DragEvent): void => {
            const d = cb.current.dnd;
            const src = d?.current();
            if (!d || !src) return;
            e.preventDefault();
            placePlus(null, false);
            // Desplazamiento automático cerca de los bordes.
            if (e.clientY < 48) win.scrollBy(0, -14);
            else if (e.clientY > win.innerHeight - 48) win.scrollBy(0, 14);
            const g = geometry();
            pending = g ? d.resolve(e.clientX + win.scrollX, e.clientY + win.scrollY, g) : null;
            if (e.dataTransfer) e.dataTransfer.dropEffect = pending ? (src.kind === 'move' ? 'move' : 'copy') : 'none';
            if (!pending) {
                hideLine();
                return;
            }
            const l = line();
            l.style.top = `${pending.line.top}px`;
            l.style.left = `${pending.line.left}px`;
            l.style.width = `${pending.line.width}px`;
        };
        const onDragLeave = (e: DragEvent): void => {
            if (!e.relatedTarget) {
                hideLine();
                pending = null;
            }
        };
        const onDrop = (e: DragEvent): void => {
            e.preventDefault();
            hideLine();
            const d = cb.current.dnd;
            const target = pending?.target ?? null;
            pending = null;
            if (d && target) d.drop(target);
            d?.end();
        };
        const onDragEnd = (): void => {
            hideLine();
            doc.querySelectorAll('[data-ib-dragging]').forEach((el) => el.removeAttribute('data-ib-dragging'));
            cb.current.dnd?.end();
            decorate.current();
        };

        // --- Clicks y teclado ------------------------------------------------
        const onClick = (e: Event): void => {
            e.preventDefault();
            const target = e.target as Element | null;
            const action = target?.closest?.('[data-ib-action]');
            if (action) {
                if (!action.hasAttribute('disabled')) cb.current.onAction?.(action.getAttribute('data-ib-action') as BlockAction);
                return;
            }
            const plus = target?.closest?.('#ib-plus button');
            if (plus) {
                const r = plus.getBoundingClientRect();
                if (gap) cb.current.insert?.onPick(gap.target, { x: r.left + r.width / 2, y: r.bottom });
                return;
            }
            const block = target?.closest?.('[data-ib-block]');
            const id = block?.getAttribute('data-ib-block') ?? null;
            // Adentro de lo que se está escribiendo, el clic sólo mueve el cursor.
            if (id && id === cb.current.editingId) return;
            if (id && block?.hasAttribute('data-ib-selected') && cb.current.toolbar?.canEdit && cb.current.onEditRequest) {
                const at = e as MouseEvent;
                cb.current.onEditRequest(id, { x: at.clientX, y: at.clientY });
                return;
            }
            cb.current.onSelect?.(id);
        };
        const onKey = (e: KeyboardEvent): void => cb.current.onKeyDown?.(e);
        const onResize = (): void => decorate.current();
        // Un desplegable de la app no se entera de un clic adentro del iframe
        // (es otro documento): se le avisa, y se cierra como con cualquier clic afuera.
        const onPointerDown = (): void => {
            frame.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        };

        doc.addEventListener('pointerdown', onPointerDown);
        doc.addEventListener('mousemove', onMouseMove);
        doc.documentElement.addEventListener('mouseleave', onMouseLeave);
        doc.addEventListener('click', onClick, true);
        doc.addEventListener('keydown', onKey);
        doc.addEventListener('dragstart', onDragStart);
        doc.addEventListener('dragover', onDragOver);
        doc.addEventListener('dragleave', onDragLeave);
        doc.addEventListener('drop', onDrop);
        doc.addEventListener('dragend', onDragEnd);
        win.addEventListener('resize', onResize);
        const root = doc.documentElement;
        return () => {
            decorate.current = () => undefined;
            doc.removeEventListener('pointerdown', onPointerDown);
            doc.removeEventListener('mousemove', onMouseMove);
            root?.removeEventListener('mouseleave', onMouseLeave);
            doc.removeEventListener('click', onClick, true);
            doc.removeEventListener('keydown', onKey);
            doc.removeEventListener('dragstart', onDragStart);
            doc.removeEventListener('dragover', onDragOver);
            doc.removeEventListener('dragleave', onDragLeave);
            doc.removeEventListener('drop', onDrop);
            doc.removeEventListener('dragend', onDragEnd);
            win.removeEventListener('resize', onResize);
        };
    }, [finalHtml, interactive]);

    // Escribir sobre el correo: el texto del bloque deja su lugar al editor de
    // la app; al terminar vuelve lo que había (y, si algo cambió, el efecto de
    // arriba dibuja el correo nuevo). Va DESPUÉS de aquél: necesita su documento.
    useEffect(() => {
        const frame = ref.current;
        const doc = frame?.contentDocument;
        if (!editingId || !editingKind || !frame || !doc) return;
        const host = openInlineHost(frame, doc, editingId, editingKind);
        doc.getElementById('ib-toolbar')?.remove();
        doc.getElementById('ib-plus')?.remove();
        cb.current.onEditHost?.(host, editingId);
        return () => {
            cb.current.onEditHost?.(null, editingId);
            host?.restore();
            decorate.current();
        };
    }, [editingId, editingKind]);

    // La barra cambia (p. ej. "Subir" deshabilitado) sin reescribir el documento.
    const toolbarKey = toolbar ? `${toolbar.label}|${toolbar.canUp}|${toolbar.canDown}` : '';
    useEffect(() => {
        const doc = ref.current?.contentDocument;
        if (!doc || !interactive) return;
        const bar = doc.getElementById('ib-toolbar');
        if (!toolbar) bar?.remove();
        else if (bar) {
            bar.querySelector('[data-ib-action="up"]')?.toggleAttribute('disabled', !toolbar.canUp);
            bar.querySelector('[data-ib-action="down"]')?.toggleAttribute('disabled', !toolbar.canDown);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [toolbarKey, interactive]);

    return (
        <iframe
            ref={ref}
            title={title}
            sandbox="allow-same-origin"
            data-testid="email-preview-frame"
            className={cn('imcrm-block imcrm-h-full imcrm-border-0', dark ? 'imcrm-bg-neutral-900' : 'imcrm-bg-white', className)}
            style={{ width: width ? `${width}px` : '100%', maxWidth: '100%' }}
        />
    );
}

/** Miniatura no interactiva (escala un render de 600px a `width`). `crop`: sólo la hoja, sin el aire de alrededor. */
export function EmailThumbnail({ html, width = 220, height = 150, className, crop = false }: { html: string; width?: number; height?: number; className?: string; crop?: boolean }): JSX.Element {
    const scale = width / (crop ? 600 : 660);
    return (
        <div
            className={cn('imcrm-relative imcrm-shrink-0 imcrm-overflow-hidden imcrm-rounded-md imcrm-border imcrm-border-border imcrm-bg-white', className)}
            style={{ width, height }}
            aria-hidden
        >
            <iframe
                title="Miniatura"
                sandbox=""
                srcDoc={localizeGoogleFonts(html, window.location.origin)}
                tabIndex={-1}
                loading="lazy"
                className="imcrm-pointer-events-none imcrm-absolute imcrm-left-0 imcrm-top-0 imcrm-origin-top-left imcrm-border-0"
                style={{ width: 660, height: height / scale + (crop ? 24 : 0), transform: `scale(${scale})${crop ? ' translate(-30px, -24px)' : ''}` }}
            />
        </div>
    );
}
