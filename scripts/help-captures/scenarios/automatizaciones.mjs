/**
 * Capturas del módulo «Automatizaciones» del centro de aprendizaje.
 *
 * La automatización de ejemplo («Cobro de facturas vencidas», en Facturas) se
 * crea PAUSADA si no existe: así no choca con el tope de automatizaciones
 * activas del plan de prueba ni le manda nada a nadie. El editor recuerda en el
 * navegador la última vista (Tarjetas, Mapa o Momentos): cada demo que depende
 * de ella la fija, y la de las vistas la deja otra vez en Tarjetas al terminar.
 */

const DEMO_NAME = 'Cobro de facturas vencidas';

const demoAutomation = (facturas) => ({
    name: DEMO_NAME,
    description: 'Un día después del vencimiento avisa a cartera; si en 3 días sigue sin pagar, la marca vencida.',
    trigger_type: 'due_date_reached',
    trigger_config: { due_field: 'vencimiento', offset_minutes: 1440, field_filters: [{ op: 'eq', slug: 'estado', value: 'pendiente' }] },
    actions: [
        {
            type: 'send_email',
            config: {
                to: 'cartera@cafeaurora.co',
                subject: 'Venció la factura {{numero}}',
                body: 'La factura {{numero}} por {{monto|moneda}} venció el {{vencimiento|larga}} y sigue pendiente. Llama al cliente hoy.',
            },
        },
        { type: 'wait', config: { mode: 'duration', amount: 3, unit: 'days', resume_condition: [{ slug: 'estado', op: 'eq', value: 'pendiente' }] } },
        {
            type: 'if_else',
            config: {
                condition: [{ slug: 'monto', op: 'gt', value: '1000000' }],
                then_actions: [
                    { type: 'update_field', config: { values: { estado: 'vencida' } } },
                    { type: 'send_email', config: { to: 'cartera@cafeaurora.co', subject: 'Factura grande sin pagar: {{numero}}', body: 'La factura {{numero}} por {{monto|moneda}} sigue pendiente.' } },
                ],
                else_actions: [{ type: 'update_field', config: { values: { estado: 'vencida' } } }],
            },
        },
    ],
    is_active: false,
    _list: facturas,
});

/** Crea (pausada) la automatización de ejemplo si falta y devuelve su id. */
async function ensureDemo({ api, lists }) {
    const facturas = lists.Facturas;
    if (!facturas) throw new Error('falta la lista Facturas');
    const res = await api.get(`/lists/${facturas.slug}/automations`);
    const all = Array.isArray(res) ? res : (res.data ?? []);
    const hit = all.find((a) => a.name === DEMO_NAME);
    if (hit) return { id: hit.id, slug: facturas.slug };
    const { _list, ...body } = demoAutomation(facturas);
    const created = await api.post(`/lists/${facturas.slug}/automations`, body);
    return { id: created.id ?? created.data?.id, slug: facturas.slug };
}

async function openDemo(ctx) {
    const { id, slug } = await ensureDemo(ctx);
    await ctx.page.goto(`${ctx.base}/#/lists/${slug}/automations/${id}`);
    await ctx.page.locator('[data-tour="automation-trigger"]').first().waitFor({ state: 'visible', timeout: 20000 });
    await ctx.sleep(800);
}

/** Fija la vista del lienzo (`cards`, `map` o `moments`). */
async function pickView(page, view) {
    await page.locator(`[data-testid="imcrm-view-${view}"]`).first().click();
    await page.locator(`[data-testid="imcrm-flow-canvas"][data-view="${view}"]`).first().waitFor({ state: 'visible', timeout: 10000 });
}

export default [
    {
        key: 'auto-abrir',
        title: 'Dónde están las automatizaciones de una lista',
        steps: [
            { go: '/lists/{list:Facturas}/records', wait: '[data-tour="records-table"]', caption: 'Las automatizaciones viven dentro de cada lista. Abre la lista, por ejemplo «Facturas».' },
            { click: '[data-tour="records-automations"]', then: '[data-tour="automations-new"]', caption: 'Arriba, junto al nombre de la lista, toca «Automatizaciones».' },
            { shot: '[data-testid="automations-index"]', caption: 'Aquí ves todas las de esta lista, una por fila: su interruptor, qué la dispara y qué hace, y cuándo corrió por última vez. Para crear una: «Desde plantilla» o «En blanco».' },
            { click: '[data-testid="automation-row-name"]:has-text("Marcar vencida")', then: '[data-tour="automation-trigger"]', caption: 'Toca una automatización para abrirla en el editor.' },
            { shot: '[data-tour="automation-trigger"]', caption: 'Cada automatización se lee como un camino: la tarjeta de inicio dice cuándo empieza y de ahí siguen sus pasos.' },
        ],
    },
    {
        key: 'auto-carpetas',
        title: 'Ordenar las automatizaciones en carpetas',
        steps: [
            { go: '/lists/{list:Facturas}/automations', wait: '[data-testid="automations-index"]', caption: 'Con muchas automatizaciones en una lista, ordénalas en carpetas.' },
            { click: '[data-testid="automations-new-folder"]', then: '[data-testid="automation-folder-dialog"]', caption: 'Toca «Nueva carpeta».' },
            { fill: '[data-testid="automation-folder-name"]', text: 'Cobros', caption: 'Ponle un nombre: «Cobros», «Avisos al equipo», «WhatsApp»…' },
            { click: '[data-testid="automation-folder-save"]', then: '[data-testid="automation-section-header"]', caption: 'Toca «Crear carpeta».' },
            {
                drag: ['[data-testid="automation-row"]', '[data-key="folder:cobros"] [data-testid="automation-section-header"]'],
                caption: 'Arrástrala hasta la carpeta. También puedes usar su menú «…» → «Mover a carpeta», o marcar varias y moverlas juntas.',
            },
            { wait: '[data-key="folder:cobros"] [data-testid="automation-row"]' },
            { shot: '[data-testid="automations-sections"]', caption: 'Cada carpeta muestra cuántas tiene, cuántas están activas y si alguna falló. Tócala para plegarla.' },
        ],
    },
    {
        key: 'auto-crear',
        title: 'Crear una automatización en blanco',
        steps: [
            { go: '/lists/{list:Facturas}/automations', wait: '[data-tour="automations-new"]', caption: 'Desde las automatizaciones de la lista.' },
            { click: '[data-tour="automations-new"] a:has-text("En blanco")', then: '[data-tour="automation-trigger"]', caption: 'Toca «En blanco».' },
            { fill: 'input[placeholder="Nombre de la automatización"], input[aria-label="Nombre de la automatización"]', text: 'Aviso de factura nueva', caption: 'Arriba a la izquierda, ponle un nombre que diga qué hace.' },
            { click: '[data-tour="automation-trigger"]', then: 'select[aria-label="Disparador"]', caption: 'Toca la tarjeta de inicio, «Empieza cuando».' },
            { shot: 'select[aria-label="Disparador"]', caption: 'A la derecha eliges el disparador: qué tiene que pasar para que corra.' },
            { click: '[data-tour="automation-add-action"]', then: '[data-testid="imcrm-action-menu"]', caption: 'Después toca «Agregar un paso».' },
            { shot: '[data-testid="imcrm-action-menu"]', caption: 'Busca el paso o elígelo de su grupo: enviar un correo, cambiar campos, crear un registro, esperar, una acción de una app conectada…' },
        ],
    },
    {
        key: 'auto-lienzo',
        title: 'Ver la misma automatización en tres vistas',
        steps: [
            { run: openDemo },
            { run: ({ page }) => pickView(page, 'cards') },
            { shot: '[data-tour="automation-mode"]', caption: 'En «Tarjetas» cada paso muestra sus datos, de arriba a abajo. Abajo eliges cómo ver el flujo.' },
            { click: '[data-testid="imcrm-view-map"]', then: '[data-testid="imcrm-flow-canvas"][data-view="map"]', caption: 'Toca «Mapa» para ver la forma completa.' },
            { wait: 900 },
            { shot: true, caption: 'El mismo flujo de izquierda a derecha, con figuras grandes: se ve de un vistazo dónde se divide.' },
            { click: '[data-testid="imcrm-view-moments"]', then: '[data-testid="imcrm-flow-canvas"][data-view="moments"]', caption: 'Toca «Momentos» para ver cuándo pasa cada cosa.' },
            { wait: 900 },
            { shot: true, caption: 'Qué pasa al instante y qué pasa después de esperar. En cualquiera de las tres puedes editar: el flujo es el mismo.' },
            { run: ({ page }) => pickView(page, 'cards') },
        ],
    },
    {
        key: 'auto-probar',
        title: 'Probar una automatización paso a paso',
        steps: [
            { run: openDemo },
            { run: ({ page }) => pickView(page, 'cards') },
            { click: '[data-tour="automation-test"]', then: '[data-testid="imcrm-test-run"]', caption: 'Antes de activarla, toca «Probar», arriba al centro.' },
            {
                run: async ({ page, api, lists, sleep }) => {
                    const res = await api.get(`/lists/${lists.Facturas.slug}/records?limit=200`);
                    const fields = await api.get(`/lists/${lists.Facturas.slug}/fields`);
                    const est = fields.data.find((f) => f.slug === 'estado');
                    const num = fields.data.find((f) => f.slug === 'numero');
                    const rec = (res.data ?? []).reverse().find((r) => r.data?.[`f${est?.id}`] === 'pendiente');
                    if (!rec || !num) return;
                    await page.locator('[data-testid="imcrm-test-record-change"]').first().click();
                    await page.locator('[data-testid="imcrm-test-record-search"]').fill(String(rec.data[`f${num.id}`]));
                    await sleep(1200);
                    await page.locator(`[data-testid="imcrm-test-record"] button:has-text("${rec.data[`f${num.id}`]}")`).first().click();
                    await sleep(400);
                },
            },
            { click: '[data-testid="imcrm-test-run"]', then: '[data-testid="imcrm-flow-testbar"]', caption: 'Elige un registro real de la lista (o deja el último) y toca «Probar».' },
            // El resultado aparece tarjeta por tarjeta: se espera a que termine.
            { wait: 6000 },
            { shot: '[data-testid="imcrm-flow-canvas"]', caption: 'Cada tarjeta dice qué haría: el correo que saldría, hasta cuándo esperaría, por qué camino sigue y qué campo cambiaría. No se envía ni se cambia nada.' },
        ],
    },
    {
        key: 'auto-plantilla',
        title: 'Crear una automatización desde una plantilla',
        steps: [
            { go: '/lists/{list:Clientes}/automations', wait: '[data-tour="automations-new"]', caption: 'Abre las automatizaciones de la lista, por ejemplo «Clientes».' },
            { click: '[data-tour="automations-new"] button:has-text("Desde plantilla")', then: '[role="dialog"]', caption: 'Toca «Desde plantilla».' },
            { click: '[role="dialog"] button:has-text("Correo de bienvenida al crear")', caption: 'Elige una receta para ver qué hace.' },
            { click: '[role="dialog"] button:has-text("Abrir en el editor")', then: '[data-tour="automation-trigger"]', caption: 'Revisa qué campo de tu lista cumple cada rol (la app sugiere los que coinciden) y toca «Abrir en el editor».' },
            { shot: '[data-tour="automation-trigger"]', caption: 'La receta llega armada al editor, con tus campos. Revisa el texto, ajusta lo que quieras y toca «Guardar».' },
        ],
    },
];
