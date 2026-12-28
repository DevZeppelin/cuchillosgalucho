"use client";

import { useState } from "react";
import { useFestival } from "./FestivalProvider";
import { guardarFestivalAction } from "@/app/mayoristas/panelActions";
import {
  claveFamilia,
  etiquetaFestival,
  formatFechaCorta,
  textoEstadoFestival,
  totalDiasFestival,
  validarFestival,
  type FestivalConfig,
} from "@/app/lib/festival";
import { formatARS } from "@/app/lib/whatsapp";
import {
  getRaulPassword,
  guardarRaulPassword,
  olvidarRaulPassword,
} from "@/app/lib/raulAuth";

/** "35" / "35,5" → 35.5; NaN si está vacío o no es un número */
function parsePct(v: string): number {
  const s = v.replace("%", "").replace(",", ".").trim();
  return s === "" ? NaN : Number(s);
}

/**
 * Configuración del modo festival (panel de Raúl): nombre, fechas de inicio
 * y fin, % sobre el precio mayorista general y por familia, y si la web
 * pública también muestra los precios festival. Se guarda en la hoja
 * FESTIVAL del sheet. Montarlo solo cuando está abierto (toma los valores
 * actuales al montarse).
 */
export function FestivalModal({
  onClose,
  categorias,
}: {
  onClose: () => void;
  categorias: string[];
}) {
  const festival = useFestival();
  const actual = festival.config;

  // Familias del catálogo + las que estén en la config y ya no aparezcan
  const familias = (() => {
    const lista = [...categorias];
    const claves = new Set(lista.map(claveFamilia));
    for (const f of Object.keys(actual.familias)) {
      if (!claves.has(claveFamilia(f))) lista.push(f);
    }
    return lista;
  })();

  const [nombre, setNombre] = useState(actual.nombre);
  const [inicio, setInicio] = useState(actual.inicio || festival.hoy);
  const [fin, setFin] = useState(actual.fin);
  const [pctGeneral, setPctGeneral] = useState(String(actual.pctGeneral));
  const [pctFamilias, setPctFamilias] = useState<Record<string, string>>(() => {
    const m: Record<string, string> = {};
    for (const fam of familias) {
      const k = claveFamilia(fam);
      const entry = Object.entries(actual.familias).find(([f]) => claveFamilia(f) === k);
      m[fam] = entry ? String(entry[1]) : "";
    }
    return m;
  });
  const [preciosPublicos, setPreciosPublicos] = useState(actual.preciosPublicos);

  const [pwdGuardada, setPwdGuardada] = useState(getRaulPassword);
  const [pwdInput, setPwdInput] = useState("");
  const pedirPassword = pwdGuardada === "";

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const armarConfig = (habilitado: boolean): FestivalConfig | string => {
    const general = parsePct(pctGeneral);
    if (!Number.isFinite(general) || general < 0 || general > 500) {
      return "El % general tiene que ser un número entre 0 y 500";
    }
    const fams: Record<string, number> = {};
    for (const [fam, v] of Object.entries(pctFamilias)) {
      if (v.trim() === "") continue;
      const pct = parsePct(v);
      if (!Number.isFinite(pct) || pct < 0 || pct > 500) {
        return `El % de ${fam} tiene que ser un número entre 0 y 500`;
      }
      fams[fam] = pct;
    }
    return {
      habilitado,
      nombre: nombre.trim(),
      inicio,
      fin,
      pctGeneral: general,
      familias: fams,
      preciosPublicos,
    };
  };

  const guardar = async (habilitado: boolean) => {
    setError(null);
    setOk(null);
    const cfg = armarConfig(habilitado);
    if (typeof cfg === "string") return setError(cfg);
    if (habilitado) {
      const err = validarFestival(cfg);
      if (err) return setError(err);
    }

    setLoading(true);
    try {
      const password = (pedirPassword ? pwdInput : pwdGuardada).trim().toLowerCase();
      const res = await guardarFestivalAction(password, cfg);
      if (!res.ok || !res.config) {
        if (res.error === "Contraseña incorrecta" && !pedirPassword) {
          olvidarRaulPassword();
          setPwdGuardada("");
        }
        setError(res.error ?? "No se pudo guardar el festival");
        return;
      }
      if (pedirPassword) {
        guardarRaulPassword(password);
        setPwdGuardada(password);
        setPwdInput("");
      }
      festival.setConfig(res.config);
      setOk(
        habilitado
          ? `Guardado. ${textoEstadoFestival(res.config, festival.hoy)}.`
          : "Modo festival apagado. Todo vuelve a los precios normales.",
      );
    } catch {
      setError("No se pudo guardar el festival. Intentá de nuevo.");
    } finally {
      setLoading(false);
    }
  };

  const preview = (() => {
    const cfg = armarConfig(true);
    if (typeof cfg === "string" || !cfg.inicio || !cfg.fin || cfg.fin < cfg.inicio) return null;
    return {
      dias: totalDiasFestival(cfg),
      ejemplo: Math.round(10000 * (1 + cfg.pctGeneral / 100)),
      pct: cfg.pctGeneral,
    };
  })();

  const inputClass =
    "mt-2 w-full bg-stone-50 dark:bg-steel-950/70 border border-stone-300 dark:border-steel-700 focus:border-copper-500 focus:ring-2 focus:ring-copper-500/30 outline-none rounded-md px-4 py-3 text-stone-900 dark:text-steel-50 placeholder:text-stone-400 dark:placeholder:text-steel-600 transition-all";
  const labelClass = "text-xs uppercase tracking-widest text-stone-500 dark:text-steel-300";

  const estadoColor =
    festival.estado === "activo"
      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
      : festival.estado === "programado"
        ? "border-copper-400/50 bg-copper-500/10 text-copper-700 dark:text-copper-300"
        : "border-stone-300 dark:border-steel-700 bg-stone-100 dark:bg-steel-800 text-stone-500 dark:text-steel-300";

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div
        onClick={onClose}
        className="absolute inset-0 bg-black/60 dark:bg-steel-950/85 backdrop-blur-sm animate-fade-in"
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-label="Modo festival"
        className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-steel-900 border border-stone-200 dark:border-steel-700 shadow-2xl p-6 md:p-8 animate-fade-in"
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

        <p className="text-xs uppercase tracking-[0.3em] text-copper-500 dark:text-copper-400 mb-2">
          Panel de Raúl
        </p>
        <h2 className="font-display text-2xl text-stone-900 dark:text-steel-50">Modo festival</h2>
        <div className={`mt-3 inline-block rounded-md border px-3 py-1.5 text-xs font-medium ${estadoColor}`}>
          {textoEstadoFestival(actual, festival.hoy)}
        </div>
        <p className="mt-3 text-sm text-stone-500 dark:text-steel-300">
          Entre las fechas elegidas los precios pasan a ser el precio mayorista
          más el % de cada familia, y los remitos se hacen en modo venta rápida.
          Al pasar la fecha de fin todo vuelve solo a la normalidad.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            guardar(true);
          }}
          className="mt-6 space-y-5"
        >
          {pedirPassword && (
            <label className="block">
              <span className={labelClass}>Contraseña</span>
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

          <label className="block">
            <span className={labelClass}>Nombre del festival</span>
            <input
              type="text"
              value={nombre}
              placeholder="Jesús María"
              onChange={(e) => setNombre(e.target.value)}
              className={inputClass}
            />
            <span className="mt-1 block text-xs text-stone-400 dark:text-steel-400">
              Los remitos salen como &ldquo;{etiquetaFestival(nombre || "Jesús María", 1)}&rdquo;, &ldquo;Día 2&rdquo;…
            </span>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className={labelClass}>Desde</span>
              <input
                type="date"
                value={inicio}
                onChange={(e) => setInicio(e.target.value)}
                className={inputClass}
              />
            </label>
            <label className="block">
              <span className={labelClass}>Hasta</span>
              <input
                type="date"
                value={fin}
                min={inicio || undefined}
                onChange={(e) => setFin(e.target.value)}
                className={inputClass}
              />
            </label>
          </div>

          <label className="block">
            <span className={labelClass}>% sobre precio mayorista (general)</span>
            <input
              type="text"
              inputMode="decimal"
              value={pctGeneral}
              placeholder="40"
              onChange={(e) => setPctGeneral(e.target.value)}
              className={inputClass}
            />
            <span className="mt-1 block text-xs text-stone-400 dark:text-steel-400">
              Para todas las familias que no tengan un % propio abajo.
            </span>
          </label>

          <div>
            <p className={labelClass}>% por familia (opcional)</p>
            <p className="mt-1 text-xs text-stone-400 dark:text-steel-400">
              Vacío = usa el % general.
            </p>
            <ul className="mt-3 divide-y divide-stone-200 dark:divide-steel-800 rounded-lg border border-stone-200 dark:border-steel-800">
              {familias.map((fam) => (
                <li key={fam} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="text-sm text-stone-700 dark:text-steel-200 min-w-0 truncate">{fam}</span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label={`% para ${fam}`}
                      value={pctFamilias[fam] ?? ""}
                      placeholder={pctGeneral || "—"}
                      onChange={(e) =>
                        setPctFamilias((m) => ({ ...m, [fam]: e.target.value }))
                      }
                      className="w-20 bg-stone-50 dark:bg-steel-950/70 border border-stone-300 dark:border-steel-700 focus:border-copper-500 outline-none rounded-md px-2 py-1.5 text-right text-stone-900 dark:text-steel-50 placeholder:text-stone-400 dark:placeholder:text-steel-600"
                    />
                    <span className="text-sm text-stone-400 dark:text-steel-400">%</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={preciosPublicos}
              onChange={(e) => setPreciosPublicos(e.target.checked)}
              className="mt-1 h-4 w-4 accent-copper-500"
            />
            <span className="text-sm text-stone-600 dark:text-steel-300">
              Mostrar los precios festival también en la web pública
              <span className="block text-xs text-stone-400 dark:text-steel-400">
                Si lo destildás, los precios festival solo se usan en tus remitos.
                Los mayoristas siempre ven su precio mayorista.
              </span>
            </span>
          </label>

          {preview && (
            <div className="rounded-lg bg-stone-50 dark:bg-steel-800/60 border border-stone-200 dark:border-steel-700 px-4 py-3 text-sm text-stone-600 dark:text-steel-300">
              Del {formatFechaCorta(inicio)} al {formatFechaCorta(fin)} · {preview.dias}{" "}
              {preview.dias === 1 ? "día" : "días"}. Ej.: un producto de mayorista{" "}
              {formatARS(10000)} con {preview.pct}% sale {formatARS(preview.ejemplo)}.
            </div>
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
            type="submit"
            disabled={loading}
            className="w-full bg-copper-500 hover:bg-copper-400 disabled:opacity-60 disabled:cursor-not-allowed text-steel-950 font-semibold uppercase tracking-widest text-sm py-3.5 rounded-md transition-all hover:scale-[1.01] active:scale-[0.99]"
          >
            {loading ? "Guardando…" : actual.habilitado ? "Guardar cambios" : "Activar modo festival"}
          </button>

          {actual.habilitado && (
            <button
              type="button"
              disabled={loading}
              onClick={() => guardar(false)}
              className="w-full border border-stone-300 dark:border-steel-700 text-stone-600 dark:text-steel-300 hover:border-red-400 hover:text-red-500 disabled:opacity-60 font-medium py-3 rounded-md transition-all"
            >
              Apagar modo festival ahora
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="w-full text-xs text-stone-400 dark:text-steel-400 hover:text-stone-600 dark:hover:text-steel-200 transition-colors py-1"
          >
            Cerrar
          </button>
        </form>
      </div>
    </div>
  );
}
