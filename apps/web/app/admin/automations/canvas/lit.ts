import { pathKey } from '../actionsTree';

import type { FlowLayout, PlacedWire } from './layout';
import type { StepMark } from './pieces';

export interface Lit {
    /** ¿Se recorrió esta conexión? */
    wire: (w: PlacedWire) => boolean;
    /** ¿Se tomó este camino (`2.then`) y se llegó hasta el final? */
    through: (lane: string) => boolean;
}

const laneOf = (key: string): string => key.slice(0, Math.max(0, key.lastIndexOf('.')));

/**
 * Qué conexiones se encienden sobre una prueba o una corrida: sólo las que se
 * recorrieron. Un camino que no se tomó queda apagado aunque después se junte
 * con el que sí, y uno vacío se enciende si fue el elegido.
 */
export function litBy(layout: FlowLayout, marks: Record<string, StepMark>): Lit {
    const lastIn = new Map<string, string>();
    for (const n of layout.nodes) if (n.path) lastIn.set(pathKey(n.path.slice(0, -1)), n.key);
    const done = (key: string): boolean => marks[key] !== undefined && marks[key].status !== 'idle';
    const taken = (lane: string): boolean => marks[laneOf(lane)]?.branch === lane.slice(lane.lastIndexOf('.') + 1);
    const through = (lane: string): boolean => {
        const last = lastIn.get(lane);
        return taken(lane) && (last === undefined || done(last));
    };
    const wire = (w: PlacedWire): boolean => {
        const [a, b] = w.ends;
        if (w.via !== undefined) return through(w.via) && (b === null || done(b));
        if (w.count?.branch !== undefined) return taken(w.count.branch) && (b === null || done(b));
        if (a === null) return false;
        if (b !== null) return done(a) && done(b);
        return w.to === 'fail' ? taken(`${a}.fail`) : through(laneOf(a));
    };
    return { wire, through };
}
