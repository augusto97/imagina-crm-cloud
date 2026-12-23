import { describe, expect, it } from 'vitest';
import {
    explainSearch,
    locateSearch,
    matchesSearchPlan,
    parseSearch,
    planSearch,
    searchExactPattern,
    searchNeedsNames,
    searchWordPattern,
    type SearchField,
    type SearchFormat,
    type SearchPart,
    type SearchRow,
} from './search-query';

const CO: SearchFormat = { numberFormat: 'dot_comma', dateFormat: 'dmy', timeZone: 'America/Bogota' };
const US: SearchFormat = { numberFormat: 'comma_dot', dateFormat: 'mdy', timeZone: 'America/New_York' };

const one = (q: string, f: SearchFormat = CO): SearchPart => {
    const parts = parseSearch(q, f);
    expect(parts, q).toHaveLength(1);
    return parts[0]!;
};
const range = (from: string, to: string) => ({ kind: 'range', from, to });

describe('parseSearch — números', () => {
    it.each([
        ['1.500.000', 1_500_000, 0],
        ['1500000', 1_500_000, 0],
        ['1.500.000,50', 1_500_000.5, 2],
        ['1500000,5', 1_500_000.5, 1],
        ['$1.500.000', 1_500_000, 0],
        ['$ 1.500.000', 1_500_000, 0],
        ['COP 1.500.000', 1_500_000, 0],
        ['1.500.000 COP', 1_500_000, 0],
        ['US$ 25', 25, 0],
        ['S/ 1.200', 1200, 0],
        ['1 500 000', 1_500_000, 0],
        ['$ 1 500 000,50', 1_500_000.5, 2],
        ['1,500,000', 1_500_000, 0],
        ['-350', -350, 0],
        ["1'500.000", 1_500_000, 0],
    ])('«%s» es %d', (q, value, decimals) => {
        expect(one(q).number).toEqual({ value, decimals, percent: false });
    });

    it('con el formato de la empresa: la coma y el punto cambian de papel', () => {
        expect(one('1.500', CO).number!.value).toBe(1500);
        expect(one('1.500', US).number!.value).toBe(1.5);
        expect(one('1,500.50', US).number).toEqual({ value: 1500.5, decimals: 2, percent: false });
    });

    it('el porcentaje, pegado o suelto', () => {
        expect(one('45%').number).toEqual({ value: 45, decimals: 0, percent: true });
        expect(one('45 %').number).toEqual({ value: 45, decimals: 0, percent: true });
        expect(one('12,5 %').number).toEqual({ value: 12.5, decimals: 1, percent: true });
    });

    it('lo que no tiene forma de número es sólo texto', () => {
        for (const q of ['1.500.0', '300.111.2233', '300-111-2233', '1..5', 'n-001', '12a', '1.2.3', '99999999999999999999']) {
            expect(one(q).number, q).toBeNull();
        }
    });

    it('el número del registro: «#28» sólo eso, «28» puede ser cualquiera de los dos', () => {
        expect(one('#28')).toEqual({ words: ['#28'], recordId: 28, number: null, date: null });
        expect(one('28')).toMatchObject({ words: ['28'], recordId: 28, number: { value: 28 } });
        expect(one('1.500').recordId).toBeNull();
        expect(one('$ 28').recordId).toBeNull();
        expect(one('0').recordId).toBeNull();
    });
});

describe('parseSearch — fechas', () => {
    it.each([
        ['15/03/2026', range('2026-03-15', '2026-03-16')],
        ['15-3-2026', range('2026-03-15', '2026-03-16')],
        ['15.03.2026', range('2026-03-15', '2026-03-16')],
        ['15/03/26', range('2026-03-15', '2026-03-16')],
        ['2026-03-15', range('2026-03-15', '2026-03-16')],
        ['31/12/2026', range('2026-12-31', '2027-01-01')],
        ['marzo 2026', range('2026-03-01', '2026-04-01')],
        ['Marzo de 2026', range('2026-03-01', '2026-04-01')],
        ['mar 2026', range('2026-03-01', '2026-04-01')],
        ['03/2026', range('2026-03-01', '2026-04-01')],
        ['2026-03', range('2026-03-01', '2026-04-01')],
        ['diciembre 2026', range('2026-12-01', '2027-01-01')],
        ['15 de marzo de 2026', range('2026-03-15', '2026-03-16')],
        ['15 marzo 2026', range('2026-03-15', '2026-03-16')],
        ['marzo 15, 2026', range('2026-03-15', '2026-03-16')],
        ['15/3', { kind: 'month_day', md: '03-15' }],
        ['15 de marzo', { kind: 'month_day', md: '03-15' }],
        ['29/2', { kind: 'month_day', md: '02-29' }],
        ['15/03/2026 14:30', { kind: 'minute', day: '2026-03-15', h: 14, m: 30 }],
        ['15/03/2026 2:30 p. m.', { kind: 'minute', day: '2026-03-15', h: 14, m: 30 }],
        ['15/03/2026 12:05 am', { kind: 'minute', day: '2026-03-15', h: 0, m: 5 }],
    ])('«%s»', (q, date) => {
        expect(one(q).date).toEqual(date);
    });

    it('en el orden de la empresa, y al revés sólo si no hay otra lectura', () => {
        expect(one('3/4/2026', CO).date).toEqual(range('2026-04-03', '2026-04-04'));
        expect(one('3/4/2026', US).date).toEqual(range('2026-03-04', '2026-03-05'));
        expect(one('3/4', CO).date).toEqual({ kind: 'month_day', md: '04-03' });
        expect(one('3/4', US).date).toEqual({ kind: 'month_day', md: '03-04' });
        expect(one('3/25', CO).date).toEqual({ kind: 'month_day', md: '03-25' });
    });

    it('un día que no existe, un mes suelto o un año suelto no son una fecha', () => {
        for (const q of ['31/02/2026', '2026-13', '30/2', '45/67', 'marzo', '2026']) expect(one(q).date, q).toBeNull();
    });

    it('«15 de marzo»: los enlaces no se exigen en los textos', () => {
        expect(one('15 de marzo de 2026').words).toEqual(['15', 'marzo', '2026']);
    });
});

describe('parseSearch — varias palabras', () => {
    it('mezcla tipos, cada cosa por su lado', () => {
        expect(parseSearch('Lucía pagada', CO).map((p) => p.words)).toEqual([['lucia'], ['pagada']]);
        const acme = parseSearch('Acme 1.500.000', CO);
        expect(acme.map((p) => p.number?.value ?? null)).toEqual([null, 1_500_000]);
        const mix = parseSearch('Acme $ 1 500 000 marzo 2026 pagada', CO);
        expect(mix.map((p) => p.words)).toEqual([['acme'], ['1 500 000'], ['marzo', '2026'], ['pagada']]);
    });

    it('sin repetir, con tope y sin basura', () => {
        expect(parseSearch('  ')).toEqual([]);
        expect(parseSearch('ana ANA Aná')).toHaveLength(1);
        expect(parseSearch('uno dos tres cuatro cinco seis siete ocho nueve diez')).toHaveLength(8);
        expect(parseSearch('Bogotá – Cali').map((p) => p.words)).toEqual([['bogota'], ['cali']]);
        expect(parseSearch('«Lucía», pagada').map((p) => p.words)).toEqual([['lucia'], ['pagada']]);
        expect(parseSearch('@').map((p) => p.words)).toEqual([['@']]);
        expect(parseSearch('ana\u0000\u0001')[0]!.words).toEqual(['ana']);
        expect(parseSearch('x'.repeat(5000))[0]!.words[0]!.length).toBe(64);
    });

    it('un teléfono con espacios no se confunde con otra cosa', () => {
        expect(parseSearch('300 111 2233', CO).map((p) => p.words)).toEqual([['300 111'], ['2233']]);
    });
});

describe('searchWordPattern', () => {
    const hits = (word: string, text: string): boolean => new RegExp(searchWordPattern(word)).test(text);
    it('el ID automático sin sus ceros', () => {
        expect(hits('tck-42', 'TCK-0042')).toBe(true);
        expect(hits('tck42', 'TCK0042')).toBe(true);
        expect(hits('ped-2026-42', 'PED-2026-0042')).toBe(true);
        expect(hits('tck-42', 'TCK-42')).toBe(true);
        expect(hits('tck-42', 'TCK-00421')).toBe(false);
        expect(hits('tck-042', 'TCK-0042')).toBe(false);
        expect(hits('n-1', 'F-1 nueva')).toBe(false);
        expect(hits('0042', 'TCK-0042')).toBe(true);
    });
    it('un monto con espacios va junto, no en pedazos', () => {
        expect(hits('1 500 000', 'son 1.500.000 pesos')).toBe(true);
        expect(hits('1 500 000', 'son 1500000 pesos')).toBe(true);
        expect(hits('1 500 000', '1 mesa, 500 sillas y 000')).toBe(false);
        expect(hits('300 111', '+573001112233')).toBe(true);
    });
    it('exacto: el texto entero, sin importar acentos, espacios de más ni ceros', () => {
        const exact = (q: string, text: string): boolean => new RegExp(searchExactPattern(q)).test(text);
        expect(exact('acme  ingenieria', 'Acme Ingeniería ')).toBe(true);
        expect(exact('acme', 'Acme Ingeniería')).toBe(false);
        expect(exact('tck-42', 'TCK-0042')).toBe(true);
        expect(exact('tck-42', 'TCK-0042 bis')).toBe(false);
    });
    it('los signos son literales', () => {
        expect(hits('a.c', 'abc')).toBe(false);
        expect(hits('(x)[y]*', '(x)[y]*')).toBe(true);
    });
});

const FIELDS: SearchField[] = [
    { id: 1, type: 'text' },
    { id: 2, type: 'select', config: { options: [{ value: 'paid', label: 'Pagada' }, { value: 'pend', label: 'Por pagar' }, { value: 'void', label: 'Anulada' }] } },
    { id: 3, type: 'multi_select', config: { options: [{ value: 'a', label: 'Vía rápida' }, { value: 'b', label: 'Zona Norte' }] } },
    { id: 4, type: 'user' },
    { id: 5, type: 'team', config: { multiple: true } },
    { id: 6, type: 'currency', config: { currency: 'COP' } },
    { id: 7, type: 'percent' },
    { id: 8, type: 'date' },
    { id: 9, type: 'datetime' },
    { id: 10, type: 'phone' },
    { id: 11, type: 'number', config: { precision: 0 } },
    { id: 12, type: 'created_at' },
];
const NAMES = {
    users: [
        { id: 7, name: 'Lucía Gómez' },
        { id: 8, name: 'Pedro Luna' },
    ],
    teams: [{ id: 3, name: 'Soporte Técnico' }],
};
const ROW: Record<number, unknown> = {
    1: 'Factura de Ácme',
    2: 'paid',
    3: ['a'],
    4: 7,
    5: [3, 4],
    6: 1_500_000.5,
    7: 33.3333,
    8: '2026-03-15',
    9: '2026-03-16T03:30:00.000Z', // 15 de marzo, 10:30 p. m. en Bogotá
    10: '+573001112233',
    11: 12.6,
    12: '2026-01-02 04:59:00', // 1 de enero, 11:59 p. m. en Bogotá
};
const row = (values: Record<number, unknown> = ROW, id = 28): SearchRow => ({ id, value: (f) => values[f] });
const plan = (q: string, fields = FIELDS) =>
    planSearch(parseSearch(q, CO), fields, { names: NAMES, timeZone: CO.timeZone });
const finds = (q: string, values?: Record<number, unknown>): boolean => matchesSearchPlan(plan(q), row(values));

describe('planSearch + matchesSearchPlan', () => {
    it.each([
        'acme', 'factura acme', // texto
        'pagada', 'PAGADA', 'pag', // la etiqueta, no el valor
        'via rapida', 'rápida',
        'lucia', 'gomez lucía',
        'soporte', 'tecnico',
        '1.500.000,50', '1500000,5', '$ 1.500.000,50',
        '1.500.000', '$ 1.500.000', // los decimales que faltan pueden ser cualquiera
        '33%', '33 %',
        '15/03/2026', '15/3', 'marzo 2026', '2026-03-15', '15 de marzo', '15/03/2026 22:30', '15/03/2026 10:30 pm',
        '1/1/2026', 'enero 2026',
        '#28', '28',
        '300 111 2233', '3001112233', '(300) 111-2233',
        '13', // 12,6 se muestra 13
        'lucía pagada', 'acme 15/3 soporte', 'pagada acme 1.500.000,50',
    ])('«%s» encuentra la fila', (q) => {
        expect(finds(q)).toBe(true);
    });

    it.each([
        'paid', // el valor guardado no es lo que se ve
        'anulada', 'norte', 'pedro',
        '1.500.001', '1.500.000,40', '34%',
        '16/03/2026', '14/3', 'abril 2026', '2/1/2026', '15/03/2026 22:31',
        '#29', '29',
        'lucía anulada', 'acme 16/3',
        '1.500', '1500000,4', // un pedazo del monto no
    ])('«%s» no', (q) => {
        expect(finds(q)).toBe(false);
    });

    it('un campo que no se pasa (oculto) no participa ni por su opción ni por su número', () => {
        const visible = FIELDS.filter((f) => f.id === 1);
        for (const q of ['pagada', 'lucia', '1.500.000,50', '15/03/2026', 'soporte']) {
            expect(matchesSearchPlan(plan(q, visible), row()), q).toBe(false);
        }
    });

    it('valores vacíos o de otro tipo no rompen', () => {
        for (const q of ['pagada', '15/3', '1.500', 'lucia', 'enero 2026']) {
            expect(finds(q, {})).toBe(false);
            expect(finds(q, { 2: 5, 3: 'x', 4: null, 6: 'abc', 8: 7, 9: 'nada', 12: null })).toBe(false);
        }
    });

    it('sabe cuándo hacen falta los nombres', () => {
        expect(searchNeedsNames(parseSearch('lucia'), FIELDS)).toEqual({ users: true, teams: true });
        expect(searchNeedsNames(parseSearch('1500'), FIELDS)).toEqual({ users: false, teams: false });
        expect(searchNeedsNames(parseSearch('lucia'), [FIELDS[0]!])).toEqual({ users: false, teams: false });
    });
});

describe('explainSearch', () => {
    const why = (q: string) => explainSearch(plan(q), row(), 1);
    it('dice el campo de cada parte que el título no explica', () => {
        const nothing = { fields: [], record: false, missing: [] };
        expect(why('acme')).toEqual(nothing);
        expect(why('pagada')).toEqual({ ...nothing, fields: [2] });
        expect(why('acme pagada')).toEqual({ ...nothing, fields: [2] });
        expect(why('lucía 1.500.000,50')).toEqual({ ...nothing, fields: [4, 6] });
        expect(why('marzo 2026')).toEqual({ ...nothing, fields: [8] });
        expect(why('#28')).toEqual({ ...nothing, record: true });
    });

    it('y qué palabras no están en la fila (se buscan en sus vinculados)', () => {
        expect(why('pagada globex')).toEqual({ fields: [2], record: false, missing: [{ part: 1, words: [0] }] });
        // Una fecha escrita en palabras es UNA parte: faltan las dos.
        expect(why('acme abril 2031')).toEqual({ fields: [], record: false, missing: [{ part: 1, words: [0, 1] }] });
        const p = plan('pagada globex');
        expect(locateSearch(p, row(), 0, 0)).toBe(2);
        expect(locateSearch(p, row(), 1, 0)).toBeNull();
        expect(locateSearch(plan('marzo 2026'), row(), 0, null)).toBe(8);
        expect(locateSearch(p, row(), 9, null)).toBeNull();
    });
});
