import { CalendarClock, ChartNoAxesColumn, GitBranch, GitCommitHorizontal, Hourglass, LayoutList, Mail, PenLine, Plus, Waypoints } from 'lucide-react';

import { At, C, Cursor, Keyframes, Stage, T, Win, primary, tone } from '../kit';

/**
 * El lienzo del editor de automatizaciones: el MISMO flujo (vence una factura →
 * correo → esperar 3 días → decidir) en sus tres vistas, que se cambian con la
 * barra de abajo. «Tarjetas» muestra los datos de cada paso, «Mapa» la forma
 * (con los números de «Actividad») y «Momentos» qué pasa al instante y qué pasa
 * días después. Con «reducir movimiento» queda quieta en Tarjetas.
 */

const CSS = `
@keyframes al-v1{0%,8%{opacity:1;transform:translateY(0)}16%,30%{opacity:1;transform:translateY(-30px)}33%{opacity:0;transform:translateY(-30px) scale(.97)}34%,97%{opacity:0;transform:translateY(0) scale(.97)}100%{opacity:1;transform:translateY(0)}}
@keyframes al-v2{0%,31%{opacity:0;transform:scale(.97)}35%,63%{opacity:1;transform:scale(1)}66%,100%{opacity:0;transform:scale(.97)}}
@keyframes al-v3{0%,64%{opacity:0;transform:scale(.97)}68%,95%{opacity:1;transform:scale(1)}98%,100%{opacity:0;transform:scale(.97)}}
@keyframes al-p1{0%,30%{opacity:1}32%,97%{opacity:0}99%,100%{opacity:1}}
@keyframes al-p2{0%,30%{opacity:0}32%,63%{opacity:1}65%,100%{opacity:0}}
@keyframes al-p3{0%,63%{opacity:0}65%,96%{opacity:1}98%,100%{opacity:0}}
@keyframes al-cur{0%{transform:translate(330px,300px);opacity:0}5%{opacity:1}14%{transform:translate(300px,196px)}26%,34%{transform:translate(214px,279px)}48%{transform:translate(286px,206px)}59%,67%{transform:translate(272px,279px)}80%{transform:translate(238px,234px)}91%,97%{transform:translate(152px,279px);opacity:1}100%{transform:translate(152px,279px);opacity:0}}
@keyframes al-ring{0%,29%{opacity:0;transform:scale(.4)}30.5%{opacity:1;transform:scale(1)}33%,62%{opacity:0;transform:scale(1.6)}62.5%{opacity:0;transform:scale(.4)}63.5%{opacity:1;transform:scale(1)}66%,95%{opacity:0;transform:scale(1.6)}95.5%{opacity:0;transform:scale(.4)}96.5%{opacity:1;transform:scale(1)}99%,100%{opacity:0;transform:scale(1.6)}}
@keyframes al-count{0%,38%{opacity:0;transform:translateY(4px)}43%,100%{opacity:1;transform:translateY(0)}}
@keyframes al-later{0%,70%{opacity:0;transform:translateY(8px)}76%,100%{opacity:1;transform:translateY(0)}}
`;

type StepTone = 'cyan' | 'violet' | 'amber' | 'blue' | 'mint';

/** Un paso como tarjeta: qué es, qué hace y, si entra, sus datos. */
function Card({ x, y, w, h = 30, kind, title, icon, t, start, children }: { x: number; y: number; w: number; h?: number; kind: string; title: string; icon: JSX.Element; t: StepTone; start?: boolean; children?: JSX.Element }): JSX.Element {
    return (
        <At
            x={x}
            y={y}
            w={w}
            h={h}
            style={{ background: start ? primary() : C.card, border: `1px solid ${start ? primary() : C.border}`, borderRadius: 9, boxShadow: '0 8px 16px -12px rgba(15,23,42,.5)', overflow: 'hidden' }}
        >
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, height: 28, padding: '0 7px' }}>
                <span style={{ width: 18, height: 18, borderRadius: 6, background: start ? 'rgba(255,255,255,.22)' : tone(t), color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{icon}</span>
                <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                    <T size={6.4} weight={500} color={start ? C.primaryFg : C.mutedFg} style={start ? { opacity: 0.85 } : undefined}>
                        {kind}
                    </T>
                    <T size={8} weight={700} color={start ? C.primaryFg : C.fg}>
                        {title}
                    </T>
                </span>
            </span>
            {children && <span style={{ display: 'flex', alignItems: 'center', gap: 4, height: 15, margin: '0 5px', padding: '0 5px', borderRadius: 5, background: C.muted }}>{children}</span>}
        </At>
    );
}

/** Un dato del registro dentro de una tarjeta. */
function Data({ label, t = 'cyan' }: { label: string; t?: StepTone | 'rose' }): JSX.Element {
    return <span style={{ height: 11, padding: '0 4px', borderRadius: 4, background: t === 'cyan' ? primary(0.14) : tone(t, 0.18), color: t === 'cyan' ? primary() : tone(t), fontSize: 6.8, fontWeight: 700, display: 'inline-flex', alignItems: 'center', whiteSpace: 'nowrap' }}>{label}</span>;
}

/** Una figura del mapa, con su nombre debajo. */
function Shape({ x, y, label, icon, t, form = 'step' }: { x: number; y: number; label: string; icon: JSX.Element; t: StepTone; form?: 'step' | 'wait' | 'decide' }): JSX.Element {
    return (
        <>
            <At
                x={x - 18}
                y={y - 18}
                w={36}
                h={36}
                style={{ borderRadius: form === 'wait' ? 99 : 11, background: t === 'cyan' ? primary() : tone(t), color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', transform: form === 'decide' ? 'rotate(45deg) scale(.86)' : undefined, boxShadow: '0 8px 16px -10px rgba(15,23,42,.55)' }}
            >
                <span style={{ display: 'flex', transform: form === 'decide' ? 'rotate(-45deg)' : undefined }}>{icon}</span>
            </At>
            <At x={x - 45} y={y + 23} w={90} style={{ display: 'flex', justifyContent: 'center' }}>
                <T size={7.4} weight={700}>
                    {label}
                </T>
            </At>
        </>
    );
}

/** «Sí» / «No» sobre el camino. */
function Tag({ x, y, label, yes }: { x: number; y: number; label: string; yes?: boolean }): JSX.Element {
    return (
        <At x={x} y={y} style={{ transform: 'translate(-50%,-50%)', height: 13, padding: '0 6px', borderRadius: 99, background: yes ? tone('mint') : tone('slate'), color: '#fff', fontSize: 7, fontWeight: 700, display: 'flex', alignItems: 'center', whiteSpace: 'nowrap', zIndex: 3 }}>
            {label}
        </At>
    );
}

function PlusDot({ x, y }: { x: number; y: number }): JSX.Element {
    return (
        <At x={x - 6} y={y - 6} w={12} h={12} style={{ borderRadius: 99, border: `1px solid ${C.border}`, background: C.card, color: C.mutedFg, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 3 }}>
            <Plus size={8} />
        </At>
    );
}

/** Cuántos registros pasaron por ahí («Actividad»). */
function Count({ x, y, n }: { x: number; y: number; n: number }): JSX.Element {
    return (
        <At x={x} y={y} style={{ transform: 'translate(-50%,-50%)', zIndex: 3 }}>
            <span data-a="" style={{ display: 'inline-flex', alignItems: 'center', height: 12, padding: '0 5px', borderRadius: 99, background: C.card, border: `1px solid ${C.border}`, fontSize: 7, fontWeight: 700, color: C.fg, animationName: 'al-count' }}>
                {n}
            </span>
        </At>
    );
}

function Wires({ d }: { d: Array<{ d: string; t: StepTone | 'slate'; w?: number }> }): JSX.Element {
    return (
        <svg width={440} height={250} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
            {d.map((p) => (
                <path key={p.d} d={p.d} fill="none" stroke={p.t === 'cyan' ? primary() : tone(p.t)} strokeWidth={p.w ?? 1.8} strokeLinecap="round" />
            ))}
        </svg>
    );
}

const SCENE = { transformOrigin: '50% 45%' } as const;

export default function AutoLienzo(): JSX.Element {
    return (
        <Stage
            label="Una misma automatización en las tres vistas del editor: en Tarjetas cada paso muestra sus datos y los caminos van uno al lado del otro; en Mapa se ve la forma con cuántos registros pasaron por cada camino; en Momentos, qué pasa al instante y qué pasa tres días después."
            tint="blue"
            cycle={13}
        >
            <Keyframes css={CSS} />
            <Win x={20} y={12} w={440} h={278} title="Cobro de facturas vencidas">
                <div style={{ position: 'absolute', inset: 0, backgroundColor: C.canvas, backgroundImage: `radial-gradient(${C.border} 1px, transparent 1px)`, backgroundSize: '14px 14px' }} />

                {/* Las tres vistas, una encima de la otra (recortadas a la ventana). */}
                <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
                    {/* ── Tarjetas ── */}
                    <At x={0} y={0} w={440} h={222} a="al-v1" style={{ ...SCENE, transform: 'translateY(-10px) scale(.84)' }}>
                        <Wires
                            d={[
                                { d: 'M 220 34 V 46', t: 'cyan' },
                                { d: 'M 220 92 V 104', t: 'violet' },
                                { d: 'M 220 134 V 146', t: 'amber' },
                                { d: 'M 220 175 C 220 186, 137 178, 137 188', t: 'mint' },
                                { d: 'M 220 175 C 220 186, 303 178, 303 188', t: 'slate' },
                            ]}
                        />
                        <Card x={145} y={4} w={150} kind="Empieza cuando" title="Vence la factura" icon={<CalendarClock size={10} />} t="cyan" start />
                        <PlusDot x={220} y={40} />
                        <Card x={145} y={46} w={150} h={47} kind="Enviar un correo" title="Recordatorio de pago" icon={<Mail size={10} />} t="violet">
                            <>
                                <T size={6.8} color={C.mutedFg}>
                                    Para
                                </T>
                                <Data label="Correo del cliente" />
                            </>
                        </Card>
                        <PlusDot x={220} y={98} />
                        <Card x={145} y={104} w={150} kind="Esperar" title="3 días" icon={<Hourglass size={10} />} t="amber" />
                        <At x={222} y={112} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <T size={6.6} weight={600} color={C.mutedFg}>
                                lun 21
                            </T>
                            <span style={{ width: 14, height: 1.6, borderRadius: 9, background: tone('amber') }} />
                            <T size={6.6} weight={700}>
                                jue 24
                            </T>
                        </At>
                        <PlusDot x={220} y={140} />
                        <Card x={145} y={146} w={150} kind="Decidir" title="¿Estado es Pendiente?" icon={<GitBranch size={10} />} t="blue" />
                        <At x={60} y={186} w={154} h={62} style={{ borderRadius: 10, background: tone('mint', 0.1), border: `1px solid ${tone('mint', 0.35)}` }} />
                        <At x={226} y={186} w={154} h={62} style={{ borderRadius: 10, background: tone('slate', 0.1), border: `1px solid ${tone('slate', 0.3)}` }} />
                        <Tag x={137} y={187} label="Sí" yes />
                        <Tag x={303} y={187} label="No" />
                        <Card x={67} y={196} w={140} h={46} kind="Actualizar un campo" title="Cambia «Estado»" icon={<PenLine size={10} />} t="mint">
                            <>
                                <T size={6.8} color={C.mutedFg}>
                                    Estado →
                                </T>
                                <Data label="Vencida" t="rose" />
                            </>
                        </Card>
                        <Card x={233} y={196} w={140} h={46} kind="Enviar un correo" title="Gracias por tu pago" icon={<Mail size={10} />} t="violet">
                            <>
                                <T size={6.8} color={C.mutedFg}>
                                    Para
                                </T>
                                <Data label="Correo del cliente" />
                            </>
                        </Card>
                    </At>

                    {/* ── Mapa, con «Actividad» ── */}
                    <At x={0} y={0} w={440} h={222} a="al-v2" style={{ ...SCENE, opacity: 0 }}>
                        <Wires
                            d={[
                                { d: 'M 58 104 H 110', t: 'cyan', w: 7 },
                                { d: 'M 142 104 H 194', t: 'violet', w: 7 },
                                { d: 'M 226 104 H 274', t: 'amber', w: 7 },
                                { d: 'M 308 104 C 340 104, 330 52, 366 52', t: 'mint', w: 5 },
                                { d: 'M 308 104 C 340 104, 330 158, 366 158', t: 'slate', w: 2.5 },
                            ]}
                        />
                        <Shape x={42} y={104} label="Vence" icon={<CalendarClock size={17} />} t="cyan" />
                        <Shape x={126} y={104} label="Recordatorio" icon={<Mail size={17} />} t="violet" />
                        <Shape x={210} y={104} label="3 días" icon={<Hourglass size={17} />} t="amber" form="wait" />
                        <Shape x={291} y={104} label="¿Pendiente?" icon={<GitBranch size={17} />} t="blue" form="decide" />
                        <Shape x={384} y={52} label="Marcar vencida" icon={<PenLine size={17} />} t="mint" />
                        <Shape x={384} y={158} label="Dar las gracias" icon={<Mail size={17} />} t="violet" />
                        <Tag x={338} y={78} label="Sí" yes />
                        <Tag x={338} y={132} label="No" />
                        <Count x={84} y={88} n={128} />
                        <Count x={168} y={88} n={128} />
                        <Count x={250} y={88} n={128} />
                        <Count x={338} y={62} n={84} />
                        <Count x={338} y={148} n={44} />
                    </At>

                    {/* ── Momentos ── */}
                    <At x={0} y={0} w={440} h={222} a="al-v3" style={{ ...SCENE, opacity: 0 }}>
                        <At x={14} y={20} w={2} h={186} style={{ background: `linear-gradient(${primary()}, ${tone('amber')} 62%, transparent)` }} />
                        <At x={11} y={16} w={8} h={8} style={{ borderRadius: 99, background: primary(), boxShadow: `0 0 0 3px ${primary(0.2)}` }} />
                        <At x={26} y={13} style={{ display: 'flex' }}>
                            <T size={8.2} weight={700}>
                                Al instante
                            </T>
                        </At>
                        <At x={90} y={8} w={338} h={54} style={{ borderRadius: 11, background: C.card, opacity: 0.55, border: `1px solid ${C.border}` }} />
                        <Card x={98} y={20} w={128} kind="Empieza cuando" title="Vence la factura" icon={<CalendarClock size={10} />} t="cyan" start />
                        <Card x={252} y={20} w={128} kind="Enviar un correo" title="Recordatorio de pago" icon={<Mail size={10} />} t="violet" />
                        <Wires
                            d={[
                                { d: 'M 226 35 H 252', t: 'violet' },
                                { d: 'M 316 50 C 316 74, 300 85, 226 85', t: 'amber' },
                            ]}
                        />
                        <PlusDot x={239} y={35} />
                        <Card x={98} y={70} w={128} kind="Esperar" title="3 días" icon={<Hourglass size={10} />} t="amber" />
                        <At x={0} y={0} w={440} h={222} a="al-later">
                            <At x={11} y={118} w={8} h={8} style={{ borderRadius: 99, background: tone('amber'), boxShadow: `0 0 0 3px ${tone('amber', 0.22)}` }} />
                            <At x={26} y={115} w={62} style={{ display: 'flex' }}>
                                <T size={8.2} weight={700} style={{ whiteSpace: 'normal' }}>
                                    3 días después
                                </T>
                            </At>
                            <At x={90} y={108} w={338} h={110} style={{ borderRadius: 11, background: C.card, opacity: 0.55, border: `1px solid ${C.border}` }} />
                            <Wires
                                d={[
                                    { d: 'M 162 100 V 148', t: 'amber' },
                                    { d: 'M 226 163 C 260 163, 246 134, 286 134', t: 'mint' },
                                    { d: 'M 226 163 C 260 163, 246 192, 286 192', t: 'slate' },
                                ]}
                            />
                            <Card x={98} y={148} w={128} kind="Decidir" title="¿Estado es Pendiente?" icon={<GitBranch size={10} />} t="blue" />
                            <Tag x={257} y={147} label="Sí" yes />
                            <Tag x={257} y={179} label="No" />
                            <Card x={286} y={119} w={132} kind="Actualizar un campo" title="Cambia «Estado»" icon={<PenLine size={10} />} t="mint" />
                            <Card x={286} y={177} w={132} kind="Enviar un correo" title="Gracias por tu pago" icon={<Mail size={10} />} t="violet" />
                        </At>
                    </At>
                </div>

                {/* ── La barra: las tres vistas y «Actividad» ── */}
                <At x={94} y={226} w={252} h={22} style={{ borderRadius: 9, background: C.card, border: `1px solid ${C.border}`, boxShadow: '0 10px 20px -12px rgba(15,23,42,.5)', display: 'flex', alignItems: 'center', padding: '0 3px', gap: 2, zIndex: 5 }}>
                    {[
                        { l: 'Tarjetas', i: <LayoutList size={9} />, a: 'al-p1', w: 58, on: true },
                        { l: 'Mapa', i: <Waypoints size={9} />, a: 'al-p2', w: 48, on: false },
                        { l: 'Momentos', i: <GitCommitHorizontal size={9} />, a: 'al-p3', w: 64, on: false },
                        { l: 'Actividad', i: <ChartNoAxesColumn size={9} />, a: 'al-p2', w: 60, on: false },
                    ].map((b) => (
                        <span key={b.l} style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, width: b.w, height: 16, color: C.fg }}>
                            <span data-a="" style={{ position: 'absolute', inset: 0, borderRadius: 6, background: primary(0.16), opacity: b.on ? 1 : 0, animationName: b.a }} />
                            <span style={{ position: 'relative', display: 'flex' }}>{b.i}</span>
                            <T size={7.8} weight={600} style={{ position: 'relative' }}>
                                {b.l}
                            </T>
                        </span>
                    ))}
                </At>
            </Win>
            <Cursor a="al-cur" click="al-ring" rest={[152, 279]} />
        </Stage>
    );
}
