import { describe, expect, it } from 'vitest';
import { splitAffixes } from './splitAffixes';

describe('splitAffixes', () => {
    it('separa moneda, número y unidad', () => {
        expect(splitAffixes('$80.100.000')).toEqual({ lead: '$', core: '80.100.000', trail: '' });
        expect(splitAffixes('78 %')).toEqual({ lead: '', core: '78', trail: ' %' });
        expect(splitAffixes('US$ 1,5 M')).toEqual({ lead: 'US$ ', core: '1,5', trail: ' M' });
        expect(splitAffixes('−3,1 %')).toEqual({ lead: '', core: '−3,1', trail: ' %' });
        expect(splitAffixes('7')).toEqual({ lead: '', core: '7', trail: '' });
        expect(splitAffixes('1.302 licencias')).toEqual({ lead: '', core: '1.302', trail: ' licencias' });
    });
    it('sin número, todo es el cuerpo', () => {
        expect(splitAffixes('—')).toEqual({ lead: '', core: '—', trail: '' });
        expect(splitAffixes('Sin datos')).toEqual({ lead: '', core: 'Sin datos', trail: '' });
    });
});
