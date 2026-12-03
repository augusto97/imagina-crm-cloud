/**
 * v0.1.484 (ADR-S117) — Parte una cifra ya formateada en lo que va antes del
 * número (la moneda), el número y lo que va después (la unidad, el «%»), para
 * dibujar la moneda y la unidad más chicas: «$80.100.000» → «$» + «80.100.000».
 * Si no hay un número, todo queda en `core`.
 */
export function splitAffixes(text: string): { lead: string; core: string; trail: string } {
    const m = /^([^\d\-−+]*)([-−+]?\d[\d.,\s\u00a0]*\d|[-−+]?\d)(.*)$/s.exec(text);
    if (!m) return { lead: '', core: text, trail: '' };
    return { lead: m[1]!, core: m[2]!, trail: m[3]! };
}
