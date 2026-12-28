"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useFestival } from "@/app/components/FestivalProvider";
import { FestivalModal } from "@/app/components/FestivalModal";
import { AccesoWebModal } from "@/app/components/AccesoWebModal";
import { PreciosModal, resumenDolar } from "@/app/components/PreciosModal";
import { textoEstadoFestival } from "@/app/lib/festival";
import { obtenerPreciosAction, type ConfigPrecios } from "./panelActions";

/**
 * Accesos rápidos del panel de Raúl en /mayoristas: modo festival,
 * estadísticas de ventas, % minorista y dólar, y alta de accesos mayoristas.
 */
export function PanelRaul({ categorias }: { categorias: string[] }) {
  const festival = useFestival();
  const { refrescar } = festival;
  const [festivalOpen, setFestivalOpen] = useState(false);
  const [accesoOpen, setAccesoOpen] = useState(false);
  const [preciosOpen, setPreciosOpen] = useState(false);
  // undefined = cargando · null = el sheet no respondió
  const [precios, setPrecios] = useState<ConfigPrecios | null | undefined>(undefined);
  const [ahora, setAhora] = useState(0);

  // El panel siempre muestra el estado real del sheet (sin cache)
  useEffect(() => {
    refrescar();
  }, [refrescar]);

  useEffect(() => {
    obtenerPreciosAction()
      .then((p) => {
        setPrecios(p);
        setAhora(Date.now());
      })
      .catch(() => setPrecios(null));
  }, []);

  const dolar = precios ? resumenDolar(precios, ahora) : null;

  const card =
    "flex flex-col gap-3 rounded-2xl border border-stone-200 dark:border-steel-800 bg-white dark:bg-steel-900/60 p-5";
  const titulo = "font-display text-xl text-stone-900 dark:text-steel-50";
  const texto = "text-sm text-stone-500 dark:text-steel-300 flex-1";
  const boton =
    "inline-flex items-center justify-center rounded-md bg-copper-500 hover:bg-copper-400 disabled:opacity-60 disabled:cursor-not-allowed text-steel-950 font-semibold uppercase tracking-widest text-xs px-4 py-3 transition-all hover:scale-[1.01] active:scale-[0.99]";

  return (
    <section aria-label="Panel de Raúl" className="space-y-4">
      <p className="text-xs uppercase tracking-[0.4em] text-copper-500 dark:text-copper-400">
        Panel de Raúl
      </p>

      {festival.activo && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          <strong className="font-semibold">Modo festival activo.</strong> Los remitos de hoy se
          registran como &ldquo;{festival.etiqueta}&rdquo; con precios festival
          {festival.config.preciosPublicos ? " (la web pública también los muestra)" : ""}.
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className={card}>
          <h3 className={titulo}>Modo festival</h3>
          <p className={texto}>
            {festival.config.nombre && festival.estado !== "desactivado"
              ? `${festival.config.nombre}: `
              : ""}
            {textoEstadoFestival(festival.config, festival.hoy)}
          </p>
          <button onClick={() => setFestivalOpen(true)} className={boton}>
            {festival.config.habilitado ? "Ver / editar festival" : "Configurar festival"}
          </button>
        </div>

        <div className={card}>
          <h3 className={titulo}>Estadísticas de ventas</h3>
          <p className={texto}>
            Ventas por día o por rango, productos más vendidos, clientes, envíos y
            el detalle de cada remito.
          </p>
          <Link href="/mayoristas/ventas" className={boton}>
            Ver estadísticas
          </Link>
        </div>

        <div className={card}>
          <h3 className={titulo}>Precios y dólar</h3>
          <div className={texto}>
            {precios === undefined ? (
              "Leyendo el Google Sheet…"
            ) : precios === null ? (
              "No se pudieron leer los precios del Sheet."
            ) : (
              <>
                <span className="block">Minorista: mayorista + {precios.markupPct}%</span>
                <span
                  className={`block ${
                    dolar && dolar.estado !== "ok" && dolar.estado !== "sinRegistro"
                      ? "text-amber-700 dark:text-amber-300"
                      : ""
                  }`}
                >
                  Dólar: {dolar?.texto}
                </span>
              </>
            )}
          </div>
          <button onClick={() => setPreciosOpen(true)} className={boton} disabled={precios === undefined}>
            Ver / cambiar
          </button>
        </div>

        <div className={card}>
          <h3 className={titulo}>Accesos mayoristas</h3>
          <p className={texto}>
            Dar de alta un cliente para que vea los precios mayoristas con su celular.
          </p>
          <button onClick={() => setAccesoOpen(true)} className={boton}>
            Agregar acceso
          </button>
        </div>
      </div>

      {festivalOpen && (
        <FestivalModal categorias={categorias} onClose={() => setFestivalOpen(false)} />
      )}
      <AccesoWebModal open={accesoOpen} onClose={() => setAccesoOpen(false)} />
      {preciosOpen && precios !== undefined && (
        <PreciosModal
          precios={precios}
          onClose={() => setPreciosOpen(false)}
          onCambio={(p) => {
            setPrecios(p);
            setAhora(Date.now());
          }}
        />
      )}
    </section>
  );
}
