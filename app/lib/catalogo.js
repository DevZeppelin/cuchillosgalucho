/**
 * Adaptador Google Sheets → Product[]
 *
 * Columnas de la hoja "INVENTARIO" (las sirve el Apps Script, ver apps-script/Code.gs):
 *   ID          — identificador de la fila
 *   ORDEN       — orden de aparición en la web (menor primero)
 *   IMAGEN      — rango de fotos, ej: "7-9" → 7.png, 8.png, 9.png
 *                 en /productos/. También acepta número suelto ("5" → 5.png),
 *                 foto + foto de caja compartida ("107-CAJA6", "107-109-CAJA12",
 *                 "136-cajaDOBLE" o "82-84-cajaPARR" — el sufijo de la caja puede
 *                 ser un número o un nombre), nombre de archivo con extensión,
 *                 URLs y links de Google Drive.
 *   SHEET       — categoría del producto (ej: "FINOX"). Valor especial
 *                 "solo minorista": el producto no tiene precio mayorista
 *                 (TOTAL es el precio de venta al público, sin markup) y la
 *                 categoría real se toma de TIPOHOJA.
 *   MODELO      — medida/variante (ej: "30 cm") → una fila por medida
 *   DESCRIPCION — nombre del producto (las filas con igual DESCRIPCION+SHEET
 *                 se agrupan en una tarjeta con selector de medidas)
 *   UNIDADES    — stock
 *   TOTAL       — precio mayorista; el precio público = TOTAL × (1 + markup/100).
 *                 El markup vive en la hoja COSTOS, celda M5 (ej: 90 = +90%)
 *                 y lo sirve el Apps Script vía ?config=precios.
 *   TIPOHOJA    — tipo de hoja. Valores especiales "PIEDRA" y "NOVEDAD".
 *                 Como todo el catálogo, su TOTAL ya viene en PESOS (la
 *                 conversión dólar → peso la hace el propio Sheet); la web
 *                 no consulta ninguna cotización. Solo cambia el recargo
 *                 minorista:
 *                   - PIEDRA: + 56% para el ID 222 "Piedra Grande", + 50%
 *                     para el resto de las piedras.
 *                   - NOVEDAD: + el markup minorista general (COSTOS!M5,
 *                     el mismo % que usan los productos normales).
 *                 Ninguno de los dos lleva la etiqueta de material "acero".
 *
 * Si SHEETS_WEBAPP_URL no está definida (desarrollo local sin .env),
 * devuelve los productos de demostración (MOCK_PRODUCTS).
 *
 * Si el Apps Script falla (caído, cuota, error de Google, hoja vacía), estas
 * funciones LANZAN el error en vez de inventar datos: Next no publica la
 * página regenerada y sigue sirviendo la última versión buena (ISR), y en el
 * próximo pedido vuelve a intentar. Así la web nunca muestra productos demo,
 * un % minorista equivocado ni apaga el festival por un corte momentáneo.
 * Ojo: si el Apps Script falla justo durante un deploy, el build de Vercel
 * falla y queda online el deploy anterior (alcanza con volver a deployar).
 */

import { MOCK_PRODUCTS } from "./products";
import { FESTIVAL_VACIO, normalizarFestival } from "./festival";

const PLACEHOLDER_IMG = "/logo.png";

// Precio máximo plausible — celdas con valores > a este son errores de Excel
const MAX_PRECIO = 5_000_000;

// Errores de fórmula de Google Sheets que pueden aparecer en una celda
const ERROR_SHEETS_RE = /#(ref!|n\/a|value!|div\/0!|error!|name\?|num!|null!)/i;

// Cuánto tiempo se cachea la respuesta del Apps Script antes de volver a
// pedirla (Next "Data Cache"): un cambio de precios en el Sheet tarda como
// mucho esto en verse en la web.
const REVALIDATE_SECONDS = 300;

// Tags de cache: el panel de Raúl los invalida (updateTag) cuando cambia el %
// minorista ("precios") o actualiza el dólar, que recalcula TOTAL ("catalogo").
export const PRECIOS_TAG = "precios";
export const CATALOGO_TAG = "catalogo";

// Pide JSON al Apps Script. Si falla (red, HTTP distinto de 200, o una
// respuesta que no es JSON, como la página de error HTML de Google), espera
// un segundo y reintenta una vez con otra URL: con la misma, Next devolvería
// la respuesta fallida (memoriza los fetch del render y cachea las 200). El
// Apps Script ignora el parámetro "reintento". Si vuelve a fallar, lanza.
async function pedirJson(url, init) {
  try {
    return await pedirJsonUnaVez(url, init);
  } catch (err) {
    console.warn("[catalogo] Falló el Apps Script, reintento:", err?.message ?? err);
    await new Promise((r) => setTimeout(r, 1000));
    const sep = url.includes("?") ? "&" : "?";
    return pedirJsonUnaVez(`${url}${sep}reintento=1`, init);
  }
}

async function pedirJsonUnaVez(url, init) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// Normaliza clave de columna: "precioMayorista" → "preciomayorista"
function nk(k) {
  return String(k)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[\s\-]+/g, "_");
}

// Primera key del row normalizado que tenga valor no-vacío
function pick(row, ...keys) {
  for (const k of keys) {
    const v = row[k];
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}

function toTitleCase(s) {
  return String(s ?? "")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function toNumber(v) {
  if (typeof v === "number") return v;
  // Quita símbolos de moneda, espacios y caracteres no numéricos excepto . y ,
  const s = String(v ?? "").trim().replace(/[^\d.,]/g, "");
  if (!s) return 0;

  // Con coma → formato argentino/europeo: coma=decimal, puntos=miles
  // "18.700,00" → 18700  |  "9.880,50" → 9880.5
  if (s.includes(",")) {
    return parseFloat(s.replace(/\./g, "").replace(",", ".")) || 0;
  }

  if (s.includes(".")) {
    const parts = s.split(".");
    const lastPart = parts[parts.length - 1];

    // Un solo punto seguido de 1 o 2 dígitos → punto decimal (formato EEUU)
    // "9880.00" → 9880  |  "9880.5" → 9880.5
    if (parts.length === 2 && lastPart.length <= 2) {
      return parseFloat(s) || 0;
    }

    // Punto(s) de miles: 1 punto seguido de 3 dígitos, o múltiples puntos
    // "18.700" → 18700  |  "1.877.200" → 1877200
    return parseFloat(s.replace(/\./g, "")) || 0;
  }

  // Sin separadores → número puro: "18700" → 18700
  return parseFloat(s) || 0;
}

function toBoolean(v) {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  return /^(si|s|yes|true|1|x|✓)$/i.test(String(v ?? "").trim());
}

function toMateriales(v, sinValor = ["acero"]) {
  if (!v) return sinValor;
  if (Array.isArray(v)) return v.map((m) => String(m).trim().toLowerCase()).filter(Boolean);
  return String(v).split(/[,;/\s]+/).map((m) => m.trim().toLowerCase()).filter(Boolean);
}

const IMG_EXT_RE = /\.(png|jpe?g|webp|avif|gif)$/i;
const RANGE_RE = /^(\d+)\s*-\s*(\d+)$/;
const BARE_NUM_RE = /^\d+$/;
// Ítem con foto de caja compartida (la misma caja se usa en varios productos):
// "107-CAJA6" → 107.png + caja6.png  |  "107-109-CAJA12" → 107,108,109.png + caja12.png
// El sufijo de la caja también puede ser un nombre, no solo un número:
// "136-cajaDOBLE" → 136.png + cajaDOBLE.png  |  "82-84-cajaPARR" → 82,83,84.png + cajaPARR.png
const CAJA_RE = /^(\d+)(?:-(\d+))?-caja([a-z0-9]+)$/i;
// Google Sheets en formato DD-MM autoconvierte celdas tipo "9-10" en una fecha real
// (ej: "2026-10-09T07:00:00.000Z" = 9 de octubre). Detectamos ese ISO y reconstruimos
// el rango original a partir del día/mes en UTC (evita corromper el valor de vuelta).
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
// Misma autoconversión pero con getDisplayValues(): "9-10" se muestra "9/10/2026" o "9/10"
const SLASH_DATE_RE = /^(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?$/;

// "7" → "/productos/7.png" — las fotos están numeradas sin ceros a la izquierda
function numToImg(n) {
  return `/productos/${n}.png`;
}

function expandRange(a, b) {
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  const imgs = [];
  for (let n = lo; n <= hi; n++) imgs.push(numToImg(n));
  return imgs;
}

/**
 * Resuelve el campo imagen a un array de imágenes (carrusel):
 *   "7-9"                        → ["/productos/7.png", "8.png", "9.png"]   (rango → una imagen por número)
 *   "5"                          → ["/productos/5.png"]                     (número suelto sin extensión)
 *   "9/10/2026" o "9/10"         → ["/productos/9.png", "10.png"]           (Sheets convirtió "9-10" en fecha → se reconstruye)
 *   "2026-10-09T07:00:00.000Z"   → ídem anterior (fecha serializada como ISO)
 *   "107-CAJA6"                  → ["/productos/107.png", "caja6.png"]      (foto + foto de caja compartida entre varios ítems)
 *   "107-109-CAJA12"             → ["/productos/107.png", "108.png", "109.png", "caja12.png"]  (rango + foto de caja)
 *   "136-cajaDOBLE"              → ["/productos/136.png", "cajaDOBLE.png"]  (sufijo de caja con nombre, no solo número)
 *   "82-84-cajaPARR"             → ["/productos/82.png", "83.png", "84.png", "cajaPARR.png"]    (rango + foto de caja con nombre)
 *   "01.jpg"                     → ["/productos/01.jpg"]                    (con extensión → respeta el nombre tal cual)
 *   "https://cdn.com/img.jpg"    → ["https://cdn.com/img.jpg"]
 *   "https://drive.google.com/file/d/ID/view" → ["uc?export=view&id=ID"]
 *   "" / undefined               → [imagen placeholder]
 */
function resolveImagenes(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return [PLACEHOLDER_IMG];

  // URL completa o ruta absoluta — usar tal cual
  if (/^https?:\/\//i.test(s) || s.startsWith("/")) {
    // Convertir link de compartir de Drive a link directo
    const drive = s.match(/\/d\/([^/?#]+)/);
    if (drive) return [`https://drive.google.com/uc?export=view&id=${drive[1]}`];
    return [s];
  }

  // Ya trae extensión de imagen → respeta el nombre tal cual (aunque tenga guion, ej: "105-110.png")
  if (IMG_EXT_RE.test(s)) return [`/productos/${s}`];

  // Fecha ISO (Sheets autoconvirtió el rango) → recuperar día/mes como rango
  const isoDate = s.match(ISO_DATE_RE);
  if (isoDate) {
    const day = parseInt(isoDate[3], 10);
    const month = parseInt(isoDate[2], 10);
    return expandRange(day, month);
  }

  // Fecha mostrada "9/10" o "9/10/2026" (ídem, con getDisplayValues) → día/mes como rango
  const slashDate = s.match(SLASH_DATE_RE);
  if (slashDate) {
    return expandRange(parseInt(slashDate[1], 10), parseInt(slashDate[2], 10));
  }

  // Foto(s) numerada(s) + foto de caja compartida (ej: "107-CAJA6", "107-109-CAJA12")
  const caja = s.match(CAJA_RE);
  if (caja) {
    const [, first, second, cajaSufijo] = caja;
    const imgs = second
      ? expandRange(parseInt(first, 10), parseInt(second, 10))
      : [numToImg(parseInt(first, 10))];
    imgs.push(`/productos/caja${cajaSufijo}.png`);
    return imgs;
  }

  // Rango sin extensión (ej: "1-3", "7-9") → carrusel con una imagen por número
  const range = s.match(RANGE_RE);
  if (range) {
    return expandRange(parseInt(range[1], 10), parseInt(range[2], 10));
  }

  // Número suelto sin extensión → foto numerada
  if (BARE_NUM_RE.test(s)) return [numToImg(parseInt(s, 10))];

  // Nombre de archivo sin extensión reconocida → carpeta /productos/ tal cual
  return [`/productos/${s}`];
}

// La fila tiene ORDEN = 0 explícito en el sheet (no vacío) → se oculta del catálogo
function tieneOrdenCero(rawRow) {
  const row = {};
  for (const [k, v] of Object.entries(rawRow)) row[nk(k)] = v;
  const raw = pick(row, "orden");
  return raw !== undefined && String(raw).trim() === "0";
}

function makeSlug(nombre, id) {
  const base = String(nombre ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${base || "producto"}-${id}`;
}

// PIEDRA: recargo minorista fijo propio — 56% para el ID 222 ("Piedra
// Grande"), 50% para el resto de las piedras. El resto de los productos
// (incluido NOVEDAD) usa markupPct, el % minorista general de COSTOS!M5.
// Todos los TOTAL vienen en pesos desde el Sheet.
const ID_PIEDRA_GRANDE = "222";
const RECARGO_PIEDRA_GRANDE_PCT = 56;
const RECARGO_PIEDRA_PCT = 50;

function rowToProduct(rawRow, index, markupPct) {
  // Normalizar todas las claves
  const row = {};
  for (const [k, v] of Object.entries(rawRow)) {
    row[nk(k)] = v;
  }

  const id = String(pick(row, "id", "codigo", "sku") ?? index + 1);
  // DESCRIPCION es el nombre del producto en la hoja INVENTARIO
  const rawNombre = String(pick(row, "nombre", "descripcion", "name", "producto", "titulo") ?? "Sin nombre").trim();
  const nombre = toTitleCase(rawNombre);
  const slug = makeSlug(rawNombre, id);

  // SHEET es la categoría en la hoja INVENTARIO (con TIPOHOJA de respaldo).
  // Valor especial: SHEET == "solo minorista" → el producto se vende solo al
  // público (precio minorista = TOTAL tal cual, sin precio mayorista). En ese
  // caso la categoría real sale de TIPOHOJA.
  const rawSheet = String(pick(row, "sheet") ?? "").trim();
  const soloMinorista = nk(rawSheet) === "solo_minorista";
  const rawCat = soloMinorista
    ? String(pick(row, "categoria", "tipohoja", "category", "tipo", "linea") ?? "").trim()
    : String(pick(row, "categoria", "sheet", "tipohoja", "category", "tipo", "linea") ?? "").trim();
  const categoria = toTitleCase(rawCat) || "Sin categoría";

  // TIPOHOJA == "PIEDRA": recargo minorista propio. PIEDRA y NOVEDAD no son
  // cuchillos de acero (sin etiqueta de material por defecto).
  const rawTipoHoja = String(pick(row, "tipohoja") ?? "").trim();
  const tipoHojaNk = nk(rawTipoHoja);
  const esPiedra = tipoHojaNk === "piedra";
  const esNoAcero = esPiedra || tipoHojaNk === "novedad";

  const rawImg = pick(
    row,
    "imagen",           // columna más común
    "foto",
    "image",
    "imagen_url",
    "nombre_imagen",    // "nombre de la imagen"
    "imagen_nombre",
    "archivo",
    "archivo_imagen",
    "img",
  );
  const imagenes = resolveImagenes(rawImg);
  const imagen = imagenes[0];

  // TOTAL de la hoja INVENTARIO = base del precio mayorista
  const totalRaw = toNumber(
    pick(row, "total", "preciomayorista", "precio_mayorista", "mayorista", "precio_may") ?? 0
  );
  // Precio público explícito, si el sheet ya trae columna "precio"
  const precioPublicoRaw = toNumber(pick(row, "precio", "price") ?? 0);

  let precio;
  let precioMayoristaRaw;
  if (soloMinorista) {
    // "solo minorista": TOTAL ya es el precio de venta al público (sin
    // markup) y no hay precio mayorista.
    precioMayoristaRaw = 0;
    precio = precioPublicoRaw > 0 ? precioPublicoRaw : totalRaw;
  } else {
    // Caso general (incluye PIEDRA y NOVEDAD): mayorista = TOTAL en pesos,
    // minorista = mayorista + recargo. El recargo es markupPct (COSTOS!M5),
    // salvo PIEDRA, que tiene su % fijo (56% Piedra Grande ID 222, 50% resto).
    const recargoPct = esPiedra
      ? (id.trim() === ID_PIEDRA_GRANDE ? RECARGO_PIEDRA_GRANDE_PCT : RECARGO_PIEDRA_PCT)
      : markupPct;
    precioMayoristaRaw = totalRaw;
    precio = precioPublicoRaw > 0
      ? precioPublicoRaw
      : Math.round(precioMayoristaRaw * (1 + recargoPct / 100));
  }

  // MODELO trae la medida ("30 cm", "10 cm"). Ojo: la columna HOJA ahora es un costo, no cm.
  const medida = String(pick(row, "modelo", "medida", "talle", "tamano") ?? "").trim();
  const cmDeMedida = medida.match(/(\d+(?:[.,]\d+)?)\s*cm/i);
  const cm = cmDeMedida
    ? toNumber(cmDeMedida[1])
    : toNumber(pick(row, "cm", "hoja_cm", "largo", "medida_cm") ?? 0);

  return {
    id,
    slug,
    nombre,
    categoria,
    orden: toNumber(pick(row, "orden") ?? 0),
    descripcionCorta: medida || (cm > 0 ? `${cm} cm` : ""),
    // "descripcion" NO va acá: en la hoja INVENTARIO es el nombre del producto
    descripcionLarga: String(pick(row, "descripcion_larga") ?? "").trim(),
    precio,
    precioMayorista: soloMinorista || precioMayoristaRaw <= 0 ? undefined : precioMayoristaRaw,
    soloMinorista,
    hojaCm: cm,
    // Piedras y novedades no son de acero — sin columna MATERIALES explícita
    // no se les inventa una etiqueta de material.
    materiales: toMateriales(pick(row, "materiales", "material", "materials"), esNoAcero ? [] : ["acero"]),
    imagen,
    imagenes,
    imagenSecundaria: String(pick(row, "imagen_secundaria", "imagen2") ?? "") || undefined,
    destacado: toBoolean(pick(row, "destacado", "featured", "principal")),
    stock: (() => {
      const s = pick(row, "unidades", "stock", "existencia", "cantidad");
      return s != null && s !== "" ? toNumber(s) : undefined;
    })(),
  };
}

/**
 * Lee el % de ganancia minorista (hoja COSTOS, celda M5) vía ?config=precios.
 * Si falla o el valor no es válido, lanza (nunca inventa un %).
 */
export async function getMarkupPct(url) {
  const raw = await pedirJson(`${url}?config=precios`, {
    next: { revalidate: REVALIDATE_SECONDS, tags: [PRECIOS_TAG] },
  });
  const pct = toNumber(raw?.markupPct);
  if (!(pct > 0)) {
    throw new Error(`% minorista inválido en COSTOS!M5: ${JSON.stringify(raw?.markupPct ?? raw?.error ?? null)}`);
  }
  return pct;
}

// Tag de cache de la config del festival: guardarFestivalAction lo invalida
// (updateTag) para que el cambio se vea al instante.
export const FESTIVAL_TAG = "festival";

// La config del festival se revisa cada minuto (aunque nadie la cambie desde
// el panel): así el festival arranca y termina solo, a horario, por fecha.
const FESTIVAL_REVALIDATE_SECONDS = 60;

/**
 * Lee la config del modo festival (hoja FESTIVAL) vía ?config=festival.
 * Si falla, lanza: la web sigue mostrando la última página buena (con el
 * festival como estaba) en vez de apagarlo por un corte momentáneo. Con
 * `fresh: true` (panel de Raúl) saltea la cache y, si falla, devuelve null:
 * Raúl se queda con la config que tenía en pantalla.
 *
 * @param {{ fresh?: boolean }} [opts]
 * @returns {Promise<import("./festival").FestivalConfig | null>}
 */
export async function getFestivalConfig({ fresh = false } = {}) {
  const url = process.env.SHEETS_WEBAPP_URL;
  if (!url) return FESTIVAL_VACIO;

  try {
    const raw = await pedirJson(
      `${url}?config=festival`,
      fresh
        ? { cache: "no-store" }
        : { next: { revalidate: FESTIVAL_REVALIDATE_SECONDS, tags: [FESTIVAL_TAG] } },
    );
    // Apps Script viejo (sin ?config=festival) devuelve el inventario: un array
    if (Array.isArray(raw)) return FESTIVAL_VACIO;
    if (!raw || typeof raw !== "object" || raw.error) {
      throw new Error(`Respuesta inválida: ${JSON.stringify(raw?.error ?? raw)}`);
    }
    return normalizarFestival(raw);
  } catch (err) {
    console.error("[festival] No se pudo leer la config:", err?.message ?? err);
    if (fresh) return null;
    throw err;
  }
}

/**
 * Config de precios completa para el panel de Raúl, sin cache: % minorista
 * (COSTOS!M5), dólar (COSTOS!M2) y cuándo se actualizó. null si falla.
 *
 * @returns {Promise<{ markupPct: number, dolar: number | null, dolarActualizado: string,
 *   dolarCotizacionFecha: string, dolarError: string, dolarErrorFecha: string } | null>}
 */
export async function getConfigPrecios() {
  const url = process.env.SHEETS_WEBAPP_URL;
  if (!url) return null;
  try {
    const res = await fetch(`${url}?config=precios`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const raw = await res.json();
    const pct = toNumber(raw?.markupPct);
    if (!(pct > 0)) throw new Error("markupPct inválido");
    const dolar = toNumber(raw?.dolar);
    const str = (v) => (typeof v === "string" ? v : "");
    return {
      markupPct: pct,
      dolar: dolar > 0 ? dolar : null,
      dolarActualizado: str(raw?.dolarActualizado),
      dolarCotizacionFecha: str(raw?.dolarCotizacionFecha),
      dolarError: str(raw?.dolarError),
      dolarErrorFecha: str(raw?.dolarErrorFecha),
    };
  } catch (err) {
    console.error("[precios] No se pudo leer la config:", err?.message ?? err);
    return null;
  }
}

/** @returns {Promise<import("./types").Product[]>} */
export async function getCatalogo() {
  const url = process.env.SHEETS_WEBAPP_URL;
  if (!url) return MOCK_PRODUCTS;

  try {
    // En paralelo: inventario y % minorista. Si cualquiera falla, lanza.
    const [raw, markupPct] = await Promise.all([
      pedirJson(url, { next: { revalidate: REVALIDATE_SECONDS, tags: [CATALOGO_TAG] } }),
      getMarkupPct(url),
    ]);

    const rows = Array.isArray(raw)
      ? raw
      : (raw?.data ?? raw?.items ?? raw?.productos ?? raw?.catalogo ?? []);

    if (!Array.isArray(rows) || rows.length === 0) {
      throw new Error(`Hoja vacía o formato inesperado: ${JSON.stringify(raw?.error ?? raw).slice(0, 200)}`);
    }

    const productos = rows
      .filter((r) => r && typeof r === "object")
      .filter((r) => !tieneOrdenCero(r))
      .map((r, i) => rowToProduct(r, i, markupPct))
      .filter((p) => {
        // Descartar filas con errores de Sheets (#REF!, #N/A…) y precios
        // imposibles. Sin distinguir mayúsculas: el nombre ya pasó a Título.
        if (ERROR_SHEETS_RE.test(p.nombre)) return false;
        if (p.precio > MAX_PRECIO) return false;
        // Filas sin nombre ni precio (separadores, subtotales, etc.)
        if (p.nombre === "Sin Nombre" && p.precio <= 0) return false;
        return true;
      })
      // Respetar la columna ORDEN de la hoja (sin orden → al final)
      .sort((a, b) => (a.orden || Infinity) - (b.orden || Infinity));

    if (productos.length === 0) throw new Error("Ningún producto válido en la hoja");
    return productos;
  } catch (err) {
    // Se relanza: Next sigue sirviendo la última versión buena de la página.
    console.error("[catalogo] Error al leer Google Sheet:", err?.message ?? err);
    throw err;
  }
}

/**
 * Lee la hoja ACCESO_WEB del mismo Google Sheet.
 * Columnas esperadas: nombre (opcional), mail (opcional), ciudad (opcional),
 * celular (requerido). Requiere que el Apps Script acepte ?sheet=ACCESO_WEB.
 * Se llama sin cache para que los cambios en la hoja sean inmediatos.
 *
 * @returns {Promise<Array<{nombre: string, mail: string, ciudad: string, celular: string}>>}
 */
export async function getAccesoWEB() {
  const url = process.env.SHEETS_WEBAPP_URL;
  if (!url) return [];

  try {
    const res = await fetch(`${url}?sheet=ACCESOS_WEB`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const raw = await res.json();
    const rows = Array.isArray(raw)
      ? raw
      : (raw.data ?? raw.items ?? []);

    return rows
      .filter((r) => r && typeof r === "object")
      .map((rawRow) => {
        const row = {};
        for (const [k, v] of Object.entries(rawRow)) row[nk(k)] = v;
        return {
          nombre:  String(pick(row, "nombre", "name", "comercio", "razon_social") ?? "").trim(),
          mail:    String(pick(row, "mail", "email", "correo", "e_mail") ?? "").trim().toLowerCase(),
          ciudad:  String(pick(row, "ciudad", "localidad", "city") ?? "").trim(),
          celular: String(pick(row, "celular", "cel", "telefono", "phone", "whatsapp") ?? "")
            .replace(/\D/g, ""),
        };
      })
      .filter((r) => r.celular.length >= 6); // descartar filas sin celular
  } catch (err) {
    console.error("[acceso] Error al leer ACCESO_WEB:", err?.message ?? err);
    return [];
  }
}

export async function getCatalogoPorCategoria() {
  const prods = await getCatalogo();
  return prods.reduce((acc, p) => {
    (acc[p.categoria] ??= []).push(p);
    return acc;
  }, {});
}
