type Config = Record<string, unknown> | null | undefined;

/**
 * Los campos que nombra una fórmula guardada (`{#12}`), leyendo sólo el texto:
 * le alcanza al navegador, sin bajar el analizador de fórmulas en el arranque
 * (v0.1.525). De más puede nombrar alguno (dentro de un texto), nunca de menos.
 */
function refsInText(config: Config): number[] {
    const text = typeof config?.formula === 'string' ? config.formula : '';
    return [...text.matchAll(/\{\s*#(\d{1,15})\s*\}/g)].map((m) => Number(m[1]));
}

/**
 * SEC-36 (v0.1.239) — Un `computed` que usa como entrada un campo oculto (o
 * un lookup/rollup restringido) también se oculta: si no, `ganancia = precio −
 * costo` devolvía el costo despejado con una resta. Encadenados (un computed
 * sobre otro) se resuelven hasta que no cambia nada. El servidor pasa el
 * analizador de fórmulas (`formulaDependencies`).
 */
export function withDependentComputed(
    fields: ReadonlyArray<{ id: number; type: string; config?: Record<string, unknown> | null }>,
    hiddenIds: ReadonlySet<number>,
    formulaInputs: (config: Config) => readonly number[] = refsInText,
): Set<number> {
    const out = new Set(hiddenIds);
    if (out.size === 0) return out;
    let changed = true;
    while (changed) {
        changed = false;
        for (const f of fields) {
            // Campo con IA: su valor se calcula leyendo sus entradas (también
            // los archivos de un campo Archivo): resume/extrae lo que tienen.
            if ((f.type !== 'computed' && f.type !== 'formula' && f.type !== 'ai') || out.has(f.id)) continue;
            // Fórmulas (A1): sus entradas son los campos que nombra la fórmula.
            const inputs = f.type === 'formula' ? formulaInputs(f.config) : ((f.config?.inputs ?? []) as unknown[]);
            if (inputs.some((id) => out.has(Number(id)))) {
                out.add(f.id);
                changed = true;
            }
        }
    }
    return out;
}
