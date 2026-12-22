import { useCallback, useState } from 'react';

/** Una preferencia del editor que se recuerda en este navegador. */
export function usePref<T extends string>(key: string, initial: T, valid: readonly T[]): [T, (v: T) => void] {
    const [value, setValue] = useState<T>(() => {
        try {
            const saved = window.localStorage.getItem(key);
            return saved !== null && (valid as readonly string[]).includes(saved) ? (saved as T) : initial;
        } catch {
            return initial;
        }
    });
    const save = useCallback(
        (v: T): void => {
            setValue(v);
            try {
                window.localStorage.setItem(key, v);
            } catch {
                // Sin espacio o bloqueado: sólo deja de recordarse.
            }
        },
        [key],
    );
    return [value, save];
}
