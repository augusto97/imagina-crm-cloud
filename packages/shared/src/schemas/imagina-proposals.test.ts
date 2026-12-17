import { describe, expect, it } from 'vitest';

import { integrationDef } from './integrations';
import {
    proposalActionKind,
    proposalContactId,
    proposalContactIdByEmail,
    proposalEditUrl,
    proposalPublicUrl,
    proposalResult,
    proposalStatusLabel,
    proposalTemplateOptions,
} from './imagina-proposals';

describe('v0.1.512 (ADR-S120) — Imagina Proposals', () => {
    it('está en el catálogo con sus dos acciones y la credencial de WordPress', () => {
        const def = integrationDef('imagina_proposals');
        expect(def?.category).toBe('ventas');
        expect(def?.actions.map((a) => a.key)).toEqual(['create_proposal', 'send_proposal']);
        expect(def?.auth.kind).toBe('key');
        if (def?.auth.kind === 'key') {
            expect(def.auth.fields.map((f) => f.key)).toEqual(['site_url', 'user_login', 'app_password', 'api_style']);
            expect(def.auth.fields.find((f) => f.key === 'app_password')?.secret).toBe(true);
        }
    });

    it('reconoce sus acciones y nada más', () => {
        expect(proposalActionKind('imagina_proposals', 'create_proposal')).toBe('create');
        expect(proposalActionKind('imagina_proposals', 'send_proposal')).toBe('send');
        expect(proposalActionKind('wordpress', 'create_proposal')).toBeNull();
        expect(proposalActionKind('imagina_proposals', 'otra')).toBeNull();
    });

    it('lee la propuesta de la respuesta y arma sus enlaces', () => {
        const body = JSON.stringify({ data: { id: 64, document_number: 'PROP-0064', hash: 'abc123', status: 'draft', total: 1500.5, currency: 'COP' } });
        const r = proposalResult(body, 'https://misitio.com/');
        expect(r).toEqual({
            id: '64',
            numero: 'PROP-0064',
            enlace: 'https://misitio.com/propuesta/abc123/',
            editar: 'https://misitio.com/wp-admin/admin.php?page=imagina-proposals#/proposals/64/edit',
            estado: 'draft',
            estado_texto: 'Borrador',
            total: '1500.5',
            moneda: 'COP',
        });
        // La respuesta de «enviar» trae además el correo: se lee igual.
        expect(proposalResult(JSON.stringify({ data: { id: 7, status: 'sent' }, email: { sent: true } }), 'https://x.com')?.estado_texto).toBe('Enviada');
        expect(proposalResult('no es json', 'https://x.com')).toBeNull();
        expect(proposalResult(JSON.stringify({ data: {} }), 'https://x.com')).toBeNull();
        expect(proposalPublicUrl('https://x.com', '')).toBe('');
        expect(proposalEditUrl('https://x.com/blog/', 3)).toBe('https://x.com/blog/wp-admin/admin.php?page=imagina-proposals#/proposals/3/edit');
        expect(proposalStatusLabel('desconocido')).toBe('desconocido');
    });

    it('encuentra el contacto por correo exacto y sólo entre los propios', () => {
        const body = JSON.stringify({
            data: [
                { id: 3, email: 'ana.otra@ejemplo.com', provider_id: 'local' },
                { id: 9, email: 'ANA@ejemplo.com', provider_id: 'woocommerce' },
                { id: 12, email: 'Ana@Ejemplo.com', provider_id: 'local' },
            ],
        });
        expect(proposalContactIdByEmail(body, ' ana@ejemplo.com ')).toBe(12);
        expect(proposalContactIdByEmail(body, 'nadie@ejemplo.com')).toBeNull();
        expect(proposalContactIdByEmail('{}', 'ana@ejemplo.com')).toBeNull();
        // Versiones anteriores del plugin: el id local viene en `external_id`.
        expect(proposalContactIdByEmail(JSON.stringify({ data: [{ provider_id: 'local', external_id: '2', email: 'ana@ejemplo.com' }] }), 'ana@ejemplo.com')).toBe(2);
        expect(proposalContactId({ provider_id: 'woocommerce', external_id: '9' })).toBeNull();
    });

    it('lista las plantillas para elegir', () => {
        const body = JSON.stringify({ data: [{ id: 2, name: 'Soporte mensual', currencies: ['COP', 'USD'], placeholder_count: 25 }, { id: 'x' }, { id: 5, title: 'Web' }] });
        expect(proposalTemplateOptions(body)).toEqual([
            { id: 2, name: 'Soporte mensual', currencies: ['COP', 'USD'], placeholder_count: 25 },
            { id: 5, name: 'Web', currencies: [], placeholder_count: 0 },
        ]);
        expect(proposalTemplateOptions('nada')).toEqual([]);
    });
});
