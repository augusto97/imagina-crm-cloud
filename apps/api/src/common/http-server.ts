/**
 * Cómo escucha el servidor HTTP del API (lo arma `main.ts`).
 *
 * Topes de tiempo — Fastify 5 trae `connectionTimeout` y `requestTimeout` en 0
 * (sin tope): una conexión que manda las cabeceras o el cuerpo gota a gota
 * («slowloris») quedaba abierta para siempre, y unas cientos bastaban para
 * agotar los sockets del proceso.
 *
 * - `requestTimeout` (5 min): tiempo máximo para RECIBIR el pedido entero
 *   (cabeceras + cuerpo). No cuenta lo que tarda la app en responder. Es el
 *   tope de Node; alcanza para subir un archivo de 20 MB o una hoja de 24 MB
 *   («Crear desde un archivo») por una conexión lenta (~0,7 Mbps) cuando el
 *   servidor web no guarda el cuerpo antes de pasarlo (Caddy lo pasa al
 *   vuelo; nginx lo guarda entero y lo entrega en un instante).
 * - `connectionTimeout` (2 min): un socket sin NADA de tráfico en ese tiempo
 *   se cierra. Por encima de los 60 s con los que nginx ya corta una
 *   respuesta muda (`proxy_read_timeout`), así que nada de lo que hoy
 *   funciona detrás de nginx se corta aquí. Tras pasar a WebSocket, `ws` le
 *   quita el tope al socket (el ping de socket.io lo mantiene vivo).
 * - `keepAliveTimeout` (72 s): el de Fastify; más que los 60 s de los
 *   balanceadores habituales, para que no reusen un socket que ya cerramos.
 *
 * Se pueden cambiar con `HTTP_REQUEST_TIMEOUT_MS`, `HTTP_CONNECTION_TIMEOUT_MS`
 * y `HTTP_KEEP_ALIVE_TIMEOUT_MS` (0 = sin tope; no recomendado).
 */
export interface HttpServerTimeouts {
    requestTimeout: number;
    connectionTimeout: number;
    keepAliveTimeout: number;
}

export function httpServerTimeouts(env: {
    HTTP_REQUEST_TIMEOUT_MS: number;
    HTTP_CONNECTION_TIMEOUT_MS: number;
    HTTP_KEEP_ALIVE_TIMEOUT_MS: number;
}): HttpServerTimeouts {
    return {
        requestTimeout: env.HTTP_REQUEST_TIMEOUT_MS,
        connectionTimeout: env.HTTP_CONNECTION_TIMEOUT_MS,
        keepAliveTimeout: env.HTTP_KEEP_ALIVE_TIMEOUT_MS,
    };
}

/**
 * En qué dirección escucha el API (`HOST`). Sin `HOST`: `127.0.0.1` en
 * producción — el nginx/Caddy de la misma máquina es el único que le habla
 * (deploy/nginx.conf, deploy/Caddyfile y el de ServerAvatar van a
 * 127.0.0.1:3001), así que el puerto del API no queda abierto a internet
 * aunque el firewall lo deje pasar: nadie se salta el proxy (sus topes, su
 * HTTPS, su `X-Forwarded-For`). En desarrollo, `0.0.0.0` (como siempre).
 * Si el proxy está en OTRA máquina: `HOST=0.0.0.0` (y cerrar el puerto en el
 * firewall a todos menos a él).
 */
export function listenHost(env: { HOST: string; NODE_ENV: string }): string {
    const host = env.HOST.trim();
    if (host !== '') return host;
    return env.NODE_ENV === 'production' ? '127.0.0.1' : '0.0.0.0';
}
