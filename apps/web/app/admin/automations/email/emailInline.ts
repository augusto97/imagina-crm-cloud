import type { EmailBlock, EmailDesign, EmailInnerBlock, EmailRichDoc } from '@imagina-base/shared';

/**
 * v0.1.524 — Escribir SOBRE el correo (la parte pura).
 *
 * Un Título y un Botón guardan texto con variables; un Texto, un documento.
 * Los dos se editan con el mismo motor de texto (el del panel) montado dentro
 * de la vista previa: aquí se decide qué bloques se pueden escribir así sin
 * perder nada y con qué medidas se dibujan.
 */
export type InlineKind = 'plain' | 'rich';

type RichNode = NonNullable<EmailRichDoc['content']>[number];

/** Lo que el editor de texto del correo sabe escribir (lo mismo que ofrece el panel). */
const NODES = new Set(['doc', 'paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote', 'hardBreak', 'text']);
const MARKS = new Set(['bold', 'italic', 'underline', 'strike', 'link', 'textStyle', 'highlight']);

function supported(node: RichNode): boolean {
    if (!NODES.has(node.type)) return false;
    if ((node.marks ?? []).some((m) => !MARKS.has(m.type))) return false;
    return (node.content ?? []).every(supported);
}

/**
 * ¿Se puede escribir sobre él? Un texto pegado de otro lado con algo que el
 * editor no conoce (una tabla, una tarea) se edita en el panel: escribirlo
 * aquí lo perdería.
 */
export function inlineKind(block: EmailBlock | EmailInnerBlock | null): InlineKind | null {
    if (!block) return null;
    if (block.type === 'heading' || block.type === 'button') return 'plain';
    if (block.type === 'text') return !block.doc || supported(block.doc) ? 'rich' : null;
    return null;
}

/** El texto con variables de un Título o un Botón. */
export function plainValue(block: EmailBlock | EmailInnerBlock): string {
    return block.type === 'heading' ? block.text : block.type === 'button' ? block.label : '';
}

/** Tope de cada uno (el del schema): escribir de más no puede impedir guardar. */
export function plainMax(block: EmailBlock | EmailInnerBlock): number {
    return block.type === 'button' ? 120 : 400;
}

export function plainPatch(block: EmailBlock | EmailInnerBlock, value: string): { text: string } | { label: string } {
    const v = value.slice(0, plainMax(block));
    return block.type === 'button' ? { label: v } : { text: v };
}

/** Tamaño, interlineado y aire entre párrafos con que se dibuja un bloque de Texto (los mismos del correo). */
export function textMetrics(design: EmailDesign, block: Extract<EmailBlock, { type: 'text' }>): { size: number; lineHeight: number; gap: number } {
    const base = design.theme.font_size ?? 15;
    const size = block.style?.font_size ?? { sm: base - 2, md: base, lg: base + 2 }[block.size];
    const lh = block.style?.line_height ?? design.theme.line_height ?? 1.6;
    return { size, lineHeight: Math.round(size * lh), gap: block.paragraph_spacing ?? Math.round(size * 0.8) };
}
