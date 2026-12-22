import type { EmailRichDoc } from '@imagina-base/shared';

import { splitTags, TAG_NODE } from '../mergeTagText';

/**
 * v0.1.524 — Las variables de un bloque de texto, como etiquetas mientras se
 * escribe. En el correo guardado son texto (`{{cliente}}` dentro de un
 * párrafo): aquí se separan al abrir el editor y se vuelven a unir al guardar,
 * SIN cambiar un solo carácter ni un formato de lo que ya estaba.
 */
type RichNode = NonNullable<EmailRichDoc['content']>[number];

function mapNodes(nodes: RichNode[] | undefined, fn: (nodes: RichNode[]) => RichNode[]): RichNode[] | undefined {
    if (!nodes) return nodes;
    return fn(nodes).map((n) => (n.content ? { ...n, content: mapNodes(n.content, fn) } : n));
}

/** Guardado → editor: cada `{{variable}}` pasa a ser una pieza propia (con la misma negrita, color o enlace). */
export function unpackTags(doc: EmailRichDoc): EmailRichDoc {
    const split = (nodes: RichNode[]): RichNode[] =>
        nodes.flatMap((n): RichNode[] => {
            if (n.type !== 'text' || !n.text?.includes('{{')) return [n];
            return splitTags(n.text).map((p) => ('raw' in p ? { ...omitText(n), type: TAG_NODE, attrs: { raw: p.raw } } : { ...n, text: p.text }));
        });
    return { ...doc, content: mapNodes(doc.content, split) };
}

/** Editor → guardado: las piezas vuelven a ser texto y se juntan con lo que las rodea. */
export function packTags(doc: EmailRichDoc): EmailRichDoc {
    const join = (nodes: RichNode[]): RichNode[] => {
        const out: RichNode[] = [];
        for (const n of nodes) {
            const node: RichNode = n.type === TAG_NODE ? textNode(String(n.attrs?.raw ?? ''), n.marks) : n;
            const last = out[out.length - 1];
            if (last?.type === 'text' && node.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(node.marks ?? [])) {
                out[out.length - 1] = { ...last, text: `${last.text ?? ''}${node.text ?? ''}` };
            } else out.push(node);
        }
        return out;
    };
    return { ...doc, content: mapNodes(doc.content, join) };
}

function textNode(text: string, marks: RichNode['marks']): RichNode {
    return { type: 'text', ...(marks && marks.length > 0 ? { marks } : {}), text };
}

function omitText(n: RichNode): RichNode {
    const { text: _text, ...rest } = n;
    return rest;
}
