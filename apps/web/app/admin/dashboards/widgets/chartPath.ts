/**
 * v0.1.484 (ADR-S117) — El trazo de una línea: recta entre puntos o curva
 * suave (Catmull-Rom → Bézier, sin pasarse del valor de cada punto en x).
 * Los puntos `null` cortan la línea (un mes sin dato no se inventa).
 */
export interface Pt {
    x: number;
    y: number;
}

export function linePath(points: Array<Pt | null>, smooth: boolean): string {
    const runs: Pt[][] = [];
    let run: Pt[] = [];
    for (const p of points) {
        if (p === null) {
            if (run.length > 0) runs.push(run);
            run = [];
        } else {
            run.push(p);
        }
    }
    if (run.length > 0) runs.push(run);
    return runs.map((r) => (smooth && r.length > 2 ? curve(r) : straight(r))).join(' ');
}

function f(n: number): string {
    return n.toFixed(1);
}

function straight(r: Pt[]): string {
    return r.map((p, i) => `${i === 0 ? 'M' : 'L'}${f(p.x)} ${f(p.y)}`).join(' ');
}

function curve(r: Pt[]): string {
    let d = `M${f(r[0]!.x)} ${f(r[0]!.y)}`;
    for (let i = 0; i < r.length - 1; i++) {
        const p0 = r[i - 1] ?? r[i]!;
        const p1 = r[i]!;
        const p2 = r[i + 1]!;
        const p3 = r[i + 2] ?? p2;
        const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
        const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
        d += ` C${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(p2.x)} ${f(p2.y)}`;
    }
    return d;
}

/** El área bajo una línea (de la primera a la última x de cada tramo, hasta `baseY`). */
export function areaPath(points: Array<Pt | null>, smooth: boolean, baseY: number): string {
    const out: string[] = [];
    let run: Pt[] = [];
    const flush = (): void => {
        if (run.length > 1) {
            out.push(`${linePath(run, smooth)} L${f(run[run.length - 1]!.x)} ${f(baseY)} L${f(run[0]!.x)} ${f(baseY)} Z`);
        }
        run = [];
    };
    for (const p of points) {
        if (p === null) flush();
        else run.push(p);
    }
    flush();
    return out.join(' ');
}
