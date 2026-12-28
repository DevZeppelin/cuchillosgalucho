"use client";

import { useState } from "react";
import {
  actualizarDolarAction,
  guardarMarkupAction,
  type ConfigPrecios,
} from "@/app/mayoristas/panelActions";
import { formatARS } from "@/app/lib/whatsapp";
import {
  getRaulPassword,
  guardarRaulPassword,
  olvidarRaulPassword,
} from "@/app/lib/raulAuth";

const fmtFechaHora = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Argentina/Buenos_Aires",
});

function fechaHora(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : fmtFechaHora.format(d);
}

function haceCuanto(iso: string, ahora: number): string {
  const ms = ahora - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "";
  const min = Math.max(0, Math.round(ms / 60_000));
  if (min < 60) return min <= 1 ? "recién" : `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} días`;
}

// El activador corre una vez por día: más de 36 h sin actualizar es raro
const DOLAR_VIEJO_MS = 36 * 60 * 60 * 1000;

export type EstadoDolar = "ok" | "viejo" | "error" | "sinRegistro" | "sinDato";

/** Estado del dólar en una línea, para la tarjeta del panel. */
export function resumenDolar(p: ConfigPrecios, ahora: number): { estado: EstadoDolar; texto: string } {
  if (p.dolar == null) return { estado: "sinDato", texto: "Sin dato de dólar en COSTOS!M2" };
  const valor = formatARS(p.dolar);
  const fallo =
    p.dolarError && (!p.dolarActualizado || p.dolarErrorFecha > p.dolarActualizado);
  if (fallo) return { estado: "error", texto: `${valor} · falló la última actualización` };
  if (!p.dolarActualizado) return { estado: "sinRegistro", texto: `${valor} · sin registro de actualización` };
  const viejo = ahora - new Date(p.dolarActualizado).getTime() > DOLAR_VIEJO_MS;
  return {
    estado: viejo ? "viejo" : "ok",
    texto: `${valor} · actualizado ${haceCuanto(p.dolarActualizado, ahora)}`,
  };
}

/**
 * Panel de Raúl: ver y cambiar el % de ganancia minorista (COSTOS!M5) y ver
 * el dólar que usa el Sheet (COSTOS!M2), cuándo se actualizó y actualizarlo
 * en el momento. Montarlo solo cuando está abierto.
 */
export function PreciosModal({
  precios,
  onClose,
  onCambio,
}: {
  precios: ConfigPrecios | null;
  onClose: () => void;
  onCambio: (p: ConfigPrecios) => void;
}) {
  const [pwdGuardada, setPwdGuardada] = useState(getRaulPassword);
  const [pwdInput, setPwdInput] = useState("");
  const pedirPassword = pwdGuardada === "";

  const [pct, setPct] = useState(precios ? String(precios.markupPct) : "");
  const [confirmar, setConfirmar] = useState(false);
  const [cargando, setCargando] = useState<"markup" | "dolar" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [ahora] = useState(() => Date.now());

  const pctNum = Number(pct.replace("%", "").replace(",", ".").trim());
  const pctValido = Number.isFinite(pctNum) && pctNum > 0 && pctNum <= 500;
  const cambio = precios != null && pctValido && pctNum !== precios.markupPct;

  const password = () => (pedirPassword ? pwdInput : pwdGuardada).trim().toLowerCase();

  const despues = (res: { ok: boolean; error?: string; precios?: ConfigPrecios | null }) => {
    if (res.error === "Contraseña incorrecta" && !pedirPassword) {
      olvidarRaulPassword();
      setPwdGuardada("");
    } else if (res.ok && pedirPassword) {
      guardarRaulPassword(password());
      setPwdGuardada(password());
      setPwdInput("");
    }
    if (res.precios) onCambio(res.precios);
  };

  const guardarPct = async () => {
    setError(null);
    setOk(null);
    if (!pctValido) return setError("El % tiene que ser un número entre 1 y 500");
    setCargando("markup");
    try {
      const res = await guardarMarkupAction(password(), pctNum);
      despues(res);
      if (!res.ok) return setError(res.error ?? "No se pudo guardar el %");
      setOk(`Listo: ahora el precio público es el mayorista + ${pctNum}%. La web se actualiza en segundos.`);
      setConfirmar(false);
    } catch {
      setError("No se pudo guardar el %. Intentá de nuevo.");
    } finally {
      setCargando(null);
    }
  };

  const actualizarDolar = async () => {
    setError(null);
    setOk(null);
    setCargando("dolar");
    try {
      const res = await actualizarDolarAction(password());
      despues(res);
      if (!res.ok) return setError(res.error ?? "No se pudo actualizar el dólar");
      setOk(
        res.precios?.dolar
          ? `Dólar actualizado: ${formatARS(res.precios.dolar)}. Los precios del catálogo se recalculan solos.`
          : "Dólar actualizado.",
      );
    } catch {
      setError("No se pudo actualizar el dólar. Intentá de nuevo.");
    } finally {
      setCargando(null);
    }
  };

  const inputClass =
    "mt-2 w-full bg-stone-50 dark:bg-steel-950/70 border border-stone-300 dark:border-steel-700 focus:border-copper-500 focus:ring-2 focus:ring-copper-500/30 outline-none rounded-md px-4 py-3 text-stone-900 dark:text-steel-50 placeholder:text-stone-400 dark:placeholder:text-steel-600 transition-all";
  const labelClass = "text-xs uppercase tracking-widest text-stone-500 dark:text-steel-300";
  const seccion = "rounded-xl border border-stone-200 dark:border-steel-800 p-4 space-y-3";
  const boton =
    "w-full bg-copper-500 hover:bg-copper-400 disabled:opacity-60 disabled:cursor-not-allowed text-steel-950 font-semibold uppercase tracking-widest text-xs py-3 rounded-md transition-all";
  const aviso = "rounded-md border px-3 py-2 text-xs";

  const dolar = precios ? resumenDolar(precios, ahora) : null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div
        onClick={onClose}
        className="absolute inset-0 bg-black/60 dark:bg-steel-950/85 backdrop-blur-sm animate-fade-in"
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-label="Precios y dólar"
        className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-steel-900 border border-stone-200 dark:border-steel-700 shadow-2xl p-6 md:p-8 animate-fade-in space-y-5"
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-stone-400 dark:text-steel-300 hover:text-copper-500 transition-colors p-2 -m-2"
          aria-label="Cerrar"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <path d="M6 6l12 12M18 6l-12 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>

        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-copper-500 dark:text-copper-400 mb-2">
            Panel de Raúl
          </p>
          <h2 className="font-display text-2xl text-stone-900 dark:text-steel-50">Precios y dólar</h2>
        </div>

        {!precios ? (
          <p className="text-sm text-red-500 dark:text-red-300">
            No se pudieron leer los precios del Google Sheet. Cerrá y probá de nuevo en un rato.
          </p>
        ) : (
          <>
            {pedirPassword && (
              <label className="block">
                <span className={labelClass}>Tu contraseña</span>
                <input
                  type="password"
                  value={pwdInput}
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  onChange={(e) => setPwdInput(e.target.value)}
                  className={inputClass}
                />
                <span className="mt-1 block text-xs text-stone-400 dark:text-steel-400">
                  Se pide una sola vez en este dispositivo.
                </span>
              </label>
            )}

            {/* % minorista */}
            <div className={seccion}>
              <h3 className="font-display text-xl text-stone-900 dark:text-steel-50">Ganancia minorista</h3>
              <p className="text-sm text-stone-600 dark:text-steel-300">
                Hoy el precio público es el <strong>precio mayorista + {precios.markupPct}%</strong>.
              </p>
              <label className="block">
                <span className={labelClass}>Nuevo % sobre el precio mayorista</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={pct}
                  onChange={(e) => {
                    setPct(e.target.value);
                    setConfirmar(false);
                  }}
                  className={inputClass}
                />
              </label>
              {pctValido && (
                <p className="text-xs text-stone-500 dark:text-steel-400">
                  Ej.: un producto de mayorista {formatARS(10000)} queda a{" "}
                  {formatARS(Math.round(10000 * (1 + pctNum / 100)))} para el público.
                </p>
              )}
              <p className="text-xs text-stone-400 dark:text-steel-400">
                Cambia los precios de la web pública. No cambia el precio mayorista, las
                piedras (tienen su % propio) ni los precios del modo festival.
              </p>
              {confirmar ? (
                <div className="flex gap-2">
                  <button onClick={guardarPct} disabled={cargando !== null} className={boton}>
                    {cargando === "markup" ? "Guardando…" : `Sí, pasar de ${precios.markupPct}% a ${pctNum}%`}
                  </button>
                  <button
                    onClick={() => setConfirmar(false)}
                    className="shrink-0 rounded-md border border-stone-300 dark:border-steel-700 px-4 text-xs uppercase tracking-widest text-stone-500 dark:text-steel-300"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button onClick={() => setConfirmar(true)} disabled={!cambio || cargando !== null} className={boton}>
                  Cambiar %
                </button>
              )}
            </div>

            {/* Dólar */}
            <div className={seccion}>
              <h3 className="font-display text-xl text-stone-900 dark:text-steel-50">Dólar</h3>
              <p className="text-sm text-stone-600 dark:text-steel-300">
                Dólar oficial (venta) que usa el Sheet:{" "}
                <strong>{precios.dolar != null ? formatARS(precios.dolar) : "sin dato"}</strong>
              </p>
              {precios.dolarActualizado && (
                <p className="text-xs text-stone-500 dark:text-steel-400">
                  Actualizado el {fechaHora(precios.dolarActualizado)} (
                  {haceCuanto(precios.dolarActualizado, ahora)})
                  {precios.dolarCotizacionFecha
                    ? ` · cotización del ${fechaHora(precios.dolarCotizacionFecha)}`
                    : ""}
                </p>
              )}
              {dolar?.estado === "error" && (
                <div className={`${aviso} border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-300`}>
                  El último intento ({fechaHora(precios.dolarErrorFecha)}) falló: {precios.dolarError}. Se
                  sigue usando el último valor bueno.
                </div>
              )}
              {dolar?.estado === "viejo" && (
                <div className={`${aviso} border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300`}>
                  Hace más de un día que no se actualiza: puede que el activador diario de
                  &ldquo;actualizarDolar&rdquo; en Apps Script no esté corriendo.
                </div>
              )}
              {dolar?.estado === "sinRegistro" && (
                <div className={`${aviso} border-stone-300 dark:border-steel-700 text-stone-500 dark:text-steel-300`}>
                  Todavía no hay registro de cuándo se actualizó. Aparece después de la
                  próxima actualización automática, o tocando el botón de abajo.
                </div>
              )}
              <p className="text-xs text-stone-400 dark:text-steel-400">
                Se actualiza solo una vez por día. Al cambiar el dólar cambian los precios
                en pesos de todo el catálogo.
              </p>
              <button onClick={actualizarDolar} disabled={cargando !== null} className={boton}>
                {cargando === "dolar" ? "Actualizando…" : "Actualizar dólar ahora"}
              </button>
            </div>
          </>
        )}

        {error && (
          <div className="rounded-md border border-red-500/40 bg-red-500/10 text-red-500 dark:text-red-300 text-sm px-3 py-2 animate-fade-in">
            {error}
          </div>
        )}
        {ok && (
          <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 text-sm px-3 py-2 animate-fade-in">
            ✓ {ok}
          </div>
        )}

        <button
          onClick={onClose}
          className="w-full text-xs text-stone-400 dark:text-steel-400 hover:text-stone-600 dark:hover:text-steel-200 transition-colors py-1"
        >
          Cerrar
        </button>
      </div>
    </div>
  );
}
