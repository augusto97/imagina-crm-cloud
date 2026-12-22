/**
 * Copiar al portapapeles desde un botón. El navegador puede negar
 * `navigator.clipboard` (página sin HTTPS, dentro de otro sitio, permiso
 * apagado) o no tenerlo: antes el botón no hacía nada y no lo decía. Aquí se
 * intenta también por el camino clásico, y sólo si los dos fallan se rechaza.
 */
export async function copyText(text: string): Promise<void> {
    try {
        await navigator.clipboard.writeText(text);
        return;
    } catch {
        if (!copyWithSelection(text)) throw new Error('clipboard');
    }
}

function copyWithSelection(text: string): boolean {
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Dentro de la ventana abierta: fuera de ella el foco vuelve solo y no se copia nada.
    const host = focused?.closest('[role="dialog"], [role="alertdialog"]') ?? document.body;
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0';
    host.appendChild(area);
    try {
        area.select();
        return typeof document.execCommand === 'function' && document.execCommand('copy');
    } catch {
        return false;
    } finally {
        area.remove();
        focused?.focus({ preventScroll: true });
    }
}
