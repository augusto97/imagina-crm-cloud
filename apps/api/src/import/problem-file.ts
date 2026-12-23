import { XlsxStreamWriter, sheetRowOf, type ImportRowMap, type ImportSource } from '@imagina-base/shared';
import { csvLine } from '../export/export.service';

export interface BuiltFile {
    name: string;
    mime: string;
    bytes: Buffer;
    rows: number;
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** Las dos columnas que se agregan al final: al volver a importar el archivo se ignoran. */
export const PROBLEM_ROW_HEADER = 'Fila del archivo original';
export const PROBLEM_REASON_HEADER = 'Qué corregir';

/**
 * v0.1.526 — Sólo las filas con problema, con las columnas del archivo original
 * y al final qué hay que corregir en cada una. Sale en el MISMO formato en que
 * llegó (Excel o CSV): corregido, se vuelve a importar y cada valor se lee igual.
 */
export async function buildProblemFile(input: {
    source: ImportSource | undefined;
    headers: string[];
    data: string[][];
    rows: ReadonlyArray<{ row: number; message: string }>;
    name: string;
    /** Dónde está cada fila en la planilla de la que salió. */
    rowMap?: ImportRowMap;
}): Promise<BuiltFile> {
    const width = input.headers.length;
    const lines = [...input.rows]
        .sort((a, b) => a.row - b.row)
        .flatMap((r) => {
            const cells = input.data[r.row - 2];
            return cells ? [[...Array.from({ length: width }, (_, i) => cells[i] ?? ''), String(sheetRowOf(input.rowMap, r.row)), r.message]] : [];
        });
    const headers = [...input.headers, PROBLEM_ROW_HEADER, PROBLEM_REASON_HEADER];
    const base = `${input.name} - filas por corregir`;

    if (input.source === 'xlsx') {
        const chunks: Uint8Array[] = [];
        const writer = new XlsxStreamWriter((c) => void chunks.push(c), { sheetName: 'Por corregir', freezeRows: 1, autoFilter: true });
        const head = writer.style({ bold: true, fill: 'F2F2F2', borderBottom: true });
        const note = writer.style({ fill: 'FFF4CE' });
        const widths = headers.map((h, i) => Math.max(8, Math.min(60, Math.max(h.length + 4, ...lines.slice(0, 200).map((l) => (l[i] ?? '').length + 2)))));
        await writer.begin(widths);
        writer.row(headers, head);
        for (const line of lines) writer.row(line.map((c, i) => (i >= width ? { text: c, s: note } : c)));
        await writer.flush();
        await writer.finish();
        return { name: `${base}.xlsx`, mime: XLSX_MIME, bytes: Buffer.concat(chunks), rows: lines.length };
    }
    const text = [headers, ...lines].map((l) => csvLine(l, ';')).join('');
    return { name: `${base}.csv`, mime: 'text/csv; charset=utf-8', bytes: Buffer.from(`\uFEFF${text}`, 'utf8'), rows: lines.length };
}
