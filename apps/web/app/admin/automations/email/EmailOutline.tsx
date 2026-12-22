import { useEffect, useState } from 'react';
import { GripVertical } from 'lucide-react';
import type { EmailBlock, EmailDesign, EmailInnerBlock } from '@imagina-base/shared';

import { __ } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import { BLOCK_ICONS } from './blockIcons';
import { EMAIL_BLOCK_LABELS, canDrop, isNoopDrop, type DragSource, type DropTarget } from './emailDesignOps';
import type { TagLabeler } from './emailTagNode';

/** Resumen corto de un bloque para el esquema ("Título · ¡Bienvenido!"). */
function blockSummary(b: EmailBlock | EmailInnerBlock, names: (text: string) => string): string {
    switch (b.type) {
        case 'heading':
            return names(b.text);
        case 'button':
            return names(b.label);
        case 'text': {
            return names(
                (b.doc?.content ?? [])
                    .map((p) => (p.content ?? []).map((n) => (typeof n.text === 'string' ? n.text : '')).join(''))
                    .join(' ')
                    .trim(),
            );
        }
        case 'image':
            return b.alt;
        case 'fields':
            return b.title || (b.slugs.length ? `${b.slugs.length} ${__('campos')}` : '');
        case 'spacer':
            return `${b.height}px`;
        case 'columns':
            return `${b.columns.length} ${__('columnas')}`;
        default:
            return '';
    }
}

interface OutlineDrop {
    key: string;
    target: DropTarget;
    pos: 'before' | 'after';
}

/**
 * El orden del correo, de arriba hacia abajo: tocar una fila elige el bloque;
 * arrastrarla lo mueve (también entre columnas). Antes vivía en `EmailDesigner`.
 */
export function EmailOutline({
    design,
    selected,
    onSelect,
    draggable,
    dragging,
    onDragStart,
    onDragEnd,
    onDrop,
    onAdd,
    label,
}: {
    design: EmailDesign;
    selected: string | null;
    onSelect: (id: string) => void;
    draggable: boolean;
    dragging: DragSource | null;
    onDragStart: (src: DragSource) => void;
    onDragEnd: () => void;
    onDrop: (target: DropTarget) => void;
    /** Lleva a «Agregar» (estado vacío). */
    onAdd: () => void;
    /** El nombre de una variable, para los resúmenes. */
    label: TagLabeler;
}): JSX.Element | null {
    const names = (text: string): string => text.replace(/\{\{[^{}]+\}\}/g, (raw) => label(raw));
    const [hint, setHint] = useState<OutlineDrop | null>(null);
    useEffect(() => {
        if (!dragging) setHint(null);
    }, [dragging]);
    if (design.blocks.length === 0) {
        return (
            <div className="imcrm-flex imcrm-flex-col imcrm-items-center imcrm-gap-2 imcrm-py-8 imcrm-text-center imcrm-text-xs imcrm-text-muted-foreground" data-testid="email-outline">
                {__('El correo todavía no tiene bloques.')}
                <button type="button" onClick={onAdd} className="imcrm-font-medium imcrm-text-primary hover:imcrm-underline">
                    {__('Agregar el primero')}
                </button>
            </div>
        );
    }

    /** Fila soltable: arriba/abajo según la mitad en la que está el puntero. */
    const rowDnd = (key: string, before: DropTarget, after: DropTarget) => ({
        onDragOver: (e: React.DragEvent) => {
            if (!dragging) return;
            const r = e.currentTarget.getBoundingClientRect();
            const pos: 'before' | 'after' = e.clientY < r.top + r.height / 2 ? 'before' : 'after';
            const target = pos === 'before' ? before : after;
            if (!canDrop(design, dragging, target) || isNoopDrop(design, dragging, target)) {
                if (hint?.key === key) setHint(null);
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            if (hint?.key !== key || hint.pos !== pos) setHint({ key, target, pos });
        },
        onDrop: (e: React.DragEvent) => {
            e.preventDefault();
            e.stopPropagation();
            const t = hint?.key === key ? hint.target : null;
            setHint(null);
            if (t) onDrop(t);
            else onDragEnd();
        },
    });

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-0.5" data-testid="email-outline" onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setHint(null)}>
            <p className="imcrm-mb-1.5 imcrm-text-[11px] imcrm-leading-snug imcrm-text-muted-foreground">
                {draggable
                    ? __('El orden del correo, de arriba hacia abajo. Toca un bloque para editarlo o arrástralo para moverlo.')
                    : __('El orden del correo, de arriba hacia abajo. Toca un bloque para editarlo.')}
            </p>
            {design.blocks.map((b, i) => {
                const top = (index: number): DropTarget => ({ parentId: null, columnIndex: null, index });
                return (
                    <div key={b.id}>
                        <OutlineRow
                            id={b.id}
                            label={__(EMAIL_BLOCK_LABELS[b.type])}
                            type={b.type}
                            summary={blockSummary(b, names)}
                            active={selected === b.id}
                            onClick={() => onSelect(b.id)}
                            draggable={draggable}
                            onDragStart={() => onDragStart({ kind: 'move', id: b.id })}
                            onDragEnd={onDragEnd}
                            hint={hint?.key === b.id ? hint.pos : null}
                            {...rowDnd(b.id, top(i), top(i + 1))}
                        />
                        {b.type === 'columns' &&
                            b.columns.map((c, ci) => {
                                const inCol = (index: number): DropTarget => ({ parentId: b.id, columnIndex: ci, index });
                                const headKey = `${b.id}:${ci}`;
                                return (
                                    <div key={ci} className="imcrm-ml-3 imcrm-border-l imcrm-border-border imcrm-pl-2">
                                        <div
                                            className={cn(
                                                'imcrm-relative imcrm-px-2 imcrm-py-0.5 imcrm-text-[10.5px] imcrm-font-medium imcrm-uppercase imcrm-tracking-wide imcrm-text-muted-foreground',
                                                hint?.key === headKey && 'imcrm-rounded imcrm-bg-primary/10 imcrm-text-primary',
                                            )}
                                            {...rowDnd(headKey, inCol(0), inCol(0))}
                                        >
                                            {__('Columna')} {ci + 1}
                                            {c.blocks.length === 0 && <span className="imcrm-ml-1 imcrm-normal-case imcrm-tracking-normal">· {__('vacía')}</span>}
                                        </div>
                                        {c.blocks.map((ib, ii) => (
                                            <OutlineRow
                                                key={ib.id}
                                                id={ib.id}
                                                label={__(EMAIL_BLOCK_LABELS[ib.type])}
                                                type={ib.type}
                                                summary={blockSummary(ib, names)}
                                                active={selected === ib.id}
                                                onClick={() => onSelect(ib.id)}
                                                draggable={draggable}
                                                onDragStart={() => onDragStart({ kind: 'move', id: ib.id })}
                                                onDragEnd={onDragEnd}
                                                hint={hint?.key === ib.id ? hint.pos : null}
                                                {...rowDnd(ib.id, inCol(ii), inCol(ii + 1))}
                                            />
                                        ))}
                                    </div>
                                );
                            })}
                    </div>
                );
            })}
        </div>
    );
}

function OutlineRow({
    id,
    type,
    label,
    summary,
    active,
    onClick,
    draggable,
    onDragStart,
    onDragEnd,
    onDragOver,
    onDrop,
    hint,
}: {
    id: string;
    type: EmailBlock['type'];
    label: string;
    summary: string;
    active: boolean;
    onClick: () => void;
    draggable: boolean;
    onDragStart: () => void;
    onDragEnd: () => void;
    onDragOver: (e: React.DragEvent) => void;
    onDrop: (e: React.DragEvent) => void;
    hint: 'before' | 'after' | null;
}): JSX.Element {
    const Icon = BLOCK_ICONS[type];
    return (
        <button
            type="button"
            onClick={onClick}
            draggable={draggable}
            onDragStart={(e) => {
                e.dataTransfer.setData('text/plain', '');
                e.dataTransfer.effectAllowed = 'move';
                onDragStart();
            }}
            onDragEnd={onDragEnd}
            onDragOver={onDragOver}
            onDrop={onDrop}
            data-outline-id={id}
            aria-current={active || undefined}
            className={cn(
                'imcrm-group imcrm-relative imcrm-flex imcrm-min-h-8 imcrm-w-full imcrm-items-center imcrm-gap-2 imcrm-rounded-md imcrm-px-2 imcrm-py-1 imcrm-text-left imcrm-text-xs hover:imcrm-bg-accent',
                active && 'imcrm-bg-primary/10 imcrm-font-medium imcrm-text-primary',
            )}
        >
            {hint && (
                <span
                    aria-hidden
                    className={cn(
                        'imcrm-pointer-events-none imcrm-absolute imcrm-inset-x-0 imcrm-h-0.5 imcrm-rounded imcrm-bg-primary',
                        hint === 'before' ? '-imcrm-top-px' : '-imcrm-bottom-px',
                    )}
                />
            )}
            <Icon className={cn('imcrm-h-3.5 imcrm-w-3.5 imcrm-shrink-0', active ? 'imcrm-text-primary' : 'imcrm-text-muted-foreground')} aria-hidden />
            <span className="imcrm-shrink-0">{label}</span>
            {summary && <span className="imcrm-min-w-0 imcrm-flex-1 imcrm-truncate imcrm-font-normal imcrm-text-muted-foreground">{summary}</span>}
            {draggable && <GripVertical className="imcrm-ml-auto imcrm-h-3 imcrm-w-3 imcrm-shrink-0 imcrm-text-muted-foreground imcrm-opacity-0 group-hover:imcrm-opacity-100" aria-hidden />}
        </button>
    );
}
