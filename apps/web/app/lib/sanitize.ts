import DOMPurify from 'dompurify';

/**
 * Sanitización de contenido HTML / URLs autoría-admin (SEC-02).
 *
 * Aunque el HTML de los bloques (portal, plantillas, firma de correo) lo
 * configura un usuario del equipo, el CLIENTE del portal es una identidad de
 * MENOR confianza. Un admin no debe poder ejecutar JavaScript en el navegador
 * del cliente (XSS almacenado que cruza una frontera de privilegio). React no
 * escapa `dangerouslySetInnerHTML` ni neutraliza esquemas `javascript:` en
 * atributos `href`, así que hay que sanitizar explícitamente en el borde de
 * render.
 */

/**
 * Sanitiza una cadena de HTML antes de inyectarla con
 * `dangerouslySetInnerHTML`. Deja formato e imágenes/enlaces básicos, pero
 * elimina `<script>`, manejadores `on*`, `javascript:`, y elementos peligrosos
 * (iframe/object/embed, controles de formulario, `<style>`).
 */
export function sanitizeHtml(dirty: string): string {
    return DOMPurify.sanitize(dirty, {
        USE_PROFILES: { html: true },
        FORBID_TAGS: [
            'style',
            'iframe',
            'object',
            'embed',
            'form',
            'input',
            'button',
            'textarea',
            'select',
            'option',
        ],
        FORBID_ATTR: ['style'],
    });
}

/**
 * `sanitizeHref` vive en `safeHref.ts` (sin DOMPurify): las páginas públicas
 * y los widgets que sólo necesitan el enlace no cargan el sanitizador de HTML.
 */
export { sanitizeHref } from './safeHref';
