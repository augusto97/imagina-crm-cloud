import { Code2, Columns2, Heading1, Image as ImageIcon, Minus, MousePointerClick, MoveVertical, PenLine, TableProperties, Type, type LucideIcon } from 'lucide-react';
import type { EmailBlockType } from '@imagina-base/shared';

/** El ícono de cada bloque: el mismo en la paleta, en la estructura y en el menú del «+». */
export const BLOCK_ICONS: Record<EmailBlockType, LucideIcon> = {
    heading: Heading1,
    text: Type,
    button: MousePointerClick,
    image: ImageIcon,
    fields: TableProperties,
    columns: Columns2,
    divider: Minus,
    spacer: MoveVertical,
    signature: PenLine,
    html: Code2,
};

/** La paleta, por grupos: lo de todos los días primero. */
export const BLOCK_GROUPS: ReadonlyArray<{ label: string; types: readonly EmailBlockType[] }> = [
    { label: 'Contenido', types: ['heading', 'text', 'button', 'image', 'fields', 'signature'] },
    { label: 'Estructura', types: ['columns', 'divider', 'spacer'] },
    { label: 'Avanzado', types: ['html'] },
];
