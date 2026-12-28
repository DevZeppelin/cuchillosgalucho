"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useCart } from "@/app/components/CartProvider";
import { useFestival } from "@/app/components/FestivalProvider";
import { listarVentasAction, type VentaFila } from "../panelActions";
import {
  agruparRemitos,
  calcularKpis,
  diasDelFestival,
  festivalesDe,
  filtrarRemitos,
  formatMillones,
  horaAR,
  ORIGEN_NORMAL,
  ORIGEN_TODAS,
  porcentajes,
  rangoDe,
  rankingClientes,
  rankingProductos,
  remitosACSV,
  separarFestival,
  SIN_LIMITE_DESDE,
  SIN_LIMITE_HASTA,
  ventasPorPeriodo,
  type FilaPeriodo,
  type Parte,
  type Preset,
} from "@/app/lib/ventasStats";
import {
  getRaulPassword,
  guardarRaulPassword,
  olvidarRaulPassword,
} from "@/app/lib/raulAuth";
import { etiquetaFestival, fechaAR, formatFechaCorta } from "@/app/lib/festival";
import { descargarBlob } from "@/app/lib/remitoImagen";
import { formatARS } from "@/app/lib/whatsapp";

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

/** Qué ventas se miran: todas, las de un festival o las de fuera de festival. */
type Vista = "todas" | "festival" | "normal";

const VISTAS: { id: Vista; label: string }[] = [
  { id: "todas", label: "Todas" },
  { id: "festival", label: "Festival" },
  { id: "normal", label: "Sin festival" },
];

// Colores de las barras, validados para daltonismo en claro y en oscuro:
// cobre = ventas fuera de festival, azul = ventas de festival. El color sigue
// a la venta (no al filtro): una venta de festival es azul en cualquier vista.
const COLOR_NORMAL = "bg-[#b87333] dark:bg-[#c8834a]";
const COLOR_FESTIVAL = "bg-[#2f6fae] dark:bg-[#5b93d6]";

const CARD =
  "rounded-2xl border border-stone-200 dark:border-steel-800 bg-white dark:bg-steel-900 p-4 sm:p-5";
const H2 = "font-display text-xl sm:text-2xl text-stone-900 dark:text-steel-50";

/* ── Componente ────────────────────────────────────────────────── */

/**
 * Panel de estadísticas de Raúl (/mayoristas/ventas): lee la hoja VENTAS y
 * muestra totales, ventas por día (o por mes en rangos largos), productos,
 * clientes y el detalle de cada remito. Se filtra por fecha o rango y por
 * origen: todas las ventas (con el reparto festival / resto), solo un
 * festival (día por día) o solo las de fuera de festival. Todo se calcula en
 * el navegador a partir de las filas de VENTAS.
 */
export function VentasPanel() {
  const { hydrated, isRaul } = useCart();
  const festivalCtx = useFestival();
  const festivalEnCurso = festivalCtx.activo ? festivalCtx.config.nombre.trim() : "";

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
  // Con un festival en curso, el panel abre directo en él
  const [vista, setVista] = useState<Vista>(() => (festivalEnCurso ? "festival" : "todas"));
  const [festivalSel, setFestivalSel] = useState(festivalEnCurso);
  const [diaSel, setDiaSel] = useState(0); // 0 = todos los días del festival
  const [preset, setPreset] = useState<Preset>("mes");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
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

  // Festivales con ventas (el más reciente primero), más el que está en curso
  // aunque todavía no tenga ventas
  const festivales = useMemo(() => {
    const lista = festivalesDe(remitos);
    if (festivalEnCurso && !lista.includes(festivalEnCurso)) lista.unshift(festivalEnCurso);
    return lista;
  }, [remitos, festivalEnCurso]);

  const festivalActual = festivales.includes(festivalSel) ? festivalSel : (festivales[0] ?? "");
  const vistaEf: Vista = vista === "festival" && !festivalActual ? "todas" : vista;
  const enFestival = vistaEf === "festival";

  const diasFest = useMemo(
    () => (enFestival ? diasDelFestival(remitos, festivalActual) : []),
    [enFestival, remitos, festivalActual],
  );
  const diaEf = diasFest.some((d) => d.dia === diaSel) ? diaSel : 0;

  // Un festival se mira completo (todos sus días); el resto, por fechas
  const [rDesde, rHasta] = enFestival
    ? [SIN_LIMITE_DESDE, SIN_LIMITE_HASTA]
    : rangoDe(preset, hoy, desde, hasta);
  const origen = enFestival ? festivalActual : vistaEf === "normal" ? ORIGEN_NORMAL : ORIGEN_TODAS;

  const filtrados = useMemo(
    () => filtrarRemitos(remitos, rDesde, rHasta, origen, diaEf),
    [remitos, rDesde, rHasta, origen, diaEf],
  );
  const kpis = useMemo(() => calcularKpis(filtrados), [filtrados]);
  const split = useMemo(() => separarFestival(filtrados), [filtrados]);
  const porPeriodo = useMemo(
    () => ventasPorPeriodo(filtrados, rDesde, rHasta, hoy, enFestival),
    [filtrados, rDesde, rHasta, hoy, enFestival],
  );
  const productos = useMemo(() => rankingProductos(filtrados), [filtrados]);
  const clientes = useMemo(() => rankingClientes(filtrados), [filtrados]);

  const elegirVista = (v: Vista) => {
    setVista(v);
    setDiaSel(0);
    setRemitosVisibles(25);
  };
  const elegirFestival = (f: string) => {
    setFestivalSel(f);
    setDiaSel(0);
    setRemitosVisibles(25);
  };

  /* ── Estados previos al dashboard ── */

  const caja =
    "max-w-md mx-auto rounded-2xl border border-stone-200 dark:border-steel-800 bg-white dark:bg-steel-900 p-6 sm:p-8 text-center";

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

  const textoRango =
    preset === "todo"
      ? "Todas las ventas registradas"
      : rDesde === rHasta
        ? formatFechaCorta(rDesde, true)
        : `${rDesde === SIN_LIMITE_DESDE ? "…" : formatFechaCorta(rDesde, true)} al ${
            rHasta === SIN_LIMITE_HASTA ? "hoy" : formatFechaCorta(rHasta, true)
          }`;
  const diaElegido = diasFest.find((d) => d.dia === diaEf);
  const contexto = enFestival
    ? `${etiquetaFestival(festivalActual, 0)} · ${
        diaElegido ? `Día ${diaElegido.dia} (${formatFechaCorta(diaElegido.fecha, true)})` : "todos los días"
      }`
    : `${textoRango}${vistaEf === "normal" ? " · sin festival" : ""}`;

  const mostrarSplit = vistaEf === "todas" && split.festival.total > 0;
  const dosSeries =
    porPeriodo.filas.some((f) => f.festival > 0) && porPeriodo.filas.some((f) => f.total - f.festival > 0);
  const maxPeriodo = Math.max(1, ...porPeriodo.filas.map((f) => f.total));

  const th = "py-2 text-[11px] uppercase tracking-widest font-medium text-stone-400 dark:text-steel-400";
  const td = "py-2.5 border-t border-stone-100 dark:border-steel-800";

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Encabezado */}
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <Link
            href="/mayoristas"
            className="text-xs uppercase tracking-[0.3em] text-copper-500 dark:text-copper-400 hover:underline underline-offset-4"
          >
            ‹ Panel de Raúl
          </Link>
          <h1 className="mt-2 font-display text-3xl sm:text-4xl md:text-5xl leading-tight text-stone-900 dark:text-steel-50">
            Estadísticas de ventas
          </h1>
        </div>
        <button
          type="button"
          onClick={actualizar}
          disabled={cargando}
          aria-label="Actualizar ventas"
          className="shrink-0 inline-flex items-center gap-2 rounded-full border border-stone-300 dark:border-steel-700 text-stone-600 dark:text-steel-300 hover:border-copper-500 disabled:opacity-60 text-sm px-3 sm:px-4 py-2.5 transition-all"
        >
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            className={`size-5 ${cargando ? "animate-spin" : ""}`}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99"
            />
          </svg>
          <span className="hidden sm:inline">{cargando ? "Actualizando…" : "Actualizar"}</span>
        </button>
      </div>

      {/* Filtros: quedan fijos debajo del header al bajar, afectan a todo lo de abajo */}
      <div className="sticky top-20 lg:top-24 z-20 -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 py-3 space-y-2.5 bg-(--bg-page)/90 backdrop-blur-md border-b border-stone-200/80 dark:border-steel-800/80">
        {festivales.length > 0 && (
          <div
            role="group"
            aria-label="Qué ventas mostrar"
            className="grid grid-cols-3 gap-1 rounded-xl bg-stone-200/70 dark:bg-steel-900 p-1 sm:max-w-md"
          >
            {VISTAS.map((v) => {
              const activo = vistaEf === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  aria-pressed={activo}
                  onClick={() => elegirVista(v.id)}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-medium transition-all ${
                    activo
                      ? "bg-white dark:bg-steel-700 text-stone-900 dark:text-steel-50 shadow-sm"
                      : "text-stone-500 dark:text-steel-300 hover:text-stone-800 dark:hover:text-steel-100"
                  }`}
                >
                  {v.id !== "todas" && (
                    <span
                      aria-hidden
                      className={`size-2 shrink-0 rounded-full ${v.id === "festival" ? COLOR_FESTIVAL : COLOR_NORMAL}`}
                    />
                  )}
                  {v.label}
                </button>
              );
            })}
          </div>
        )}

        {enFestival ? (
          <>
            {festivales.length > 1 && (
              <FilaChips label="Festival">
                {festivales.map((f) => (
                  <Chip key={f} activo={f === festivalActual} onClick={() => elegirFestival(f)}>
                    {etiquetaFestival(f, 0)}
                  </Chip>
                ))}
              </FilaChips>
            )}
            {diasFest.length > 0 && (
              <FilaChips label="Día del festival">
                <Chip activo={diaEf === 0} onClick={() => setDiaSel(0)}>
                  Todos los días
                </Chip>
                {diasFest.map((d) => (
                  <Chip key={d.dia} activo={diaEf === d.dia} onClick={() => setDiaSel(d.dia)}>
                    Día {d.dia} · {formatFechaCorta(d.fecha)}
                  </Chip>
                ))}
              </FilaChips>
            )}
          </>
        ) : (
          <>
            <FilaChips label="Período">
              {PRESETS.map((p) => (
                <Chip key={p.id} activo={preset === p.id} onClick={() => setPreset(p.id)}>
                  {p.label}
                </Chip>
              ))}
            </FilaChips>
            {preset === "custom" && (
              <div className="grid grid-cols-2 gap-3 sm:max-w-md">
                <label className="block min-w-0">
                  <span className="text-[11px] uppercase tracking-widest text-stone-500 dark:text-steel-400">Desde</span>
                  <input
                    type="date"
                    value={desde}
                    onChange={(e) => setDesde(e.target.value)}
                    className="mt-1 block w-full min-w-0 min-h-11 bg-white dark:bg-steel-900 border border-stone-300 dark:border-steel-700 focus:border-copper-500 outline-none rounded-lg px-3 py-2 text-stone-900 dark:text-steel-50"
                  />
                </label>
                <label className="block min-w-0">
                  <span className="text-[11px] uppercase tracking-widest text-stone-500 dark:text-steel-400">Hasta</span>
                  <input
                    type="date"
                    value={hasta}
                    min={desde || undefined}
                    onChange={(e) => setHasta(e.target.value)}
                    className="mt-1 block w-full min-w-0 min-h-11 bg-white dark:bg-steel-900 border border-stone-300 dark:border-steel-700 focus:border-copper-500 outline-none rounded-lg px-3 py-2 text-stone-900 dark:text-steel-50"
                  />
                </label>
              </div>
            )}
          </>
        )}
      </div>

      {error && (
        <div className="rounded-md border border-red-500/40 bg-red-500/10 text-red-500 dark:text-red-300 text-sm px-3 py-2">
          {error}
        </div>
      )}

      {ventas === null ? (
        <p className="text-sm text-stone-500 dark:text-steel-300">{cargando ? "Leyendo ventas…" : ""}</p>
      ) : (
        <div className={`space-y-5 sm:space-y-6 transition-opacity ${cargando ? "opacity-60" : ""}`}>
          {/* Totales */}
          <div className="grid gap-3 sm:gap-4 lg:grid-cols-[1.3fr_2fr]">
            <div className={CARD}>
              <p className="text-sm text-stone-500 dark:text-steel-300">Total vendido</p>
              <p className="mt-1 font-sans text-4xl sm:text-5xl font-semibold tracking-tight tabular-nums text-stone-900 dark:text-steel-50">
                {formatARS(kpis.total)}
              </p>
              <p className="mt-2 text-xs text-stone-400 dark:text-steel-400">
                {contexto}
                {kpis.envios > 0 ? ` · incluye ${formatARS(kpis.envios)} de envíos` : ""}
              </p>
              {mostrarSplit && (
                <SplitFestival normal={split.normal} festival={split.festival} onVer={elegirVista} />
              )}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              <StatTile label="Remitos" value={kpis.remitos.toLocaleString("es-AR")} />
              <StatTile label="Unidades" value={kpis.unidades.toLocaleString("es-AR")} />
              <StatTile label="Ticket promedio" value={<Monto n={kpis.ticket} />} />
              <StatTile
                label="Envíos cobrados"
                value={<Monto n={kpis.envios} />}
                nota={kpis.conEnvio > 0 ? `en ${kpis.conEnvio} remito${kpis.conEnvio !== 1 ? "s" : ""}` : undefined}
              />
            </div>
          </div>

          {remitos.length === 0 ? (
            <div className={`${CARD} text-center text-sm text-stone-500 dark:text-steel-300`}>
              Todavía no hay ventas registradas en la hoja VENTAS del Google Sheet. Se
              cargan solas cada vez que generás un remito desde el carrito.
            </div>
          ) : filtrados.length === 0 ? (
            <div className={`${CARD} text-center text-sm text-stone-500 dark:text-steel-300`}>
              {enFestival ? (
                <>
                  Todavía no hay ventas del {etiquetaFestival(festivalActual, 0)}. Se registran
                  solas con cada venta rápida del carrito.
                </>
              ) : (
                <>
                  No hay ventas en este período.{" "}
                  <button
                    type="button"
                    onClick={() => setPreset("todo")}
                    className="text-copper-600 dark:text-copper-300 underline underline-offset-2"
                  >
                    Ver todas
                  </button>
                </>
              )}
            </div>
          ) : (
            <>
              {/* Ventas por día / mes (con un solo día no hace falta el gráfico) */}
              {porPeriodo.filas.length > 1 && (
                <div className={CARD}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
                    <h2 className={H2}>Ventas por {porPeriodo.mensual ? "mes" : "día"}</h2>
                    {dosSeries && (
                      <div className="flex gap-4 text-xs text-stone-500 dark:text-steel-300">
                        <Leyenda color={COLOR_NORMAL}>Sin festival</Leyenda>
                        <Leyenda color={COLOR_FESTIVAL}>Festival</Leyenda>
                      </div>
                    )}
                  </div>
                  <ul className="mt-3 sm:mt-4 space-y-0.5">
                    {porPeriodo.filas.map((f) => (
                      <FilaBarra key={f.key} f={f} max={maxPeriodo} detalleFestival={dosSeries} />
                    ))}
                  </ul>
                </div>
              )}

              <div className="grid gap-5 sm:gap-6 lg:grid-cols-2">
                {/* Productos */}
                <div className={CARD}>
                  <h2 className={H2}>Productos más vendidos</h2>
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
                      type="button"
                      onClick={() => setVerTodosProductos((v) => !v)}
                      className="mt-3 py-1 text-xs uppercase tracking-widest text-copper-600 dark:text-copper-300 hover:underline"
                    >
                      {verTodosProductos ? "Ver menos" : `Ver los ${productos.length}`}
                    </button>
                  )}
                </div>

                {/* Clientes */}
                <div className={CARD}>
                  <h2 className={H2}>Clientes</h2>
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
                      type="button"
                      onClick={() => setVerTodosClientes((v) => !v)}
                      className="mt-3 py-1 text-xs uppercase tracking-widest text-copper-600 dark:text-copper-300 hover:underline"
                    >
                      {verTodosClientes ? "Ver menos" : `Ver los ${clientes.length}`}
                    </button>
                  )}
                </div>
              </div>

              {/* Remitos */}
              <div className={CARD}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className={H2}>Remitos ({filtrados.length})</h2>
                  <button
                    type="button"
                    onClick={() =>
                      descargarBlob(
                        new Blob([remitosACSV(filtrados)], { type: "text/csv;charset=utf-8" }),
                        `ventas-${rDesde === SIN_LIMITE_DESDE ? "todo" : rDesde}-${hoy}.csv`,
                      )
                    }
                    className="rounded-md border border-stone-300 dark:border-steel-700 text-stone-600 dark:text-steel-300 hover:border-copper-500 text-xs uppercase tracking-widest px-4 py-2.5 transition-all"
                  >
                    Descargar Excel (CSV)
                  </button>
                </div>
                <ul className="mt-3 divide-y divide-stone-100 dark:divide-steel-800">
                  {filtrados.slice(0, remitosVisibles).map((r) => (
                    <li key={r.key}>
                      <details className="group py-3">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
                          <span className="min-w-0">
                            <span className="flex items-center gap-1.5 text-sm text-stone-800 dark:text-steel-100">
                              {r.festival && (
                                <span aria-hidden className={`size-2 shrink-0 rounded-full ${COLOR_FESTIVAL}`} />
                              )}
                              <span className="truncate">{r.cliente}</span>
                            </span>
                            <span className="block text-xs text-stone-400 dark:text-steel-400">
                              {formatFechaCorta(r.dia, true)} {horaAR(r.fecha)} · {r.unidades} unid.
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
                          <li className="pt-1 text-xs text-stone-400 dark:text-steel-400 break-words">
                            {[`Nº ${r.numero}`, r.ciudad, r.celular && `Cel: ${r.celular}`].filter(Boolean).join(" · ")}
                          </li>
                        </ul>
                      </details>
                    </li>
                  ))}
                </ul>
                {filtrados.length > remitosVisibles && (
                  <button
                    type="button"
                    onClick={() => setRemitosVisibles((n) => n + 50)}
                    className="mt-3 w-full sm:w-auto rounded-md border border-stone-200 dark:border-steel-700 px-4 py-2.5 text-xs uppercase tracking-widest text-copper-600 dark:text-copper-300 hover:border-copper-500 transition-all"
                  >
                    Ver más remitos ({filtrados.length - remitosVisibles})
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

/* ── Piezas ────────────────────────────────────────────────────── */

/** Fila de chips: en el celular se desliza de costado (una sola línea); en escritorio se acomoda en varias. */
function FilaChips({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="-mx-4 sm:-mx-6 lg:mx-0 px-4 sm:px-6 lg:px-0 flex gap-2 overflow-x-auto lg:flex-wrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {children}
    </div>
  );
}

function Chip({ activo, onClick, children }: { activo: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={activo}
      onClick={onClick}
      className={`shrink-0 whitespace-nowrap rounded-full border px-3.5 py-2 text-sm font-medium transition-colors ${
        activo
          ? "bg-copper-500 border-copper-500 text-white"
          : "bg-white dark:bg-steel-900 border-stone-200 dark:border-steel-700 text-stone-600 dark:text-steel-300 hover:border-copper-400/60"
      }`}
    >
      {children}
    </button>
  );
}

function Leyenda({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={`size-2.5 rounded-[3px] ${color}`} />
      {children}
    </span>
  );
}

/** Monto; desde $ 1 M, en el celular va corto ("$ 6,9 M") para que entre en la tarjeta. */
function Monto({ n }: { n: number }) {
  const completo = formatARS(n);
  const corto = formatMillones(n);
  if (!corto) return <>{completo}</>;
  return (
    <span title={completo}>
      <span className="sm:hidden">{corto}</span>
      <span className="hidden sm:inline">{completo}</span>
    </span>
  );
}

function StatTile({ label, value, nota }: { label: string; value: ReactNode; nota?: string }) {
  return (
    <div className={CARD}>
      <p className="text-xs sm:text-sm text-stone-500 dark:text-steel-300">{label}</p>
      <p className="mt-1 font-sans text-xl sm:text-2xl font-semibold tracking-tight tabular-nums text-stone-900 dark:text-steel-50 truncate">
        {value}
      </p>
      {nota && <p className="mt-1 text-xs text-stone-400 dark:text-steel-400">{nota}</p>}
    </div>
  );
}

/** Reparto del total entre ventas de festival y del resto; cada mitad lleva a su vista. */
function SplitFestival({
  normal,
  festival,
  onVer,
}: {
  normal: Parte;
  festival: Parte;
  onVer: (v: Vista) => void;
}) {
  const [pn, pf] = porcentajes(normal.total, festival.total);
  return (
    <div className="mt-5 border-t border-stone-100 dark:border-steel-800 pt-4">
      <div
        role="img"
        aria-label={`Sin festival ${pn}%, festival ${pf}%`}
        className="flex h-2 gap-[2px] overflow-hidden rounded-full"
      >
        {normal.total > 0 && (
          <span className={`${COLOR_NORMAL} min-w-[2px]`} style={{ flexGrow: normal.total, flexBasis: 0 }} />
        )}
        {festival.total > 0 && (
          <span className={`${COLOR_FESTIVAL} min-w-[2px]`} style={{ flexGrow: festival.total, flexBasis: 0 }} />
        )}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-4">
        <ParteBoton color={COLOR_NORMAL} titulo="Sin festival" parte={normal} pct={pn} onClick={() => onVer("normal")} />
        <ParteBoton color={COLOR_FESTIVAL} titulo="Festival" parte={festival} pct={pf} onClick={() => onVer("festival")} />
      </div>
    </div>
  );
}

function ParteBoton({
  color,
  titulo,
  parte,
  pct,
  onClick,
}: {
  color: string;
  titulo: string;
  parte: Parte;
  pct: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Ver solo ventas ${titulo.toLowerCase()}: ${formatARS(parte.total)}, ${pct}%`}
      className="group/parte -mx-2 min-w-0 rounded-lg px-2 py-1.5 text-left hover:bg-stone-50 dark:hover:bg-steel-800/60 transition-colors"
    >
      <span className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-steel-300">
        <span aria-hidden className={`size-2.5 shrink-0 rounded-[3px] ${color}`} />
        {titulo}
        <span aria-hidden className="ml-auto text-stone-300 dark:text-steel-600 group-hover/parte:text-copper-500">
          ›
        </span>
      </span>
      <span className="mt-0.5 block truncate text-base sm:text-lg font-semibold tabular-nums text-stone-900 dark:text-steel-50">
        {formatARS(parte.total)}
      </span>
      <span className="block text-xs text-stone-400 dark:text-steel-400">
        {pct}% · {parte.remitos} remito{parte.remitos !== 1 ? "s" : ""}
      </span>
    </button>
  );
}

/**
 * Una fila del gráfico por día/mes. En el celular: fecha y monto arriba, la
 * barra abajo a todo el ancho. Desde sm: fecha | barra | monto en una línea.
 * La barra se apila: cobre (sin festival) + azul (festival).
 */
function FilaBarra({ f, max, detalleFestival }: { f: FilaPeriodo; max: number; detalleFestival: boolean }) {
  const normal = f.total - f.festival;
  const ancho = (v: number) => `${(v / max) * 100}%`;
  return (
    <li
      tabIndex={0}
      aria-label={`${f.label}: ${formatARS(f.total)}, ${f.remitos} remitos, ${f.unidades} unidades`}
      className="group relative grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[7.5rem_minmax(0,1fr)_6.5rem] items-center gap-x-3 gap-y-1 rounded-md px-1.5 py-1 sm:py-1.5 outline-none hover:bg-stone-50 dark:hover:bg-steel-800/60 focus-visible:ring-2 focus-visible:ring-copper-500/40"
    >
      <span className="col-start-1 row-start-1 truncate text-xs text-stone-500 dark:text-steel-300">{f.label}</span>
      <span
        className={`col-start-2 row-start-1 sm:col-start-3 text-right text-xs tabular-nums whitespace-nowrap ${
          f.total > 0 ? "text-stone-700 dark:text-steel-100" : "text-stone-300 dark:text-steel-600"
        }`}
      >
        {f.total > 0 ? formatARS(f.total) : "—"}
      </span>
      <span
        aria-hidden
        className={`col-span-2 sm:col-span-1 sm:col-start-2 sm:row-start-1 h-2 sm:h-3 gap-[2px] group-hover:brightness-110 transition-[filter] ${
          f.total > 0 ? "flex" : "hidden sm:flex"
        }`}
      >
        {normal > 0 && (
          <span
            className={`${COLOR_NORMAL} min-w-[2px] ${f.festival > 0 ? "" : "rounded-r-[4px]"}`}
            style={{ width: ancho(normal) }}
          />
        )}
        {f.festival > 0 && (
          <span className={`${COLOR_FESTIVAL} min-w-[2px] rounded-r-[4px]`} style={{ width: ancho(f.festival) }} />
        )}
      </span>
      {/* Tooltip (hover / foco): el valor primero, después el detalle */}
      {f.remitos > 0 && (
        <span className="pointer-events-none absolute right-2 bottom-full z-10 mb-1 hidden group-hover:block group-focus:block rounded-md border border-stone-200 dark:border-steel-700 bg-white dark:bg-steel-950 px-3 py-2 shadow-lg text-left">
          <span className="block text-sm font-semibold text-stone-900 dark:text-steel-50 tabular-nums">
            {formatARS(f.total)}
          </span>
          <span className="block text-xs text-stone-500 dark:text-steel-300 whitespace-nowrap">
            {f.label} · {f.remitos} remito{f.remitos !== 1 ? "s" : ""} · {f.unidades} unid.
            {f.envio > 0 ? ` · envíos ${formatARS(f.envio)}` : ""}
          </span>
          {detalleFestival && (
            <span className="mt-1 flex gap-3 text-xs text-stone-500 dark:text-steel-300 whitespace-nowrap tabular-nums">
              <Leyenda color={COLOR_NORMAL}>{formatARS(normal)}</Leyenda>
              <Leyenda color={COLOR_FESTIVAL}>{formatARS(f.festival)}</Leyenda>
            </span>
          )}
        </span>
      )}
    </li>
  );
}
