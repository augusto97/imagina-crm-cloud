import type { FieldConversionFit } from '@imagina-base/shared';

import { Select } from '@/components/ui/select';
import { useFieldTypes } from '@/hooks/useFieldTypes';
import { conversionFit } from '@/lib/fieldTypeMigration';
import { __ } from '@/lib/i18n';
import type { FieldTypeSlug } from '@/types/field';

interface FieldTypeSelectProps {
    value: FieldTypeSlug | '';
    onChange: (slug: FieldTypeSlug) => void;
    disabled?: boolean;
    id?: string;
    /**
     * Si está presente, el campo ya existe: se ofrecen su tipo y los tipos a
     * los que el servidor lo sabe convertir, agrupados por lo que pasa con los
     * datos que ya tiene.
     */
    editingFromType?: FieldTypeSlug;
}

const FIT_GROUPS: ReadonlyArray<{ fit: FieldConversionFit; label: string }> = [
    { fit: 'all', label: 'Conserva los datos' },
    { fit: 'some', label: 'Conserva los datos que encajen' },
    { fit: 'none', label: 'Deja el campo vacío' },
];

export function FieldTypeSelect({
    value,
    onChange,
    disabled,
    id,
    editingFromType,
}: FieldTypeSelectProps): JSX.Element {
    const { data: types, isLoading } = useFieldTypes();
    const current = editingFromType ? types?.find((t) => t.slug === editingFromType) : undefined;

    return (
        <Select
            id={id}
            aria-label={id === undefined ? __('Tipo de campo') : undefined}
            value={value}
            disabled={disabled || isLoading}
            onChange={(e) => onChange(e.target.value as FieldTypeSlug)}
        >
            <option value="" disabled>
                {isLoading ? __('Cargando…') : __('Elige un tipo')}
            </option>
            {editingFromType === undefined ? (
                types?.map((t) => (
                    <option key={t.slug} value={t.slug}>
                        {t.label}
                    </option>
                ))
            ) : (
                <>
                    {current ? <option value={current.slug}>{current.label}</option> : null}
                    {FIT_GROUPS.map(({ fit, label }) => {
                        const group = types?.filter((t) => t.slug !== editingFromType && conversionFit(editingFromType, t.slug) === fit) ?? [];
                        if (group.length === 0) return null;
                        return (
                            <optgroup key={fit} label={__(label)}>
                                {group.map((t) => (
                                    <option key={t.slug} value={t.slug}>
                                        {t.label}
                                    </option>
                                ))}
                            </optgroup>
                        );
                    })}
                </>
            )}
        </Select>
    );
}
