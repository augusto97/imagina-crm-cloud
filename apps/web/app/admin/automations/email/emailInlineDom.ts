/**
 * v0.1.524 — Escribir SOBRE el correo (la parte del DOM): abre, en el lugar
 * exacto del texto de un bloque dentro de la vista previa, un hueco con la
 * misma letra, color y alineación donde la app monta su editor.
 *
 * El iframe sigue siendo `sandbox="allow-same-origin"` sin `allow-scripts`:
 * aquí sólo se cambian nodos desde la app, adentro no corre nada.
 */
import type { InlineKind } from './emailInline';

export interface InlineHost {
    frame: HTMLIFrameElement;
    /** Donde se monta el editor. */
    holder: HTMLElement;
    /** El bloque entero (para ubicar la barra de formato). */
    block: HTMLElement;
    restore: () => void;
}

export const INLINE_CSS = `
[data-ib-editing],[data-ib-editing] *{cursor:text !important;}
.ib-edit{outline:none;white-space:pre-wrap;overflow-wrap:break-word;min-width:1ch;min-height:1em;}
.ib-edit p{margin:0 0 var(--ib-gap,0px) 0;}
.ib-edit h2,.ib-edit h3{margin:0 0 max(var(--ib-gap,0px),8px) 0;font-weight:bold;line-height:1.3;}
.ib-edit h2{font-size:1.35em;}.ib-edit h3{font-size:1.15em;}
.ib-edit ul,.ib-edit ol{margin:0 0 var(--ib-gap,0px) 0;padding-left:24px;}
.ib-edit li{margin:0 0 4px 0;}.ib-edit li>p{margin:0;}
.ib-edit blockquote{margin:0 0 var(--ib-gap,0px) 0;padding:2px 0 2px 14px;border-left:3px solid var(--ib-accent,#0e7490);}
.ib-edit>:last-child{margin-bottom:0;}
.ib-edit a{color:var(--ib-link,#0e7490);text-decoration:underline;}
.ib-edit mark{background-color:#fef08a;color:inherit;}
.ib-edit ::selection{background:color-mix(in srgb,var(--ib-ui) 30%,transparent);}
.ib-tag{background-color:#e0f2fe;color:#075985;border-radius:5px;padding:0 5px;}
.ib-tag[data-on]{outline:2px solid var(--ib-ui);}
`;

/** Cómo se ve el texto: lo que el correo pone en línea en cada párrafo. */
const COPIED = ['font-family', 'font-weight', 'font-style', 'font-size', 'line-height', 'letter-spacing', 'text-transform', 'color', 'text-align'] as const;

export function openInlineHost(frame: HTMLIFrameElement, doc: Document, id: string, kind: InlineKind): InlineHost | null {
    const block = doc.querySelector<HTMLElement>(`[data-ib-block="${CSS.escape(id)}"]`);
    if (!block) return null;
    const holder = doc.createElement('div');
    holder.className = 'ib-edit';
    const undo = kind === 'plain' ? openPlain(doc, block, holder) : openRich(block, holder);
    if (!undo) return null;

    // Seleccionar texto con el mouse no puede arrastrar el bloque.
    const dragged = Array.from(doc.querySelectorAll<HTMLElement>('[draggable="true"]'));
    dragged.forEach((el) => el.setAttribute('draggable', 'false'));
    block.setAttribute('data-ib-editing', '');
    return {
        frame,
        holder,
        block,
        restore: () => {
            undo();
            dragged.forEach((el) => el.setAttribute('draggable', 'true'));
            block.removeAttribute('data-ib-editing');
        },
    };
}

/** Un Título o un Botón: el hueco va dentro de su elemento y hereda todo. */
function openPlain(doc: Document, block: HTMLElement, holder: HTMLElement): (() => void) | null {
    const link = block.querySelector<HTMLElement>('a');
    if (link) {
        // Un enlace no se deja escribir adentro (navega o se arrastra): su doble, sin enlace.
        const twin = doc.createElement('span');
        twin.className = link.className;
        twin.style.cssText = link.style.cssText;
        twin.appendChild(holder);
        link.replaceWith(twin);
        return () => twin.replaceWith(link);
    }
    const title = block.querySelector<HTMLElement>('h1,h2,h3');
    if (!title) return null;
    const saved = Array.from(title.childNodes);
    title.replaceChildren(holder);
    return () => title.replaceChildren(...saved);
}

/** Un Texto: reemplaza TODOS sus párrafos y toma la letra del primero. */
function openRich(block: HTMLElement, holder: HTMLElement): (() => void) | null {
    const all = Array.from(block.querySelectorAll<HTMLElement>('p,li,h1,h2,h3'));
    const sample = all.find((el) => /^(P|LI)$/.test(el.tagName) && !el.closest('blockquote')) ?? all[0];
    if (!sample) return null;
    let top: HTMLElement = sample;
    while (top.parentElement && /^(UL|OL|LI|BLOCKQUOTE)$/.test(top.parentElement.tagName)) top = top.parentElement;
    const box = top.parentElement;
    if (!box) return null;
    for (const prop of COPIED) {
        if (prop === 'font-weight' && sample.tagName.startsWith('H')) continue;
        holder.style.setProperty(prop, sample.style.getPropertyValue(prop));
    }
    // Las clases llevan los colores del modo oscuro y la letra de respaldo.
    holder.classList.add(...Array.from(sample.classList));
    const saved = Array.from(box.childNodes);
    box.replaceChildren(holder);
    return () => box.replaceChildren(...saved);
}
