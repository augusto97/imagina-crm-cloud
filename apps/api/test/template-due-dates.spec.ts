import { autoRecordLayout, type AutoLayoutFlavor, type LayoutFieldLite } from '@imagina-base/shared';
import { describe, expect, it } from 'vitest';

import { SYSTEM_TEMPLATES } from '../src/templates/system-catalog';

const FLAVORS: AutoLayoutFlavor[] = ['auto', 'deal', 'task', 'support'];

/** El campo que la ficha automática muestra como cuenta regresiva. */
function countdown(fields: LayoutFieldLite[], flavor: AutoLayoutFlavor): { label: string; title: string | undefined } | null {
    const layout = autoRecordLayout({ fields, relations: [], flavor });
    for (const page of layout.pages)
        for (const section of page.sections)
            for (const block of section.blocks.flat()) {
                const config = block.config as { display?: string; field_id?: number };
                if (config.display === 'countdown') return { label: fields.find((f) => f.id === config.field_id)!.label, title: block.title };
            }
    return null;
}

/**
 * v0.1.525 — la ficha automática dejó de tratar cualquier «Fecha …» como un
 * vencimiento: las plantillas de la casa tienen que seguir mostrando el suyo.
 */
describe('fichas de las plantillas del sistema: el vencimiento', () => {
    const lists = SYSTEM_TEMPLATES.flatMap((t) =>
        t.blueprint.lists.map((l) => ({
            name: `${t.key} · ${l.name}`,
            fields: l.fields.map((f, i) => ({ id: i + 1, slug: f.slug, label: f.label, type: f.type, config: f.config }) as LayoutFieldLite),
        })),
    );
    const dueOf = (fields: LayoutFieldLite[]): string[] => fields.filter((f) => f.config?.highlight_overdue === true).map((f) => f.label);

    it('una lista con una fecha que vence la sigue mostrando, con el nombre del campo', () => {
        const withDue = lists.filter((l) => dueOf(l.fields).length > 0);
        expect(withDue.length).toBeGreaterThanOrEqual(8);
        for (const l of withDue)
            for (const flavor of FLAVORS) {
                const shown = countdown(l.fields, flavor);
                expect(dueOf(l.fields), `${l.name} (${flavor})`).toContain(shown?.label);
                expect(shown?.title).toBe(shown?.label);
            }
    });

    it('«Fecha», «Reportada el» o «Fecha de compra» no son un vencimiento', () => {
        for (const l of lists)
            for (const flavor of FLAVORS) expect(['Fecha', 'Fecha y hora', 'Reportada el', 'Fecha de compra'], `${l.name} (${flavor})`).not.toContain(countdown(l.fields, flavor)?.label);
    });
});
