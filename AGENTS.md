<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs. conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.

<!-- END:nextjs-agent-rules -->

# Cuchillos Galucho — sitio

Next.js 16 / React 19 / Tailwind 4. Web de catálogo y venta mayorista de cuchillos artesanales.

- **Catálogo y precios**: viven en un Google Sheet (hoja `INVENTARIO`) sincronizado vía Apps Script en `apps-script/Code.gs`. `TOTAL` es el precio mayorista en pesos (lo calcula el Sheet con el dólar de `COSTOS!M2`, que actualiza solo `actualizarDolar()`). Precio minorista = `TOTAL × (1 + COSTOS!M5/100)` (hoy M5 = 80), salvo piedras (% fijo en `catalogo.js`). Raúl puede ver/cambiar M5 y ver/actualizar el dólar desde su panel (`PreciosModal`). Las imágenes de producto siguen la convención `N.png` (numeradas por rango) sobre fondo blanco/transparente.
- **Hero de la portada** (`app/components/Hero.tsx`): usa `public/1.png` (foto real de un cuchillo, PNG con fondo transparente) como imagen flotante animada, vía `next/image`. Antes había un `<BladeSvg />` inline dibujado a mano con SVG — se reemplazó por la foto real; no reintroducir el SVG salvo pedido explícito.
- Componentes de página viven en `app/components/`; no hay carpeta `src/`.
- **Modo festival** (`app/lib/festival.ts`, `FestivalProvider`, `FestivalModal`): Raúl lo configura desde su panel en `/mayoristas`; se guarda en la hoja `FESTIVAL` (CLAVE | VALOR). Rige solo entre INICIO y FIN (hora Argentina, inclusive) y se apaga solo. Precio festival = precio mayorista × (1 + % de la familia/categoría, o `PCT_GENERAL`). Lo cobra Raúl en sus remitos y, si `PRECIOS_PUBLICOS`, lo ve el público; los demás mayoristas siguen con su precio. En festival el remito es "venta rápida" a nombre de "Festival <nombre> · Día N".
- **VENTAS** se escribe por nombre de columna; columnas nuevas: `ENVIO`, `FESTIVAL`, `DIA FESTIVAL`. `TOTAL REMITO` = productos + envío. Estadísticas en `/mayoristas/ventas` (lee VENTAS vía `ventas_listar`, con contraseña); los cálculos están en `app/lib/ventasStats.ts`. El panel filtra Todas / Festival (día por día) / Sin festival; colores de barras validados para daltonismo: cobre = sin festival, azul = festival.
- **Si el Apps Script falla**, `app/lib/catalogo.js` lanza el error (con un reintento) en vez de devolver productos demo, un % minorista inventado o el festival apagado: así Next sigue sirviendo la última página buena (ISR). `MOCK_PRODUCTS` solo se usa sin `SHEETS_WEBAPP_URL`. No reintroducir esos respaldos. Si el Sheet falla durante un build, el deploy falla y queda online el anterior.
- Cualquier cambio en `apps-script/Code.gs` requiere publicar una **nueva versión** de la implementación existente en Apps Script (no una implementación nueva, cambiaría la URL).
- Las server actions del panel que leen datos privados o escriben en el Sheet (ventas, accesos, festival, precios) exigen la contraseña de Raúl: las server actions se pueden invocar desde afuera.
