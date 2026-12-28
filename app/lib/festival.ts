/**
 * Modo festival — reglas compartidas (servidor y navegador).
 *
 * Raúl configura el festival desde su panel (ver FestivalModal) y la config
 * se guarda en la hoja FESTIVAL del Google Sheet (ver apps-script/Code.gs).
 * El festival está "activo" solo si está habilitado Y hoy (hora de Argentina)
 * cae entre `inicio` y `fin`, ambos inclusive: al pasar la fecha de fin todo
 * vuelve solo a los precios y al flujo normal, sin que nadie lo desactive.
 *
 * Precio festival = precio mayorista (TOTAL del sheet) × (1 + % de su familia).
 * La familia es la categoría del producto (columna SHEET). Las familias sin %
 * propio usan `pctGeneral`.
 */

export interface FestivalConfig {
  habilitado: boolean;
  nombre: string;          // "Jesús María" → remitos "Festival Jesús María · Día 2"
  inicio: string;          // YYYY-MM-DD (hora Argentina), inclusive
  fin: string;             // YYYY-MM-DD, inclusive
  pctGeneral: number;      // % sobre mayorista para las familias sin % propio
  familias: Record<string, number>; // categoría → % sobre mayorista
  preciosPublicos: boolean; // la web pública también muestra precios festival
}

export const FESTIVAL_VACIO: FestivalConfig = {
  habilitado: false,
  nombre: "",
  inicio: "",
  fin: "",
  pctGeneral: 40,
  familias: {},
  preciosPublicos: true,
};

export type EstadoFestival = "desactivado" | "programado" | "activo" | "finalizado";

const TZ_AR = "America/Argentina/Buenos_Aires";
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const PCT_MAX = 500;

/** Fecha de hoy (o de `d`) en Argentina, como "YYYY-MM-DD". */
export function fechaAR(d: Date = new Date()): string {
  // en-CA formatea como YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ_AR,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function esFechaValida(s: string): boolean {
  if (!FECHA_RE.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Días de `a` a `b` (YYYY-MM-DD). 0 si son el mismo día. */
export function diasEntre(a: string, b: string): number {
  const [ya, ma, da] = a.split("-").map(Number);
  const [yb, mb, db] = b.split("-").map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000);
}

/** "2027-01-05" → "05/01" (o "05/01/2027" con `conAnio`) */
export function formatFechaCorta(s: string, conAnio = false): string {
  if (!esFechaValida(s)) return s;
  const [y, m, d] = s.split("-");
  return conAnio ? `${d}/${m}/${y}` : `${d}/${m}`;
}

export function estadoFestival(cfg: FestivalConfig, hoy: string = fechaAR()): EstadoFestival {
  if (!cfg.habilitado || !esFechaValida(cfg.inicio) || !esFechaValida(cfg.fin)) {
    return "desactivado";
  }
  // YYYY-MM-DD se compara bien como string
  if (hoy < cfg.inicio) return "programado";
  if (hoy > cfg.fin) return "finalizado";
  return "activo";
}

/** Día del festival (1 = primer día). 0 si hoy no está dentro del festival. */
export function diaFestival(cfg: FestivalConfig, hoy: string = fechaAR()): number {
  if (estadoFestival(cfg, hoy) !== "activo") return 0;
  return diasEntre(cfg.inicio, hoy) + 1;
}

export function totalDiasFestival(cfg: FestivalConfig): number {
  if (!esFechaValida(cfg.inicio) || !esFechaValida(cfg.fin)) return 0;
  return Math.max(0, diasEntre(cfg.inicio, cfg.fin) + 1);
}

/** Nombre que llevan los remitos del festival: "Festival Jesús María · Día 2" */
export function etiquetaFestival(nombre: string, dia: number): string {
  const n = nombre.trim();
  const base = /^festival\b/i.test(n) ? n : `Festival ${n}`;
  return dia > 0 ? `${base} · Día ${dia}` : base;
}

/** Clave de comparación de familias: sin acentos, minúsculas, sin espacios extra. */
export function claveFamilia(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** % sobre mayorista que corresponde a una familia (categoría). */
export function pctFamilia(cfg: FestivalConfig, categoria: string): number {
  const k = claveFamilia(categoria);
  for (const [fam, pct] of Object.entries(cfg.familias)) {
    if (claveFamilia(fam) === k) return pct;
  }
  return cfg.pctGeneral;
}

export interface PrecioBase {
  categoria: string;
  precio: number;            // precio minorista normal
  precioMayorista?: number;
  soloMinorista?: boolean;
}

/**
 * Precio festival = mayorista × (1 + % de la familia), redondeado al peso.
 * null si el producto no tiene precio mayorista (ej. "solo minorista"): a
 * esos no se les puede aplicar un % sobre el costo mayorista.
 */
export function precioFestival(cfg: FestivalConfig, p: PrecioBase): number | null {
  if (p.soloMinorista || !p.precioMayorista || p.precioMayorista <= 0) return null;
  return Math.round(p.precioMayorista * (1 + pctFamilia(cfg, p.categoria) / 100));
}

export interface RolPrecio {
  isMayorista: boolean;
  isRaul: boolean;
  /** Config del festival SOLO si está activo hoy; null fuera del festival. */
  festivalActivo: FestivalConfig | null;
}

/**
 * Precio festival que le corresponde a este rol, o null si no aplica:
 *   - Raúl (vendiendo en el festival): siempre. Los "solo minorista" se
 *     venden a su precio de lista, que es el único que tienen.
 *   - Público (no mayorista): solo si Raúl marcó "precios festival en la web".
 *   - Otros mayoristas: nunca (siguen con su precio mayorista).
 */
export function precioFestivalAplicado(p: PrecioBase, rol: RolPrecio): number | null {
  const cfg = rol.festivalActivo;
  if (!cfg) return null;
  if (rol.isRaul) {
    return precioFestival(cfg, p) ?? (p.soloMinorista && p.precio > 0 ? p.precio : null);
  }
  if (!rol.isMayorista && cfg.preciosPublicos) return precioFestival(cfg, p);
  return null;
}

/** Valida y normaliza una config (la que manda el panel o la que devuelve el sheet). */
export function normalizarFestival(raw: unknown): FestivalConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, def: number) => {
    const n = Number(String(v ?? "").replace("%", "").replace(",", ".").trim());
    return Number.isFinite(n) && n >= 0 && n <= PCT_MAX ? n : def;
  };
  const familias: Record<string, number> = {};
  if (r.familias && typeof r.familias === "object") {
    for (const [k, v] of Object.entries(r.familias as Record<string, unknown>)) {
      const nombre = String(k).trim();
      if (!nombre || v === "" || v === null || v === undefined) continue;
      const pct = num(v, NaN);
      if (Number.isFinite(pct)) familias[nombre] = pct;
    }
  }
  const inicio = String(r.inicio ?? "").trim();
  const fin = String(r.fin ?? "").trim();
  return {
    habilitado: r.habilitado === true || r.habilitado === "true",
    nombre: String(r.nombre ?? "").trim().slice(0, 80),
    inicio: esFechaValida(inicio) ? inicio : "",
    fin: esFechaValida(fin) ? fin : "",
    pctGeneral: num(r.pctGeneral, FESTIVAL_VACIO.pctGeneral),
    familias,
    preciosPublicos: r.preciosPublicos === undefined ? true : r.preciosPublicos === true || r.preciosPublicos === "true",
  };
}

/** Error de validación para el formulario del panel, o null si está OK. */
export function validarFestival(cfg: FestivalConfig): string | null {
  if (!cfg.nombre) return "Poné el nombre del festival (ej: Jesús María)";
  if (!cfg.inicio) return "Elegí la fecha de inicio";
  if (!cfg.fin) return "Elegí la fecha de fin";
  if (cfg.fin < cfg.inicio) return "La fecha de fin es anterior a la de inicio";
  if (totalDiasFestival(cfg) > 60) return "El festival no puede durar más de 60 días";
  return null;
}

/** Estado del festival en una línea, para el panel de Raúl. */
export function textoEstadoFestival(cfg: FestivalConfig, hoy: string = fechaAR()): string {
  switch (estadoFestival(cfg, hoy)) {
    case "activo":
      return `Activo · Día ${diaFestival(cfg, hoy)} de ${totalDiasFestival(cfg)} · termina el ${formatFechaCorta(cfg.fin)}`;
    case "programado":
      return `Programado · arranca el ${formatFechaCorta(cfg.inicio)} (${totalDiasFestival(cfg)} días)`;
    case "finalizado":
      return `Terminó el ${formatFechaCorta(cfg.fin)} · precios normales`;
    default:
      return "Apagado · precios normales";
  }
}
