import {
    Bell,
    Blocks,
    Braces,
    CalendarCheck,
    Clock,
    CreditCard,
    DoorOpen,
    Gauge,
    Globe,
    KeyRound,
    HardDrive,
    Mail,
    MessageCircle,
    History,
    Palette,
    PanelLeft,
    ShieldCheck,
    DatabaseZap,
    Plug,
    PenLine,
    Scale,
    ScanEye,
    Sparkles,
    SunMoon,
    Trash2,
    TriangleAlert,
    Users,
    UsersRound,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { CompanyModule } from '@imagina-base/shared';

/**
 * Secciones de la página de Ajustes — ÚNICA fuente de verdad, compartida por
 * SettingsPage (render de la sección activa + el índice del celular) y el Sidebar (el
 * panel contextual del shell es LA nav de Ajustes en escritorio). El gate es
 * el de siempre: rol admin del workspace para Suscripción/Miembros/Marca/
 * Correo. Los ajustes GLOBALES (SMTP de plataforma, actualizaciones) viven en
 * la consola de Plataforma (`platformTabs.ts`), no aquí.
 */
export type SettingsSectionId =
    | 'plan'
    | 'suscripcion'
    | 'miembros'
    | 'roles'
    | 'equipos'
    | 'accesos'
    | 'marca'
    | 'formato'
    | 'horario'
    | 'modulos'
    | 'correo'
    | 'portal'
    | 'widgets'
    | 'privacidad'
    | 'almacenamiento'
    | 'conectores'
    | 'problemas'
    | 'papelera'
    | 'asistente'
    | 'api'
    | 'firma'
    | 'apariencia'
    | 'menu'
    | 'auditoria'
    | 'datos'
    | 'seguridad'
    | 'avisos'
    | 'calendario';

/** `hint`: una línea que dice para qué sirve (el índice del celular y el subtítulo de la sección). */
export type SettingsSectionItem = { id: SettingsSectionId; label: string; icon: LucideIcon; hint: string };
export type SettingsSectionGroup = { label: string; items: SettingsSectionItem[] };

const ITEMS: Record<SettingsSectionId, SettingsSectionItem> = {
    plan: { id: 'plan', label: 'Plan y uso', icon: Gauge, hint: 'Lo que incluye tu plan y cuánto estás usando' },
    suscripcion: { id: 'suscripcion', label: 'Suscripción', icon: CreditCard, hint: 'Pagar, renovar y ver tus pagos' },
    marca: { id: 'marca', label: 'Marca', icon: Palette, hint: 'Logo, colores, nombre y dominio propio' },
    formato: { id: 'formato', label: 'Formato regional', icon: Globe, hint: 'Números, fechas y zona horaria' },
    horario: { id: 'horario', label: 'Horario laboral', icon: Clock, hint: 'Qué días y a qué horas trabaja la empresa, y sus festivos' },
    modulos: { id: 'modulos', label: 'Módulos', icon: Blocks, hint: 'Qué partes de la app usa tu empresa: lo que apagas deja de verse' },
    miembros: { id: 'miembros', label: 'Miembros', icon: Users, hint: 'Invitar a tu equipo y elegir su rol' },
    equipos: { id: 'equipos', label: 'Equipos', icon: UsersRound, hint: 'Grupos como Ventas o Soporte' },
    roles: { id: 'roles', label: 'Roles', icon: KeyRound, hint: 'Qué puede hacer cada rol' },
    accesos: { id: 'accesos', label: 'Revisión de accesos', icon: ScanEye, hint: 'Qué puede ver y hacer cada persona, y qué está abierto hacia afuera' },
    conectores: { id: 'conectores', label: 'Integraciones', icon: Plug, hint: 'WhatsApp, Google, tu tienda y otras apps' },
    correo: { id: 'correo', label: 'Correo', icon: Mail, hint: 'Desde qué cuenta salen tus correos' },
    almacenamiento: { id: 'almacenamiento', label: 'Almacenamiento', icon: HardDrive, hint: 'Dónde se guardan los archivos' },
    asistente: { id: 'asistente', label: 'Asistente IA', icon: Sparkles, hint: 'Activar el asistente y usar tu propia clave' },
    api: { id: 'api', label: 'API', icon: Braces, hint: 'Conectar n8n, Make o tus propios programas' },
    portal: { id: 'portal', label: 'Portal y formularios', icon: DoorOpen, hint: 'Cómo entran tus clientes y el captcha' },
    widgets: { id: 'widgets', label: 'Widget de contacto', icon: MessageCircle, hint: 'Un botón en tu sitio con tu WhatsApp, tus formularios y tu agenda' },
    privacidad: { id: 'privacidad', label: 'Datos personales', icon: Scale, hint: 'Autorización de tratamiento de datos' },
    problemas: { id: 'problemas', label: 'Problemas', icon: TriangleAlert, hint: 'Lo que corre solo y dejó de funcionar' },
    auditoria: { id: 'auditoria', label: 'Registro de actividad', icon: History, hint: 'Quién cambió qué en la empresa' },
    papelera: { id: 'papelera', label: 'Papelera', icon: Trash2, hint: 'Recupera lo borrado en los últimos 30 días' },
    seguridad: { id: 'seguridad', label: 'Seguridad', icon: ShieldCheck, hint: 'Contraseña, verificación en dos pasos y dispositivos' },
    avisos: { id: 'avisos', label: 'Avisos', icon: Bell, hint: 'Qué te llega al correo y al teléfono' },
    calendario: { id: 'calendario', label: 'Mi calendario', icon: CalendarCheck, hint: 'Tu Google Calendar u Outlook para las citas que atiendes' },
    firma: { id: 'firma', label: 'Firma de email', icon: PenLine, hint: 'La firma de tus correos' },
    datos: { id: 'datos', label: 'Tus datos', icon: DatabaseZap, hint: 'Descargar o borrar tu cuenta' },
    apariencia: { id: 'apariencia', label: 'Apariencia', icon: SunMoon, hint: 'Modo claro u oscuro, «Más usadas» y la barra de abajo del celular' },
    menu: { id: 'menu', label: 'Menú lateral', icon: PanelLeft, hint: 'Qué va en el menú de la izquierda y con qué pantalla abre la app' },
};

/**
 * v0.1.529 (ADR-S134) — De qué módulo es cada sección: se esconde cuando la
 * empresa apagó TODOS los suyos («Portal y formularios» sirve a los dos).
 */
const SECTION_MODULES: Partial<Record<SettingsSectionId, readonly CompanyModule[]>> = {
    portal: ['portal', 'forms'],
    widgets: ['widgets'],
    asistente: ['ai'],
    calendario: ['booking'],
};

/**
 * v0.1.342 — Secciones agrupadas por TEMA (antes «Empresa» era una lista
 * plana de 15 cosas): la empresa, las personas, las conexiones, los
 * clientes, el mantenimiento y tu cuenta. El gate de cada sección es el de
 * siempre; un grupo que queda vacío para un rol no se muestra.
 */
export function settingsSectionGroups({
    isAdmin,
    canManageAutomations = false,
    canManageTeams = false,
    canManageForms = false,
    canUseApi = false,
    isGuest = false,
    moduleOff,
    keep = null,
}: {
    isAdmin: boolean;
    /** v0.1.196 — Conectores: quien arma automatizaciones ve el inventario. */
    canManageAutomations?: boolean;
    /** C1 — Equipos: el admin o quien tiene «Gestionar equipos». */
    canManageTeams?: boolean;
    /** v0.1.394 — Widget de contacto: quien arma formularios. */
    canManageForms?: boolean;
    /** v0.1.441 (G1) — API: quien tiene «Usar la API» (el admin, de fábrica). */
    canUseApi?: boolean;
    /** C3 — un invitado de afuera sólo ve SU cuenta. */
    isGuest?: boolean;
    /** v0.1.529 — ¿la empresa apagó este módulo? (`useCompanyModulesOff`). */
    moduleOff?: (module: CompanyModule) => boolean;
    /** La sección pedida por la dirección: un enlace directo abre aunque su módulo esté apagado. */
    keep?: string | null;
}): SettingsSectionGroup[] {
    const unused = (id: SettingsSectionId): boolean => {
        const mods = SECTION_MODULES[id];
        return moduleOff !== undefined && id !== keep && mods !== undefined && mods.every(moduleOff);
    };
    const pick = (...ids: Array<SettingsSectionId | false>): SettingsSectionItem[] =>
        ids.filter((id): id is SettingsSectionId => id !== false && !unused(id)).map((id) => ITEMS[id]);
    if (isGuest) {
        return [{ label: 'Cuenta', items: pick('seguridad', 'avisos', 'datos', 'apariencia') }];
    }
    const groups: SettingsSectionGroup[] = [
        // v0.1.286 — `GET /billing` es sólo para admins: a cualquier otro rol
        // "Plan y uso" le quedaba en blanco (403).
        // v0.1.467 (E8) — el horario laboral lo ve todo el equipo (lo usan las
        // esperas de las automatizaciones); cambiarlo es del admin.
        { label: 'Empresa', items: pick(isAdmin && 'plan', isAdmin && 'suscripcion', isAdmin && 'marca', isAdmin && 'formato', 'horario', isAdmin && 'modulos') },
        {
            label: 'Personas',
            // C1 — equipos: el admin o quien los gestiona. C2 — roles propios.
            items: pick(isAdmin && 'miembros', (isAdmin || canManageTeams) && 'equipos', isAdmin && 'roles', isAdmin && 'accesos'),
        },
        {
            label: 'Conexiones',
            // v0.1.196 (ADR-S22) — Integraciones no es admin-only: quien arma
            // automatizaciones ve qué hay conectado (conectar lo decide el backend).
            // El id `conectores` se conserva: es la ruta del callback OAuth.
            items: pick(
                (isAdmin || canManageAutomations) && 'conectores',
                isAdmin && 'correo',
                isAdmin && 'almacenamiento',
                isAdmin && 'asistente',
                (isAdmin || canUseApi) && 'api',
            ),
        },
        { label: 'Clientes', items: pick(isAdmin && 'portal', (isAdmin || canManageForms) && 'widgets', isAdmin && 'privacidad') },
        {
            label: 'Mantenimiento',
            // Papelera: TODO miembro la abre (lo que borró y lo de las listas que ve).
            items: pick((isAdmin || canManageAutomations) && 'problemas', isAdmin && 'auditoria', 'papelera'),
        },
        // v0.1.350 — «Mi calendario»: el de cada persona para la agenda de citas.
        { label: 'Cuenta', items: pick('seguridad', 'avisos', 'calendario', 'firma', 'datos', 'apariencia', 'menu') },
    ];
    // Un rol sin nada de un tema (agente/lector) no ve un grupo vacío.
    return groups.filter((g) => g.items.length > 0);
}

/**
 * Resuelve la sección activa desde el query param `?s=`. Si el param no existe
 * o apunta a una sección que este rol no ve: "Plan y uso" para un admin y
 * "Seguridad" (su cuenta) para el resto — v0.1.286, antes caía a "plan" y a un
 * no-admin la página le quedaba en blanco.
 */
export function resolveSettingsSection(
    groups: SettingsSectionGroup[],
    requested: string | null,
): SettingsSectionId {
    const visible = groups.flatMap((g) => g.items);
    const hit = visible.find((i) => i.id === requested)?.id;
    if (hit) return hit;
    return visible.some((i) => i.id === 'plan') ? 'plan' : 'seguridad';
}
