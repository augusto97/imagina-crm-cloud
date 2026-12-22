import { describe, expect, it } from 'vitest';
import { emailDesignSchema } from '@imagina-base/shared';

import { commitDraft, draftIsDirty, redoDraft, startDraft, undoDraft, type EmailDraft } from './emailDraft';

const draft = (): EmailDraft => ({ design: emailDesignSchema.parse({}), subject: 'Hola', preheader: '' });

describe('emailDraft', () => {
    it('el asunto, la vista previa y el diseño comparten el mismo deshacer', () => {
        let h = startDraft(draft());
        expect(draftIsDirty(h)).toBe(false);
        h = commitDraft(h, (d) => ({ ...d, subject: 'Hola, Ana' }), 'subject', 1000);
        h = commitDraft(h, (d) => ({ ...d, design: { ...d.design, blocks: [{ id: 'g', type: 'signature' }] } }), null, 1100);
        h = commitDraft(h, (d) => ({ ...d, preheader: 'Tu propuesta' }), 'preheader', 1200);
        expect(h.past).toHaveLength(3);
        h = undoDraft(h);
        expect(h.present).toMatchObject({ preheader: '', subject: 'Hola, Ana' });
        expect(h.present.design.blocks).toHaveLength(1);
        h = undoDraft(undoDraft(h));
        expect(h.present.subject).toBe('Hola');
        expect(draftIsDirty(h)).toBe(false);
        h = redoDraft(h);
        expect(h.present.subject).toBe('Hola, Ana');
    });

    it('escribir seguido en el mismo control es un solo paso; una pausa u otro control, otro', () => {
        let h = startDraft(draft());
        h = commitDraft(h, (d) => ({ ...d, subject: 'a' }), 'subject', 1000);
        h = commitDraft(h, (d) => ({ ...d, subject: 'ab' }), 'subject', 1200);
        expect(h.past).toHaveLength(1);
        h = commitDraft(h, (d) => ({ ...d, preheader: 'x' }), 'preheader', 1300);
        expect(h.past).toHaveLength(2);
        h = commitDraft(h, (d) => ({ ...d, preheader: 'xy' }), 'preheader', 3000);
        expect(h.past).toHaveLength(3);
    });

    it('un cambio que deja todo igual no agrega un paso ni borra el rehacer', () => {
        let h = undoDraft(commitDraft(startDraft(draft()), (d) => ({ ...d, subject: 'z' }), 'subject', 1));
        const same = commitDraft(h, (d) => ({ ...d, subject: 'Hola' }), 'subject', 2);
        expect(same).toBe(h);
        h = redoDraft(same);
        expect(h.present.subject).toBe('z');
    });
});
