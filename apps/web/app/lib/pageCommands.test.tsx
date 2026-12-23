// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { Download, FileUp } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { usePageCommands, useProvidePageCommands, type PageCommand } from './pageCommands';

afterEach(cleanup);

describe('useProvidePageCommands', () => {
    it('la paleta ve las acciones de la pantalla abierta y corre siempre la última versión', () => {
        const seen = renderHook(() => usePageCommands());
        expect(seen.result.current).toBeNull();

        const first = vi.fn();
        const second = vi.fn();
        const make = (run: () => void): PageCommand[] => [
            { id: 'import', label: 'Importar registros', icon: FileUp, run },
            { id: 'export', label: 'Exportar registros', icon: Download, disabled: true, run: vi.fn() },
        ];
        const page = renderHook(({ run }) => useProvidePageCommands('En «Clientes»', make(run)), { initialProps: { run: first } });
        seen.rerender();
        const published = seen.result.current;
        expect(published?.section).toBe('En «Clientes»');
        expect(published?.commands.map((c) => c.id)).toEqual(['import', 'export']);

        // Un render sin cambios visibles no vuelve a publicar…
        page.rerender({ run: second });
        seen.rerender();
        expect(seen.result.current).toBe(published);
        // …y aun así corre lo último.
        published!.commands[0]!.run();
        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledTimes(1);

        page.unmount();
        seen.rerender();
        expect(seen.result.current).toBeNull();
    });
});
