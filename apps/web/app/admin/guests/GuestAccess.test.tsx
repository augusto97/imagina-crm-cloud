// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { GuestInviteForm, reducedShareNote } from './GuestAccess';

afterEach(cleanup);

describe('v0.1.525 — qué va a ver la persona de afuera', () => {
    it('el formulario lo dice antes de invitar', () => {
        render(<GuestInviteForm idPrefix="t" onInvite={() => Promise.resolve()} />);
        expect(screen.getByTestId('guest-sees-note').textContent).toMatch(/No verá los comentarios internos del equipo ni los campos que tú no ves/);
    });

    it('un acceso que hoy vale menos lo explica', () => {
        expect(reducedShareNote('edit', 'edit')).toBeNull();
        expect(reducedShareNote('edit', 'comment')).toMatch(/^Por ahora vale como «.+»: quien lo compartió/);
        expect(reducedShareNote('view', null)).toMatch(/^Sin acceso por ahora/);
    });
});
