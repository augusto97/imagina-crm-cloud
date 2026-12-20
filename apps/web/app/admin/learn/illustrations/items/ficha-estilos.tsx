import { Check } from 'lucide-react';

import { At, Avatar, Bar, C, Chip, Keyframes, Stage, T, primary } from '../kit';

/** Estilos de la ficha: el mismo registro en «Limpia», «Ejecutiva» y «Destacada», elegidos en Apariencia. */

const CSS = `
@keyframes fes-a{0%,1%{opacity:0}4%,29%{opacity:1}32%,100%{opacity:0}}
@keyframes fes-b{0%,32%{opacity:0}35%,62%{opacity:1}65%,100%{opacity:0}}
@keyframes fes-c{0%,65%{opacity:0}68%,96%{opacity:1}99%,100%{opacity:0}}
@keyframes fes-hl{0%,31%{transform:translateX(0)}34%,64%{transform:translateX(112px)}67%,100%{transform:translateX(224px)}}
`;

const STYLES = ['Limpia', 'Ejecutiva', 'Destacada', 'Clásico'];
const STAGES = ['Nuevo', 'Calificado', 'Propuesta', 'Ganado'];
const DARK = `color-mix(in srgb, ${primary()} 42%, #031318)`;
const SOFT = `color-mix(in srgb, ${primary()} 6%, ${C.muted})`;

function Figure({ label, value, size = 15 }: { label: string; value: string; size?: number }): JSX.Element {
    return (
        <span style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <T size={7.5} color={C.mutedFg}>
                {label}
            </T>
            <T size={size} weight={700}>
                {value}
            </T>
        </span>
    );
}

export default function FichaEstilos(): JSX.Element {
    return (
        <Stage label="En Apariencia de la lista se elige el estilo de la ficha y el mismo negocio cambia de aspecto: Limpia, sin cajas y con líneas finas; Ejecutiva, con tarjetas y las etapas en flechas; Destacada, con una portada oscura y la cifra en grande." tint="cyan">
            <Keyframes css={CSS} />
            {/* El selector de estilo */}
            <At x={16} y={10} w={448} h={32} style={{ display: 'flex', gap: 8 }}>
                <span data-a="" style={{ position: 'absolute', left: 0, top: 0, width: 104, height: 32, borderRadius: 8, boxShadow: `0 0 0 2px ${primary()}`, background: primary(0.06), animationName: 'fes-hl' }} />
                {STYLES.map((s) => (
                    <span key={s} style={{ position: 'relative', width: 104, height: 32, borderRadius: 8, border: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <T size={9} weight={600}>
                            {s}
                        </T>
                    </span>
                ))}
            </At>

            {/* Limpia */}
            <At x={16} y={52} w={448} h={238} a="fes-a" style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <T size={7.5} color={C.mutedFg}>
                    ● Oportunidades · #4
                </T>
                <T size={17} weight={700} style={{ letterSpacing: '-0.02em' }}>
                    Renovación anual Acme
                </T>
                <span style={{ display: 'flex', gap: 5 }}>
                    {STAGES.map((s, i) => (
                        <span key={s} style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
                            <Bar w="100%" h={3} color={i <= 2 ? primary(i === 2 ? 1 : 0.5) : C.muted} />
                            <T size={7} weight={i === 2 ? 700 : 400} color={i === 2 ? primary() : C.mutedFg}>
                                {s}
                            </T>
                        </span>
                    ))}
                </span>
                <span style={{ display: 'flex', gap: 0, borderTop: `1px solid ${C.border}`, borderBottom: `1px solid ${C.border}`, padding: '8px 0' }}>
                    <span style={{ flex: 1 }}>
                        <Figure label="Valor del negocio" value="48.500.000" />
                    </span>
                    <span style={{ flex: 1, borderLeft: `1px solid ${C.border}`, paddingLeft: 12 }}>
                        <Figure label="Probabilidad" value="60 %" />
                    </span>
                </span>
                <span style={{ display: 'flex', gap: 14 }}>
                    <span style={{ flex: 2, display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <T size={7} weight={700} color={C.mutedFg} style={{ letterSpacing: '.06em' }}>
                            ACTIVIDAD
                        </T>
                        <Bar w="90%" h={5} />
                        <Bar w="70%" h={5} />
                    </span>
                    <span style={{ flex: 1, borderLeft: `1px solid ${C.border}`, paddingLeft: 12, display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                            <T size={7.5} color={C.mutedFg} style={{ width: 52 }}>
                                Responsable
                            </T>
                            <Avatar initials="AM" t="violet" size={13} />
                        </span>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                            <T size={7.5} color={C.mutedFg} style={{ width: 52 }}>
                                Origen
                            </T>
                            <Chip label="Referido" t="mint" />
                        </span>
                    </span>
                </span>
            </At>

            {/* Ejecutiva */}
            <At x={16} y={52} w={448} h={238} a="fes-b" style={{ opacity: 0, background: C.muted, borderRadius: 12, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 9, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ width: 24, height: 24, borderRadius: 6, background: primary(), color: C.primaryFg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 9, fontWeight: 700 }}>RA</span>
                        <T size={13} weight={700}>
                            Renovación anual Acme
                        </T>
                    </span>
                    <span style={{ display: 'flex' }}>
                        {STAGES.map((s, i) => (
                            <span
                                key={s}
                                style={{
                                    flex: 1,
                                    marginLeft: i === 0 ? 0 : -5,
                                    height: 20,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: 3,
                                    fontSize: 7.5,
                                    fontWeight: 600,
                                    clipPath: i === 0 ? 'polygon(0 0,calc(100% - 7px) 0,100% 50%,calc(100% - 7px) 100%,0 100%)' : 'polygon(0 0,calc(100% - 7px) 0,100% 50%,calc(100% - 7px) 100%,0 100%,7px 50%)',
                                    background: i < 2 ? primary(0.16) : i === 2 ? primary() : C.muted,
                                    color: i === 2 ? C.primaryFg : i < 2 ? primary() : C.mutedFg,
                                }}
                            >
                                {i < 2 && <Check size={8} />}
                                {s}
                            </span>
                        ))}
                    </span>
                </span>
                <span style={{ display: 'flex', gap: 8, flex: 1 }}>
                    {[
                        ['Valor del negocio', '48.500.000'],
                        ['Probabilidad', '60 %'],
                        ['Cierre', 'en 12 días'],
                    ].map(([l, v]) => (
                        <span key={l} style={{ flex: 1, background: C.card, border: `1px solid ${C.border}`, borderRadius: 9, padding: 10 }}>
                            <Figure label={l!} value={v!} size={13} />
                        </span>
                    ))}
                </span>
            </At>

            {/* Destacada */}
            <At x={16} y={52} w={448} h={238} a="fes-c" style={{ opacity: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span style={{ background: DARK, borderRadius: 14, padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <span style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
                        <span style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                            <T size={7.5} color="rgba(255,255,255,.7)">
                                Oportunidades · #4
                            </T>
                            <T size={17} weight={800} color="#fff">
                                Renovación anual Acme
                            </T>
                        </span>
                        <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                            <T size={7.5} color="rgba(255,255,255,.7)">
                                Valor del negocio
                            </T>
                            <T size={20} weight={800} color="#fff">
                                48,5 M
                            </T>
                        </span>
                    </span>
                    <span style={{ display: 'flex', gap: 5 }}>
                        {STAGES.map((s, i) => (
                            <span key={s} style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
                                <Bar w="100%" h={4} color={i === 2 ? '#fff' : i < 2 ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.18)'} />
                                <T size={7} weight={i === 2 ? 700 : 400} color={i === 2 ? '#fff' : 'rgba(255,255,255,.6)'}>
                                    {s}
                                </T>
                            </span>
                        ))}
                    </span>
                </span>
                <span style={{ display: 'flex', gap: 8, flex: 1 }}>
                    {['Sobre el negocio', 'Actividad'].map((t) => (
                        <span key={t} style={{ flex: 1, background: SOFT, borderRadius: 12, padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span style={{ width: 16, height: 16, borderRadius: 99, background: C.card, boxShadow: `inset 0 0 0 4px ${C.card}, inset 0 0 0 6px ${primary(0.6)}` }} />
                                <T size={9.5} weight={700}>
                                    {t}
                                </T>
                            </span>
                            <span style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
                                {[0, 1, 2, 3].map((i) => (
                                    <span key={i} style={{ background: C.card, borderRadius: 7, height: 22 }} />
                                ))}
                            </span>
                        </span>
                    ))}
                </span>
            </At>
        </Stage>
    );
}
