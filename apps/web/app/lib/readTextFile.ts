/**
 * v0.1.525 — Lee un archivo de texto que trae una persona (un CSV).
 *
 * Excel en Windows guarda «CSV (delimitado por comas)» en Windows-1252, no en
 * UTF-8: leído como UTF-8, «José Muñoz» entraba como «Jos� Mu�oz» y las letras
 * se perdían para siempre, sin aviso. Se intenta UTF-8 estricto y, si el
 * archivo no lo es, se lee como lo guardó Excel. Google Sheets y «CSV UTF-8»
 * siguen igual; «Texto Unicode» (UTF-16) se reconoce por su marca inicial.
 */
export function decodeText(bytes: Uint8Array): string {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        return new TextDecoder('windows-1252').decode(bytes);
    }
}

/** El texto del archivo, o '' si no se pudo leer. */
export async function readTextFile(file: Blob): Promise<string> {
    try {
        return decodeText(new Uint8Array(await file.arrayBuffer()));
    } catch {
        return '';
    }
}
