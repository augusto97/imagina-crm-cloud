import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

import { getThemeState, THEME_ATTR } from '@/lib/theme';

/** Marca en `<html>` mientras se imprime una tabla (ver `@media print` en globals.css). */
const PRINT_ATTR = 'data-imcrm-print-table';

/**
 * ¿Se está imprimiendo? Las tablas dibujan sólo lo que se ve; en papel sale todo
 * lo que hay cargado (`GridPrint`), siempre en claro. El navegador avisa y arma
 * las hojas enseguida: por eso se dibuja en el acto (`flushSync`). Se usa una
 * vez por pantalla.
 */
export function usePrinting(): boolean {
    const [printing, setPrinting] = useState(false);
    useEffect(() => {
        const root = document.documentElement;
        const before = (): void => {
            // Los pedidos de la tienda imprimen su propia hoja (`ShopOrderPrint`).
            if (document.body.classList.contains('imcrm-printing')) return;
            root.setAttribute(PRINT_ATTR, '');
            root.removeAttribute(THEME_ATTR);
            flushSync(() => setPrinting(true));
        };
        const restore = (): void => {
            if (!root.hasAttribute(PRINT_ATTR)) return;
            root.removeAttribute(PRINT_ATTR);
            if (getThemeState().resolved === 'dark') root.setAttribute(THEME_ATTR, 'dark');
        };
        const after = (): void => {
            restore();
            setPrinting(false);
        };
        window.addEventListener('beforeprint', before);
        window.addEventListener('afterprint', after);
        return () => {
            restore();
            window.removeEventListener('beforeprint', before);
            window.removeEventListener('afterprint', after);
        };
    }, []);
    return printing;
}
