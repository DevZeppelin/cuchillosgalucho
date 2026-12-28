/**
 * Web App del catálogo — Cuchillos Galucho
 * =========================================
 *
 * Sirve el contenido del Google Sheet como JSON para la web (Next.js).
 *
 * Endpoints:
 *   GET  <url>                      → hoja INVENTARIO (solo columnas públicas)
 *   GET  <url>?sheet=ACCESOS_WEB    → hoja ACCESOS_WEB (clientes mayoristas)
 *   GET  <url>?config=precios       → { markupPct, dolar, dolarActualizado, … }
 *                                      (% minorista de COSTOS!M5 y dólar de COSTOS!M2)
 *   GET  <url>?config=festival      → config del modo festival (hoja FESTIVAL)
 *   POST <url>  body {accion:"venta", …}  → registra una venta en la hoja VENTAS
 *   POST <url>  body {accion:"acceso_web", password, nombre, celular, ciudad}
 *                                    → agrega un contacto a ACCESOS_WEB (panel de Raúl)
 *   POST <url>  body {accion:"festival_guardar", password, config}
 *                                    → guarda la config del modo festival (panel de Raúl)
 *   POST <url>  body {accion:"ventas_listar", password}
 *                                    → devuelve todas las filas de VENTAS (estadísticas)
 *   POST <url>  body {accion:"markup_guardar", password, markupPct}
 *                                    → cambia el % minorista (COSTOS!M5) desde el panel
 *   POST <url>  body {accion:"dolar_actualizar", password}
 *                                    → actualiza el dólar (COSTOS!M2) en el momento
 *
 *   Solo se sirven por ?sheet= las hojas de SHEETS_PUBLICAS — el resto
 *   (COSTOS, VENTAS, etc.) contienen datos internos y devuelven error.
 *
 * IMPORTANTE — columnas públicas:
 *   La URL del Web App es pública, así que para la hoja INVENTARIO solo se
 *   exponen las columnas de COLUMNAS_PUBLICAS. Los costos internos (HOJA,
 *   BOTON, SOLDADO, CORTE, M.OBRA, CABO, GASTOS, BRONCE, CAJA, TENEDOR,
 *   SUB TOTAL, X2, Extra, VAINA, JUEGO, VALORHOJA) nunca salen del sheet.
 *
 * Cómo desplegar (una sola vez):
 *   1. Abrir el Google Sheet nuevo → Extensiones → Apps Script
 *   2. Pegar este archivo completo reemplazando lo que haya
 *   3. Implementar → Nueva implementación → tipo "Aplicación web"
 *        - Ejecutar como: Yo
 *        - Acceso: Cualquier usuario
 *   4. Copiar la URL (termina en /exec) y ponerla en .env.local:
 *        SHEETS_WEBAPP_URL='https://script.google.com/macros/s/…/exec'
 *
 * Cómo actualizar el código después:
 *   Implementar → Administrar implementaciones → ✏️ editar → Versión: Nueva
 *   (si se crea una implementación nueva, cambia la URL y hay que
 *   actualizar .env.local)
 *
 * Dólar automático (una sola vez):
 *   El precio (TOTAL) se calcula con fórmulas del Sheet que toman el dólar
 *   de COSTOS!M2. Para que esa celda se actualice sola con el dólar oficial
 *   todos los días (y el precio se ajuste solo si sube el dólar):
 *     1. En el editor de Apps Script → reloj ⏰ "Activadores" (Triggers)
 *          en el menú lateral izquierdo → "+ Añadir activador"
 *     2. Función a ejecutar: actualizarDolar
 *     3. Origen del evento: Basado en tiempo → Temporizador diario
 *        → elegir un horario (ej: 6–7 de la mañana) → Guardar
 *   A partir de ahí corre solo. Si la API del dólar falla algún día, la
 *   celda conserva el último valor válido (no la deja en blanco ni rompe
 *   el sheet).
 *
 * Modo festival (hoja FESTIVAL):
 *   La crea y la reescribe el panel de Raúl. Es una tabla CLAVE | VALOR:
 *     HABILITADO SI/NO · NOMBRE · INICIO y FIN (AAAA-MM-DD) · PCT_GENERAL
 *     · PRECIOS_PUBLICOS SI/NO · y una fila "FAMILIA: <categoría>" por cada
 *     familia con % propio. Se puede editar a mano también.
 *   El festival rige solo entre INICIO y FIN (inclusive, hora Argentina):
 *   al pasar FIN la web vuelve sola a los precios normales.
 *
 * Recomendación en el Sheet:
 *   Formatear la columna IMAGEN como "Texto sin formato"
 *   (Formato → Número → Texto sin formato) para que valores como "7-9"
 *   no se autoconviertan en fechas.
 */

var SHEET_CATALOGO = "INVENTARIO";
var SHEET_VENTAS = "VENTAS";
var SHEET_ACCESOS = "ACCESOS_WEB";
var ACCESOS_HEADERS_DEFAULT = ["NOMBRE", "CELULAR", "CIUDAD"];

// Contraseña que debe mandar el panel de Raúl para poder agregar accesos.
// Ya se valida también del lado de Next.js; esto es una segunda barrera.
var PASSWORD_ACCESOS = "distribuidoraherrera@gmail.com";

// Únicas hojas que el web app sirve por ?sheet= (la URL es pública)
var SHEETS_PUBLICAS = ["INVENTARIO", "ACCESOS_WEB"];

// % de ganancia minorista: hoja COSTOS, celda M5 (ej: 90 → precio = TOTAL × 1.9)
var SHEET_COSTOS = "COSTOS";
var CELDA_MARKUP = "M5";
var MARKUP_DEFAULT = 90;

// Valor del dólar (oficial, venta): hoja COSTOS, celda M2. Las fórmulas del
// sheet que calculan TOTAL toman el dólar de acá — actualizarDolar() la
// mantiene al día sola (ver activador en el encabezado de este archivo).
var CELDA_DOLAR = "M2";
var URL_DOLAR_API = "https://dolarapi.com/v1/dolares/oficial";

// Propiedades del script donde actualizarDolar() deja registro de cuándo
// actualizó el dólar (y si falló), para mostrarlo en el panel de Raúl.
var PROP_DOLAR_ACTUALIZADO = "DOLAR_ACTUALIZADO";          // ISO: cuándo se escribió M2
var PROP_DOLAR_COTIZACION_FECHA = "DOLAR_COTIZACION_FECHA"; // ISO: fecha de la cotización (API)
var PROP_DOLAR_ERROR = "DOLAR_ERROR";                      // último error ("" si el último intento anduvo)
var PROP_DOLAR_ERROR_FECHA = "DOLAR_ERROR_FECHA";

// Columnas de VENTAS. Se escriben por NOMBRE de encabezado (no por posición):
// si a la hoja le falta alguna (ej: una VENTAS vieja sin ENVIO/FESTIVAL), se
// agrega al final sin tocar las que ya existen.
//   TOTAL REMITO = productos + ENVIO (se repite en cada fila del remito)
//   FESTIVAL / DIA FESTIVAL = solo en ventas hechas en modo festival
var VENTAS_HEADERS = [
  "FECHA",
  "REMITO",
  "VENDEDOR",
  "CLIENTE",
  "CIUDAD",
  "CELULAR",
  "PRODUCTO",
  "MEDIDA",
  "CANTIDAD",
  "PRECIO UNIT",
  "SUBTOTAL",
  "TOTAL REMITO",
  "ENVIO",
  "FESTIVAL",
  "DIA FESTIVAL",
];

var SHEET_FESTIVAL = "FESTIVAL";
var FESTIVAL_PCT_DEFAULT = 40;

var COLUMNAS_PUBLICAS = [
  "ID",
  "ORDEN",
  "IMAGEN",
  "SHEET",
  "MODELO",
  "DESCRIPCION",
  "UNIDADES",
  "TOTAL",
  "TIPOHOJA",
];

function doGet(e) {
  if (e && e.parameter && e.parameter.config === "precios") {
    return configPrecios_();
  }
  if (e && e.parameter && e.parameter.config === "festival") {
    return json_(leerFestival_());
  }

  var nombre =
    (e && e.parameter && e.parameter.sheet) ? String(e.parameter.sheet) : SHEET_CATALOGO;

  if (SHEETS_PUBLICAS.indexOf(nombre.toUpperCase()) === -1) {
    return json_({ error: "Hoja no disponible: " + nombre });
  }

  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombre);
  if (!hoja) {
    return json_({ error: "No existe la hoja: " + nombre });
  }

  // getDisplayValues() devuelve los valores tal como se ven en la hoja
  // ("$ 4.379", "1-3"), evitando que Sheets serialice fechas o números crudos.
  var valores = hoja.getDataRange().getDisplayValues();
  if (valores.length < 2) return json_([]);

  var headers = valores[0].map(function (h) {
    return String(h).trim();
  });

  // Para el inventario, solo dejar pasar las columnas públicas
  var esCatalogo = nombre.toUpperCase() === SHEET_CATALOGO;
  var visible = headers.map(function (h) {
    if (!h) return false;
    if (!esCatalogo) return true;
    return COLUMNAS_PUBLICAS.indexOf(h.toUpperCase()) !== -1;
  });

  var rows = [];
  for (var i = 1; i < valores.length; i++) {
    var fila = valores[i];
    var obj = {};
    var vacia = true;
    for (var c = 0; c < headers.length; c++) {
      if (!visible[c]) continue;
      var v = fila[c];
      if (String(v).trim() !== "") vacia = false;
      obj[headers[c]] = v;
    }
    if (!vacia) rows.push(obj);
  }

  return json_(rows);
}

// Config pública de precios: solo expone el % de markup y el dólar (que es
// la cotización oficial, pública), nunca el resto de la hoja COSTOS.
function configPrecios_() {
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_COSTOS);
  var markup = hoja ? Number(hoja.getRange(CELDA_MARKUP).getValue()) : NaN;
  if (isNaN(markup) || markup <= 0) markup = MARKUP_DEFAULT;
  var dolar = hoja ? Number(hoja.getRange(CELDA_DOLAR).getValue()) : NaN;
  var props = PropertiesService.getScriptProperties();
  return json_({
    markupPct: markup,
    dolar: isNaN(dolar) || dolar <= 0 ? null : dolar,
    dolarActualizado: props.getProperty(PROP_DOLAR_ACTUALIZADO) || "",
    dolarCotizacionFecha: props.getProperty(PROP_DOLAR_COTIZACION_FECHA) || "",
    dolarError: props.getProperty(PROP_DOLAR_ERROR) || "",
    dolarErrorFecha: props.getProperty(PROP_DOLAR_ERROR_FECHA) || "",
  });
}

/**
 * Cambia el % de ganancia minorista (COSTOS!M5) desde el panel de Raúl.
 * Protegido por contraseña. Si M5 tiene una fórmula no la pisa.
 * Deja una nota en la celda con quién/cuándo/valor anterior.
 *
 * Body esperado (JSON): { accion: "markup_guardar", password, markupPct }
 */
function guardarMarkup_(data) {
  if (!passwordOk_(data.password)) {
    return json_({ ok: false, error: "Contraseña incorrecta" });
  }
  var pct = numeroPct_(data.markupPct);
  if (pct === null || pct <= 0) {
    return json_({ ok: false, error: "El % tiene que ser un número mayor a 0" });
  }
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_COSTOS);
  if (!hoja) return json_({ ok: false, error: "No existe la hoja " + SHEET_COSTOS });

  var celda = hoja.getRange(CELDA_MARKUP);
  if (celda.getFormula()) {
    return json_({
      ok: false,
      error: SHEET_COSTOS + "!" + CELDA_MARKUP + " tiene una fórmula: cambialo directamente en el Sheet",
    });
  }
  var anterior = celda.getValue();
  celda.setValue(pct);
  celda.setNote(
    "Cambiado desde el panel de Raúl el " +
      Utilities.formatDate(new Date(), "America/Argentina/Buenos_Aires", "dd/MM/yyyy HH:mm") +
      " (antes: " + anterior + ")"
  );
  return json_({ ok: true, markupPct: pct, anterior: anterior });
}

/**
 * Entrada de todos los POST. Body JSON con `accion`:
 *   "venta"            → registrarVenta_
 *   "acceso_web"       → registrarAccesoWeb_   (con contraseña)
 *   "festival_guardar" → guardarFestival_      (con contraseña)
 *   "ventas_listar"    → listarVentas_         (con contraseña)
 *   "markup_guardar"   → guardarMarkup_        (con contraseña)
 *   "dolar_actualizar" → actualizarDolar       (con contraseña)
 */
function doPost(e) {
  var data;
  try {
    data = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: "JSON inválido" });
  }

  if (!data || !data.accion) {
    return json_({ ok: false, error: "Payload inválido" });
  }

  switch (data.accion) {
    case "venta":
      return registrarVenta_(data);
    case "acceso_web":
      return registrarAccesoWeb_(data);
    case "festival_guardar":
      return guardarFestival_(data);
    case "ventas_listar":
      return listarVentas_(data);
    case "markup_guardar":
      return guardarMarkup_(data);
    case "dolar_actualizar":
      if (!passwordOk_(data.password)) {
        return json_({ ok: false, error: "Contraseña incorrecta" });
      }
      return json_(actualizarDolar());
  }
  return json_({ ok: false, error: "Payload inválido" });
}

function passwordOk_(p) {
  return String(p || "").trim().toLowerCase() === PASSWORD_ACCESOS;
}

/**
 * Registra una venta (remito de Raúl) en la hoja VENTAS — una fila por ítem.
 * Si la hoja no existe, la crea con los encabezados de VENTAS_HEADERS.
 *
 * Body esperado (JSON):
 *   { accion: "venta", remito, vendedor, cliente, ciudad, celular,
 *     total,          // productos + envío
 *     envio,          // costo de envío del remito (0 si no tiene)
 *     festival,       // nombre del festival ("" fuera del modo festival)
 *     diaFestival,    // 1, 2, 3… (0 fuera del modo festival)
 *     items: [{ producto, medida, cantidad, precioUnit, subtotal }] }
 */
function registrarVenta_(data) {
  if (!Array.isArray(data.items) || data.items.length === 0) {
    return json_({ ok: false, error: "Payload inválido" });
  }

  // En el festival se venden varios remitos por minuto (y quizás desde más de
  // un celular): el lock evita que dos ventas escriban en la misma fila.
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    return json_({ ok: false, error: "El sheet está ocupado, reintentá en unos segundos" });
  }

  var filas;
  try {
    var hoja = hojaVentas_();
    var headers = asegurarColumnas_(hoja, VENTAS_HEADERS);

    var fecha = new Date();
    var envio = Math.max(0, Number(data.envio) || 0);
    var dia = Number(data.diaFestival) || 0;

    filas = data.items.map(function (it) {
      var fila = [];
      for (var c = 0; c < headers.length; c++) fila.push("");
      function set(nombre, valor) {
        var i = headers.indexOf(nombre);
        if (i !== -1) fila[i] = valor;
      }
      set("FECHA", fecha);
      set("REMITO", String(data.remito || ""));
      set("VENDEDOR", String(data.vendedor || ""));
      set("CLIENTE", String(data.cliente || ""));
      set("CIUDAD", String(data.ciudad || ""));
      set("CELULAR", String(data.celular || ""));
      set("PRODUCTO", String(it.producto || ""));
      set("MEDIDA", String(it.medida || ""));
      set("CANTIDAD", Number(it.cantidad) || 0);
      set("PRECIO UNIT", Number(it.precioUnit) || 0);
      set("SUBTOTAL", Number(it.subtotal) || 0);
      set("TOTAL REMITO", Number(data.total) || 0);
      set("ENVIO", envio);
      set("FESTIVAL", String(data.festival || ""));
      set("DIA FESTIVAL", dia > 0 ? dia : "");
      return fila;
    });

    hoja
      .getRange(hoja.getLastRow() + 1, 1, filas.length, headers.length)
      .setValues(filas);
  } finally {
    lock.releaseLock();
  }

  return json_({ ok: true, filas: filas.length });
}

function hojaVentas_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var hoja = ss.getSheetByName(SHEET_VENTAS);
  if (!hoja) {
    hoja = ss.insertSheet(SHEET_VENTAS);
    hoja.appendRow(VENTAS_HEADERS);
    hoja.getRange(1, 1, 1, VENTAS_HEADERS.length).setFontWeight("bold");
    hoja.setFrozenRows(1);
  }
  return hoja;
}

/**
 * Devuelve los encabezados de la fila 1 (MAYÚSCULAS, sin espacios extra) y
 * agrega al final los de `requeridas` que falten.
 */
function asegurarColumnas_(hoja, requeridas) {
  var lastCol = Math.max(hoja.getLastColumn(), 1);
  var headers = hoja.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h).trim().toUpperCase();
  });
  // Hoja recién creada sin nada en la fila 1
  if (headers.length === 1 && headers[0] === "") headers = [];

  requeridas.forEach(function (nombre) {
    if (headers.indexOf(nombre) === -1) {
      headers.push(nombre);
      hoja.getRange(1, headers.length).setValue(nombre).setFontWeight("bold");
    }
  });
  return headers;
}

/**
 * Devuelve todas las filas de VENTAS para el panel de estadísticas de Raúl.
 * Protegido por contraseña: VENTAS tiene datos de clientes y montos.
 *
 * Body esperado (JSON): { accion: "ventas_listar", password }
 * Respuesta: { ok: true, ventas: [{ fecha (ISO), remito, vendedor, cliente,
 *   ciudad, celular, producto, medida, cantidad, precioUnit, subtotal,
 *   totalRemito, envio, festival, diaFestival }] }
 */
function listarVentas_(data) {
  if (!passwordOk_(data.password)) {
    return json_({ ok: false, error: "Contraseña incorrecta" });
  }

  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_VENTAS);
  if (!hoja || hoja.getLastRow() < 2) return json_({ ok: true, ventas: [] });

  var valores = hoja.getDataRange().getValues();
  var headers = valores[0].map(function (h) {
    return String(h).trim().toUpperCase();
  });
  var campos = {
    fecha: "FECHA",
    remito: "REMITO",
    vendedor: "VENDEDOR",
    cliente: "CLIENTE",
    ciudad: "CIUDAD",
    celular: "CELULAR",
    producto: "PRODUCTO",
    medida: "MEDIDA",
    cantidad: "CANTIDAD",
    precioUnit: "PRECIO UNIT",
    subtotal: "SUBTOTAL",
    totalRemito: "TOTAL REMITO",
    envio: "ENVIO",
    festival: "FESTIVAL",
    diaFestival: "DIA FESTIVAL",
  };
  var idx = {};
  Object.keys(campos).forEach(function (k) {
    idx[k] = headers.indexOf(campos[k]);
  });
  var numericos = ["cantidad", "precioUnit", "subtotal", "totalRemito", "envio", "diaFestival"];

  var ventas = [];
  for (var i = 1; i < valores.length; i++) {
    var fila = valores[i];
    var venta = {};
    var vacia = true;
    Object.keys(campos).forEach(function (k) {
      var v = idx[k] === -1 ? "" : fila[idx[k]];
      if (v !== "" && v !== null) vacia = false;
      if (k === "fecha") {
        venta[k] = v instanceof Date ? v.toISOString() : String(v);
      } else if (numericos.indexOf(k) !== -1) {
        venta[k] = Number(v) || 0;
      } else {
        venta[k] = String(v);
      }
    });
    if (!vacia) ventas.push(venta);
  }

  return json_({ ok: true, ventas: ventas });
}

/* ── Modo festival ─────────────────────────────────────────────── */

function esSi_(v) {
  return /^(si|sí|s|yes|true|1|x)$/i.test(String(v || "").trim());
}

// "35", "35%", "35,5" → número; null si no es un % válido
function numeroPct_(v) {
  var s = String(v === undefined || v === null ? "" : v)
    .replace("%", "")
    .replace(",", ".")
    .trim();
  if (s === "") return null;
  var n = Number(s);
  return isFinite(n) && n >= 0 && n <= 500 ? n : null;
}

// "2027-01-05" o "5/1/2027" (día/mes/año) → "2027-01-05"; "" si no es fecha
function fechaIso_(v) {
  var s = String(v || "").trim();
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return m[1] + "-" + pad2_(m[2]) + "-" + pad2_(m[3]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return m[3] + "-" + pad2_(m[2]) + "-" + pad2_(m[1]);
  return "";
}

function pad2_(n) {
  return ("0" + Number(n)).slice(-2);
}

/** Lee la hoja FESTIVAL (CLAVE | VALOR). Sin hoja → festival desactivado. */
function leerFestival_() {
  var cfg = {
    habilitado: false,
    nombre: "",
    inicio: "",
    fin: "",
    pctGeneral: FESTIVAL_PCT_DEFAULT,
    preciosPublicos: true,
    familias: {},
  };
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_FESTIVAL);
  if (!hoja || hoja.getLastRow() < 2) return cfg;

  var valores = hoja.getRange(1, 1, hoja.getLastRow(), 2).getDisplayValues();
  for (var i = 1; i < valores.length; i++) {
    var clave = String(valores[i][0]).trim();
    var valor = String(valores[i][1]).trim();
    if (!clave) continue;
    var claveUp = clave.toUpperCase();

    if (claveUp.indexOf("FAMILIA:") === 0) {
      var fam = clave.slice("FAMILIA:".length).trim();
      var pctFam = numeroPct_(valor);
      if (fam && pctFam !== null) cfg.familias[fam] = pctFam;
      continue;
    }

    switch (claveUp) {
      case "HABILITADO":
        cfg.habilitado = esSi_(valor);
        break;
      case "NOMBRE":
        cfg.nombre = valor;
        break;
      case "INICIO":
        cfg.inicio = fechaIso_(valor);
        break;
      case "FIN":
        cfg.fin = fechaIso_(valor);
        break;
      case "PCT_GENERAL":
        var pct = numeroPct_(valor);
        if (pct !== null) cfg.pctGeneral = pct;
        break;
      case "PRECIOS_PUBLICOS":
        cfg.preciosPublicos = esSi_(valor);
        break;
    }
  }
  return cfg;
}

/**
 * Guarda la config del modo festival en la hoja FESTIVAL (la crea si no
 * existe y la reescribe entera). Protegido por contraseña.
 *
 * Body esperado (JSON):
 *   { accion: "festival_guardar", password,
 *     config: { habilitado, nombre, inicio, fin, pctGeneral, preciosPublicos,
 *               familias: { "<categoría>": pct } } }
 */
function guardarFestival_(data) {
  if (!passwordOk_(data.password)) {
    return json_({ ok: false, error: "Contraseña incorrecta" });
  }

  var c = data.config || {};
  var habilitado = c.habilitado === true;
  var nombre = String(c.nombre || "").trim();
  var inicio = fechaIso_(c.inicio);
  var fin = fechaIso_(c.fin);
  if (habilitado && (!nombre || !inicio || !fin || fin < inicio)) {
    return json_({ ok: false, error: "Faltan datos del festival (nombre y fechas)" });
  }
  var pctGeneral = numeroPct_(c.pctGeneral);
  if (pctGeneral === null) pctGeneral = FESTIVAL_PCT_DEFAULT;

  var filas = [
    ["CLAVE", "VALOR"],
    ["HABILITADO", habilitado ? "SI" : "NO"],
    ["NOMBRE", nombre],
    ["INICIO", inicio],
    ["FIN", fin],
    ["PCT_GENERAL", String(pctGeneral)],
    ["PRECIOS_PUBLICOS", c.preciosPublicos === false ? "NO" : "SI"],
  ];
  var familias = c.familias && typeof c.familias === "object" ? c.familias : {};
  Object.keys(familias).forEach(function (fam) {
    var nombreFam = String(fam).trim();
    var pct = numeroPct_(familias[fam]);
    if (nombreFam && pct !== null) filas.push(["FAMILIA: " + nombreFam, String(pct)]);
  });

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    return json_({ ok: false, error: "El sheet está ocupado, reintentá en unos segundos" });
  }
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var hoja = ss.getSheetByName(SHEET_FESTIVAL) || ss.insertSheet(SHEET_FESTIVAL);
    hoja.clearContents();
    // Texto plano: que Sheets no convierta las fechas ni los % por su cuenta
    hoja.getRange(1, 1, filas.length, 2).setNumberFormat("@");
    hoja.getRange(1, 1, filas.length, 2).setValues(filas);
    hoja.getRange(1, 1, 1, 2).setFontWeight("bold");
    hoja.setFrozenRows(1);
    hoja
      .getRange("A1")
      .setNote(
        "Lo escribe el panel de Raúl (Modo festival). Fechas AAAA-MM-DD, " +
          "% sobre el precio mayorista. FAMILIA: <categoría> = % propio de esa familia."
      );
  } finally {
    lock.releaseLock();
  }

  return json_({ ok: true, config: leerFestival_() });
}

/**
 * Agrega un contacto mayorista (nombre, celular, ciudad) a la hoja
 * ACCESOS_WEB — usado por el panel de Raúl. Si la hoja no existe la crea;
 * si existe pero le faltan columnas NOMBRE/CELULAR/CIUDAD, las agrega al
 * final para no romper columnas ya usadas (ej: MAIL).
 *
 * Body esperado (JSON):
 *   { accion: "acceso_web", password, nombre, celular, ciudad }
 */
function registrarAccesoWeb_(data) {
  if (!passwordOk_(data.password)) {
    return json_({ ok: false, error: "Contraseña incorrecta" });
  }

  var celular = String(data.celular || "").replace(/\D/g, "");
  var nombre = String(data.nombre || "").trim();
  var ciudad = String(data.ciudad || "").trim();

  if (!nombre || celular.length < 8) {
    return json_({ ok: false, error: "Faltan datos: nombre y celular son obligatorios" });
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var hoja = ss.getSheetByName(SHEET_ACCESOS);

  if (!hoja) {
    hoja = ss.insertSheet(SHEET_ACCESOS);
    hoja.appendRow(ACCESOS_HEADERS_DEFAULT);
    hoja.getRange(1, 1, 1, ACCESOS_HEADERS_DEFAULT.length).setFontWeight("bold");
    hoja.setFrozenRows(1);
  }

  var lastCol = Math.max(hoja.getLastColumn(), 1);
  var headers = hoja.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h).trim().toUpperCase();
  });

  function colIndex(nombreCol) {
    var idx = headers.indexOf(nombreCol);
    if (idx === -1) {
      headers.push(nombreCol);
      hoja.getRange(1, headers.length).setValue(nombreCol).setFontWeight("bold");
      idx = headers.length - 1;
    }
    return idx;
  }

  var iNombre = colIndex("NOMBRE");
  var iCelular = colIndex("CELULAR");
  var iCiudad = colIndex("CIUDAD");

  var fila = new Array(headers.length).fill("");
  fila[iNombre] = nombre;
  fila[iCelular] = celular;
  fila[iCiudad] = ciudad;

  hoja.getRange(hoja.getLastRow() + 1, 1, 1, fila.length).setValues([fila]);

  return json_({ ok: true });
}

/**
 * Trae el dólar oficial (venta) y lo escribe en COSTOS!M2. Las fórmulas del
 * sheet que arman TOTAL a partir de esa celda recalculan solas apenas
 * cambia, así que el precio queda al día automáticamente.
 *
 * Se ejecuta sola vía un activador diario basado en tiempo (configurar una
 * vez desde el editor de Apps Script — ver el encabezado de este archivo).
 * También se puede correr a mano desde el editor para probarla.
 */
function actualizarDolar() {
  var props = PropertiesService.getScriptProperties();
  var hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_COSTOS);
  if (!hoja) {
    Logger.log("[dolar] No existe la hoja " + SHEET_COSTOS);
    return { ok: false, error: "No existe la hoja " + SHEET_COSTOS };
  }

  try {
    var res = UrlFetchApp.fetch(URL_DOLAR_API, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) {
      throw new Error("HTTP " + res.getResponseCode());
    }
    var data = JSON.parse(res.getContentText());
    var venta = Number(data && data.venta);
    if (!venta || isNaN(venta) || venta <= 0) {
      throw new Error("Respuesta inválida: " + res.getContentText());
    }
    hoja.getRange(CELDA_DOLAR).setValue(venta);
    var ok = {};
    ok[PROP_DOLAR_ACTUALIZADO] = new Date().toISOString();
    ok[PROP_DOLAR_COTIZACION_FECHA] = String((data && data.fechaActualizacion) || "");
    ok[PROP_DOLAR_ERROR] = "";
    ok[PROP_DOLAR_ERROR_FECHA] = "";
    props.setProperties(ok);
    Logger.log("[dolar] Actualizado a " + venta);
    return { ok: true, dolar: venta };
  } catch (err) {
    // Si la API falla, no tocar la celda: el sheet conserva el último valor válido
    var msg = err && err.message ? err.message : String(err);
    var fallo = {};
    fallo[PROP_DOLAR_ERROR] = msg.slice(0, 300);
    fallo[PROP_DOLAR_ERROR_FECHA] = new Date().toISOString();
    props.setProperties(fallo);
    Logger.log("[dolar] No se pudo actualizar: " + msg);
    return { ok: false, error: "No se pudo traer el dólar: " + msg };
  }
}

function json_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(
    ContentService.MimeType.JSON
  );
}
