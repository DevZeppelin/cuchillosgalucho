import "server-only";

/**
 * Utilidades de servidor del panel de Raúl: contraseña y POST al Apps Script.
 */

// Contraseña del panel de Raúl. Se valida acá y de nuevo en el Apps Script
// como segunda barrera.
export const PASSWORD_ACCESOS = "distribuidoraherrera@gmail.com";

// La contraseña es un email, así que en el celular el teclado suele
// capitalizar la primera letra o dejar un espacio al autocompletar.
// Comparamos normalizado para que eso no cuente como incorrecta.
export function passwordOk(input: string): boolean {
  return String(input ?? "").trim().toLowerCase() === PASSWORD_ACCESOS;
}

/**
 * POST JSON al Apps Script (doPost). Devuelve el JSON de respuesta, o null si
 * no se pudo parsear. Lanza si no hay URL configurada o si la respuesta HTTP
 * no es 2xx.
 */
export async function postAppsScript<T>(body: Record<string, unknown>): Promise<T | null> {
  const url = process.env.SHEETS_WEBAPP_URL;
  if (!url) throw new Error("SHEETS_WEBAPP_URL no está configurada");

  const res = await fetch(url, {
    method: "POST",
    // text/plain evita el redirect-preflight de Apps Script; el body es JSON igual
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json().catch(() => null)) as T | null;
}

/**
 * Traduce los errores del Apps Script a algo accionable. "Payload inválido"
 * para una acción nueva significa que el script publicado es una versión
 * vieja (falta "Implementar → Nueva versión").
 */
export function errorAppsScript(error: string | undefined, porDefecto: string): string {
  if (error === "Payload inválido") {
    return "El Apps Script publicado está desactualizado: hay que implementar la nueva versión de Code.gs";
  }
  return error ?? porDefecto;
}
