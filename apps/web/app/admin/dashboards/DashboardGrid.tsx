import { useEffect, useState } from 'react';
import GridLayout, { WidthProvider } from 'react-grid-layout/legacy';
import type { Layout, LayoutItem } from 'react-grid-layout';

import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';

import {
    defaultLayoutForType,
    minLayoutForType,
    type WidgetSpec,
} from '@/types/dashboard';

import { FIT_MAX_UNITS, fitsContent, hmForUnits, mobileLayout, MOBILE_ROW_PX, unitsForPx } from './mobileLayout';
import { useContainerWidth } from './widgets/useContainerWidth';

// `WidthProvider` mide el contenedor y le pasa `width` al grid.
// Antes usábamos `Responsive` con breakpoints lg/md/sm/xs/xxs y
// distintos `cols` por breakpoint — eso recompactaba los widgets al
// achicar la ventana y disparaba `onLayoutChange` con el layout mobile,
// que terminaba persistido como canónico (¡pérdida de la posición
// real!). La UI del plugin es desktop-only (CLAUDE.md §17, ≥1024px),
// así que un grid no-responsive de 12 columnas fijas es lo correcto.
const SizedGrid = WidthProvider(GridLayout);

/** Layout que se persiste al soltar (`hm` = alto propio en el celular). */
export interface GridLayoutChange {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    hm?: number;
}

interface DashboardGridProps {
    widgets: WidgetSpec[];
    onLayoutChange: (layouts: GridLayoutChange[]) => void;
    children: (widget: WidgetSpec) => React.ReactNode;
    /**
     * v0.1.286 — sin permiso para editar el tablero no se arrastra ni se
     * redimensiona (antes se podía y el guardado terminaba en 403).
     */
    editable?: boolean;
}

/**
 * Grid resizable + drag-and-drop para los widgets del Dashboard.
 *
 * Persistencia: SOLO en `onDragStop` y `onResizeStop` — ambos disparan
 * únicamente cuando el usuario suelta el drag/resize manual. Antes
 * usábamos `onLayoutChange` que también dispara en mount inicial y en
 * cada paso del drag → causaba PATCHes espurios y, peor aún, persistía
 * el layout reorganizado por el responsive en breakpoints angostos.
 */
export function DashboardGrid({
    widgets,
    onLayoutChange,
    children,
    editable = true,
}: DashboardGridProps): JSX.Element {
    // v0.1.101 — en contenedores ANGOSTOS (celular) el grid de 12
    // columnas produce widgets-astilla ilegibles. Bajo 640px se apila en el
    // orden visual (y→x), sin arrastrar y SIN persistir la posición: el
    // layout canónico de desktop queda intacto.
    const [wrapRef, width] = useContainerWidth<HTMLDivElement>();
    const stacked = width > 0 && width < 640;
    const fit = useMeasuredRows(wrapRef, stacked);

    if (stacked) {
        // v0.1.489 — de a dos: los indicadores y medidores comparten fila
        // (`mobileLayout`); el resto va a todo el ancho de una grilla de 2.
        // v0.1.490 — con el alto que pide su contenido (medido en pantalla).
        const layout = mobileLayout(widgets, fit);
        const byId = new Map(widgets.map((w) => [w.id, w]));
        const ordered = layout.map((l) => byId.get(l.i)!).filter(Boolean);
        // v0.1.286 — guarda un alto PROPIO del celular (`hm`): achicar un widget
        // en el teléfono no lo achica en el escritorio. Los dos de una fila
        // cambian juntos (si no, quedaba un hueco debajo del más bajo).
        const handleMobileResize = (next: Layout): void => {
            const changed = new Map<string, number>();
            for (const item of layout) {
                const l = next.find((n) => n.i === item.i);
                if (l !== undefined && l.h !== item.h) {
                    // La grilla del celular va en medias filas; se guarda en filas enteras.
                    const hm = hmForUnits(l.h);
                    changed.set(item.i, hm);
                    if (item.partner !== null) changed.set(item.partner, hm);
                }
            }
            onLayoutChange(
                widgets.map((w) => {
                    const cur = w.layout ?? defaultLayoutForType(w.type);
                    const hm = changed.get(w.id) ?? cur.hm;
                    return { id: w.id, x: cur.x, y: cur.y, w: cur.w, h: cur.h, ...(hm !== undefined ? { hm } : {}) };
                }),
            );
        };
        return (
            <div ref={wrapRef}>
                <SizedGrid
                    // En el celular nunca se arrastra (sólo se cambia el alto).
                    className="imcrm-layout imcrm-dash-readonly"
                    cols={2}
                    layout={layout.map(({ partner: _partner, ...l }) => ({ ...l, minW: l.w, maxW: l.w }))}
                    rowHeight={MOBILE_ROW_PX}
                    margin={[12, 12]}
                    containerPadding={[0, 0]}
                    isDraggable={false}
                    isResizable={editable}
                    resizeHandles={['s']}
                    compactType="vertical"
                    onResizeStop={handleMobileResize}
                >
                    {ordered.map((w) => (
                        <div key={w.id}>
                            <div className="imcrm-h-full" data-mobile-slot={fitsContent(w) ? w.id : undefined}>
                                {children(w)}
                            </div>
                        </div>
                    ))}
                </SizedGrid>
            </div>
        );
    }

    return (
        <div ref={wrapRef}>
            <DesktopGrid widgets={widgets} onLayoutChange={onLayoutChange} editable={editable}>
                {children}
            </DesktopGrid>
        </div>
    );
}

/**
 * v0.1.490 — El alto que pide el CONTENIDO de una tarjeta (px): hasta el borde
 * de abajo de lo último que se ve (texto, barras, dibujos), más su margen.
 * Las cajas que se estiran no cuentan (no son hojas); lo que está fuera de la
 * vista dentro de un scroll sí (la tarjeta crece para mostrarlo).
 */
const TEXT_LINE_TAGS = new Set(['IMG', 'P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);

export function contentHeightPx(slot: HTMLElement): number | null {
    const card = slot.querySelector<HTMLElement>('[data-widget-card]');
    const body = card?.querySelector<HTMLElement>('.imcrm-widget-body');
    if (!card || !body) return null;
    const top = card.getBoundingClientRect().top;
    let bottom = 0;
    const walk = (el: Element): void => {
        for (const child of Array.from(el.children)) {
            if (child.getAttribute('role') === 'tooltip') continue;
            const r = child.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            // v0.1.493 — un renglón de texto (párrafo, viñeta, título) cuenta
            // entero: el borde de un enlace o una negrita adentro queda más
            // arriba que el del renglón, y el último se cortaba.
            const leaf = child.children.length === 0 || child.tagName.toLowerCase() === 'svg' || TEXT_LINE_TAGS.has(child.tagName);
            if (leaf) bottom = Math.max(bottom, r.bottom - top);
            else walk(child);
        }
    };
    walk(body);
    if (bottom <= 0) return null;
    const cs = getComputedStyle(card);
    // El período del widget flota en la esquina de abajo (en pantallas
    // táctiles): se le deja su lugar para que no tape la última fila.
    const badge = card.querySelector<HTMLElement>('[data-testid="imcrm-period-badge"]');
    const badgeH = badge && getComputedStyle(badge).position === 'absolute' && badge.getBoundingClientRect().bottom - card.getBoundingClientRect().top > card.clientHeight / 2
        ? badge.getBoundingClientRect().height + 6
        : 0;
    return bottom + badgeH + (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
}

/** Mide las tarjetas del celular cuando su contenido cambia (llegan los datos, se achica la pantalla). */
function useMeasuredRows(wrapRef: React.RefObject<HTMLDivElement>, active: boolean): ReadonlyMap<string, number> {
    const [fit, setFit] = useState<ReadonlyMap<string, number>>(() => new Map());
    useEffect(() => {
        const root = wrapRef.current;
        if (!active || root === null || typeof ResizeObserver === 'undefined') return;
        let timer: number | null = null;
        const measure = (): void => {
            timer = null;
            const next = new Map<string, number>();
            root.querySelectorAll<HTMLElement>('[data-mobile-slot]').forEach((slot) => {
                const id = slot.dataset.mobileSlot;
                const px = contentHeightPx(slot);
                if (id && px !== null) next.set(id, Math.min(FIT_MAX_UNITS, unitsForPx(px)));
            });
            setFit((prev) => (prev.size === next.size && [...next].every(([k, v]) => prev.get(k) === v) ? prev : next));
        };
        const schedule = (): void => {
            if (timer === null) timer = window.setTimeout(measure, 120);
        };
        const mo = new MutationObserver(schedule);
        mo.observe(root, { childList: true, subtree: true, characterData: true });
        const ro = new ResizeObserver(schedule);
        ro.observe(root);
        // Las letras propias (estilos y ajustes) llegan después y corren el contenido.
        const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
        fonts?.addEventListener?.('loadingdone', schedule);
        void fonts?.ready.then(schedule);
        schedule();
        return () => {
            fonts?.removeEventListener?.('loadingdone', schedule);
            mo.disconnect();
            ro.disconnect();
            if (timer !== null) window.clearTimeout(timer);
        };
    }, [wrapRef, active]);
    return fit;
}

function DesktopGrid({
    widgets,
    onLayoutChange,
    children,
    editable = true,
}: DashboardGridProps): JSX.Element {
    const layout: LayoutItem[] = widgets.map((w, i) => {
        // 0.57.42 — defaults por TIPO si nunca se persistió un layout:
        // KPIs compactos 3×2, charts 4×4, tablas 6×5. Antes todo nacía
        // 4×3 y los KPIs quedaban con la mitad del card vacío.
        const def = defaultLayoutForType(w.type);
        const min = minLayoutForType(w.type);
        return {
            i: w.id,
            x: typeof w.layout?.x === 'number' ? w.layout.x : (i % 3) * 4,
            y: typeof w.layout?.y === 'number' ? w.layout.y : Math.floor(i / 3) * 3,
            w: typeof w.layout?.w === 'number' && w.layout.w > 0 ? w.layout.w : def.w,
            h: typeof w.layout?.h === 'number' && w.layout.h > 0 ? w.layout.h : def.h,
            minW: min.minW,
            minH: min.minH,
        };
    });

    const handleStop = (next: Layout): void => {
        const hmById = new Map(widgets.map((w) => [w.id, w.layout?.hm]));
        onLayoutChange(
            next.map((l) => {
                const hm = hmById.get(l.i);
                return { id: l.i, x: l.x, y: l.y, w: l.w, h: l.h, ...(hm !== undefined ? { hm } : {}) };
            }),
        );
    };

    return (
        <SizedGrid
            // v0.1.482 — en modo lectura el título no se arrastra: sin la manito.
            className={editable ? 'imcrm-layout' : 'imcrm-layout imcrm-dash-readonly'}
            cols={12}
            layout={layout}
            // 0.57.42 — densidad estilo Linear: rowHeight 80→64 y
            // margin 16→12. Un KPI h=2 pasa de 176px a 140px de alto;
            // el dashboard muestra ~25% más contenido por pantalla.
            rowHeight={64}
            margin={[12, 12]}
            containerPadding={[0, 0]}
            isDraggable={editable}
            isResizable={editable}
            // `compactType="vertical"` deja que RGL apile widgets cuando
            // hay huecos verticales, pero NO los reordena horizontalmente
            // como `Responsive` con cols pequeños hacía. La posición x
            // que el usuario eligió se respeta.
            compactType="vertical"
            draggableHandle=".imcrm-drag-handle"
            draggableCancel=".imcrm-no-drag"
            onDragStop={handleStop}
            onResizeStop={handleStop}
        >
            {widgets.map((w) => (
                <div key={w.id}>{children(w)}</div>
            ))}
        </SizedGrid>
    );
}
