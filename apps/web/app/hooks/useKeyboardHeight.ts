import { useEffect, useState } from 'react';

/**
 * Lo que tapa el teclado del teléfono: lo que está fijo abajo no sube solo.
 * 0 con el teclado cerrado (o donde el navegador no lo informa). v0.1.525 —
 * salió de la hoja del editor de automatizaciones para usarla también en la
 * barra «Tienes cambios sin guardar» de la ficha.
 */
export function useKeyboardHeight(active: boolean): number {
    const [height, setHeight] = useState(0);
    useEffect(() => {
        const vv = window.visualViewport;
        if (!vv || !active) return;
        const measure = (): void => {
            // Acercar con dos dedos también achica el área visible: eso no es el teclado.
            const covered = vv.scale > 1.05 ? 0 : Math.round(window.innerHeight - vv.height - vv.offsetTop);
            setHeight(covered > 80 ? covered : 0);
        };
        measure();
        vv.addEventListener('resize', measure);
        vv.addEventListener('scroll', measure);
        return () => {
            vv.removeEventListener('resize', measure);
            vv.removeEventListener('scroll', measure);
        };
    }, [active]);
    return height;
}
