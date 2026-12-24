import { Bot, CalendarClock, ClipboardList, LayoutDashboard, List, ListChecks, Settings, ShoppingBag, type LucideIcon } from 'lucide-react';

import { At, C, Cursor, Keyframes, Stage, T, primary, tone } from '../kit';

/**
 * Ajustes → Módulos: se apagan la Tienda y los Agentes, y los Agentes
 * desaparecen del menú de la izquierda.
 */

const CSS = `
@keyframes emo-k1{0%,24%{transform:translateX(12px)}28%,94%{transform:translateX(0)}100%{transform:translateX(12px)}}
@keyframes emo-t1{0%,24%{opacity:1}28%,94%{opacity:0}100%{opacity:1}}
@keyframes emo-k2{0%,52%{transform:translateX(12px)}56%,94%{transform:translateX(0)}100%{transform:translateX(12px)}}
@keyframes emo-t2{0%,52%{opacity:1}56%,94%{opacity:0}100%{opacity:1}}
@keyframes emo-rail{0%,54%{opacity:1;transform:translateY(0)}60%,94%{opacity:0;transform:translateY(-6px)}100%{opacity:1;transform:translateY(0)}}
@keyframes emo-up{0%,56%{transform:translateY(0)}63%,94%{transform:translateY(-40px)}100%{transform:translateY(0)}}
@keyframes emo-cur{0%{transform:translate(300px,262px);opacity:0}6%{opacity:1}20%,34%{transform:translate(430px,171px)}48%,62%{transform:translate(430px,212px);opacity:1}76%,100%{transform:translate(360px,262px);opacity:0}}
@keyframes emo-ring{0%,22%{opacity:0;transform:scale(.4)}25%{opacity:1;transform:scale(1)}30%{opacity:0;transform:scale(1.6)}50%{opacity:0;transform:scale(.4)}53%{opacity:1;transform:scale(1)}58%,100%{opacity:0;transform:scale(1.6)}}
`;

const ROWS: Array<{ label: string; note: string; icon: LucideIcon; tone: 'blue' | 'mint' | 'amber' | 'violet'; knob?: string; track?: string }> = [
    { label: 'Tableros', note: '3 tableros', icon: LayoutDashboard, tone: 'blue' },
    { label: 'Formularios', note: '2 publicados', icon: ClipboardList, tone: 'mint' },
    { label: 'Tienda', note: 'Sin usar', icon: ShoppingBag, tone: 'amber', knob: 'emo-k1', track: 'emo-t1' },
    { label: 'Agentes de IA', note: 'Sin usar', icon: Bot, tone: 'violet', knob: 'emo-k2', track: 'emo-t2' },
    { label: 'Agenda de citas', note: '1 publicada', icon: CalendarClock, tone: 'blue' },
];

const RAIL: Array<{ label: string; icon: LucideIcon; a?: string; o?: number }> = [
    { label: 'Listas', icon: List },
    { label: 'Mi trabajo', icon: ListChecks },
    { label: 'Tableros', icon: LayoutDashboard },
    { label: 'Agentes', icon: Bot, a: 'emo-rail', o: 0 },
    { label: 'Ajustes', icon: Settings, a: 'emo-up' },
];

function Toggle({ knob, track }: { knob?: string; track?: string }): JSX.Element {
    const off = knob !== undefined;
    return (
        <span style={{ position: 'relative', width: 28, height: 16, borderRadius: 99, background: off ? C.border : primary(), flexShrink: 0, display: 'block' }}>
            {off && <At x={0} y={0} w={28} h={16} a={track} style={{ borderRadius: 99, background: primary(), opacity: 0 }} />}
            <At x={2} y={2} w={12} h={12} a={knob} style={{ borderRadius: 99, background: '#fff', boxShadow: '0 1px 2px rgba(15,23,42,.35)', transform: off ? undefined : 'translateX(12px)' }} />
        </span>
    );
}

export default function EmpresaModulos(): JSX.Element {
    return (
        <Stage label="En Ajustes, Módulos se apagan la Tienda y los Agentes de IA, y los Agentes desaparecen del menú de la izquierda." tint="mint">
            <Keyframes css={CSS} />
            <At x={14} y={14} w={64} h={272} style={{ background: primary(), borderRadius: 12, boxShadow: '0 12px 28px -16px rgba(15,23,42,.6)' }}>
                {RAIL.map((r, i) => (
                    <At
                        key={r.label}
                        x={0}
                        y={16 + i * 40}
                        w={64}
                        h={34}
                        a={r.a}
                        style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 3,
                            color: '#fff',
                            opacity: r.o,
                            transform: r.a === 'emo-up' ? 'translateY(-40px)' : undefined,
                        }}
                    >
                        <r.icon size={14} />
                        <T size={7} weight={600} color="rgba(255,255,255,.92)">
                            {r.label}
                        </T>
                    </At>
                ))}
            </At>
            <At x={90} y={14} w={376} h={272} style={{ background: C.card, borderRadius: 12, border: `1px solid ${C.border}`, boxShadow: '0 12px 30px -18px rgba(15,23,42,.45)', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 2 }}>
                <T size={13} weight={750}>
                    Módulos
                </T>
                <T size={8.5} color={C.mutedFg}>
                    Lo que apagas deja de verse para todo el equipo.
                </T>
            </At>
            {ROWS.map((r, i) => (
                <At key={r.label} x={104} y={70 + i * 41} w={348} h={34} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '0 10px', borderRadius: 9, border: `1px solid ${C.border}` }}>
                    <span style={{ width: 22, height: 22, borderRadius: 7, background: tone(r.tone, 0.14), color: tone(r.tone), display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <r.icon size={12} />
                    </span>
                    <T size={10} weight={650}>
                        {r.label}
                    </T>
                    <span style={{ fontSize: 7.5, fontWeight: 600, color: C.mutedFg, background: C.muted, borderRadius: 99, padding: '2px 7px', marginRight: 'auto' }}>{r.note}</span>
                    <Toggle knob={r.knob} track={r.track} />
                </At>
            ))}
            <Cursor a="emo-cur" click="emo-ring" rest={[360, 262]} />
        </Stage>
    );
}
