"use server";

import { updateTag } from "next/cache";
import { FESTIVAL_TAG, getFestivalConfig } from "@/app/lib/catalogo";
import {
  normalizarFestival,
  validarFestival,
  type FestivalConfig,
} from "@/app/lib/festival";
import { errorAppsScript, PASSWORD_ACCESOS, passwordOk, postAppsScript } from "@/app/lib/raulServer";

/* ── Modo festival ─────────────────────────────────────────────── */

/** Config del festival recién leída del sheet (sin cache). */
export async function obtenerFestivalAction(): Promise<FestivalConfig> {
  return getFestivalConfig({ fresh: true });
}

export interface GuardarFestivalResult {
  ok: boolean;
  error?: string;
  config?: FestivalConfig;
}

/**
 * Guarda la config del festival en la hoja FESTIVAL. Protegido por la
 * contraseña de Raúl. Invalida la cache para que la web la tome al instante.
 */
export async function guardarFestivalAction(
  password: string,
  config: FestivalConfig,
): Promise<GuardarFestivalResult> {
  if (!passwordOk(password)) return { ok: false, error: "Contraseña incorrecta" };

  const cfg = normalizarFestival(config);
  if (cfg.habilitado) {
    const err = validarFestival(cfg);
    if (err) return { ok: false, error: err };
  }

  try {
    const data = await postAppsScript<{ ok?: boolean; error?: string; config?: unknown }>({
      accion: "festival_guardar",
      password: PASSWORD_ACCESOS,
      config: cfg,
    });
    if (!data?.ok) {
      return { ok: false, error: errorAppsScript(data?.error, "El Apps Script rechazó la config") };
    }
    updateTag(FESTIVAL_TAG);
    return { ok: true, config: data.config ? normalizarFestival(data.config) : cfg };
  } catch (err) {
    console.error("[festival] Error al guardar la config:", err);
    return { ok: false, error: "No se pudo guardar el festival en el sheet" };
  }
}

/* ── Estadísticas de ventas ────────────────────────────────────── */

/** Una fila de la hoja VENTAS (un ítem de un remito). */
export interface VentaFila {
  fecha: string;        // ISO
  remito: string;
  vendedor: string;
  cliente: string;
  ciudad: string;
  celular: string;
  producto: string;
  medida: string;
  cantidad: number;
  precioUnit: number;
  subtotal: number;
  totalRemito: number;  // productos + envío (repetido en cada ítem del remito)
  envio: number;        // repetido en cada ítem del remito
  festival: string;
  diaFestival: number;
}

export interface ListarVentasResult {
  ok: boolean;
  error?: string;
  ventas?: VentaFila[];
}

/** Todas las filas de VENTAS, para el panel de estadísticas de Raúl. */
export async function listarVentasAction(password: string): Promise<ListarVentasResult> {
  if (!passwordOk(password)) return { ok: false, error: "Contraseña incorrecta" };

  try {
    const data = await postAppsScript<{ ok?: boolean; error?: string; ventas?: unknown[] }>({
      accion: "ventas_listar",
      password: PASSWORD_ACCESOS,
    });
    if (!data?.ok || !Array.isArray(data.ventas)) {
      return { ok: false, error: errorAppsScript(data?.error, "No se pudieron leer las ventas") };
    }

    const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    const str = (v: unknown) => String(v ?? "").trim();
    const ventas: VentaFila[] = data.ventas
      .filter((v): v is Record<string, unknown> => !!v && typeof v === "object")
      .map((v) => ({
        fecha: str(v.fecha),
        remito: str(v.remito),
        vendedor: str(v.vendedor),
        cliente: str(v.cliente),
        ciudad: str(v.ciudad),
        celular: str(v.celular),
        producto: str(v.producto),
        medida: str(v.medida),
        cantidad: num(v.cantidad),
        precioUnit: num(v.precioUnit),
        subtotal: num(v.subtotal),
        totalRemito: num(v.totalRemito),
        envio: num(v.envio),
        festival: str(v.festival),
        diaFestival: num(v.diaFestival),
      }))
      .filter((v) => v.fecha !== "" && !Number.isNaN(new Date(v.fecha).getTime()));

    return { ok: true, ventas };
  } catch (err) {
    console.error("[ventas] Error al listar ventas:", err);
    return { ok: false, error: "No se pudieron leer las ventas del sheet" };
  }
}
