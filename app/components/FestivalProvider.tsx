"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  diaFestival,
  estadoFestival,
  etiquetaFestival,
  fechaAR,
  totalDiasFestival,
  type EstadoFestival,
  type FestivalConfig,
} from "@/app/lib/festival";
import { obtenerFestivalAction } from "@/app/mayoristas/panelActions";

interface FestivalContextValue {
  config: FestivalConfig;
  hoy: string;               // YYYY-MM-DD en Argentina
  estado: EstadoFestival;
  activo: boolean;           // habilitado y hoy entre inicio y fin
  dia: number;               // 1..N si está activo, 0 si no
  totalDias: number;
  /** "Festival Jesús María · Día 2" — nombre de los remitos de hoy */
  etiqueta: string;
  setConfig: (c: FestivalConfig) => void;
  /** Vuelve a leer la config del sheet, sin cache (panel de Raúl). */
  refrescar: () => Promise<void>;
}

const FestivalContext = createContext<FestivalContextValue | null>(null);

/**
 * Config del modo festival para toda la web. Arranca con la que leyó el
 * servidor (así el HTML ya sale con los precios correctos) y re-chequea la
 * fecha cada minuto: si el festival termina con la página abierta, los
 * precios vuelven solos a la normalidad.
 */
export function FestivalProvider({
  initialConfig,
  hoyInicial,
  children,
}: {
  initialConfig: FestivalConfig;
  hoyInicial: string;
  children: React.ReactNode;
}) {
  const [config, setConfig] = useState(initialConfig);
  // Arranca con la fecha del servidor para que la hidratación coincida;
  // después se corrige con el reloj del dispositivo.
  const [hoy, setHoy] = useState(hoyInicial);

  useEffect(() => {
    const tick = () => setHoy(fechaAR());
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, []);

  const refrescar = useCallback(async () => {
    try {
      const nueva = await obtenerFestivalAction();
      // null = el sheet no respondió: seguimos con la config que ya teníamos
      // (no apagar el festival por un corte momentáneo en medio de una venta)
      if (nueva) setConfig(nueva);
    } catch {
      // sin conexión: ídem
    }
  }, []);

  const value = useMemo<FestivalContextValue>(() => {
    const estado = estadoFestival(config, hoy);
    const dia = diaFestival(config, hoy);
    return {
      config,
      hoy,
      estado,
      activo: estado === "activo",
      dia,
      totalDias: totalDiasFestival(config),
      etiqueta: etiquetaFestival(config.nombre, dia),
      setConfig,
      refrescar,
    };
  }, [config, hoy, refrescar]);

  return <FestivalContext.Provider value={value}>{children}</FestivalContext.Provider>;
}

export function useFestival() {
  const ctx = useContext(FestivalContext);
  if (!ctx) throw new Error("useFestival debe usarse dentro de FestivalProvider");
  return ctx;
}
