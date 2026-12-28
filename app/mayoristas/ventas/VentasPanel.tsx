"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useCart } from "@/app/components/CartProvider";
import { listarVentasAction, type VentaFila } from "../panelActions";
import {
  getRaulPassword,
  guardarRaulPassword,
  olvidarRaulPassword,
} from "@/app/lib/raulAuth";
import { diasEntre, etiquetaFestival, fechaAR, formatFechaCorta } from "@/app/lib/festival";
import { descargarBlob } from "@/app/lib/remitoImagen";
import { formatARS } from "@/app/lib/whatsapp";

/* ── Datos ─────────────────────────────────────────────────────── */

/** Un remito = las filas de VENTAS con el mismo Nº y la misma fecha/hora. */
interface Remito {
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

function agruparRemitos(ventas: VentaFila[]): Remito[] {
  const map = new Map<string, Remito>();
  for (const v of ventas) {
    // Nº + fecha exacta: los remitos viejos (Nº con hora y minuto) pueden repetir Nº
    const key = `${v.remito}|${v.fecha}`;
    let r = map.get(key);
    if (!r) {
      const fecha = new Date(v.fecha);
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

type Preset = "hoy" | "ayer" | "7d" | "30d" | "mes" | "mesAnt" | "todo" | "custom";

const PRESETS: { id: Preset; label: string }[] = [
  { id: "hoy", label: "Hoy" },
  { id: "ayer", label: "Ayer" },
  { id: "7d", label: "7 días" },
  { id: "30d", label: "30 días" },
  { id: "mes", label: "Este mes" },
  { id: "mesAnt", label: "Mes anterior" },
  { id: "todo", label: "Todo" },
  { id: "custom", label: "Elegir fechas" },
];

const SIN_LIMITE_DESDE = "0000-01-01";
const SIN_LIMITE_HASTA = "9999-12-31";

function shiftFecha(s: string, dias: number): string {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10);
}

function rangoDe(p: Preset, hoy: string, desde: string, hasta: string): [string, string] {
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

function fechaUTC(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
const fmtDiaSemana = new Intl.DateTimeFormat("es-AR", { weekday: "short", timeZone: "UTC" });
const fmtMes = new Intl.DateTimeFormat("es-AR", { month: "short", year: "numeric", timeZone: "UTC" });
const fmtHora = new Intl.DateTimeFormat("es-AR", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Argentina/Buenos_Aires",
});

/* ── Origen (festival o ventas normales) ───────────────────────── */

const ORIGEN_TODAS = "";
const ORIGEN_NORMAL = "__normal__";

/* ── CSV ───────────────────────────────────────────────────────── */

function descargarCSV(remitos: Remito[], nombre: string) {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const filas = [
    [
      "Fecha", "Hora", "Remito", "Cliente", "Ciudad", "Celular", "Festival", "Día festival",
      "Producto", "Medida", "Cantidad", "Precio unit", "Subtotal", "Envío remito", "Total remito",
    ],
  ];
  for (const r of [...remitos].reverse()) {
    for (const it of r.items) {
      filas.push([
        formatFechaCorta(r.dia, true),
        fmtHora.format(r.fecha),
        r.numero,
        r.cliente,
        r.ciudad,
        r.celular,
        r.festival,
        r.diaFestival > 0 ? String(r.diaFestival) : "",
        it.producto,
        it.medida,
        String(it.cantidad),
        String(it.precioUnit),
        String(it.subtotal),
        String(r.envio),
        String(r.total),
      ]);
    }
  }
  // ";" y BOM: Excel en español lo abre bien, con acentos y columnas separadas
  const csv = "\uFEFF" + filas.map((f) => f.map(esc).join(";")).join("\n");
  descargarBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), nombre);
}

/* ── Componente ────────────────────────────────────────────────── */

/**
 * Panel de estadísticas de Raúl (/mayoristas/ventas): lee la hoja VENTAS y
 * muestra totales, ventas por día (o por mes en rangos largos), productos,
 * clientes y el detalle de cada remito, filtrando por fecha o rango y por
 * festival. Todo se calcula en el navegador a partir de las filas de VENTAS.
 */
export function VentasPanel() {
  const { hydrated, isRaul } = useCart();

  // Contraseña guardada en este dispositivo ("" = hay que pedirla). Leerla
  // en el estado inicial no rompe la hidratación: hasta que el carrito hidrata
  // (hydrated) se muestra "Cargando…" igual en servidor y cliente.
  const [pwd, setPwd] = useState(() => getRaulPassword());
  const [pwdInput, setPwdInput] = useState("");
  const [ventas, setVentas] = useState<VentaFila[] | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [actualizando, setActualizando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [hoy, setHoy] = useState(() => fechaAR());
  const [preset, setPreset] = useState<Preset>("mes");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [origen, setOrigen] = useState(ORIGEN_TODAS);
  const [verTodosProductos, setVerTodosProductos] = useState(false);
  const [verTodosClientes, setVerTodosClientes] = useState(false);
  const [remitosVisibles, setRemitosVisibles] = useState(25);

  // Leer VENTAS del sheet (al entrar y con "Actualizar")
  useEffect(() => {
    if (!hydrated || !isRaul || !pwd) return;
    let cancelado = false;
    listarVentasAction(pwd)
      .then((res) => {
        if (cancelado) return;
        if (!res.ok || !res.ventas) {
          if (res.error === "Contraseña incorrecta") {
            olvidarRaulPassword();
            setPwd("");
          }
          setError(res.error ?? "No se pudieron leer las ventas");
          return;
        }
        guardarRaulPassword(pwd);
        setVentas(res.ventas);
        setError(null);
        setHoy(fechaAR());
      })
      .catch(() => {
        if (!cancelado) setError("No se pudieron leer las ventas. Revisá la conexión.");
      })
      .finally(() => {
        if (!cancelado) setActualizando(false);
      });
    return () => {
      cancelado = true;
    };
  }, [hydrated, isRaul, pwd, recarga]);

  const actualizar = () => {
    setActualizando(true);
    setRecarga((n) => n + 1);
  };
  const cargando = actualizando || (ventas === null && !error && !!pwd);

  const remitos = useMemo(() => (ventas ? agruparRemitos(ventas) : []), [ventas]);

  const festivales = useMemo(() => {
    const set = new Set<string>();
    for (const r of remitos) if (r.festival) set.add(r.festival);
    return [...set];
  }, [remitos]);

  const [rDesde, rHasta] = rangoDe(preset, hoy, desde, hasta);

  const filtrados = useMemo(
    () =>
      remitos.filter((r) => {
        if (r.dia < rDesde || r.dia > rHasta) return false;
        if (origen === ORIGEN_NORMAL) return !r.festival;
        if (origen !== ORIGEN_TODAS) return r.festival === origen;
        return true;
      }),
    [remitos, rDesde, rHasta, origen],
  );

  const kpis = useMemo(() => {
    let total = 0;
    let unidades = 0;
    let envios = 0;
    let conEnvio = 0;
    for (const r of filtrados) {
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
      remitos: filtrados.length,
      ticket: filtrados.length ? Math.round(total / filtrados.length) : 0,
    };
  }, [filtrados]);

  // Ventas por día (o por mes si el período supera ~2 meses)
  const porPeriodo = useMemo(() => {
    if (filtrados.length === 0) return { mensual: false, filas: [] as FilaPeriodo[] };
    const dias = filtrados.map((r) => r.dia).sort();
    const minDia = dias[0];
    const maxDia = dias[dias.length - 1];
    const acotado = rDesde !== SIN_LIMITE_DESDE && rHasta !== SIN_LIMITE_HASTA;
    const inicio = acotado ? rDesde : minDia;
    const fin = acotado ? (rHasta < hoy ? rHasta : hoy < minDia ? maxDia : hoy) : maxDia;
    const mensual = diasEntre(inicio, fin) > 62;
    const esFestival = origen !== ORIGEN_TODAS && origen !== ORIGEN_NORMAL;

    const map = new Map<string, FilaPeriodo>();
    const fila = (key: string): FilaPeriodo => {
      let f = map.get(key);
      if (!f) {
        f = { key, label: "", remitos: 0, unidades: 0, envio: 0, total: 0, diaFestival: 0 };
        map.set(key, f);
      }
      return f;
    };
    // Días sin ventas también aparecen (en cero) dentro del rango
    if (!mensual) {
      for (let d = inicio; d <= fin; d = shiftFecha(d, 1)) fila(d);
    }
    for (const r of filtrados) {
      const f = fila(mensual ? r.dia.slice(0, 7) : r.dia);
      f.remitos++;
      f.unidades += r.unidades;
      f.envio += r.envio;
      f.total += r.total;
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
  }, [filtrados, rDesde, rHasta, hoy, origen]);

  const productos = useMemo(() => {
    const map = new Map<string, { producto: string; medida: string; unidades: number; total: number }>();
    for (const r of filtrados) {
      for (const it of r.items) {
        const key = `${it.producto}|${it.medida}`.toLowerCase();
        const p = map.get(key) ?? { producto: it.producto, medida: it.medida, unidades: 0, total: 0 };
        p.unidades += it.cantidad;
        p.total += it.subtotal;
        map.set(key, p);
      }
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [filtrados]);

  const clientes = useMemo(() => {
    const map = new Map<string, { cliente: string; ciudad: string; remitos: number; total: number }>();
    for (const r of filtrados) {
      const key = `${r.cliente}|${r.ciudad}`.toLowerCase();
      const c = map.get(key) ?? { cliente: r.cliente, ciudad: r.ciudad, remitos: 0, total: 0 };
      c.remitos++;
      c.total += r.total;
      map.set(key, c);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [filtrados]);

  /* ── Estados previos al dashboard ── */

  const caja =
    "max-w-md mx-auto rounded-2xl border border-stone-200 dark:border-steel-800 bg-white dark:bg-steel-900 p-8 text-center";

  if (!hydrated) {
    return <p className="text-center text-sm text-stone-500 dark:text-steel-300">Cargando…</p>;
  }

  if (!isRaul) {
    return (
      <div className={caja}>
        <h1 className="font-display text-3xl text-stone-900 dark:text-steel-50">Panel de Raúl</h1>
        <p className="mt-3 text-sm text-stone-500 dark:text-steel-300">
          Las estadísticas de ventas son solo para Raúl. Ingresá con tu celular en Mayoristas.
        </p>
        <Link
          href="/mayoristas"
          className="mt-6 inline-flex rounded-md bg-copper-500 hover:bg-copper-400 text-steel-950 font-semibold uppercase tracking-widest text-xs px-5 py-3 transition-all"
        >
          Ir a Mayoristas
        </Link>
      </div>
    );
  }

  if (!pwd) {
    return (
      <form
        className={caja}
        onSubmit={(e) => {
          e.preventDefault();
          const p = pwdInput.trim().toLowerCase();
          if (!p) return;
          setError(null);
          setPwd(p);
        }}
      >
        <h1 className="font-display text-3xl text-stone-900 dark:text-steel-50">Estadísticas de ventas</h1>
        <p className="mt-3 text-sm text-stone-500 dark:text-steel-300">
          Confirmá tu contraseña para ver las ventas. Se pide una sola vez en este dispositivo.
        </p>
        <input
          type="password"
          value={pwdInput}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => setPwdInput(e.target.value)}
          className="mt-5 w-full bg-stone-50 dark:bg-steel-950/70 border border-stone-300 dark:border-steel-700 focus:border-copper-500 outline-none rounded-md px-4 py-3 text-stone-900 dark:text-steel-50"
        />
        {error && <p className="mt-3 text-sm text-red-500 dark:text-red-300">{error}</p>}
        <button
          type="submit"
          className="mt-5 w-full rounded-md bg-copper-500 hover:bg-copper-400 text-steel-950 font-semibold uppercase tracking-widest text-sm py-3.5 transition-all"
        >
          Ver ventas
        </button>
      </form>
    );
  }

  /* ── Dashboard ── */

  const maxPeriodo = Math.max(1, ...porPeriodo.filas.map((f) => f.total));
  const textoRango =
    preset === "todo"
      ? "Todas las ventas registradas"
      : rDesde === rHasta
        ? formatFechaCorta(rDesde, true)
        : `${rDesde === SIN_LIMITE_DESDE ? "…" : formatFechaCorta(rDesde, true)} al ${
            rHasta === SIN_LIMITE_HASTA ? "hoy" : formatFechaCorta(rHasta, true)
          }`;
  const textoOrigen =
    origen === ORIGEN_TODAS
      ? ""
      : origen === ORIGEN_NORMAL
        ? " · sin festival"
        : ` · ${etiquetaFestival(origen, 0)}`;

  const card = "rounded-2xl border border-stone-200 dark:border-steel-800 bg-white dark:bg-steel-900 p-5";
  const h2 = "font-display text-2xl text-stone-900 dark:text-steel-50";
  const chip = (activo: boolean) =>
    [
      "px-3 py-2 rounded-lg text-xs font-semibold uppercase tracking-wide transition-all whitespace-nowrap",
      activo
        ? "bg-copper-500 text-white"
        : "bg-white dark:bg-steel-900 text-stone-600 dark:text-steel-300 border border-stone-200 dark:border-steel-700 hover:border-copper-400/60",
    ].join(" ");
  const th = "py-2 text-[11px] uppercase tracking-widest font-medium text-stone-400 dark:text-steel-400";
  const td = "py-2.5 border-t border-stone-100 dark:border-steel-800";

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.4em] text-copper-500 dark:text-copper-400 mb-2">
            Panel de Raúl
          </p>
          <h1 className="font-display text-4xl md:text-5xl text-stone-900 dark:text-steel-50">
            Estadísticas de ventas
          </h1>
        </div>
        <div className="flex gap-2">
          <Link
            href="/mayoristas"
            className="rounded-md border border-stone-300 dark:border-steel-700 text-stone-600 dark:text-steel-300 hover:border-copper-500 text-xs uppercase tracking-widest px-4 py-2.5 transition-all"
          >
            ‹ Panel
          </Link>
          <button
            onClick={actualizar}
            disabled={cargando}
            className="rounded-md border border-stone-300 dark:border-steel-700 text-stone-600 dark:text-steel-300 hover:border-copper-500 disabled:opacity-60 text-xs uppercase tracking-widest px-4 py-2.5 transition-all"
          >
            {cargando ? "Actualizando…" : "Actualizar"}
          </button>
        </div>
      </div>

      {/* Filtros: arriba de todo, afectan a todo lo de abajo */}
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button key={p.id} onClick={() => setPreset(p.id)} className={chip(preset === p.id)}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {preset === "custom" && (
            <>
              <label className="block">
                <span className="text-[11px] uppercase tracking-widest text-stone-500 dark:text-steel-400">Desde</span>
                <input
                  type="date"
                  value={desde}
                  onChange={(e) => setDesde(e.target.value)}
                  className="mt-1 block bg-white dark:bg-steel-900 border border-stone-300 dark:border-steel-700 focus:border-copper-500 outline-none rounded-md px-3 py-2 text-stone-900 dark:text-steel-50"
                />
              </label>
              <label className="block">
                <span className="text-[11px] uppercase tracking-widest text-stone-500 dark:text-steel-400">Hasta</span>
                <input
                  type="date"
                  value={hasta}
                  min={desde || undefined}
                  onChange={(e) => setHasta(e.target.value)}
                  className="mt-1 block bg-white dark:bg-steel-900 border border-stone-300 dark:border-steel-700 focus:border-copper-500 outline-none rounded-md px-3 py-2 text-stone-900 dark:text-steel-50"
                />
              </label>
            </>
          )}
          <label className="block">
            <span className="text-[11px] uppercase tracking-widest text-stone-500 dark:text-steel-400">Ventas</span>
            <select
              value={origen}
              onChange={(e) => {
                setOrigen(e.target.value);
                // Al elegir un festival, mostrarlo completo (todos sus días)
                if (e.target.value !== ORIGEN_TODAS && e.target.value !== ORIGEN_NORMAL) setPreset("todo");
              }}
              className="mt-1 block bg-white dark:bg-steel-900 border border-stone-300 dark:border-steel-700 focus:border-copper-500 outline-none rounded-md px-3 py-2 text-stone-900 dark:text-steel-50"
            >
              <option value={ORIGEN_TODAS}>Todas</option>
              {festivales.map((f) => (
                <option key={f} value={f}>
                  {etiquetaFestival(f, 0)}
                </option>
              ))}
              <option value={ORIGEN_NORMAL}>Fuera de festival</option>
            </select>
          </label>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-red-500/40 bg-red-500/10 text-red-500 dark:text-red-300 text-sm px-3 py-2">
          {error}
        </div>
      )}

      {ventas === null ? (
        <p className="text-sm text-stone-500 dark:text-steel-300">{cargando ? "Leyendo ventas…" : ""}</p>
      ) : (
        <div className={`space-y-6 transition-opacity ${cargando ? "opacity-60" : ""}`}>
          {/* Totales */}
          <div className="grid gap-4 lg:grid-cols-[1.3fr_2fr]">
            <div className={card}>
              <p className="text-sm text-stone-500 dark:text-steel-300">Total vendido</p>
              <p className="mt-1 font-sans text-5xl font-semibold tracking-tight text-stone-900 dark:text-steel-50">
                {formatARS(kpis.total)}
              </p>
              <p className="mt-2 text-xs text-stone-400 dark:text-steel-400">
                {textoRango}
                {textoOrigen}
                {kpis.envios > 0 ? ` · incluye ${formatARS(kpis.envios)} de envíos` : ""}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <StatTile label="Remitos" value={kpis.remitos.toLocaleString("es-AR")} card={card} />
              <StatTile label="Unidades vendidas" value={kpis.unidades.toLocaleString("es-AR")} card={card} />
              <StatTile label="Ticket promedio" value={formatARS(kpis.ticket)} card={card} />
              <StatTile
                label="Envíos cobrados"
                value={formatARS(kpis.envios)}
                nota={kpis.conEnvio > 0 ? `en ${kpis.conEnvio} remito${kpis.conEnvio !== 1 ? "s" : ""}` : undefined}
                card={card}
              />
            </div>
          </div>

          {filtrados.length === 0 ? (
            <div className={`${card} text-center text-sm text-stone-500 dark:text-steel-300`}>
              No hay ventas en este período.
            </div>
          ) : (
            <>
              {/* Ventas por día / mes */}
              <div className={card}>
                <h2 className={h2}>Ventas por {porPeriodo.mensual ? "mes" : "día"}</h2>
                <ul className="mt-4 space-y-1">
                  {porPeriodo.filas.map((f) => (
                    <li
                      key={f.key}
                      tabIndex={0}
                      aria-label={`${f.label}: ${formatARS(f.total)}, ${f.remitos} remitos, ${f.unidades} unidades`}
                      className="group relative grid grid-cols-[6.5rem_1fr] items-center gap-3 rounded-md px-1 py-1.5 outline-none hover:bg-stone-50 dark:hover:bg-steel-800/60 focus-visible:ring-2 focus-visible:ring-copper-500/40"
                    >
                      <span className="text-xs text-stone-500 dark:text-steel-300 truncate">{f.label}</span>
                      <span className="flex items-center gap-2 min-w-0">
                        {f.total > 0 && (
                          <span
                            aria-hidden
                            className="h-3 shrink-0 rounded-r-[4px] bg-[#b87333] dark:bg-[#c8834a] group-hover:brightness-110 transition-[filter]"
                            style={{ width: `max(2px, calc((100% - 6.5rem) * ${f.total / maxPeriodo}))` }}
                          />
                        )}
                        <span
                          className={`text-xs tabular-nums whitespace-nowrap ${
                            f.total > 0 ? "text-stone-700 dark:text-steel-100" : "text-stone-300 dark:text-steel-600"
                          }`}
                        >
                          {f.total > 0 ? formatARS(f.total) : "—"}
                        </span>
                      </span>
                      {/* Tooltip: el valor primero, después el detalle */}
                      {f.remitos > 0 && (
                        <span className="pointer-events-none absolute right-2 bottom-full z-10 mb-1 hidden group-hover:block group-focus:block rounded-md border border-stone-200 dark:border-steel-700 bg-white dark:bg-steel-950 px-3 py-2 shadow-lg text-left">
                          <span className="block text-sm font-semibold text-stone-900 dark:text-steel-50 tabular-nums">
                            {formatARS(f.total)}
                          </span>
                          <span className="block text-xs text-stone-500 dark:text-steel-300 whitespace-nowrap">
                            {f.label} · {f.remitos} remito{f.remitos !== 1 ? "s" : ""} · {f.unidades} unid.
                            {f.envio > 0 ? ` · envíos ${formatARS(f.envio)}` : ""}
                          </span>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                {/* Productos */}
                <div className={card}>
                  <h2 className={h2}>Productos más vendidos</h2>
                  <table className="mt-3 w-full text-sm">
                    <thead>
                      <tr>
                        <th className={`${th} text-left`}>Producto</th>
                        <th className={`${th} text-right`}>Unid.</th>
                        <th className={`${th} text-right`}>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(verTodosProductos ? productos : productos.slice(0, 10)).map((p) => (
                        <tr key={`${p.producto}|${p.medida}`}>
                          <td className={`${td} pr-2 text-stone-700 dark:text-steel-100`}>
                            {p.producto}
                            {p.medida && !p.producto.toLowerCase().includes(p.medida.toLowerCase()) && (
                              <span className="block text-xs text-stone-400 dark:text-steel-400">{p.medida}</span>
                            )}
                          </td>
                          <td className={`${td} text-right tabular-nums text-stone-600 dark:text-steel-300`}>{p.unidades}</td>
                          <td className={`${td} text-right tabular-nums text-stone-900 dark:text-steel-50 whitespace-nowrap pl-2`}>
                            {formatARS(p.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {productos.length > 10 && (
                    <button
                      onClick={() => setVerTodosProductos((v) => !v)}
                      className="mt-3 text-xs uppercase tracking-widest text-copper-600 dark:text-copper-300 hover:underline"
                    >
                      {verTodosProductos ? "Ver menos" : `Ver los ${productos.length}`}
                    </button>
                  )}
                </div>

                {/* Clientes */}
                <div className={card}>
                  <h2 className={h2}>Clientes</h2>
                  <table className="mt-3 w-full text-sm">
                    <thead>
                      <tr>
                        <th className={`${th} text-left`}>Cliente</th>
                        <th className={`${th} text-right`}>Remitos</th>
                        <th className={`${th} text-right`}>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(verTodosClientes ? clientes : clientes.slice(0, 10)).map((c) => (
                        <tr key={`${c.cliente}|${c.ciudad}`}>
                          <td className={`${td} pr-2 text-stone-700 dark:text-steel-100`}>
                            {c.cliente}
                            {c.ciudad && (
                              <span className="block text-xs text-stone-400 dark:text-steel-400">{c.ciudad}</span>
                            )}
                          </td>
                          <td className={`${td} text-right tabular-nums text-stone-600 dark:text-steel-300`}>{c.remitos}</td>
                          <td className={`${td} text-right tabular-nums text-stone-900 dark:text-steel-50 whitespace-nowrap pl-2`}>
                            {formatARS(c.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {clientes.length > 10 && (
                    <button
                      onClick={() => setVerTodosClientes((v) => !v)}
                      className="mt-3 text-xs uppercase tracking-widest text-copper-600 dark:text-copper-300 hover:underline"
                    >
                      {verTodosClientes ? "Ver menos" : `Ver los ${clientes.length}`}
                    </button>
                  )}
                </div>
              </div>

              {/* Remitos */}
              <div className={card}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className={h2}>Remitos ({filtrados.length})</h2>
                  <button
                    onClick={() => descargarCSV(filtrados, `ventas-${rDesde === SIN_LIMITE_DESDE ? "todo" : rDesde}-${hoy}.csv`)}
                    className="rounded-md border border-stone-300 dark:border-steel-700 text-stone-600 dark:text-steel-300 hover:border-copper-500 text-xs uppercase tracking-widest px-4 py-2.5 transition-all"
                  >
                    Descargar Excel (CSV)
                  </button>
                </div>
                <ul className="mt-3 divide-y divide-stone-100 dark:divide-steel-800">
                  {filtrados.slice(0, remitosVisibles).map((r) => (
                    <li key={r.key}>
                      <details className="group py-2.5">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
                          <span className="min-w-0">
                            <span className="block text-sm text-stone-800 dark:text-steel-100 truncate">{r.cliente}</span>
                            <span className="block text-xs text-stone-400 dark:text-steel-400">
                              {formatFechaCorta(r.dia, true)} {fmtHora.format(r.fecha)} · Nº {r.numero} · {r.unidades} unid.
                              {r.envio > 0 ? ` · envío ${formatARS(r.envio)}` : ""}
                            </span>
                          </span>
                          <span className="flex items-center gap-2 shrink-0">
                            <span className="text-sm font-semibold tabular-nums text-stone-900 dark:text-steel-50">
                              {formatARS(r.total)}
                            </span>
                            <span aria-hidden className="text-stone-400 transition-transform group-open:rotate-90">›</span>
                          </span>
                        </summary>
                        <ul className="mt-2 space-y-1 rounded-md bg-stone-50 dark:bg-steel-800/60 px-3 py-2">
                          {r.items.map((it, i) => (
                            <li key={i} className="flex justify-between gap-3 text-xs text-stone-600 dark:text-steel-300">
                              <span className="min-w-0">
                                {it.cantidad} × {it.producto}
                                {it.medida && !it.producto.toLowerCase().includes(it.medida.toLowerCase()) ? ` (${it.medida})` : ""}
                              </span>
                              <span className="tabular-nums whitespace-nowrap">{formatARS(it.subtotal)}</span>
                            </li>
                          ))}
                          {r.envio > 0 && (
                            <li className="flex justify-between gap-3 text-xs text-stone-600 dark:text-steel-300">
                              <span>Envío</span>
                              <span className="tabular-nums">{formatARS(r.envio)}</span>
                            </li>
                          )}
                          {(r.ciudad || r.celular) && (
                            <li className="pt-1 text-xs text-stone-400 dark:text-steel-400">
                              {[r.ciudad, r.celular && `Cel: ${r.celular}`].filter(Boolean).join(" · ")}
                            </li>
                          )}
                        </ul>
                      </details>
                    </li>
                  ))}
                </ul>
                {filtrados.length > remitosVisibles && (
                  <button
                    onClick={() => setRemitosVisibles((n) => n + 50)}
                    className="mt-3 text-xs uppercase tracking-widest text-copper-600 dark:text-copper-300 hover:underline"
                  >
                    Ver más remitos
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

interface FilaPeriodo {
  key: string;          // YYYY-MM-DD o YYYY-MM
  label: string;
  remitos: number;
  unidades: number;
  envio: number;
  total: number;
  diaFestival: number;
}

function StatTile({
  label,
  value,
  nota,
  card,
}: {
  label: string;
  value: string;
  nota?: string;
  card: string;
}) {
  return (
    <div className={card}>
      <p className="text-sm text-stone-500 dark:text-steel-300">{label}</p>
      <p className="mt-1 font-sans text-2xl font-semibold tracking-tight text-stone-900 dark:text-steel-50 truncate">
        {value}
      </p>
      {nota && <p className="mt-1 text-xs text-stone-400 dark:text-steel-400">{nota}</p>}
    </div>
  );
}
