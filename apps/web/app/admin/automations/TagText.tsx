import { Fragment } from 'react';

import { cn } from '@/lib/utils';

import { fixedTagName } from './mergeTagCatalog';
import { splitTags, tagBody } from './mergeTagText';
import { variableLabel } from './canvas/stepPreview';
import './mergeTagInput.css';

/** Un texto de ayuda que nombra variables: se ven igual que en las casillas, con su código al pasar el mouse. */
export function TagText({ children }: { children: string }): JSX.Element {
    return (
        <>
            {splitTags(children).map((part, i) =>
                'raw' in part ? (
                    <span key={i} className="imtag imtag-still" title={part.raw}>
                        {fixedTagName(tagBody(part.raw)) ?? variableLabel(tagBody(part.raw), [])}
                    </span>
                ) : (
                    <Fragment key={i}>{part.text}</Fragment>
                ),
            )}
        </>
    );
}

/** Lo que un paso deja para los siguientes, con su nombre (el código, al pasar el mouse). */
export function TagPills({ tags, className }: { tags: ReadonlyArray<{ tag: string; label?: string }>; className?: string }): JSX.Element {
    return (
        <span className={cn('imcrm-flex imcrm-flex-wrap imcrm-gap-1 imcrm-text-[11px]', className)}>
            {tags.map((t) => (
                <span key={t.tag} className="imtag imtag-still" title={`{{${t.tag}}}`}>
                    {t.label ?? fixedTagName(t.tag) ?? variableLabel(t.tag, [])}
                </span>
            ))}
        </span>
    );
}
