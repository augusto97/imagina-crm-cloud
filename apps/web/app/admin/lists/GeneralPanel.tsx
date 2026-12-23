import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Save, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';
import { useDeleteList, useUpdateList } from '@/hooks/useLists';
import { useTrashedToast } from '@/hooks/useTrash';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { ApiError } from '@/lib/api';
import { __, sprintf } from '@/lib/i18n';
import type { ListSummary } from '@/types/list';

import { ListIconPicker } from './ListIconPicker';
import { SlugEditor } from './SlugEditor';

interface Props {
    list: ListSummary;
}

type EditedList = Pick<ListSummary, 'name' | 'description' | 'slug' | 'icon' | 'color'>;

/**
 * Sección "General": nombre, dirección web (slug) y descripción.
 *
 * Antes vivía inline en la página del builder junto con el resto de los
 * paneles; se extrajo con el rediseño de v0.1.126. El bloque de
 * "configuración avanzada" (sufijo de tabla) desapareció: era jerga
 * heredada del plugin que no significaba nada para el usuario.
 */
export function GeneralPanel({ list }: Props): JSX.Element {
    const navigate = useNavigate();
    const update = useUpdateList(list.id);
    const toast = useToast();

    const [name, setName] = useState(list.name);
    const [description, setDescription] = useState(list.description ?? '');
    const [slug, setSlug] = useState(list.slug);
    const [slugDirty, setSlugDirty] = useState(false);
    const [icon, setIcon] = useState<string | null>(list.icon);
    const [color, setColor] = useState<string | null>(list.color);
    const [submitError, setSubmitError] = useState<string | null>(null);

    // v0.1.525 — La lista se vuelve a leer sola (otra persona la cambió, o se
    // guardó algo en otra parte): se actualiza sólo lo que no se está editando.
    const adopt = (shown: EditedList, next: EditedList): void => {
        setName((cur) => (cur === shown.name ? next.name : cur));
        setDescription((cur) => (cur === (shown.description ?? '') ? (next.description ?? '') : cur));
        setSlug((cur) => (cur === shown.slug ? next.slug : cur));
        if (slug === shown.slug) setSlugDirty(false);
        setIcon((cur) => (cur === shown.icon ? next.icon : cur));
        setColor((cur) => (cur === shown.color ? next.color : cur));
    };
    const seeded = useRef<EditedList>(list);
    useEffect(() => {
        const shown = seeded.current;
        if (shown === list) return;
        seeded.current = list;
        adopt(shown, list);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [list]);

    const dirty = name !== list.name
        || description !== (list.description ?? '')
        || slug !== list.slug
        || icon !== list.icon
        || color !== list.color;
    useUnsavedChangesGuard(dirty, __('Los cambios de esta lista no están guardados. Si sales ahora, se pierden.'));

    const handleSave = async (): Promise<void> => {
        setSubmitError(null);
        try {
            const updated = await update.mutateAsync({
                name: name.trim(),
                description: description.trim() || null,
                slug: slug !== list.slug ? slug : undefined,
                icon,
                color,
            });
            adopt({ name, description, slug, icon, color }, updated);
            toast.success(__('Cambios guardados'));
            // El slug es parte de la URL: si cambió, movemos la página a la
            // dirección nueva (los enlaces viejos siguen funcionando gracias
            // al historial de slugs — v0.1.117).
            if (updated.slug !== list.slug) {
                navigate(`/lists/${updated.slug}/edit?s=general`, { replace: true });
            }
        } catch (err) {
            setSubmitError(err instanceof ApiError || err instanceof Error ? err.message : 'Error');
        }
    };

    return (
        <div className="imcrm-flex imcrm-flex-col imcrm-gap-4">
            <div className="imcrm-grid imcrm-grid-cols-1 imcrm-gap-4 md:imcrm-grid-cols-2">
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                    <Label htmlFor="list-name">{__('Nombre')}</Label>
                    <Input id="list-name" value={name} onChange={(e) => setName(e.target.value)} />
                    <p className="imcrm-text-xs imcrm-text-muted-foreground">
                        {__('Es el nombre que se ve en el menú lateral.')}
                    </p>
                </div>
                <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                    <Label>{__('Icono')}</Label>
                    <ListIconPicker
                        icon={icon}
                        color={color}
                        onChange={(next) => {
                            setIcon(next.icon);
                            setColor(next.color);
                        }}
                    />
                    <p className="imcrm-text-xs imcrm-text-muted-foreground">
                        {__('Se ve junto al nombre en el menú lateral.')}
                    </p>
                </div>
                <SlugEditor
                    type="list"
                    label={__('Dirección web')}
                    value={slug}
                    onChange={setSlug}
                    isDirty={slugDirty}
                    onDirty={() => setSlugDirty(true)}
                    currentSlug={list.slug}
                />
            </div>

            <div className="imcrm-flex imcrm-flex-col imcrm-gap-1.5">
                <Label htmlFor="list-description">{__('Descripción')}</Label>
                <Textarea
                    id="list-description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={3}
                    placeholder={__('Para qué sirve esta lista. Opcional.')}
                />
            </div>

            {submitError !== null && (
                <div className="imcrm-rounded-md imcrm-border imcrm-border-destructive/40 imcrm-bg-destructive/10 imcrm-p-3 imcrm-text-sm imcrm-text-destructive">
                    {submitError}
                </div>
            )}

            <div className="imcrm-flex imcrm-justify-end">
                <Button
                    onClick={() => void handleSave()}
                    disabled={!dirty || update.isPending}
                    className="imcrm-gap-2"
                >
                    <Save className="imcrm-h-4 imcrm-w-4" />
                    {update.isPending ? __('Guardando…') : __('Guardar cambios')}
                </Button>
            </div>
        </div>
    );
}

/**
 * Zona de peligro: eliminar la lista. Vive al FINAL de la sección
 * General, no en el encabezado de la página — antes el botón "Eliminar"
 * estaba arriba a la derecha, al lado de "Ver registros", que es
 * exactamente donde no quieres una acción irreversible.
 */
export function DangerZonePanel({ list }: Props): JSX.Element {
    const navigate = useNavigate();
    const remove = useDeleteList();
    const confirm = useConfirm();
    const toast = useToast();
    const trashed = useTrashedToast();

    const handleDelete = async (): Promise<void> => {
        const ok = await confirm({
            title: sprintf(
                /* translators: %s: list name */
                __('¿Eliminar la lista "%s"?'),
                list.name,
            ),
            description: __(
                'Va a la papelera con sus registros, campos, vistas y automatizaciones (que dejan de correr). Puedes recuperarla entera durante 30 días desde Ajustes → Papelera.',
            ),
            confirmLabel: __('Eliminar lista'),
            destructive: true,
        });
        if (!ok) return;
        try {
            await remove.mutateAsync({ idOrSlug: list.id });
        } catch (err) {
            toast.error(__('No se pudo eliminar la lista'), err instanceof Error ? err.message : String(err));
            return;
        }
        trashed({ type: 'list', id: list.id, name: list.name });
        navigate('/lists');
    };

    return (
        <div className="imcrm-flex imcrm-flex-wrap imcrm-items-center imcrm-justify-between imcrm-gap-3 imcrm-rounded-lg imcrm-border imcrm-border-destructive/30 imcrm-bg-destructive/5 imcrm-p-4">
            <div className="imcrm-flex imcrm-min-w-[220px] imcrm-flex-1 imcrm-flex-col imcrm-gap-0.5">
                <h3 className="imcrm-text-sm imcrm-font-semibold imcrm-text-foreground">
                    {__('Eliminar esta lista')}
                </h3>
                <p className="imcrm-text-xs imcrm-text-muted-foreground">
                    {__('Va a la papelera con todo lo de adentro: se recupera entera durante 30 días.')}
                </p>
            </div>
            <Button
                variant="outline"
                onClick={() => void handleDelete()}
                disabled={remove.isPending}
                className="imcrm-shrink-0 imcrm-gap-2 imcrm-border-destructive/40 imcrm-text-destructive hover:imcrm-bg-destructive/10 hover:imcrm-text-destructive"
            >
                <Trash2 className="imcrm-h-4 imcrm-w-4" />
                {__('Eliminar lista')}
            </Button>
        </div>
    );
}
