#!/usr/bin/env node
// Imprime los campos de una lista de Imagina Base: f{id}, slug, tipo, si es
// obligatorio o único, y las opciones (value → etiqueta). Sirve para armar el
// mapa «dato de la otra app → f{id}» de una integración.
//
// Uso:
//   IMAGINA_BASE_URL=https://base.imagina.cloud/api/v1 IMAGINA_BASE_TOKEN=ib_pat_… \
//     node mapa-campos.mjs <lista: id o slug> [--json]
//   node mapa-campos.mjs --listas        (las listas que ve el token)
//
// Sólo lee (alcanza un token «Sólo leer»). Node 18+ (fetch), sin dependencias.

const base = (process.env.IMAGINA_BASE_URL ?? '').replace(/\/+$/, '');
const token = process.env.IMAGINA_BASE_TOKEN ?? '';
const args = process.argv.slice(2);
if (!base || !token || args.length === 0) {
    console.error('Uso: IMAGINA_BASE_URL=… IMAGINA_BASE_TOKEN=… node mapa-campos.mjs <lista> [--json] | --listas');
    process.exit(2);
}

async function get(path) {
    const res = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}` } });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
        console.error(`${res.status} ${body.code ?? ''}: ${body.message ?? res.statusText}`);
        process.exit(1);
    }
    return body;
}

const READ_ONLY = new Set(['computed', 'formula', 'lookup', 'rollup', 'time_tracked', 'created_at', 'updated_at', 'created_by', 'updated_by', 'button', 'approval', 'checklist_progress']);
const FORMAT = {
    date: 'YYYY-MM-DD',
    datetime: 'ISO 8601 con zona',
    number: 'número',
    currency: 'número',
    percent: '0-100',
    checkbox: 'true/false',
    select: 'value de la opción',
    multi_select: '[values]',
    user: 'id de persona',
    team: 'id(s) de equipo',
    file: '[ids de POST /files]',
    relation: 'id(s) de registro (se lee en relations)',
    duration: 'minutos o "1h 30m"',
    phone: '+código país',
};

if (args[0] === '--listas') {
    const { data } = await get('/lists');
    for (const l of data) console.log(`${String(l.id).padStart(6)}  ${l.slug}  —  ${l.name}`);
    process.exit(0);
}

const list = encodeURIComponent(args[0]);
const [meta, fields] = await Promise.all([get(`/lists/${list}`), get(`/lists/${list}/fields`)]);
const rows = (fields.data ?? []).map((f) => ({
    key: `f${f.id}`,
    slug: f.slug,
    label: f.label,
    type: f.type,
    write: READ_ONLY.has(f.type) ? 'sólo lectura' : FORMAT[f.type] ?? 'texto',
    required: !!f.is_required,
    unique: !!f.is_unique,
    options: Array.isArray(f.config?.options) ? f.config.options.map((o) => ({ value: o.value, label: o.label })) : undefined,
}));

if (args.includes('--json')) {
    console.log(JSON.stringify({ list: { id: meta.id, slug: meta.slug, name: meta.name }, fields: rows }, null, 2));
} else {
    console.log(`Lista ${meta.id} · ${meta.slug} · ${meta.name}\n`);
    for (const r of rows) {
        const flags = [r.required ? 'obligatorio' : '', r.unique ? 'sin repetidos' : ''].filter(Boolean).join(', ');
        console.log(`${r.key.padEnd(7)} ${r.slug.padEnd(28)} ${r.type.padEnd(13)} ${r.write}${flags ? `  [${flags}]` : ''}  — ${r.label}`);
        if (r.options) console.log(`        opciones: ${r.options.map((o) => `${o.value} («${o.label}»)`).join(', ')}`);
    }
}
