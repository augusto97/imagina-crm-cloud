import { PRESENCE_CONTENT, PRESENCE_DESCRIPTION, type PresenceEdit, type PresencePerson } from '@imagina-base/shared';

import { __, sprintf } from '@/lib/i18n';

/** Cómo se llama lo que alguien edita (un campo); `null` = no se sabe. */
export type EditLabel = (edit: PresenceEdit) => string | null;

/** «Ana», «Ana y Beto», «Ana, Beto y 2 más». */
export function namesText(people: readonly PresencePerson[]): string {
    const names = people.map((p) => p.name);
    if (names.length <= 1) return names[0] ?? '';
    if (names.length === 2) return sprintf(/* translators: dos nombres */ __('%1$s y %2$s'), names[0]!, names[1]!);
    if (names.length === 3) return sprintf(/* translators: tres nombres */ __('%1$s, %2$s y %3$s'), names[0]!, names[1]!, names[2]!);
    return sprintf(/* translators: 1-2: nombres, 3: cuántas personas más */ __('%1$s, %2$s y %3$d más'), names[0]!, names[1]!, names.length - 2);
}

/** Lo que hace una persona, sin su nombre: «Está editando la descripción». */
export function doingText(p: PresencePerson, labelOf: EditLabel = () => null): string {
    if (p.editing.length === 0) return __('Está viendo esto');
    if (p.editing.includes(PRESENCE_DESCRIPTION)) return __('Está editando la descripción');
    if (p.editing.includes(PRESENCE_CONTENT)) return __('Está haciendo cambios');
    const names = p.editing.map(labelOf).filter((n): n is string => n !== null && n !== '');
    if (names.length === 1) return sprintf(/* translators: %s: nombre del campo */ __('Está editando «%s»'), names[0]!);
    return names.length > 1 ? sprintf(/* translators: %d: cantidad de campos */ __('Está editando %d campos'), names.length) : __('Está editando');
}

/** «Está editando…» dentro de una frase (sin tocar el nombre del campo). */
const inSentence = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/** Quién está, en una frase por persona (el nombre accesible del botón). */
export function peopleText(people: readonly PresencePerson[], labelOf?: EditLabel): string {
    return people.map((p) => `${p.name} ${inSentence(doingText(p, labelOf))}`).join('. ');
}

/**
 * Lo que se le lee a quien usa lector de pantalla: sólo quién LLEGÓ y quién
 * empezó a editar la descripción (o el contenido). Ni las salidas ni cada campo:
 * interrumpiría a cada rato. '' = nada que decir.
 */
export function announcement(before: readonly PresencePerson[], now: readonly PresencePerson[]): string {
    const prev = new Map(before.map((p) => [p.user_id, p]));
    const arrived = now.filter((p) => !prev.has(p.user_id));
    const writing = now.filter((p) => {
        const big = (x: PresencePerson | undefined): boolean => !!x && x.editing.some((e) => e === PRESENCE_DESCRIPTION || e === PRESENCE_CONTENT);
        return big(p) && !big(prev.get(p.user_id));
    });
    const lines: string[] = [];
    if (arrived.length > 0) {
        lines.push(
            arrived.length === 1
                ? sprintf(/* translators: %s: nombre */ __('%s también tiene esto abierto.'), arrived[0]!.name)
                : sprintf(/* translators: %s: nombres */ __('%s también tienen esto abierto.'), namesText(arrived)),
        );
    }
    for (const p of writing) lines.push(`${p.name} ${inSentence(doingText(p))}.`);
    return lines.join(' ');
}
