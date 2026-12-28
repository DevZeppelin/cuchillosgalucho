/**
 * Cálculos del panel de estadísticas de Raúl (/mayoristas/ventas), a partir
 * de las filas de la hoja VENTAS. Funciones puras (sin React) para poder
 * probarlas con datos reales.
 */

import type { VentaFila } from "@/app/mayoristas/panelActions";
import { diasEntre, fechaAR, formatFechaCorta } from "./festival";

/** Un remito = las filas de VENTAS con el mismo Nº y la misma fecha/hora. */
export interface Remito {
  key: string;
  numero: string;
  fecha: Date;
  dia: string;          // YYYY-MM-DD (Argentina)
  cliente: string;
  ciudad: string;
  celular: string;
  festival: string;
  diaFestival: number;
  items: VentaFila[];
  unidades: number;
  productos: number;    // suma de los ítems (sin envío)
  envio: number;
  total: number;        // productos + envío
}

export function agruparRemitos(ventas: VentaFila[]): Remito[] {
  const map = new Map<string, Remito>();
  for (const v of ventas) {
    const fecha = new Date(v.fecha);
    if (Number.isNaN(fecha.getTime())) continue; // fila sin fecha válida
    // Nº + fecha exacta: los remitos viejos (Nº con hora y minuto) pueden repetir Nº
    const key = `${v.remito}|${v.fecha}`;
    let r = map.get(key);
    if (!r) {
      r = {
        key,
        numero: v.remito,
        fecha,
        dia: fechaAR(fecha),
        cliente: v.cliente || "Sin nombre",
        ciudad: v.ciudad,
        celular: v.celular,
        festival: v.festival,
        diaFestival: v.diaFestival,
        items: [],
        unidades: 0,
        productos: 0,
        envio: v.envio,
        total: 0,
      };
      map.set(key, r);
    }
    r.items.push(v);
    r.unidades += v.cantidad;
    r.productos += v.subtotal;
    if (v.totalRemito > 0) r.total = v.totalRemito;
  }
  for (const r of map.values()) {
    if (r.total <= 0) r.total = r.productos + r.envio;
  }
  return [...map.values()].sort((a, b) => b.fecha.getTime() - a.fecha.getTime());
}

/* ── Rangos de fecha ───────────────────────────────────────────── */

export type Preset = "hoy" | "ayer" | "7d" | "30d" | "mes" | "mesAnt" | "todo" | "custom";

export const SIN_LIMITE_DESDE = "0000-01-01";
export const SIN_LIMITE_HASTA = "9999-12-31";

export function shiftFecha(s: string, dias: number): string {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10);
}

/** [desde, hasta] (YYYY-MM-DD, inclusive) de un atajo de fechas. */
export function rangoDe(p: Preset, hoy: string, desde = "", hasta = ""): [string, string] {
  switch (p) {
    case "hoy":
      return [hoy, hoy];
    case "ayer": {
      const a = shiftFecha(hoy, -1);
      return [a, a];
    }
    case "7d":
      return [shiftFecha(hoy, -6), hoy];
    case "30d":
      return [shiftFecha(hoy, -29), hoy];
    case "mes":
      return [`${hoy.slice(0, 8)}01`, hoy];
    case "mesAnt": {
      const ultimoAnt = shiftFecha(`${hoy.slice(0, 8)}01`, -1);
      return [`${ultimoAnt.slice(0, 8)}01`, ultimoAnt];
    }
    case "todo":
      return [SIN_LIMITE_DESDE, SIN_LIMITE_HASTA];
    case "custom":
      return [desde || SIN_LIMITE_DESDE, hasta || SIN_LIMITE_HASTA];
  }
}

/* ── Filtros ───────────────────────────────────────────────────── */

export const ORIGEN_TODAS = "";
export const ORIGEN_NORMAL = "__normal__";

/**
 * origen: ORIGEN_TODAS, ORIGEN_NORMAL (fuera de festival) o el nombre de un
 * festival; con un festival, diaFestival > 0 deja solo ese día (Día 1, 2…).
 */
export function filtrarRemitos(
  remitos: Remito[],
  desde: string,
  hasta: string,
  origen: string,
  diaFestival = 0,
): Remito[] {
  return remitos.filter((r) => {
    if (r.dia < desde || r.dia > hasta) return false;
    if (origen === ORIGEN_NORMAL) return !r.festival;
    if (origen !== ORIGEN_TODAS) {
      return r.festival === origen && (diaFestival <= 0 || r.diaFestival === diaFestival);
    }
    return true;
  });
}

/** Festivales con ventas, el más reciente primero (remitos viene ordenado así). */
export function festivalesDe(remitos: Remito[]): string[] {
  return [...new Set(remitos.map((r) => r.festival).filter(Boolean))];
}

export interface DiaDeFestival {
  dia: number;      // 1, 2, 3…
  fecha: string;    // YYYY-MM-DD (la primera venta de ese día)
  total: number;
  remitos: number;
}

/** Días (Día 1, Día 2…) con ventas de un festival, en orden. */
export function diasDelFestival(remitos: Remito[], nombre: string): DiaDeFestival[] {
  const map = new Map<number, DiaDeFestival>();
  for (const r of remitos) {
    if (r.festival !== nombre || r.diaFestival <= 0) continue;
    const d = map.get(r.diaFestival) ?? { dia: r.diaFestival, fecha: r.dia, total: 0, remitos: 0 };
    if (r.dia < d.fecha) d.fecha = r.dia;
    d.total += r.total;
    d.remitos++;
    map.set(r.diaFestival, d);
  }
  return [...map.values()].sort((a, b) => a.dia - b.dia);
}

export interface Parte {
  total: number;
  remitos: number;
  unidades: number;
}

/** Cuánto se vendió en festivales y cuánto fuera de ellos. */
export function separarFestival(remitos: Remito[]): { festival: Parte; normal: Parte } {
  const festival: Parte = { total: 0, remitos: 0, unidades: 0 };
  const normal: Parte = { total: 0, remitos: 0, unidades: 0 };
  for (const r of remitos) {
    const p = r.festival ? festival : normal;
    p.total += r.total;
    p.remitos++;
    p.unidades += r.unidades;
  }
  return { festival, normal };
}

/* ── Totales y rankings ────────────────────────────────────────── */

export function calcularKpis(remitos: Remito[]) {
  let total = 0;
  let unidades = 0;
  let envios = 0;
  let conEnvio = 0;
  for (const r of remitos) {
    total += r.total;
    unidades += r.unidades;
    envios += r.envio;
    if (r.envio > 0) conEnvio++;
  }
  return {
    total,
    unidades,
    envios,
    conEnvio,
    remitos: remitos.length,
    ticket: remitos.length ? Math.round(total / remitos.length) : 0,
  };
}

export interface FilaPeriodo {
  key: string;          // YYYY-MM-DD o YYYY-MM
  label: string;
  remitos: number;
  unidades: number;
  envio: number;
  total: number;
  festival: number;     // parte del total vendida en festivales
  diaFestival: number;
}

function fechaUTC(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
const fmtDiaSemana = new Intl.DateTimeFormat("es-AR", { weekday: "short", timeZone: "UTC" });
const fmtMes = new Intl.DateTimeFormat("es-AR", { month: "short", year: "numeric", timeZone: "UTC" });

/**
 * Ventas por día (o por mes si el período supera ~2 meses). Dentro de un
 * rango acotado también aparecen, en cero, los días sin ventas.
 */
export function ventasPorPeriodo(
  remitos: Remito[],
  desde: string,
  hasta: string,
  hoy: string,
  esFestival: boolean,
): { mensual: boolean; filas: FilaPeriodo[] } {
  if (remitos.length === 0) return { mensual: false, filas: [] };
  const dias = remitos.map((r) => r.dia).sort();
  const minDia = dias[0];
  const maxDia = dias[dias.length - 1];
  const acotado = desde !== SIN_LIMITE_DESDE && hasta !== SIN_LIMITE_HASTA;
  const inicio = acotado ? desde : minDia;
  // No rellenar días futuros (pero sí mostrar ventas fechadas después de hoy)
  const fin = acotado ? [hasta < hoy ? hasta : hoy, maxDia].sort()[1] : maxDia;
  const mensual = diasEntre(inicio, fin) > 62;

  const map = new Map<string, FilaPeriodo>();
  const fila = (key: string): FilaPeriodo => {
    let f = map.get(key);
    if (!f) {
      f = { key, label: "", remitos: 0, unidades: 0, envio: 0, total: 0, festival: 0, diaFestival: 0 };
      map.set(key, f);
    }
    return f;
  };
  if (!mensual) {
    for (let d = inicio; d <= fin; d = shiftFecha(d, 1)) fila(d);
  }
  for (const r of remitos) {
    const f = fila(mensual ? r.dia.slice(0, 7) : r.dia);
    f.remitos++;
    f.unidades += r.unidades;
    f.envio += r.envio;
    f.total += r.total;
    if (r.festival) f.festival += r.total;
    if (r.diaFestival > 0) f.diaFestival = r.diaFestival;
  }
  const filas = [...map.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
  for (const f of filas) {
    if (mensual) {
      f.label = fmtMes.format(fechaUTC(`${f.key}-01`));
    } else if (esFestival && f.diaFestival > 0) {
      f.label = `Día ${f.diaFestival} · ${formatFechaCorta(f.key)}`;
    } else {
      f.label = `${fmtDiaSemana.format(fechaUTC(f.key))} ${formatFechaCorta(f.key)}`;
    }
  }
  return { mensual, filas };
}

export function rankingProductos(remitos: Remito[]) {
  const map = new Map<string, { producto: string; medida: string; unidades: number; total: number }>();
  for (const r of remitos) {
    for (const it of r.items) {
      const key = `${it.producto}|${it.medida}`.toLowerCase();
      const p = map.get(key) ?? { producto: it.producto, medida: it.medida, unidades: 0, total: 0 };
      p.unidades += it.cantidad;
      p.total += it.subtotal;
      map.set(key, p);
    }
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

export function rankingClientes(remitos: Remito[]) {
  const map = new Map<string, { cliente: string; ciudad: string; remitos: number; total: number }>();
  for (const r of remitos) {
    const key = `${r.cliente}|${r.ciudad}`.toLowerCase();
    const c = map.get(key) ?? { cliente: r.cliente, ciudad: r.ciudad, remitos: 0, total: 0 };
    c.remitos++;
    c.total += r.total;
    map.set(key, c);
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

/* ── Formato ───────────────────────────────────────────────────── */

const fmtMillones1 = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });
const fmtMillones0 = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });

/**
 * Monto corto para pantallas chicas: desde $ 1 M → "$ 6,9 M" (sin decimales
 * desde $ 100 M). Formato propio y no Intl "compact", que cambia según el
 * navegador ("mil", "k", "K"). null si es menor a un millón (va completo).
 */
export function formatMillones(n: number): string | null {
  if (!(Math.abs(n) >= 1_000_000)) return null;
  const m = n / 1_000_000;
  return `$ ${(Math.abs(m) >= 100 ? fmtMillones0 : fmtMillones1).format(m)} M`;
}

/** Porcentajes enteros de a y b sobre a + b, que siempre suman 100. */
export function porcentajes(a: number, b: number): [number, number] {
  const t = a + b;
  if (!(t > 0)) return [0, 0];
  const pa = Math.round((a / t) * 100);
  return [pa, 100 - pa];
}

/* ── CSV ───────────────────────────────────────────────────────── */

const fmtHora = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Argentina/Buenos_Aires",
});

export function horaAR(d: Date): string {
  return fmtHora.format(d);
}

/** CSV (separado por ";" y con BOM, para Excel en español) de los remitos, un ítem por fila. */
export function remitosACSV(remitos: Remito[]): string {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const filas: (string | number)[][] = [
    [
      "Fecha", "Hora", "Remito", "Cliente", "Ciudad", "Celular", "Festival", "Día festival",
      "Producto", "Medida", "Cantidad", "Precio unit", "Subtotal", "Envío remito", "Total remito",
    ],
  ];
  for (const r of [...remitos].reverse()) {
    for (const it of r.items) {
      filas.push([
        formatFechaCorta(r.dia, true), horaAR(r.fecha), r.numero, r.cliente, r.ciudad, r.celular,
        r.festival, r.diaFestival > 0 ? r.diaFestival : "",
        it.producto, it.medida, it.cantidad, it.precioUnit, it.subtotal, r.envio, r.total,
      ]);
    }
  }
  return "\uFEFF" + filas.map((f) => f.map(esc).join(";")).join("\n");
}
