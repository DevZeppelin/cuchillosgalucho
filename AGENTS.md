<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs. conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.

<!-- END:nextjs-agent-rules -->

# Cuchillos Galucho — sitio

Next.js 16 / React 19 / Tailwind 4. Web de catálogo y venta mayorista de cuchillos artesanales.

- **Catálogo y precios**: viven en un Google Sheet (hoja `INVENTARIO`) sincronizado vía Apps Script en `apps-script/Code.gs`. El precio final es `TOTAL × 1.9`. Las imágenes de producto siguen la convención `N.png` (numeradas por rango) sobre fondo blanco/transparente.
- **Hero de la portada** (`app/components/Hero.tsx`): usa `public/1.png` (foto real de un cuchillo, PNG con fondo transparente) como imagen flotante animada, vía `next/image`. Antes había un `<BladeSvg />` inline dibujado a mano con SVG — se reemplazó por la foto real; no reintroducir el SVG salvo pedido explícito.
- Componentes de página viven en `app/components/`; no hay carpeta `src/`.
- **Modo festival** (`app/lib/festival.ts`, `FestivalProvider`, `FestivalModal`): Raúl lo configura desde su panel en `/mayoristas`; se guarda en la hoja `FESTIVAL` (CLAVE | VALOR). Rige solo entre INICIO y FIN (hora Argentina, inclusive) y se apaga solo. Precio festival = precio mayorista × (1 + % de la familia/categoría, o `PCT_GENERAL`). Lo cobra Raúl en sus remitos y, si `PRECIOS_PUBLICOS`, lo ve el público; los demás mayoristas siguen con su precio. En festival el remito es "venta rápida" a nombre de "Festival <nombre> · Día N".
- **VENTAS** se escribe por nombre de columna; columnas nuevas: `ENVIO`, `FESTIVAL`, `DIA FESTIVAL`. `TOTAL REMITO` = productos + envío. Estadísticas en `/mayoristas/ventas` (lee VENTAS vía `ventas_listar`, con contraseña).
- Cualquier cambio en `apps-script/Code.gs` requiere publicar una **nueva versión** de la implementación existente en Apps Script (no una implementación nueva, cambiaría la URL).
