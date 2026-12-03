/**
 * v0.1.486/488 (ADR-S117) — Separa rótulos que caerían encimados (mínimo
 * `gap` entre uno y otro, de arriba abajo) sin pasarse de los bordes. Lo usan
 * el «antes → ahora» de la app y el del PDF.
 */
export function spreadLabels(ys: number[], gap: number, min: number, max: number): number[] {
    const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
    const pos = order.map((o) => o.y);
    // De arriba abajo: cada una al menos `gap` debajo de la anterior…
    for (let k = 0; k < pos.length; k++) pos[k] = Math.max(pos[k]!, k > 0 ? pos[k - 1]! + gap : min);
    // …y de abajo arriba: ninguna se pasa del borde ni pisa a la de abajo.
    for (let k = pos.length - 1; k >= 0; k--) pos[k] = Math.min(pos[k]!, k < pos.length - 1 ? pos[k + 1]! - gap : max);
    const out = new Array<number>(ys.length);
    order.forEach((o, k) => {
        out[o.i] = pos[k]!;
    });
    return out;
}
