"use client";

import { useState } from "react";
import { useCart } from "./CartProvider";
import { useFestival } from "./FestivalProvider";
import { precioFestivalAplicado } from "@/app/lib/festival";
import { ProductImageCarousel } from "./ProductImageCarousel";
import { formatARS } from "@/app/lib/whatsapp";
import type { GroupedProduct, SizeOption } from "@/app/lib/types";

interface ProductCardProps {
  product: GroupedProduct;
  showPriceMayorista?: boolean;
  badge?: string;
}

export function ProductCard({ product, showPriceMayorista, badge }: ProductCardProps) {
  const { add, isMayorista, isRaul } = useCart();
  const festival = useFestival();
  const [selectedSize, setSelectedSize] = useState<SizeOption>(product.sizes[0]);

  const imagenes = product.imagenes && product.imagenes.length > 0 ? product.imagenes : [product.imagen];
  const vistaMayorista = showPriceMayorista || isMayorista;

  // Modo festival: Raúl (y el público, si lo habilitó) ve el precio festival
  const precioFest = precioFestivalAplicado(
    {
      categoria: product.categoria,
      precio: selectedSize.precio,
      precioMayorista: selectedSize.precioMayorista,
      soloMinorista: selectedSize.soloMinorista,
    },
    {
      isMayorista: vistaMayorista,
      isRaul,
      festivalActivo: festival.activo ? festival.config : null,
    },
  );
  // Precio de lista tachado al lado del festival (solo si es más barato)
  const precioTachado =
    precioFest != null && !vistaMayorista && precioFest < selectedSize.precio
      ? selectedSize.precio
      : null;

  // Producto "solo minorista": en la vista mayorista no tiene precio
  // (salvo Raúl en el festival, que lo vende a su precio de lista).
  const sinPrecioMayorista = vistaMayorista && !!selectedSize.soloMinorista && precioFest == null;
  const useMayPrice = precioFest == null && vistaMayorista && !!selectedSize.precioMayorista;
  const precio = precioFest ?? (useMayPrice ? selectedSize.precioMayorista! : selectedSize.precio);

  function handleAdd() {
    add({
      id: selectedSize.id,
      slug: `${product.slug}-${selectedSize.cm || selectedSize.medida}`,
      nombre:
        product.sizes.length > 1
          ? `${product.nombre} · ${selectedSize.medida}`
          : product.nombre,
      categoria: product.categoria,
      descripcionCorta: selectedSize.medida,
      descripcionLarga: "",
      precio: selectedSize.precio,
      precioMayorista: selectedSize.precioMayorista,
      soloMinorista: selectedSize.soloMinorista,
      hojaCm: selectedSize.cm,
      materiales: product.materiales,
      imagen: product.imagen,
      destacado: product.destacado,
      stock: selectedSize.stock,
    });
  }

  return (
    <article className="group relative bg-white dark:bg-steel-900/50 border border-stone-200 dark:border-steel-800 hover:border-copper-400/60 dark:hover:border-copper-600/60 rounded-xl overflow-hidden transition-all duration-500 hover:shadow-xl hover:shadow-stone-200/60 dark:hover:shadow-copper-900/20 hover:-translate-y-1 flex flex-col">
      {/* halo */}
      <div className="pointer-events-none absolute -inset-px rounded-xl opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-br from-copper-400/10 via-transparent to-wood-700/5 dark:from-copper-500/20 dark:via-transparent dark:to-wood-700/10" />

      {/* Imagen */}
      <div
        className="relative aspect-[4/3] shrink-0 overflow-hidden"
        style={{ transform: "translateZ(0)" }}
      >
        <ProductImageCarousel images={imagenes} alt={product.nombre} />

        {(badge || product.destacado) && (
          <span className="absolute top-3 left-3 px-2.5 py-1 text-[10px] uppercase tracking-widest font-semibold bg-copper-500 text-white rounded-full shadow z-10">
            {badge ?? "Destacado"}
          </span>
        )}

        <div className="absolute top-3 right-3 flex flex-wrap gap-1 justify-end max-w-[70%] z-10">
          {product.materiales.slice(0, 3).map((m) => (
            <span
              key={m}
              className="px-2 py-0.5 text-[9px] uppercase tracking-wider bg-black/60 backdrop-blur-sm text-white border border-white/15 rounded-full"
            >
              {m.toLowerCase() === "acero" ? "Acero Inox. 420" : m}
            </span>
          ))}
        </div>
      </div>

      {/* Contenido */}
      <div className="relative p-5 flex flex-col gap-3 flex-1">
        <div>
          <h3 className="font-display text-xl text-stone-900 dark:text-steel-50 leading-tight">
            {product.nombre}
          </h3>
          <p className="text-xs uppercase tracking-widest text-copper-500 dark:text-copper-400 mt-0.5">
            {product.categoria}
          </p>
          {product.sizes.length === 1 && selectedSize.medida && selectedSize.medida !== "Unidad" && (
            <p className="text-[11px] uppercase tracking-widest text-stone-400 dark:text-steel-500 mt-1">
              Medida: <span className="text-stone-600 dark:text-steel-300 font-medium">{selectedSize.medida}</span>
            </p>
          )}
        </div>

        {product.sizes.length > 1 && (
          <div>
            <p className="text-[10px] uppercase tracking-widest text-stone-400 dark:text-steel-500 mb-2">
              Medida
            </p>
            <div className="flex flex-wrap gap-1.5">
              {product.sizes.map((s) => {
                const active = s.id === selectedSize.id;
                return (
                  <button
                    key={s.id}
                    onClick={() => setSelectedSize(s)}
                    className={[
                      "px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all duration-200",
                      active
                        ? "bg-copper-500 text-white shadow-[0_0_12px_-2px_rgba(117,99,69,0.4)]"
                        : "bg-stone-100 dark:bg-steel-800 text-stone-600 dark:text-steel-300 border border-stone-200 dark:border-steel-700 hover:border-copper-400/50 dark:hover:border-copper-600/50 hover:text-copper-500 dark:hover:text-copper-300",
                    ].join(" ")}
                  >
                    {s.medida}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex-1" />

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-stone-100 dark:border-steel-800/60">
          <div className="flex-1 min-w-0">
            <p className="text-[10px] uppercase tracking-widest text-stone-400 dark:text-steel-500 mb-0.5">
              {sinPrecioMayorista
                ? "Mayorista"
                : precioFest != null
                  ? "Precio festival"
                  : useMayPrice
                    ? "Precio mayorista"
                    : "Precio"}
            </p>
            {sinPrecioMayorista ? (
              <p className="text-sm text-stone-400 dark:text-steel-400 italic">Sin precio</p>
            ) : selectedSize.precio > 0 ? (
              <>
                {precioTachado != null && (
                  <p className="text-xs text-stone-400 dark:text-steel-500 line-through tabular-nums leading-none mb-1">
                    {formatARS(precioTachado)}
                  </p>
                )}
                <p className="font-sans text-[1.35rem] leading-none font-bold tracking-tight text-gradient-copper tabular-nums truncate">
                  {formatARS(precio!)}
                </p>
              </>
            ) : (
              <p className="text-sm text-stone-400 dark:text-steel-400 italic">Consultar</p>
            )}
          </div>
          {!sinPrecioMayorista && (
            <button
              onClick={handleAdd}
              className="shrink-0 bg-copper-500 hover:bg-copper-400 text-white font-semibold text-[11px] uppercase tracking-widest px-3 py-2 rounded-md transition-all hover:scale-105 active:scale-95 flex items-center gap-1"
              aria-label={`Agregar ${product.nombre} al carrito`}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
                <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
              </svg>
              Agregar
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
