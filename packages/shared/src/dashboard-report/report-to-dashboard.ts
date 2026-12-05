/**
 * v0.1.493 (ADR-S118) — Un informe (ya retirado) como widgets de tablero: la
 * MISMA regla de la migración 0144, para lo que llegue después (una copia de
 * empresa hecha antes de retirarlos, al importarse en otro servidor).
 *
 * título → `heading` · texto → `text` (con su formato: desde v0.1.493 el bloque
 * de texto entiende `**negrita**` y `[enlace](url)`; la 0144 lo dejaba plano) ·
 * separador → `divider` · dato → el mismo widget · columnas → sus 2-3 datos
 * lado a lado con el alto del mayor · salto de página y lo desconocido → nada.
 */

export interface ConvertedWidget {
    id: string;
    type: string;
    title: string;
    list_id: number;
    config: Record<string, unknown>;
    layout: { x: number; y: number; w: number; h: number };
}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function dataHeight(type: string): number {
    if (type === 'kpi' || type === 'stat_delta') return 2;
    if (type === 'gauge') return 3;
    if (type === 'table' || type === 'pivot' || type === 'forecast') return 5;
    return 4;
}

/** El texto con formato sencillo del informe, en texto plano. */
export function plainReportText(text: string): string {
    return text.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1 ($2)').replace(/\*\*/g, '');
}

function dataWidget(id: string, raw: unknown, x: number, y: number, w: number, h: number): ConvertedWidget | null {
    if (!isObj(raw) || str(raw.type) === '') return null;
    const listId = Number(raw.list_id);
    return {
        id,
        type: str(raw.type),
        title: str(raw.title),
        list_id: Number.isFinite(listId) && listId > 0 ? listId : 0,
        config: isObj(raw.config) ? raw.config : {},
        layout: { x, y, w, h },
    };
}

export function reportBlocksToWidgets(prefix: string, blocks: unknown): ConvertedWidget[] {
    const out: ConvertedWidget[] = [];
    let y = 0;
    let seq = 0;
    for (const b of Array.isArray(blocks) ? blocks : []) {
        seq++;
        if (!isObj(b)) continue;
        const id = `${prefix}-${seq}`;
        const type = str(b.type);
        if (type === 'heading') {
            out.push({ id, type: 'heading', title: str(b.text), list_id: 0, config: { subtitle: str(b.subtitle) }, layout: { x: 0, y, w: 12, h: 1 } });
            y += 1;
        } else if (type === 'text') {
            const text = str(b.text);
            const plain = plainReportText(text);
            const lines = plain.split('\n').length - 1;
            const h = Math.max(2, Math.min(8, 1 + Math.ceil(plain.length / 160) + Math.floor(lines / 3)));
            out.push({ id, type: 'text', title: '', list_id: 0, config: { text }, layout: { x: 0, y, w: 12, h } });
            y += h;
        } else if (type === 'divider') {
            out.push({ id, type: 'divider', title: '', list_id: 0, config: {}, layout: { x: 0, y, w: 12, h: 1 } });
            y += 1;
        } else if (type === 'widget') {
            const raw = b.widget;
            const h = dataHeight(isObj(raw) ? str(raw.type) : '');
            const w = dataWidget(id, raw, 0, y, 12, h);
            if (w) {
                out.push(w);
                y += h;
            }
        } else if (type === 'columns' && Array.isArray(b.children) && b.children.length > 0) {
            const kids = b.children.slice(0, 3);
            const width = Math.floor(12 / kids.length);
            const h = Math.max(...kids.map((k) => dataHeight(isObj(k) && isObj(k.widget) ? str(k.widget.type) : '')));
            kids.forEach((k, i) => {
                const w = dataWidget(`${id}-${i}`, isObj(k) ? k.widget : null, i * width, y, width, h);
                if (w) out.push(w);
            });
            y += h;
        }
    }
    return out;
}

/** Los ajustes del tablero que sale de un informe: estilo Informe y su período por defecto. */
export function reportDashboardSettings(settings: unknown, reportId: number): Record<string, unknown> {
    const s = isObj(settings) ? settings : {};
    return {
        style: 'informe',
        ...(str(s.period) !== '' ? { default_period: str(s.period) } : {}),
        ...(str(s.compare) !== '' ? { default_compare: str(s.compare) } : {}),
        from_report_id: reportId,
    };
}
