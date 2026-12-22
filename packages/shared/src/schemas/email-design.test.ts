import { describe, expect, it } from 'vitest';

import { emailTemplateDesign, EMAIL_TEMPLATES } from '../templates/email-templates';
import {
    EMAIL_DARK_MEDIA,
    emailBodyMode,
    emailDesignSchema,
    emailSignatureHtml,
    formatEmailFieldValue,
    htmlToPlainText,
    parseEmailDesign,
    readableInk,
    renderEmailHtml,
    renderEmailText,
    safeEmailUrl,
} from './email-design';

const values: Record<string, string> = {
    nombre: 'Ana <b>García</b>',
    link: 'https://pagos.example.com/abc?x=1&y=2',
    evil: 'javascript:alert(1)',
};
const resolve = (t: string): string => t.replace(/\{\{\s*([a-z_.]+)\s*\}\}/g, (_m, k: string) => values[k] ?? '');

const design = emailDesignSchema.parse({
    blocks: [
        { id: 'h', type: 'heading', text: 'Hola {{nombre}}' },
        {
            id: 't',
            type: 'text',
            doc: {
                type: 'doc',
                content: [
                    { type: 'paragraph', content: [{ type: 'text', text: '<script>x</script> {{nombre}}' }] },
                    {
                        type: 'paragraph',
                        content: [{ type: 'text', text: 'link', marks: [{ type: 'link', attrs: { href: '{{evil}}' } }] }],
                    },
                ],
            },
        },
        { id: 'b', type: 'button', label: 'Pagar', url: '{{link}}' },
        { id: 'b2', type: 'button', label: 'Malo', url: '{{evil}}' },
        { id: 'c', type: 'columns', columns: [{ blocks: [{ id: 'x', type: 'heading', text: 'A' }] }, { blocks: [] }] },
        { id: 'f', type: 'fields', slugs: ['monto'] },
    ],
});

describe('renderEmailHtml', () => {
    const html = renderEmailHtml(design, {
        resolve,
        fieldLabel: (s) => (s === 'monto' ? 'Monto' : null),
        fieldValue: () => '1.500.000',
        signatureHtml: '<p>Saludos</p><script>alert(1)</script><a href="javascript:x" onclick="y">ok</a>',
        appendSignature: true,
        subject: 'Hola {{nombre}}',
    });

    it('escapa el texto literal y los valores de las variables', () => {
        expect(html).toContain('Hola Ana &lt;b&gt;García&lt;/b&gt;');
        expect(html).toContain('&lt;script&gt;x&lt;/script&gt;');
        expect(html).not.toMatch(/<script/i);
    });

    it('arma enlaces sólo con URLs seguras', () => {
        expect(html).toContain('href="https://pagos.example.com/abc?x=1&amp;y=2"');
        expect(html).not.toContain('javascript:');
    });

    it('usa la estructura compatible con Outlook y Gmail', () => {
        expect(html).toContain('<!--[if mso]>');
        expect(html).toContain('role="presentation"');
        expect(html).toContain('bgcolor=');
        expect(html).toContain('class="ib-col"');
        expect(html).not.toMatch(/display:\s*(flex|grid)/);
    });

    it('agrega la firma limpia y el bloque de datos', () => {
        expect(html).toContain('Saludos');
        expect(html).not.toContain('onclick');
        expect(html).toContain('Monto');
        expect(html).toContain('1.500.000');
    });

    it('vista previa: variables como pastillas y bloques seleccionables', () => {
        const pv = renderEmailHtml(design, { resolve, preview: true, selectedId: 'h' });
        expect(pv).toContain('{{nombre}}');
        expect(pv).toContain('data-ib-block="h"');
        expect(pv).toContain('data-ib-selected="1"');
    });
});

describe('renderEmailText', () => {
    it('genera la alternativa en texto plano', () => {
        const text = renderEmailText(design, {
            resolve,
            fieldLabel: () => 'Monto',
            fieldValue: () => '10',
            signatureHtml: '<p>Saludos,<br>Ana</p>',
            appendSignature: true,
        });
        expect(text).toContain('Hola Ana <b>García</b>');
        expect(text).toContain('Pagar: https://pagos.example.com/abc?x=1&y=2');
        expect(text).not.toContain('javascript');
        expect(text).toContain('Monto: 10');
        expect(text).toContain('-- \nSaludos,\nAna');
    });
});

describe('utilidades', () => {
    it('safeEmailUrl', () => {
        expect(safeEmailUrl('https://a.com')).toBe('https://a.com');
        expect(safeEmailUrl('mailto:a@b.com')).toBe('mailto:a@b.com');
        expect(safeEmailUrl('mailto:a@b.com', 'image')).toBeNull();
        expect(safeEmailUrl('javascript:alert(1)')).toBeNull();
        expect(safeEmailUrl('/relativa')).toBeNull();
    });

    it('emailBodyMode respeta las acciones viejas', () => {
        expect(emailBodyMode({ is_html: true })).toBe('html');
        expect(emailBodyMode({})).toBe('text');
        expect(emailBodyMode({ body_mode: 'design', is_html: false })).toBe('design');
    });

    it('readableInk', () => {
        expect(readableInk('#0e7490')).toBe('#ffffff');
        expect(readableInk('#fde68a')).toBe('#111827');
    });

    it('firma sin scripts ni handlers', () => {
        const s = emailSignatureHtml('<p onmouseover="x()">Hola</p><iframe src="x"></iframe><img src="data:x">', 'Arial', {
            text: '#000',
            accent: '#00f',
        });
        expect(s).not.toMatch(/onmouseover|iframe|data:/);
        expect(s).toContain('style="margin:0 0 4px 0;"');
    });

    it('htmlToPlainText conserva los enlaces', () => {
        expect(htmlToPlainText('<p>Hola <a href="https://x.com">sitio</a></p><ul><li>uno</li></ul>')).toBe(
            'Hola sitio (https://x.com)\n\n- uno',
        );
    });

    it('formatEmailFieldValue con el formato de la empresa', () => {
        const fmt = { number_format: 'dot_comma' as const, date_format: 'dmy' as const, time_format: 'h12' as const, timezone: 'America/Bogota' };
        expect(formatEmailFieldValue({ type: 'currency', config: { currency: 'COP', precision: 0 } }, 1500000, fmt)).toBe('COP 1.500.000');
        expect(formatEmailFieldValue({ type: 'date' }, '2026-10-20', fmt)).toBe('20/10/2026');
        expect(formatEmailFieldValue({ type: 'datetime' }, '2026-10-20T14:30:00Z', fmt)).toBe('20/10/2026 9:30 a. m.');
        expect(formatEmailFieldValue({ type: 'select', config: { options: [{ value: 'p', label: 'Pendiente' }] } }, 'p', fmt)).toBe('Pendiente');
        expect(formatEmailFieldValue({ type: 'checkbox' }, false, fmt)).toBe('No');
        expect(formatEmailFieldValue({ type: 'user' }, 3, fmt, (id) => (id === 3 ? 'Ana' : null))).toBe('Ana');
    });

    it('v0.1.524 — en la vista previa las variables pueden mostrarse con su nombre; en el envío no cambia nada', () => {
        const d = emailDesignSchema.parse({ blocks: [{ id: 'h', type: 'heading', text: 'Hola {{cliente}}' }] });
        const label = (raw: string): string => (raw === '{{cliente}}' ? 'Cliente <b>' : raw);
        const html = renderEmailHtml(d, { resolve, preview: true, tagLabel: label });
        expect(html).toContain('>Cliente &lt;b&gt;</span>');
        expect(renderEmailHtml(d, { resolve, preview: true })).toContain('>{{cliente}}</span>');
        expect(renderEmailHtml(d, { resolve, tagLabel: label })).toBe(renderEmailHtml(d, { resolve }));
    });

    it('todas las plantillas validan y renderizan', () => {
        for (const t of EMAIL_TEMPLATES) {
            const d = parseEmailDesign(emailTemplateDesign(t.key, '#123456'));
            expect(d, t.key).not.toBeNull();
            expect(renderEmailHtml(d!, { resolve })).toContain('</html>');
        }
        expect(emailTemplateDesign('notice', '#123456').blocks[0]!.background).toBe('#123456');
        // El color de la marca llega también a los detalles y a los fondos suaves; pago y novedades conservan el suyo.
        const quote = JSON.stringify(emailTemplateDesign('quote', '#123456'));
        expect(quote).not.toMatch(/#0e7490|#ecf4f6/);
        expect(quote).toContain('#eceff1');
        expect(emailTemplateDesign('payment', '#123456').theme.accent).toBe('#15803d');
    });

    it('v0.1.270 — la imagen es fluida: nunca fija el ancho de su tabla (scroll lateral en el teléfono)', () => {
        const d = emailDesignSchema.parse({
            blocks: [
                { id: 'i', type: 'image', src: 'https://cdn.example.com/a.png', width: 100, bleed: true },
                { id: 'j', type: 'image', src: 'https://cdn.example.com/b.png', width: 50, align: 'right' },
            ],
        });
        const html = renderEmailHtml(d, { resolve });
        // (la tabla de ancho fijo del condicional `<!--[if mso]>` es sólo para Outlook de Windows)
        expect(html.replace(/<!--\[if mso\]>[\s\S]*?<!\[endif\]-->/g, '')).not.toMatch(/<table[^>]*width="\d+"/);
        expect(html).toContain('width="600" style="display:block;margin:0 auto;width:100%;max-width:600px;');
        expect(html).toContain('width="268" style="display:block;margin:0 0 0 auto;width:100%;max-width:268px;');
        // Títulos más chicos en el teléfono.
        expect(html).toContain('.ib-h1{font-size:24px!important;}');
    });

    it('v0.1.270 — modo oscuro: apagado se declara sólo-claro; encendido emite los colores con las clases del tema', () => {
        const off = renderEmailHtml(design, { resolve });
        expect(off).toContain('<meta name="color-scheme" content="light">');
        expect(off).not.toContain(EMAIL_DARK_MEDIA);

        const d = emailDesignSchema.parse({
            theme: { dark: { enabled: true, background: '#000000', surface: '#111111', text: '#eeeeee', muted: '#999999' } },
            blocks: [
                { id: 'h', type: 'heading', text: 'Título' },
                { id: 'c', type: 'heading', text: 'Con color', color: '#ff0000' },
                { id: 'band', type: 'heading', text: 'En banda', background: '#fef3c7' },
                {
                    id: 't',
                    type: 'text',
                    doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hola' }] }] },
                },
            ],
        });
        const on = renderEmailHtml(d, { resolve });
        expect(on).toContain('<meta name="color-scheme" content="light dark">');
        expect(on).toContain(`${EMAIL_DARK_MEDIA}{`);
        expect(on).toContain('.ib-tx{color:#eeeeee!important;}');
        expect(on).toContain('.ib-surface{background-color:#111111!important;}');
        expect(on).toContain('[data-ogsc] .ib-tx{color:#eeeeee!important;}');
        expect(on).toContain('class="ib-h1 ib-tx"'); // del tema → cambia
        expect(on).toMatch(/class="ib-h1"[^>]*color:#ff0000/); // color propio → se respeta
        expect(on).toMatch(/class="ib-h1"[^>]*>En banda/); // banda → conserva sus colores
        expect(on).toMatch(/<p class="ib-tx"[^>]*>Hola/);
        expect(on).toContain('<body class="ib-bg"');
    });

    it('v0.1.270 — un diseño viejo (sin `dark`) sigue validando', () => {
        const old = { version: 1, theme: { background: '#f4f5f7', surface: '#ffffff', text: '#1f2937', muted: '#6b7280', accent: '#0e7490', font: 'modern', width: 600, radius: 8 }, blocks: [] };
        expect(parseEmailDesign(old)?.theme.dark.enabled).toBe(false);
    });

    it('v0.1.270 — las columnas marcan su zona para soltar sólo en la vista previa', () => {
        const d = emailDesignSchema.parse({ blocks: [{ id: 'k', type: 'columns', columns: [{ blocks: [] }, { blocks: [] }] }] });
        expect(renderEmailHtml(d, { resolve, preview: true })).toContain('data-ib-col="k:1"');
        expect(renderEmailHtml(d, { resolve })).not.toContain('data-ib-col');
    });
});
