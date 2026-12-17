import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { BadRequestException, ForbiddenException, HttpException, Inject, Injectable, Optional, ServiceUnavailableException } from '@nestjs/common';
import { CAPTCHA_PROVIDER_INFO, captchaCspSources, type RegisterInput, type RegisterOptions } from '@imagina-base/shared';
import { ENV, type Env } from '../config/env';
import { CaptchaService, type ResolvedCaptcha } from '../forms/captcha.service';

/** Una persona tarda más que esto en llenar el alta; un robot, no. */
const MIN_FILL_MS = 2000;
/** El sello vale unas horas: una pestaña olvidada abierta pide recargar. */
const STAMP_TTL_MS = 6 * 3600 * 1000;

/**
 * SEC-46 — Anti-robots del registro público (`POST /auth/register`).
 *
 * Cada alta crea una empresa nueva y manda un correo de verificación por la
 * cuenta de la plataforma: sin freno, un robot creaba miles de empresas y
 * usaba el servidor de correo para inundar casillas ajenas. Tres capas, como
 * los formularios públicos:
 *  - campo trampa (`hp`): invisible para una persona, los robots lo llenan;
 *  - sello firmado de cuándo se abrió la pantalla (`stamp`): sin él, o
 *    enviado en menos de 2 s, no hay alta;
 *  - captcha con las llaves de la PLATAFORMA si el operador las cargó
 *    (Plataforma → Captcha). Con llaves, falla cerrado: sin token o con uno
 *    rechazado no hay alta.
 * Además el operador puede cerrar el registro público (`REGISTRATION_OPEN=false`).
 */
@Injectable()
export class RegistrationGuardService {
    private readonly stampSecret: string;

    constructor(
        @Inject(ENV) private readonly env: Env,
        @Optional() private readonly captcha?: CaptchaService,
    ) {
        // Igual que las firmas de archivos: con varios procesos hace falta un
        // secreto fijo (FILES_SIGNING_SECRET o SECRETS_KEY) para que el sello
        // de uno valga en el otro.
        this.stampSecret = env.FILES_SIGNING_SECRET || env.SECRETS_KEY || randomBytes(32).toString('hex');
    }

    /** Lo que la pantalla de alta necesita antes de mostrarse. */
    async options(): Promise<RegisterOptions> {
        const keys = await this.platformKeys();
        return {
            open: this.env.REGISTRATION_OPEN,
            stamp: this.newStamp(),
            captcha: keys ? { provider: keys.provider, site_key: keys.siteKey } : null,
        };
    }

    /** Corta el alta si el registro está cerrado o el pedido no parece de una persona. */
    async assertAllowed(input: Pick<RegisterInput, 'hp' | 'stamp' | 'captcha_token'>, ip: string): Promise<void> {
        if (!this.env.REGISTRATION_OPEN) {
            throw new ForbiddenException({
                code: 'registration_closed',
                message: 'El registro de cuentas nuevas está cerrado. Si trabajas con una empresa, pídele que te invite.',
                data: { status: 403 },
            });
        }
        if (typeof input.hp === 'string' && input.hp.trim() !== '') {
            throw new BadRequestException({
                code: 'register_rejected',
                message: 'No pudimos crear la cuenta. Recarga la página y vuelve a intentar.',
                data: { status: 400 },
            });
        }
        this.checkStamp(input.stamp);
        const keys = await this.platformKeys();
        if (!keys || !this.captcha) return;
        const verdict = await this.captcha.verify(keys, input.captcha_token, ip);
        if (verdict.ok) return;
        if (verdict.reason === 'unavailable') {
            throw new ServiceUnavailableException({
                code: 'captcha_unavailable',
                message: 'No pudimos comprobar que no eres un robot. Prueba de nuevo en un momento.',
                data: { status: 503 },
            });
        }
        throw new BadRequestException({
            code: verdict.reason === 'missing' ? 'captcha_required' : 'captcha_failed',
            message:
                verdict.reason === 'missing'
                    ? 'Completa la verificación anti-robots para crear la cuenta.'
                    : 'La verificación anti-robots no pasó o venció. Hazla de nuevo.',
            data: { status: 400 },
        });
    }

    /**
     * La página chiquita (dentro de un iframe de la pantalla de alta) que
     * dibuja el captcha del proveedor y le pasa el token a la app con
     * `postMessage`. Vive bajo `/api` con su propia CSP: la de la app no
     * permite scripts de terceros (y así sigue). `null` = no hay llaves.
     */
    async captchaFrame(): Promise<{ html: string; csp: string } | null> {
        const keys = await this.platformKeys();
        if (!keys) return null;
        const nonce = randomBytes(16).toString('base64');
        const c = captchaCspSources(keys.provider);
        const csp = [
            "default-src 'none'",
            ['script-src', `'nonce-${nonce}'`, ...c.script].join(' '),
            ["style-src 'unsafe-inline'", ...c.style].join(' '),
            "img-src 'self' data: https:",
            ['connect-src', ...(c.connect.length > 0 ? c.connect : ["'none'"])].join(' '),
            ...(c.frame.length > 0 ? [['frame-src', ...c.frame].join(' ')] : []),
            "base-uri 'none'",
            "form-action 'none'",
            "frame-ancestors 'self'",
        ].join('; ');
        const cfg = JSON.stringify({
            p: keys.provider,
            k: keys.siteKey,
            s: `${CAPTCHA_PROVIDER_INFO[keys.provider].script_url}?render=explicit&onload=__ibCaptchaReady${keys.provider === 'turnstile' ? '' : '&hl=es'}`,
        }).replace(/</g, '\\u003c');
        const js = `(function(){var C=${cfg},O=location.origin,id=null;
function send(m){try{parent.postMessage(m,O)}catch(e){}}
function size(){send({type:'ib-register-captcha-size',height:Math.max(document.documentElement.scrollHeight,document.body.scrollHeight)})}
function api(){return C.p==='turnstile'?window.turnstile:C.p==='hcaptcha'?window.hcaptcha:window.grecaptcha}
window.__ibCaptchaReady=function(){var a=api();if(!a||!a.render)return;
var o={sitekey:C.k,callback:function(t){send({type:'ib-register-captcha',token:t});size()},'expired-callback':function(){send({type:'ib-register-captcha',token:null})},'error-callback':function(){send({type:'ib-register-captcha',token:null})}};
if(C.p==='turnstile')o.language='es';
try{id=a.render(document.getElementById('c'),o)}catch(e){}size()};
window.addEventListener('message',function(e){if(e.origin!==O||!e.data||e.data.type!=='ib-register-captcha-reset')return;var a=api();if(a&&id!==null){try{a.reset(id)}catch(_){}}});
if(window.ResizeObserver)new ResizeObserver(size).observe(document.body);setInterval(size,1500);
var s=document.createElement('script');s.src=C.s;s.async=true;s.defer=true;document.head.appendChild(s)})();`;
        const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><style>html,body{margin:0;padding:0;background:transparent}#c{min-height:65px}</style></head><body><div id="c"></div><script nonce="${nonce}">${js.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
        return { html, csp };
    }

    private async platformKeys(): Promise<ResolvedCaptcha | null> {
        if (!this.captcha) return null;
        try {
            return await this.captcha.platformKeys();
        } catch {
            return null;
        }
    }

    newStamp(now = Date.now()): string {
        return `${now}.${this.sign(now)}`;
    }

    private sign(ts: number): string {
        return createHmac('sha256', this.stampSecret).update(`regstamp.${ts}`).digest('hex');
    }

    private checkStamp(stamp: string | undefined): void {
        const stale = (): HttpException =>
            new BadRequestException({
                code: 'register_stale',
                message: 'La página venció: recárgala y vuelve a intentar.',
                data: { status: 400 },
            });
        const [tsRaw, sig] = (stamp ?? '').split('.');
        const ts = Number(tsRaw);
        if (!sig || !Number.isFinite(ts)) throw stale();
        const a = Buffer.from(sig, 'utf8');
        const b = Buffer.from(this.sign(ts), 'utf8');
        if (a.length !== b.length || !timingSafeEqual(a, b)) throw stale();
        const age = Date.now() - ts;
        if (age > STAMP_TTL_MS || age < -60_000) throw stale();
        if (age < MIN_FILL_MS) {
            throw new BadRequestException({
                code: 'register_too_fast',
                message: 'Espera un momento y vuelve a intentar.',
                data: { status: 400 },
            });
        }
    }
}
