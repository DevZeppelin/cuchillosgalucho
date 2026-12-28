import type { Metadata } from "next";
import { VentasPanel } from "./VentasPanel";

export const metadata: Metadata = {
  title: "Estadísticas de ventas — Panel de Raúl",
  robots: { index: false, follow: false },
};

export default function VentasPage() {
  return (
    <section className="relative pt-10 lg:pt-16 pb-24">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <VentasPanel />
      </div>
    </section>
  );
}
