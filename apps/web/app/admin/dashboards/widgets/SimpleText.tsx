import { Fragment } from 'react';

import { parseSimpleText, type SimplePart } from '@imagina-base/shared';

/**
 * v0.1.493 (ADR-S118) — El texto del bloque con su formato sencillo
 * (`## subtítulo`, `- viñeta`, `**negrita**`, `[enlace](https://…)`), la
 * misma lectura que el PDF. Nunca HTML: cada parte es un nodo de React.
 */
function Parts({ parts }: { parts: SimplePart[] }): JSX.Element {
    return (
        <>
            {parts.map((p, i) =>
                p.href !== undefined ? (
                    <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="imcrm-text-primary imcrm-underline imcrm-underline-offset-2">
                        {p.text}
                    </a>
                ) : p.bold === true ? (
                    <strong key={i} className="imcrm-font-semibold">
                        {p.text}
                    </strong>
                ) : (
                    <Fragment key={i}>{p.text}</Fragment>
                ),
            )}
        </>
    );
}

export function SimpleText({ text }: { text: string }): JSX.Element {
    const blocks = parseSimpleText(text);
    const out: JSX.Element[] = [];
    for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i]!;
        if (b.t === 'li') {
            // Las viñetas seguidas van en una sola lista.
            const items: SimplePart[][] = [];
            while (i < blocks.length && blocks[i]!.t === 'li') items.push(blocks[i++]!.parts);
            i--;
            out.push(
                <ul key={`l${i}`} className="imcrm-my-0.5 imcrm-list-disc imcrm-pl-5">
                    {items.map((parts, j) => (
                        <li key={j}>
                            <Parts parts={parts} />
                        </li>
                    ))}
                </ul>,
            );
        } else if (b.t === 'h') {
            out.push(
                <h4 key={i} className="imcrm-mt-1 imcrm-text-[14px] imcrm-font-semibold imcrm-leading-snug first:imcrm-mt-0">
                    <Parts parts={b.parts} />
                </h4>,
            );
        } else {
            out.push(
                <p key={i} className={b.parts.length === 0 ? 'imcrm-h-2' : undefined}>
                    <Parts parts={b.parts} />
                </p>,
            );
        }
    }
    return <>{out}</>;
}
