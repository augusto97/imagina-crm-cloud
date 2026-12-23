/**
 * v0.1.525 — De a uno por clave: el segundo pedido espera a que termine el
 * primero y arranca viendo lo que ése dejó.
 *
 * Para preparar algo que crea varias cosas en transacciones distintas (las
 * columnas de cobro de una lista): con dos clics seguidos, o dos personas a la
 * vez, cada pedido veía la lista sin columnas y las creaba todas de nuevo.
 * Alcanza con que sea por proceso: un solo proceso atiende la app (ADR-S05).
 */
export class SerializeByKey {
    private readonly tails = new Map<string, Promise<unknown>>();

    run<T>(key: string, fn: () => Promise<T>): Promise<T> {
        const previous = this.tails.get(key) ?? Promise.resolve();
        const current = previous.then(fn, fn);
        const tail = current.catch(() => undefined);
        this.tails.set(key, tail);
        void tail.then(() => {
            if (this.tails.get(key) === tail) this.tails.delete(key);
        });
        return current;
    }

    get size(): number {
        return this.tails.size;
    }
}
