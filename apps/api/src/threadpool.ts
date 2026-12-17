/**
 * El PRIMER import de `main.ts` (antes que cualquier otro): fija el tamaño del
 * pool de hilos de libuv antes de que algo lo use por primera vez.
 *
 * Ese pool (4 hilos por defecto) lo comparten argon2 (cada login verifica la
 * contraseña ahí), `dns.lookup` (cada pedido saliente: webhooks, correos,
 * conectores), zlib asíncrono (la compresión de respuestas) y el `fs`
 * asíncrono (archivos subidos). Con 4, unos pocos logins a la vez —o una
 * ráfaga de intentos de fuerza bruta— dejaban en fila a todo lo demás y la app
 * entera se sentía colgada. Con 16 hay margen sin gastar de más.
 *
 * libuv lee la variable UNA vez, al crear el pool (la primera tarea que lo
 * usa): por eso este archivo no importa nada y va primero. Un valor puesto a
 * mano (la unidad de systemd, el `.env`) se respeta.
 */
process.env.UV_THREADPOOL_SIZE ??= '16';

export {};
