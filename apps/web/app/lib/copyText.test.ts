// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { copyText } from './copyText';

function clipboard(value: unknown): void {
    Object.defineProperty(navigator, 'clipboard', { value, configurable: true });
}
function execCommand(value: unknown): void {
    Object.defineProperty(document, 'execCommand', { value, configurable: true });
}

describe('copyText', () => {
    afterEach(() => {
        clipboard(undefined);
        execCommand(undefined);
        document.body.innerHTML = '';
    });

    it('usa el portapapeles del navegador', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        clipboard({ writeText });
        await copyText('hola');
        expect(writeText).toHaveBeenCalledWith('hola');
    });

    it('si lo niega o no existe, copia por el camino clásico, dentro de la ventana y sin perder el foco', async () => {
        document.body.innerHTML = '<div role="dialog"><button>Copiar</button></div>';
        const button = document.querySelector('button')!;
        button.focus();
        let copied = '';
        execCommand(() => {
            const area = document.querySelector<HTMLTextAreaElement>('[role=dialog] textarea');
            copied = area?.value ?? '';
            return true;
        });
        await copyText('enlace');
        expect(copied).toBe('enlace');
        expect(document.querySelector('textarea')).toBeNull();
        expect(document.activeElement).toBe(button);

        clipboard({ writeText: vi.fn().mockRejectedValue(new Error('denied')) });
        await expect(copyText('otro')).resolves.toBeUndefined();
    });

    it('si fallan los dos, avisa', async () => {
        execCommand(() => false);
        await expect(copyText('x')).rejects.toThrow();
    });
});
