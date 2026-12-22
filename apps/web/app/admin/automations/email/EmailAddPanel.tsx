import { useMemo } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import type { EmailBlock, EmailBlockType, EmailInnerBlock } from '@imagina-base/shared';

import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import { BLOCK_GROUPS, BLOCK_ICONS } from './blockIcons';
import { EMAIL_BLOCK_HINTS, EMAIL_BLOCK_LABELS, isInnerType, type DragSource } from './emailDesignOps';
import { EMAIL_SECTIONS, SECTION_GROUP_LABELS, type SectionContext, type SectionGroup } from './emailSections';

/**
 * v0.1.524 — Lo que se puede agregar a un correo: los bloques sueltos, en
 * fichas chicas y por grupos, y las «Secciones listas» (varios bloques ya
 * armados) con un dibujo hecho a partir de SUS bloques. Se usa en el panel de
 * la izquierda (arrastrando o con un clic) y en el menú del «+».
 */
interface Drag {
    onStart: (src: DragSource) => void;
    onEnd: () => void;
}

const dragProps = (drag: Drag | null | undefined, src: () => DragSource): Pick<React.ComponentPropsWithoutRef<'button'>, 'draggable' | 'onDragStart' | 'onDragEnd'> =>
    drag
        ? {
              draggable: true,
              onDragStart: (e) => {
                  e.dataTransfer.setData('text/plain', '');
                  e.dataTransfer.effectAllowed = 'copy';
                  drag.onStart(src());
              },
              onDragEnd: drag.onEnd,
          }
        : {};

const TITLE = 'imcrm-m-0 imcrm-text-[11px] imcrm-font-semibold imcrm-text-muted-foreground';
const TILE =
    'imcrm-flex imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card imcrm-text-foreground imcrm-transition-colors hover:imcrm-border-primary/50 hover:imcrm-bg-primary/5 focus-visible:imcrm-outline-none focus-visible:imcrm-ring-2 focus-visible:imcrm-ring-ring';

function BlockTile({ type, onAdd, drag, small }: { type: EmailBlockType; onAdd: (type: EmailBlockType) => void; drag?: Drag | null; small?: boolean }): JSX.Element {
    const Icon = BLOCK_ICONS[type];
    return (
        <button
            type="button"
            onClick={() => onAdd(type)}
            title={__(EMAIL_BLOCK_HINTS[type])}
            data-block-type={type}
            {...dragProps(drag, () => ({ kind: 'new', type }))}
            className={cn(
                TILE,
                'imcrm-min-h-[62px] imcrm-flex-col imcrm-items-center imcrm-justify-center imcrm-gap-1.5 imcrm-px-1 imcrm-py-2 imcrm-text-center imcrm-text-[11px] imcrm-font-medium imcrm-leading-[13px]',
                small && 'imcrm-border-transparent imcrm-bg-transparent',
                drag && 'imcrm-cursor-grab active:imcrm-cursor-grabbing',
            )}
        >
            <Icon className="imcrm-h-[18px] imcrm-w-[18px] imcrm-text-primary" aria-hidden />
            {__(EMAIL_BLOCK_LABELS[type])}
        </button>
    );
}

export function BlockTiles({ onAdd, drag }: { onAdd: (type: EmailBlockType) => void; drag?: Drag | null }): JSX.Element {
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3" data-testid="email-palette">
            {BLOCK_GROUPS.map((g) => (
                <section key={g.label} className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                    <h3 className={TITLE}>{__(g.label)}</h3>
                    <div className="imcrm-grid imcrm-grid-cols-3 imcrm-gap-1.5">
                        {g.types.map((type) => (
                            <BlockTile key={type} type={type} onAdd={onAdd} drag={drag} />
                        ))}
                    </div>
                </section>
            ))}
        </div>
    );
}

/** El menú del «+»: todo en un vistazo. Dentro de una columna, sólo lo que cabe ahí. */
export function InsertMenu({ ctx, inColumn, onBlock, onSection }: { ctx: SectionContext; inColumn: boolean; onBlock: (type: EmailBlockType) => void; onSection: (key: string) => void }): JSX.Element {
    const types = BLOCK_GROUPS.flatMap((g) => g.types).filter((t) => !inColumn || isInnerType(t));
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3">
            <div className="imcrm-grid imcrm-grid-cols-4 imcrm-gap-0.5">
                {types.map((type) => (
                    <BlockTile key={type} type={type} onAdd={onBlock} small />
                ))}
            </div>
            {!inColumn && (
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-2 imcrm-border-t imcrm-border-border imcrm-pt-3">
                    <h2 className="imcrm-m-0 imcrm-text-[13px] imcrm-font-semibold">{__('Secciones listas')}</h2>
                    <SectionTiles ctx={ctx} onAdd={onSection} />
                </div>
            )}
        </div>
    );
}

const GROUPS: readonly SectionGroup[] = ['start', 'body', 'end'];

export function SectionTiles({ ctx, onAdd, drag }: { ctx: SectionContext; onAdd: (key: string) => void; drag?: Drag | null }): JSX.Element {
    const drawn = useMemo(() => EMAIL_SECTIONS.map((s) => ({ ...s, blocks: s.build(ctx) })), [ctx]);
    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-3" data-testid="email-sections">
            {GROUPS.map((g) => (
                <section key={g} className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                    <h3 className={TITLE}>{__(SECTION_GROUP_LABELS[g])}</h3>
                    <div className="imcrm-grid imcrm-grid-cols-2 imcrm-gap-1.5">
                        {drawn
                            .filter((s) => s.group === g)
                            .map((s) => (
                                <button
                                    key={s.key}
                                    type="button"
                                    onClick={() => onAdd(s.key)}
                                    title={__(s.hint)}
                                    data-section={s.key}
                                    {...dragProps(drag, () => ({ kind: 'section', key: s.key, count: s.blocks.length }))}
                                    className={cn(TILE, 'imcrm-flex-col imcrm-gap-1.5 imcrm-p-1.5 imcrm-text-left', drag && 'imcrm-cursor-grab active:imcrm-cursor-grabbing')}
                                >
                                    <SectionSketch blocks={s.blocks} accent={ctx.accent} />
                                    <span className="imcrm-px-0.5 imcrm-text-[11px] imcrm-font-medium imcrm-leading-[14px]">{__(s.label)}</span>
                                </button>
                            ))}
                    </div>
                </section>
            ))}
        </div>
    );
}

/** Un dibujo simple de los bloques: la hoja del correo es blanca también con la app en oscuro. */
function SectionSketch({ blocks, accent }: { blocks: EmailBlock[]; accent: string }): JSX.Element {
    return (
        <span
            className="imcrm-pointer-events-none imcrm-flex imcrm-h-[66px] imcrm-w-full imcrm-flex-col imcrm-justify-center imcrm-overflow-hidden imcrm-rounded-md imcrm-bg-white imcrm-ring-1 imcrm-ring-black/10"
            aria-hidden
        >
            {blocks.map((b) => (
                <Sketch key={b.id} block={b} accent={accent} />
            ))}
        </span>
    );
}

const SIDE = { left: 'flex-start', center: 'center', right: 'flex-end' } as const;
const bar = (width: string, height: number, background: string, key?: number): JSX.Element => <span key={key} style={{ display: 'block', width, height, borderRadius: height, background }} />;

function Sketch({ block: b, accent, small = false }: { block: EmailBlock | EmailInnerBlock; accent: string; small?: boolean }): JSX.Element | null {
    const box = 'background' in b && b.style?.bg_mode === 'box';
    const wrap = (children: React.ReactNode, align: keyof typeof SIDE = 'left'): JSX.Element => (
        <span
            style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 3,
                alignItems: SIDE[align],
                padding: small ? '2px 0' : b.background ? '4px 10px' : '3px 10px',
                margin: box ? '0 8px' : 0,
                borderRadius: box ? 3 : 0,
                borderLeft: box ? `2px solid ${b.style?.border_color ?? accent}` : undefined,
                background: b.background ?? undefined,
            }}
        >
            {children}
        </span>
    );
    switch (b.type) {
        case 'heading':
            return wrap(bar(`${Math.min(small ? 80 : 66, 22 + b.text.length * 2)}%`, b.level === 1 ? 6 : 4, b.color ?? '#475569'), b.align);
        case 'text':
            return wrap(small || b.align === 'center' ? bar('74%', 3, '#cbd5e1') : [bar('92%', 3, '#cbd5e1', 1), bar('64%', 3, '#cbd5e1', 2)], b.align);
        case 'button':
            return wrap(bar('38%', 10, accent), b.align);
        case 'image':
            return wrap(
                <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: `${Math.max(b.width, 30)}%`, height: small ? 30 : 24, borderRadius: 3, background: '#e2e8f0', color: '#94a3b8' }}>
                    <ImageIcon size={12} />
                </span>,
                b.align,
            );
        case 'fields':
            return wrap(
                [0, 1, 2].map((i) => (
                    <span key={i} style={{ display: 'flex', width: '100%', gap: 8, paddingBottom: 2, borderBottom: '1px solid #eceef2' }}>
                        {bar('28%', 3, '#cbd5e1')}
                        {bar(`${46 - i * 8}%`, 3, '#94a3b8')}
                    </span>
                )),
            );
        case 'columns':
            return (
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '3px 10px' }}>
                    {b.columns.map((c, i) => (
                        <span key={i} style={{ flex: b.ratio === '1-2' ? i + 1 : 1, minWidth: 0 }}>
                            {c.blocks.map((x) => (
                                <Sketch key={x.id} block={x} accent={accent} small />
                            ))}
                        </span>
                    ))}
                </span>
            );
        case 'divider':
            return wrap(bar('100%', 1, '#cbd5e1'));
        case 'signature':
            return wrap(
                <svg width="46" height="14" viewBox="0 0 46 14" fill="none" stroke="#64748b" strokeWidth="1.4" strokeLinecap="round">
                    <path d="M2 10c4-9 7-9 6-3s-4 6 0 2 5-6 6-3-1 5 3 2 4-5 6-2 2 3 6 0 6-1 14-1" />
                </svg>,
            );
        default:
            return null;
    }
}
