import * as React from 'react';

import { cn } from '@/lib/utils';

export const Card = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
    ({ className, ...props }, ref) => (
        <div
            ref={ref}
            className={cn(
                'imcrm-rounded-lg imcrm-border imcrm-border-border imcrm-bg-card imcrm-text-card-foreground imcrm-shadow-imcrm-sm',
                className,
            )}
            {...props}
        />
    ),
);
Card.displayName = 'Card';

export const CardHeader = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
    ({ className, ...props }, ref) => (
        <div
            ref={ref}
            className={cn('imcrm-flex imcrm-flex-col imcrm-gap-1 imcrm-p-5', className)}
            {...props}
        />
    ),
);
CardHeader.displayName = 'CardHeader';

/**
 * Título de la sección que ya se lee arriba de las tarjetas (Ajustes y la
 * consola de Plataforma). Una tarjeta que se llame igual no lo repite, y las
 * demás bajan UN nivel de título (h1 de la sección → h2 de la tarjeta).
 */
const SectionTitleContext = React.createContext<string | null>(null);

function textOf(node: React.ReactNode): string {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(textOf).join('');
    if (React.isValidElement<{ children?: React.ReactNode }>(node)) return textOf(node.props.children);
    return '';
}

export function SectionPage({
    title,
    hint,
    children,
    ...props
}: { title: string; hint: string } & Omit<React.HTMLAttributes<HTMLElement>, 'title'>): JSX.Element {
    return (
        <section {...props}>
            <header className="imcrm-flex imcrm-flex-col imcrm-gap-1">
                <h1 className="imcrm-text-xl imcrm-font-semibold imcrm-tracking-tight">{title}</h1>
                <p className="imcrm-text-sm imcrm-text-muted-foreground">{hint}</p>
            </header>
            <SectionTitleContext.Provider value={title}>{children}</SectionTitleContext.Provider>
        </section>
    );
}

export const CardTitle = React.forwardRef<HTMLHeadingElement, React.HTMLAttributes<HTMLHeadingElement>>(
    ({ className, ...props }, ref) => {
        const section = React.useContext(SectionTitleContext);
        if (section !== null && textOf(props.children).trim() === section) return null;
        const Tag = section !== null ? 'h2' : 'h3';
        return (
            <Tag
                ref={ref}
                className={cn('imcrm-text-base imcrm-font-semibold imcrm-tracking-tight', className)}
                {...props}
            />
        );
    },
);
CardTitle.displayName = 'CardTitle';

export const CardDescription = React.forwardRef<
    HTMLParagraphElement,
    React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
    <p ref={ref} className={cn('imcrm-text-sm imcrm-text-muted-foreground', className)} {...props} />
));
CardDescription.displayName = 'CardDescription';

export const CardContent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
    ({ className, ...props }, ref) => (
        <div ref={ref} className={cn('imcrm-p-5 imcrm-pt-0', className)} {...props} />
    ),
);
CardContent.displayName = 'CardContent';

export const CardFooter = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
    ({ className, ...props }, ref) => (
        <div
            ref={ref}
            className={cn('imcrm-flex imcrm-items-center imcrm-p-5 imcrm-pt-0', className)}
            {...props}
        />
    ),
);
CardFooter.displayName = 'CardFooter';
