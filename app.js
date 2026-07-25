// ============================================================
//  Lector de PDF con notas — lógica
//  Todo en el navegador. No guarda el PDF, solo las anotaciones
//  (texto + coordenadas) en localStorage, por documento.
// ============================================================

// ---------- Aviso de errores en pantalla (para diagnóstico fácil) ----------
function mostrarError(msg) {
  let b = document.getElementById("errorBanner");
  if (!b) {
    b = document.createElement("div");
    b.id = "errorBanner";
    b.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:9999;background:#b91c1c;" +
      "color:#fff;padding:12px 16px;font:14px system-ui;white-space:pre-wrap;box-shadow:0 2px 8px rgba(0,0,0,.3)";
    document.addEventListener("DOMContentLoaded", () => document.body.prepend(b));
    if (document.body) document.body.prepend(b);
  }
  b.textContent = "⚠️ Error: " + msg;
}

// Aviso breve no intrusivo (abajo, centrado)
let _avisoTimer;
function mostrarAviso(msg) {
  let t = document.getElementById("avisoToast");
  if (!t) {
    t = document.createElement("div");
    t.id = "avisoToast";
    t.style.cssText = "position:fixed;bottom:22px;left:50%;transform:translateX(-50%);" +
      "background:#111827;color:#fff;padding:10px 18px;border-radius:10px;font:14px system-ui;" +
      "z-index:9999;box-shadow:0 4px 14px rgba(0,0,0,.35);opacity:0;transition:opacity .2s";
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.style.opacity = "1";
  clearTimeout(_avisoTimer);
  _avisoTimer = setTimeout(() => { t.style.opacity = "0"; }, 1800);
}

// --- Corrección de texto mal codificado en algunos PDF ---
// Ciertos PDF (p. ej. resoluciones públicas) guardan las letras con tilde con
// códigos equivocados, y al extraer el texto salen símbolos raros. Esta tabla
// los reemplaza por la letra correcta. Se aplica solo al MOSTRAR/EXPORTAR
// (el dato guardado queda intacto). Amplía la tabla si aparecen más casos.
const MAPA_CORRECCION = {
  "·": "á", // ·  -> á
  "Û": "ó", // Û  -> ó
  "È": "é", // È  -> é
  "Ì": "í", // Ì  -> í
  "˙": "ú", // ˙  -> ú
  "Ò": "ñ", // Ò  -> ñ
  "⁄": "Ú", // ⁄  -> Ú
  "Õ": "Í", // Õ  -> Í
  "∞": "°", // ∞ -> °
  "∫": "°", // ∫ -> °
};
function corregirTexto(s) {
  if (!s) return s;
  let out = s;
  for (const malo in MAPA_CORRECCION) out = out.split(malo).join(MAPA_CORRECCION[malo]);
  // Estos también pueden ser comillas (”) o puntos suspensivos (…) legítimos:
  // solo se corrigen cuando van pegados a una letra (dentro de una palabra).
  out = out.replace(/”(?=[A-Za-zÁÉÍÓÚÑáéíóúñ])/g, "Ó"); // ” -> Ó (LICITACIÓN)
  out = out.replace(/…(?=[A-Za-zÁÉÍÓÚÑáéíóúñ])/g, "É"); // … -> É (TÉCNICOS)
  return out;
}

// Cuadro para pedir texto (reemplazo de prompt(), que Electron no soporta).
// Devuelve una promesa con el texto, o null si se cancela.
function pedirTexto(titulo, valorInicial = "") {
  return new Promise((resolve) => {
    const ov = document.createElement("div");
    ov.className = "modal";
    ov.innerHTML = `
      <div class="modal-caja">
        <h3></h3>
        <input class="modal-input" type="text" />
        <div class="modal-acciones">
          <span style="flex:1"></span>
          <button class="btn-sec cancelar">Cancelar</button>
          <button class="btn-primario aceptar">Aceptar</button>
        </div>
      </div>`;
    ov.querySelector("h3").textContent = titulo;
    const input = ov.querySelector(".modal-input");
    input.value = valorInicial;
    document.body.appendChild(ov);
    input.focus(); input.select();
    const cerrar = (val) => { ov.remove(); resolve(val); };
    ov.querySelector(".aceptar").addEventListener("click", () => cerrar(input.value));
    ov.querySelector(".cancelar").addEventListener("click", () => cerrar(null));
    ov.addEventListener("mousedown", (e) => { if (e.target === ov) cerrar(null); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); cerrar(input.value); }
      else if (e.key === "Escape") { e.preventDefault(); cerrar(null); }
    });
  });
}

// Confirmación propia (por consistencia con Electron). Promesa booleana.
function pedirConfirm(mensaje) {
  return new Promise((resolve) => {
    const ov = document.createElement("div");
    ov.className = "modal";
    ov.innerHTML = `
      <div class="modal-caja">
        <p style="margin:0 0 16px;line-height:1.5"></p>
        <div class="modal-acciones">
          <span style="flex:1"></span>
          <button class="btn-sec cancelar">Cancelar</button>
          <button class="btn-primario aceptar">Aceptar</button>
        </div>
      </div>`;
    ov.querySelector("p").textContent = mensaje;
    document.body.appendChild(ov);
    const cerrar = (val) => { ov.remove(); resolve(val); };
    ov.querySelector(".aceptar").addEventListener("click", () => cerrar(true));
    ov.querySelector(".cancelar").addEventListener("click", () => cerrar(false));
    ov.addEventListener("mousedown", (e) => { if (e.target === ov) cerrar(false); });
  });
}
// Ignoramos el "ruido" de extensiones del navegador (billeteras cripto, etc.)
const RUIDO = /provider|chain|ethereum|metamask|web3|evmask|walletrouter|inpage/i;
function esRuidoExterno(filename, msg) {
  if (filename && !filename.startsWith(location.origin)) return true; // viene de una extensión
  if (msg && RUIDO.test(msg)) return true;
  return false;
}
window.addEventListener("error", (e) => {
  if (esRuidoExterno(e.filename, e.message)) return;
  mostrarError(e.message);
});
window.addEventListener("unhandledrejection", (e) => {
  const msg = (e.reason && e.reason.message) || String(e.reason);
  if (esRuidoExterno(null, msg)) return;
  mostrarError(msg);
});

// Si PDF.js no cargó, avisamos claramente
if (typeof pdfjsLib === "undefined") {
  mostrarError("No se pudo cargar PDF.js. Revisa que exista la carpeta 'vendor'.");
} else {
  pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js"; // copia local
}

// ---------- Estado ----------
let pdfDoc = null;         // documento PDF.js abierto
let docId = null;          // huella (SHA-256) del PDF actual
let docNombre = "";        // nombre del archivo
let escala = 1.2;          // zoom actual
let anotaciones = [];      // anotaciones del documento actual
let tamanosBase = {};      // { numPagina: {w, h} } a escala 1
let paginaActual = 1;
let observer = null;

let modoResaltar = false;
let modoNota = false;

// Estado del modal de nota mientras se edita
let notaEnEdicion = null;  // { tipo, pagina, punto?, color, categoria, idExistente? }
let colorSel = "#ffd54f";
let carpetasColapsadas = new Set(); // carpetas contraídas en el panel Guardados
let carpetas = [];                  // carpetas creadas por el usuario (incluye vacías)
let arrastrandoId = null;           // id de la anotación que se está arrastrando

const COLORES = ["#ffd54f", "#4ade80", "#60a5fa", "#f472b6", "#fb923c"];

// ---------- Utilidades de persistencia ----------
const K_INDEX = "lectorpdf:index";
const kDoc = (id) => "lectorpdf:doc:" + id;

function leerIndex() {
  try { return JSON.parse(localStorage.getItem(K_INDEX)) || []; } catch { return []; }
}
function guardarIndex(idx) { localStorage.setItem(K_INDEX, JSON.stringify(idx)); }

function registrarEnBiblioteca() {
  let idx = leerIndex();
  const existente = idx.find((d) => d.id === docId);
  if (existente) {
    existente.nombre = docNombre;
    existente.ultimaApertura = Date.now();
  } else {
    idx.push({ id: docId, nombre: docNombre, ultimaApertura: Date.now() });
  }
  guardarIndex(idx);
}

function cargarAnotaciones() {
  try {
    const d = JSON.parse(localStorage.getItem(kDoc(docId)));
    anotaciones = (d && d.anotaciones) || [];
    carpetas = (d && d.carpetas) || [];
  } catch { anotaciones = []; carpetas = []; }
}
function guardar() {
  localStorage.setItem(kDoc(docId), JSON.stringify({
    id: docId, nombre: docNombre, anotaciones, carpetas,
  }));
  renderGuardados();
}

// Huella simple del archivo (FNV-1a sobre una muestra de bytes + tamaño).
// No necesita crypto.subtle, así funciona también con doble clic (file://).
function hashArchivo(bytes) {
  let h = 0x811c9dc5;
  const paso = Math.max(1, Math.floor(bytes.length / 8192)); // muestrea ~8k bytes
  for (let i = 0; i < bytes.length; i += paso) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return bytes.length.toString(36) + "-" + (h >>> 0).toString(36);
}
function nuevoId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

// ============================================================
//  Abrir un PDF
// ============================================================
async function abrirArchivo(file) {
  if (!file) return;
  try {
    await _abrirArchivo(file);
  } catch (err) {
    mostrarError("al abrir el PDF: " + (err && err.message ? err.message : err));
  }
}
async function _abrirArchivo(file) {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  // Huella para reconocer el documento (se calcula antes de que PDF.js use los bytes)
  docId = hashArchivo(bytes);
  docNombre = file.name;

  pdfDoc = await pdfjsLib.getDocument({ data: bytes }).promise;

  cargarAnotaciones();
  registrarEnBiblioteca();

  document.getElementById("docNombre").textContent = docNombre;
  document.getElementById("bienvenida")?.remove();

  await medirPaginas();
  construirPaginas();
  renderGuardados();
  renderBiblioteca();
  actualizarPagInfo();
}

// Obtiene el tamaño (a escala 1) de cada página para armar el scroll
async function medirPaginas() {
  tamanosBase = {};
  for (let n = 1; n <= pdfDoc.numPages; n++) {
    const page = await pdfDoc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    tamanosBase[n] = { w: vp.width, h: vp.height };
  }
}

// ============================================================
//  Construcción y render de páginas (perezoso)
// ============================================================
function construirPaginas() {
  const visor = document.getElementById("visor");
  // Limpiamos páginas previas (deja intacto lo demás)
  visor.querySelectorAll(".pagina").forEach((p) => p.remove());

  if (observer) observer.disconnect();
  observer = new IntersectionObserver(onIntersect, { root: visor, rootMargin: "300px 0px" });

  for (let n = 1; n <= pdfDoc.numPages; n++) {
    const cont = document.createElement("div");
    cont.className = "pagina";
    cont.dataset.num = n;
    aplicarTamano(cont, n);
    cont.innerHTML = `<canvas></canvas><div class="capa-texto"></div><div class="capa-anot"></div>`;
    visor.appendChild(cont);
    observer.observe(cont);
  }
}

function aplicarTamano(cont, n) {
  const t = tamanosBase[n];
  cont.style.width = t.w * escala + "px";
  cont.style.height = t.h * escala + "px";
  cont.style.setProperty("--scale-factor", escala); // requerido por la capa de texto
}

function onIntersect(entradas) {
  entradas.forEach((e) => { if (e.isIntersecting) renderPagina(e.target); });
}

async function renderPagina(cont) {
  const n = +cont.dataset.num;
  if (cont.dataset.rendered === "1" || cont.dataset.rendering === "1") return;
  cont.dataset.rendering = "1";

  const page = await pdfDoc.getPage(n);
  const viewport = page.getViewport({ scale: escala });
  const canvas = cont.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;

  canvas.width = Math.floor(viewport.width * dpr);
  canvas.height = Math.floor(viewport.height * dpr);
  canvas.style.width = viewport.width + "px";
  canvas.style.height = viewport.height + "px";

  await page.render({
    canvasContext: ctx,
    viewport,
    transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null,
  }).promise;

  // Capa de texto (para seleccionar/copiar/resaltar)
  const capaTexto = cont.querySelector(".capa-texto");
  capaTexto.innerHTML = "";
  const textContent = await page.getTextContent();
  await pdfjsLib.renderTextLayer({
    textContentSource: textContent, // nombre nuevo del parámetro
    textContent: textContent,       // nombre antiguo (compatibilidad)
    container: capaTexto,
    viewport,
    textDivs: [],
  }).promise;

  // Mejora la precisión de la selección: sin esto, al arrastrar un poco de más
  // sobre zonas vacías, la selección "salta" y toma mucho texto. (Técnica de PDF.js)
  const fin = document.createElement("div");
  fin.className = "endOfContent";
  capaTexto.appendChild(fin);
  const marcarSel = () => capaTexto.classList.add("seleccionando");
  capaTexto.addEventListener("mousedown", marcarSel);
  capaTexto.addEventListener("touchstart", marcarSel, { passive: true });

  dibujarAnotacionesPagina(n);

  cont.dataset.rendered = "1";
  cont.dataset.rendering = "0";
}

// Re-renderiza las páginas actualmente visibles (tras un zoom)
function refrescarVisibles() {
  const visor = document.getElementById("visor");
  visor.querySelectorAll(".pagina").forEach((cont) => {
    observer.unobserve(cont);
    observer.observe(cont); // vuelve a disparar el render si está visible
  });
}

// ============================================================
//  Dibujar anotaciones sobre una página
// ============================================================
function dibujarAnotacionesPagina(n) {
  const cont = document.querySelector(`.pagina[data-num="${n}"]`);
  if (!cont) return;
  const capa = cont.querySelector(".capa-anot");
  capa.innerHTML = "";
  const t = tamanosBase[n];
  const pw = t.w * escala, ph = t.h * escala;

  anotaciones.filter((a) => a.pagina === n).forEach((a) => {
    if (a.tipo === "resaltado" && a.rects) {
      a.rects.forEach((r) => {
        const el = document.createElement("div");
        el.className = "resaltado";
        const alto = r.h * ph;
        const inset = Math.min(alto * 0.16, 4); // pega el resaltado al texto (evita el bloque grueso)
        el.style.left = r.x * pw + "px";
        el.style.top = (r.y * ph + inset) + "px";
        el.style.width = r.w * pw + "px";
        el.style.height = Math.max(6, alto - inset * 2) + "px";
        el.style.background = hexAlpha(a.color, 0.4);
        el.title = a.comentario ? a.comentario : (a.texto || "Resaltado");
        el.addEventListener("click", () => abrirEditor(a));
        capa.appendChild(el);
      });
    } else if (a.tipo === "nota" && a.punto) {
      const el = document.createElement("div");
      el.className = "pin";
      el.textContent = "📌";
      el.style.left = a.punto.x * pw + "px";
      el.style.top = a.punto.y * ph + "px";
      el.title = a.comentario || "Nota";
      el.addEventListener("click", () => abrirEditor(a));
      capa.appendChild(el);
    } else if (a.tipo === "marcador") {
      const el = document.createElement("div");
      el.className = "marca-pagina";
      el.textContent = "🔖";
      el.title = a.titulo || "Marcador";
      el.addEventListener("click", () => abrirEditor(a));
      capa.appendChild(el);
    }
  });
}

function hexAlpha(hex, a) {
  const c = (hex || "#ffd54f").replace("#", "");
  const r = parseInt(c.slice(0, 2), 16), g = parseInt(c.slice(2, 4), 16), b = parseInt(c.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${a})`;
}

// ============================================================
//  Resaltado: capturar selección de texto
// ============================================================
function capturarResaltado() {
  if (!pdfDoc) { mostrarAviso("Primero abre un PDF."); return; }
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount || !sel.toString().trim()) {
    mostrarAviso("Primero selecciona con el mouse el texto que quieres resaltar.");
    return;
  }

  const range = sel.getRangeAt(0);
  // ¿En qué página cayó la selección?
  let nodo = range.startContainer;
  if (nodo.nodeType === 3) nodo = nodo.parentElement;
  const cont = nodo.closest(".pagina");
  if (!cont) return;
  const n = +cont.dataset.num;
  const t = tamanosBase[n];
  const pw = t.w * escala, ph = t.h * escala;
  const base = cont.getBoundingClientRect();

  // Tomamos los rectángulos de la selección y los fusionamos por línea,
  // para que el resaltado sea una barra limpia (sin parches superpuestos).
  const crudos = [];
  for (const r of range.getClientRects()) {
    if (r.width < 1 || r.height < 1) continue;
    crudos.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
  }
  crudos.sort((a, b) => a.top - b.top);
  const lineas = [];
  crudos.forEach((r) => {
    const alto = r.bottom - r.top;
    const g = lineas.find((L) => r.top < L.bottom - alto * 0.4 && r.bottom > L.top + alto * 0.4);
    if (g) {
      g.left = Math.min(g.left, r.left); g.right = Math.max(g.right, r.right);
      g.top = Math.min(g.top, r.top); g.bottom = Math.max(g.bottom, r.bottom);
    } else {
      lineas.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    }
  });
  const rects = lineas.map((L) => ({
    x: (L.left - base.left) / pw,
    y: (L.top - base.top) / ph,
    w: (L.right - L.left) / pw,
    h: (L.bottom - L.top) / ph,
  }));
  if (!rects.length) return;

  anotaciones.push({
    id: nuevoId(), tipo: "resaltado", pagina: n,
    rects, texto: sel.toString().trim(), // texto completo de la selección
    comentario: "", color: colorSel, creado: Date.now(),
  });
  sel.removeAllRanges();
  guardar();
  dibujarAnotacionesPagina(n);
  mostrarAviso("Resaltado guardado ✔");
}

// ============================================================
//  Nota: colocar un pin con un clic
// ============================================================
let capturaNota = null;
function activarCapturaNota() {
  quitarCapturaNota();
  const cont = paginaVisibleCentro();
  // Ponemos una capa de captura sobre TODAS las páginas visibles
  document.querySelectorAll(".pagina").forEach((p) => {
    const cap = document.createElement("div");
    cap.className = "captura-nota";
    cap.addEventListener("click", (ev) => {
      const base = p.getBoundingClientRect();
      const n = +p.dataset.num;
      const t = tamanosBase[n];
      const pw = t.w * escala, ph = t.h * escala;
      const punto = { x: (ev.clientX - base.left) / pw, y: (ev.clientY - base.top) / ph };
      notaEnEdicion = { tipo: "nota", pagina: n, punto, color: colorSel };
      quitarCapturaNota();
      desactivarModos();
      abrirModal("Nueva nota", "", false);
    });
    p.appendChild(cap);
  });
}
function quitarCapturaNota() {
  document.querySelectorAll(".captura-nota").forEach((c) => c.remove());
}

// ============================================================
//  Marcador de página
// ============================================================
function marcarPagina() {
  if (!pdfDoc) return;
  const n = paginaActual;
  notaEnEdicion = { tipo: "marcador", pagina: n, color: colorSel };
  abrirModal(`Marcar página ${n}`, "", false, "Nombre del marcador (ej: Cláusula de plazos)");
}

// ============================================================
//  Modal de nota / comentario
// ============================================================
function abrirModal(titulo, textoInicial, esExistente, placeholder) {
  document.getElementById("modalTitulo").textContent = titulo;
  const ta = document.getElementById("modalTexto");
  ta.value = textoInicial || "";
  ta.placeholder = placeholder || "Escribe tu comentario…";
  // Campo de carpeta / categoría (con sugerencias de las ya existentes)
  const cat = document.getElementById("modalCategoria");
  cat.value = (notaEnEdicion && notaEnEdicion.categoria) || "";
  document.getElementById("listaCategorias").innerHTML =
    categoriasExistentes().map((c) => `<option></option>`).join("");
  const opts = document.getElementById("listaCategorias").querySelectorAll("option");
  categoriasExistentes().forEach((c, i) => { if (opts[i]) opts[i].value = c; });
  document.getElementById("modalEliminar").classList.toggle("oculto", !esExistente);
  renderColores();
  document.getElementById("modalNota").classList.remove("oculto");
  ta.focus();
}
function cerrarModal() {
  document.getElementById("modalNota").classList.add("oculto");
  notaEnEdicion = null;
}
function renderColores() {
  const cont = document.getElementById("modalColores");
  cont.innerHTML = "";
  COLORES.forEach((c) => {
    const el = document.createElement("div");
    el.className = "color-op" + (c === colorSel ? " sel" : "");
    el.style.background = c;
    el.addEventListener("click", () => {
      colorSel = c;
      if (notaEnEdicion) notaEnEdicion.color = c;
      renderColores();
    });
    cont.appendChild(el);
  });
}

// Abrir editor sobre una anotación existente
function abrirEditor(a) {
  notaEnEdicion = { idExistente: a.id, tipo: a.tipo, pagina: a.pagina, color: a.color, categoria: a.categoria || "" };
  colorSel = a.color || colorSel;
  const texto = a.tipo === "marcador" ? (a.titulo || "") : (a.comentario || "");
  const titulo = a.tipo === "marcador" ? "Editar marcador"
    : a.tipo === "nota" ? "Editar nota" : "Editar resaltado";
  abrirModal(titulo, texto, true,
    a.tipo === "marcador" ? "Nombre del marcador" : "Escribe tu comentario…");
}

function guardarDesdeModal() {
  const texto = document.getElementById("modalTexto").value.trim();
  const categoria = document.getElementById("modalCategoria").value.trim();
  const e = notaEnEdicion;
  if (!e) return;

  if (e.idExistente) {
    // Editar existente
    const a = anotaciones.find((x) => x.id === e.idExistente);
    if (a) {
      a.color = colorSel;
      a.categoria = categoria;
      if (a.tipo === "marcador") a.titulo = texto;
      else a.comentario = texto;
    }
  } else {
    // Crear nuevo (nota o marcador)
    const nuevo = {
      id: nuevoId(), tipo: e.tipo, pagina: e.pagina, color: colorSel, categoria, creado: Date.now(),
    };
    if (e.tipo === "nota") { nuevo.punto = e.punto; nuevo.comentario = texto; }
    else if (e.tipo === "marcador") { nuevo.titulo = texto || `Página ${e.pagina}`; }
    anotaciones.push(nuevo);
  }
  guardar();
  const pag = e.pagina;
  const cont = document.querySelector(`.pagina[data-num="${pag}"]`);
  if (cont && cont.dataset.rendered === "1") dibujarAnotacionesPagina(pag);
  cerrarModal();
}

function eliminarDesdeModal() {
  const e = notaEnEdicion;
  if (!e || !e.idExistente) return;
  const pag = e.pagina;
  anotaciones = anotaciones.filter((a) => a.id !== e.idExistente);
  guardar();
  const cont = document.querySelector(`.pagina[data-num="${pag}"]`);
  if (cont && cont.dataset.rendered === "1") dibujarAnotacionesPagina(pag);
  cerrarModal();
}

// ============================================================
//  Panel "Guardados"
// ============================================================
function iconoTipo(t) { return t === "resaltado" ? "🖍️" : t === "nota" ? "📝" : "🔖"; }

// Todas las carpetas conocidas (creadas por el usuario + las que usan las
// anotaciones), incluyendo las rutas padre. Sirve para el árbol y el selector.
function categoriasExistentes() {
  const base = new Set(carpetas);
  anotaciones.forEach((a) => { if (a.categoria) base.add(a.categoria); });
  const conAncestros = new Set();
  base.forEach((ruta) => {
    let acc = "";
    ruta.split("/").map((s) => s.trim()).filter(Boolean).forEach((p) => {
      acc = acc ? acc + "/" + p : p;
      conAncestros.add(acc);
    });
  });
  return [...conAncestros].sort((a, b) => a.localeCompare(b));
}

// --- Gestión de carpetas ---
// Crear carpeta dentro de rutaPadre ("" = nivel superior)
async function nuevaCarpetaEn(rutaPadre) {
  if (!docId) { mostrarAviso("Primero abre un PDF."); return; }
  const nom = await pedirTexto(rutaPadre ? `Nueva carpeta dentro de "${rutaPadre}"` : "Nueva carpeta");
  if (nom === null) return;
  const limpio = nom.trim();
  if (!limpio || limpio.includes("/")) { mostrarAviso("Escribe un nombre (sin /)."); return; }
  const nueva = rutaPadre ? rutaPadre + "/" + limpio : limpio;
  if (!carpetas.includes(nueva)) carpetas.push(nueva);
  if (rutaPadre) carpetasColapsadas.delete(rutaPadre);
  guardar();
}
async function renombrarCarpeta(ruta) {
  const partes = ruta.split("/");
  const actual = ruta === "Sin carpeta" ? "" : partes[partes.length - 1];
  const nom = await pedirTexto("Nombre de la carpeta", actual);
  if (nom === null) return;
  const limpio = nom.trim();
  if (!limpio || limpio.includes("/")) { mostrarAviso("Escribe un nombre (sin /)."); return; }
  if (ruta === "Sin carpeta") {
    // Darle nombre al grupo "Sin carpeta": pasa a ser una carpeta de verdad
    anotaciones.forEach((a) => { if (!a.categoria) a.categoria = limpio; });
    if (!carpetas.includes(limpio)) carpetas.push(limpio);
    guardar();
    return;
  }
  const padre = partes.slice(0, -1).join("/");
  const nuevaRuta = padre ? padre + "/" + limpio : limpio;
  reasignarPrefijo(ruta, nuevaRuta);
}
async function eliminarCarpeta(ruta) {
  const ok = await pedirConfirm(`¿Eliminar la carpeta "${ruta}"? Sus elementos se moverán fuera de ella (no se borran).`);
  if (!ok) return;
  anotaciones.forEach((a) => {
    if (a.categoria === ruta || (a.categoria && a.categoria.startsWith(ruta + "/"))) a.categoria = "";
  });
  carpetas = carpetas.filter((r) => r !== ruta && !r.startsWith(ruta + "/"));
  guardar();
}
// Mover una anotación a una carpeta (arrastrar y soltar)
function moverAnotacionACarpeta(id, ruta) {
  const a = anotaciones.find((x) => x.id === id);
  if (!a) return;
  a.categoria = (ruta === "Sin carpeta") ? "" : ruta;
  guardar();
  mostrarAviso(ruta === "Sin carpeta" ? "Movido a Sin carpeta" : `Movido a "${ruta}"`);
}
// Cambia el prefijo de ruta en anotaciones y en la lista de carpetas
function reasignarPrefijo(viejo, nuevo) {
  anotaciones.forEach((a) => {
    if (!a.categoria) return;
    if (a.categoria === viejo) a.categoria = nuevo;
    else if (a.categoria.startsWith(viejo + "/")) a.categoria = nuevo + a.categoria.slice(viejo.length);
  });
  carpetas = [...new Set(carpetas.map((r) =>
    r === viejo ? nuevo : (r.startsWith(viejo + "/") ? nuevo + r.slice(viejo.length) : r)
  ))];
  guardar();
}

function renderGuardados() {
  const lista = document.getElementById("listaGuardados");
  const ayuda = document.getElementById("ayudaGuardados");
  lista.innerHTML = "";
  if (!anotaciones.length && !carpetas.length) { ayuda.style.display = "block"; return; }
  ayuda.style.display = "none";

  const orden = [...anotaciones].sort((a, b) => {
    if (a.pagina !== b.pagina) return a.pagina - b.pagina;
    const ya = a.rects?.[0]?.y ?? a.punto?.y ?? 0;
    const yb = b.rects?.[0]?.y ?? b.punto?.y ?? 0;
    return ya - yb;
  });

  // Construir un árbol de carpetas a partir de rutas tipo "A/B/C"
  const raiz = { hijos: {}, items: [] };
  const insertar = (partes) => {
    let nodo = raiz;
    partes.forEach((p) => {
      nodo.hijos[p] = nodo.hijos[p] || { hijos: {}, items: [] };
      nodo = nodo.hijos[p];
    });
    return nodo;
  };
  // 1) Carpetas creadas por el usuario (aunque estén vacías)
  carpetas.forEach((ruta) => {
    const partes = ruta.split("/").map((s) => s.trim()).filter(Boolean);
    if (partes.length) insertar(partes);
  });
  // 2) Anotaciones bajo su carpeta
  orden.forEach((a) => {
    const partes = (a.categoria || "Sin carpeta").split("/").map((s) => s.trim()).filter(Boolean);
    if (!partes.length) partes.push("Sin carpeta");
    insertar(partes).items.push(a);
  });

  const contar = (nodo) =>
    nodo.items.length + Object.values(nodo.hijos).reduce((s, h) => s + contar(h), 0);

  function renderNodo(nodo, rutaPadre, nivel) {
    const nombres = Object.keys(nodo.hijos).sort((a, b) => {
      if (a === "Sin carpeta") return 1;
      if (b === "Sin carpeta") return -1;
      return a.localeCompare(b);
    });
    nombres.forEach((nom) => {
      const hijo = nodo.hijos[nom];
      const ruta = rutaPadre ? rutaPadre + "/" + nom : nom;
      const colapsada = carpetasColapsadas.has(ruta);
      const esSin = ruta === "Sin carpeta";
      const cab = document.createElement("div");
      cab.className = "carpeta";
      cab.style.paddingLeft = (6 + nivel * 16) + "px";
      cab.innerHTML = `
        <span class="carpeta-tri">${colapsada ? "▸" : "▾"}</span>
        <span>📁</span>
        <span class="carpeta-nom"></span>
        <span class="carpeta-cont">${contar(hijo)}</span>
        <span class="carpeta-acc">
          <button class="cb-add" title="${esSin ? "Nueva carpeta" : "Nueva subcarpeta"}">➕</button>
          <button class="cb-ren" title="${esSin ? "Ponerle nombre" : "Renombrar carpeta"}">✏️</button>
          ${esSin ? "" : `<button class="cb-del" title="Eliminar carpeta">🗑️</button>`}
        </span>`;
      cab.querySelector(".carpeta-nom").textContent = nom;
      cab.addEventListener("click", (ev) => {
        if (ev.target.closest(".carpeta-acc")) return; // no plegar al usar los botones
        if (colapsada) carpetasColapsadas.delete(ruta); else carpetasColapsadas.add(ruta);
        renderGuardados();
      });
      cab.querySelector(".cb-add").addEventListener("click", (ev) => { ev.stopPropagation(); nuevaCarpetaEn(esSin ? "" : ruta); });
      cab.querySelector(".cb-ren").addEventListener("click", (ev) => { ev.stopPropagation(); renombrarCarpeta(ruta); });
      const btnDel = cab.querySelector(".cb-del");
      if (btnDel) btnDel.addEventListener("click", (ev) => { ev.stopPropagation(); eliminarCarpeta(ruta); });
      // Soltar aquí un guardado para moverlo a esta carpeta
      cab.addEventListener("dragover", (ev) => { ev.preventDefault(); ev.dataTransfer.dropEffect = "move"; cab.classList.add("drop"); });
      cab.addEventListener("dragleave", () => cab.classList.remove("drop"));
      cab.addEventListener("drop", (ev) => {
        ev.preventDefault(); ev.stopPropagation(); cab.classList.remove("drop");
        const id = arrastrandoId || ev.dataTransfer.getData("text/plain");
        if (id) moverAnotacionACarpeta(id, ruta);
      });
      lista.appendChild(cab);
      if (!colapsada) {
        renderNodo(hijo, ruta, nivel + 1); // subcarpetas primero
        hijo.items.forEach((a) => {
          const it = crearItem(a);
          it.style.marginLeft = ((nivel + 1) * 16) + "px";
          lista.appendChild(it);
        });
      }
    });
  }

  renderNodo(raiz, "", 0);
}

function crearItem(a) {
  const texto = a.tipo === "marcador" ? (a.titulo || "Marcador")
    : (a.comentario || corregirTexto(a.texto) || (a.tipo === "nota" ? "Nota" : "Resaltado"));
  const item = document.createElement("div");
  item.className = "item";
  item.style.borderLeftColor = a.color || "#2563eb";
  // Arrastrar para mover entre carpetas
  item.draggable = true;
  item.addEventListener("dragstart", (ev) => {
    arrastrandoId = a.id;
    ev.dataTransfer.effectAllowed = "move";
    ev.dataTransfer.setData("text/plain", a.id); // asegura que el arrastre lleve datos
    item.classList.add("arrastrando");
  });
  item.addEventListener("dragend", () => { arrastrandoId = null; item.classList.remove("arrastrando"); });
  // También se puede soltar SOBRE otro guardado: cae en la carpeta de ese guardado
  item.addEventListener("dragover", (ev) => { ev.preventDefault(); ev.dataTransfer.dropEffect = "move"; });
  item.addEventListener("drop", (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    const id = arrastrandoId || ev.dataTransfer.getData("text/plain");
    if (id && id !== a.id) moverAnotacionACarpeta(id, a.categoria || "Sin carpeta");
  });
  const esLargo = texto.length > 90;
  item.innerHTML = `
    <div class="item-cab">
      <span>${iconoTipo(a.tipo)}</span>
      <span>${a.tipo}</span>
      <button class="item-editar" title="Editar / cambiar carpeta">✏️</button>
      <button class="item-borrar" title="Eliminar">✕</button>
      <span class="pag">pág. ${a.pagina}</span>
    </div>
    <div class="item-texto"></div>
    ${esLargo ? '<div class="item-mas">ver todo ▾</div>' : ""}`;
  item.querySelector(".item-texto").textContent = texto;

  item.querySelector(".item-editar").addEventListener("click", (ev) => {
    ev.stopPropagation();
    abrirEditor(a);
  });
  item.querySelector(".item-borrar").addEventListener("click", (ev) => {
    ev.stopPropagation();
    anotaciones = anotaciones.filter((x) => x.id !== a.id);
    guardar();
    const cont = document.querySelector(`.pagina[data-num="${a.pagina}"]`);
    if (cont && cont.dataset.rendered === "1") dibujarAnotacionesPagina(a.pagina);
  });
  item.addEventListener("click", (ev) => {
    if (ev.target.classList.contains("item-borrar") || ev.target.classList.contains("item-editar")) return;
    const cuerpo = item.querySelector(".item-texto");
    const hint = item.querySelector(".item-mas");
    const expandido = cuerpo.classList.toggle("expandido");
    if (hint) hint.textContent = expandido ? "ver menos ▴" : "ver todo ▾";
    irA(a);
  });
  return item;
}

// ============================================================
//  Ir a la ubicación exacta de una anotación
// ============================================================
async function irA(a) {
  const visor = document.getElementById("visor");
  const cont = document.querySelector(`.pagina[data-num="${a.pagina}"]`);
  if (!cont) return;
  const t = tamanosBase[a.pagina];
  const ph = t.h * escala;

  let yLocal = 0;
  if (a.tipo === "resaltado" && a.rects?.length) yLocal = a.rects[0].y * ph;
  else if (a.tipo === "nota" && a.punto) yLocal = a.punto.y * ph;

  visor.scrollTo({ top: cont.offsetTop + yLocal - 90, behavior: "smooth" });
  toggleSidebar(false); // en móvil, cerrar el panel para ver el documento
  await renderPagina(cont);
  flash(cont, a);
}

function flash(cont, a) {
  const capa = cont.querySelector(".capa-anot");
  const t = tamanosBase[+cont.dataset.num];
  const pw = t.w * escala, ph = t.h * escala;
  const d = document.createElement("div");
  d.className = "destello";
  if (a.tipo === "resaltado" && a.rects?.length) {
    const r = a.rects[0];
    d.style.left = r.x * pw + "px"; d.style.top = r.y * ph + "px";
    d.style.width = r.w * pw + "px"; d.style.height = r.h * ph + "px";
  } else if (a.tipo === "nota" && a.punto) {
    d.style.left = a.punto.x * pw - 20 + "px"; d.style.top = a.punto.y * ph - 40 + "px";
    d.style.width = "40px"; d.style.height = "40px";
  } else {
    d.style.left = "0"; d.style.top = "0"; d.style.width = pw + "px"; d.style.height = "70px";
  }
  capa.appendChild(d);
  setTimeout(() => d.remove(), 1700);
}

// ============================================================
//  Panel "Biblioteca"
// ============================================================
function renderBiblioteca() {
  const lista = document.getElementById("listaBiblioteca");
  lista.innerHTML = "";
  const idx = leerIndex().sort((a, b) => b.ultimaApertura - a.ultimaApertura);
  idx.forEach((d) => {
    const fecha = new Date(d.ultimaApertura).toLocaleDateString();
    const item = document.createElement("div");
    item.className = "item item-doc";
    if (d.id === docId) item.style.borderLeftColor = "#2563eb";
    item.innerHTML = `
      <div class="item-cab"><span>📄</span><span class="pag">${fecha}</span></div>
      <div class="item-texto"></div>`;
    item.querySelector(".item-texto").textContent = d.nombre;
    item.addEventListener("click", () => {
      if (d.id === docId) return;
      alert("Para ver \"" + d.nombre + "\" con tus notas, ábrelo de nuevo con 📂 Abrir PDF.\n(Se reconoce solo por su contenido.)");
      document.getElementById("inputPDF").click();
    });
    lista.appendChild(item);
  });
}

// ============================================================
//  Exportar / Importar notas (respaldo y "sincronización" manual)
// ============================================================
function descargar(blob, nombre) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// Exporta en formato .json (para respaldar e importar en otros dispositivos)
function exportarNotas() {
  const datos = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith("lectorpdf:")) datos[k] = localStorage.getItem(k);
  }
  if (!Object.keys(datos).length) { mostrarAviso("Aún no hay notas para exportar."); return; }
  const paquete = {
    tipo: "lector-pdf-notas",
    version: 1,
    _explicacion: "Archivo de respaldo de la app 'Lector de PDF con notas'. Contiene tus " +
      "resaltados, notas, marcadores y carpetas. Para restaurarlos en cualquier dispositivo, " +
      "abre la app, ve a la pestaña 'Biblioteca' y usa 'Importar notas'. No edites este archivo a mano.",
    generado: new Date().toISOString(),
    datos,
  };
  const fecha = new Date().toISOString().slice(0, 10);
  descargar(new Blob([JSON.stringify(paquete, null, 2)], { type: "application/json" }), `lector-pdf-notas-${fecha}.json`);
  mostrarAviso("Notas exportadas (.json) ✔");
}

// Exporta un resumen legible en .txt (para leer/imprimir; no sirve para reimportar)
function exportarTxt() {
  const idx = leerIndex();
  const L = [];
  L.push("LECTOR DE PDF CON NOTAS — Resumen de tus notas");
  L.push("Generado: " + new Date().toLocaleString());
  L.push("");
  L.push("Este archivo es un resumen legible de tus resaltados, notas y marcadores,");
  L.push("organizados por documento y carpeta. Es solo para leer o imprimir.");
  L.push("Para pasar tus notas a otro dispositivo usa el archivo .json (botón 'Exportar para otros dispositivos').");
  L.push("=".repeat(64));
  L.push("");
  let total = 0;
  idx.forEach((d) => {
    let doc; try { doc = JSON.parse(localStorage.getItem(kDoc(d.id))); } catch { return; }
    const anots = (doc && doc.anotaciones) || [];
    if (!anots.length) return;
    L.push("📄 " + (d.nombre || doc.nombre || "(sin nombre)"));
    L.push("-".repeat(64));
    const grupos = {};
    anots.forEach((a) => { const c = a.categoria || "Sin carpeta"; (grupos[c] = grupos[c] || []).push(a); });
    Object.keys(grupos).sort().forEach((c) => {
      L.push("  [" + c + "]");
      grupos[c].sort((a, b) => a.pagina - b.pagina).forEach((a) => {
        const tipo = a.tipo === "resaltado" ? "Resaltado" : a.tipo === "nota" ? "Nota" : "Marcador";
        const txt = a.tipo === "marcador" ? (a.titulo || "") : (a.comentario || corregirTexto(a.texto) || "");
        L.push(`    - pag. ${a.pagina} | ${tipo}: ${txt}`);
        total++;
      });
    });
    L.push("");
  });
  if (!total) { mostrarAviso("Aún no hay notas para exportar."); return; }
  const fecha = new Date().toISOString().slice(0, 10);
  // El BOM (﻿) hace que Windows/Bloc de notas reconozca el UTF-8 y muestre bien ñ y tildes
  descargar(new Blob(["﻿" + L.join("\r\n")], { type: "text/plain;charset=utf-8" }), `mis-notas-${fecha}.txt`);
  mostrarAviso("Resumen (.txt) exportado ✔");
}

async function importarNotas(file) {
  let paquete;
  try { paquete = JSON.parse(await file.text()); } catch { mostrarAviso("El archivo no es válido."); return; }
  const datos = paquete && paquete.datos ? paquete.datos : paquete; // admite formato directo
  if (!datos || typeof datos !== "object") { mostrarAviso("El archivo no tiene notas."); return; }

  let docsImportados = 0;
  Object.keys(datos).forEach((k) => {
    if (!k.startsWith("lectorpdf:")) return;
    if (k === "lectorpdf:index") {
      let imp = [];
      try { imp = JSON.parse(datos[k]) || []; } catch { imp = []; }
      const mapa = {};
      [...leerIndex(), ...imp].forEach((d) => { if (d && d.id) mapa[d.id] = { ...mapa[d.id], ...d }; });
      guardarIndex(Object.values(mapa));
    } else if (k.startsWith("lectorpdf:doc:")) {
      let impDoc; try { impDoc = JSON.parse(datos[k]); } catch { return; }
      let locDoc = null; try { locDoc = JSON.parse(localStorage.getItem(k)); } catch {}
      if (!locDoc) { localStorage.setItem(k, datos[k]); docsImportados++; return; }
      // Unir anotaciones por id (sin perder las locales) y carpetas
      const porId = {};
      [...(locDoc.anotaciones || []), ...(impDoc.anotaciones || [])].forEach((an) => { if (an && an.id) porId[an.id] = an; });
      const fusion = {
        id: impDoc.id || locDoc.id,
        nombre: impDoc.nombre || locDoc.nombre,
        anotaciones: Object.values(porId),
        carpetas: [...new Set([...(locDoc.carpetas || []), ...(impDoc.carpetas || [])])],
      };
      localStorage.setItem(k, JSON.stringify(fusion));
      docsImportados++;
    }
  });

  // Refrescar la vista si hay un documento abierto
  if (docId) {
    cargarAnotaciones();
    renderGuardados();
    document.querySelectorAll('.pagina[data-rendered="1"]').forEach((c) => dibujarAnotacionesPagina(+c.dataset.num));
  }
  renderBiblioteca();
  mostrarAviso(`Importado: ${docsImportados} documento(s) ✔`);
}

// ============================================================
//  Navegación, zoom y página actual
// ============================================================
function paginaVisibleCentro() {
  const visor = document.getElementById("visor");
  const centro = visor.scrollTop + visor.clientHeight / 2;
  let elegido = null;
  visor.querySelectorAll(".pagina").forEach((p) => {
    if (p.offsetTop <= centro) elegido = p;
  });
  return elegido;
}
function actualizarPagInfo() {
  if (!pdfDoc) return;
  const p = paginaVisibleCentro();
  if (p) paginaActual = +p.dataset.num;
  document.getElementById("pagInfo").textContent = `${paginaActual} / ${pdfDoc.numPages}`;
}
function irAPagina(n) {
  n = Math.max(1, Math.min(pdfDoc.numPages, n));
  const cont = document.querySelector(`.pagina[data-num="${n}"]`);
  if (cont) document.getElementById("visor").scrollTo({ top: cont.offsetTop - 10, behavior: "smooth" });
}
function setZoom(nuevo) {
  if (!pdfDoc) return;
  escala = Math.max(0.5, Math.min(3, nuevo));
  document.getElementById("zoomInfo").textContent = Math.round(escala * 100) + "%";
  document.querySelectorAll(".pagina").forEach((cont) => {
    aplicarTamano(cont, +cont.dataset.num);
    cont.dataset.rendered = "0";
    cont.querySelector(".capa-texto").innerHTML = "";
    cont.querySelector(".capa-anot").innerHTML = "";
  });
  refrescarVisibles();
}

// ============================================================
//  Modos (resaltar / nota)
// ============================================================
function desactivarModos() {
  modoResaltar = false; modoNota = false;
  document.getElementById("btnResaltar").classList.remove("activo");
  document.getElementById("btnNota").classList.remove("activo");
  quitarCapturaNota();
}
function toggleResaltar() {
  const activar = !modoResaltar;
  desactivarModos();
  modoResaltar = activar;
  document.getElementById("btnResaltar").classList.toggle("activo", activar);
}
function toggleNota() {
  const activar = !modoNota;
  desactivarModos();
  modoNota = activar;
  document.getElementById("btnNota").classList.toggle("activo", activar);
  if (activar) activarCapturaNota();
}

// ============================================================
//  Pestañas de la barra lateral
// ============================================================
// Menú lateral deslizable (táctil / pantallas chicas)
function toggleSidebar(mostrar) {
  const sb = document.getElementById("sidebar");
  const ov = document.getElementById("overlaySidebar");
  const abrir = (mostrar === undefined) ? !sb.classList.contains("abierta") : mostrar;
  sb.classList.toggle("abierta", abrir);
  ov.classList.toggle("visible", abrir);
}

function mostrarTab(cual) {
  const esG = cual === "guardados";
  document.getElementById("tabGuardados").classList.toggle("activa", esG);
  document.getElementById("tabBiblioteca").classList.toggle("activa", !esG);
  document.getElementById("panelGuardados").classList.toggle("oculto", !esG);
  document.getElementById("panelBiblioteca").classList.toggle("oculto", esG);
}

// ============================================================
//  Arranque
// ============================================================
function init() {
  document.getElementById("inputPDF").addEventListener("change", (e) => {
    if (e.target.files[0]) abrirArchivo(e.target.files[0]);
    e.target.value = "";
  });

  document.getElementById("btnAnt").addEventListener("click", () => irAPagina(paginaActual - 1));
  document.getElementById("btnSig").addEventListener("click", () => irAPagina(paginaActual + 1));
  document.getElementById("btnZoomMas").addEventListener("click", () => setZoom(escala + 0.15));
  document.getElementById("btnZoomMenos").addEventListener("click", () => setZoom(escala - 0.15));

  // Resaltar: primero seleccionas el texto, luego pulsas el botón.
  const btnR = document.getElementById("btnResaltar");
  btnR.addEventListener("mousedown", (e) => e.preventDefault()); // no perder la selección al hacer clic
  btnR.addEventListener("click", capturarResaltado);
  document.getElementById("btnNota").addEventListener("click", toggleNota);
  document.getElementById("btnMarcar").addEventListener("click", marcarPagina);

  document.getElementById("tabGuardados").addEventListener("click", () => mostrarTab("guardados"));
  document.getElementById("tabBiblioteca").addEventListener("click", () => mostrarTab("biblioteca"));

  document.getElementById("btnExportar").addEventListener("click", exportarNotas);
  document.getElementById("btnExportarTxt").addEventListener("click", exportarTxt);
  document.getElementById("btnImportar").addEventListener("click", () => document.getElementById("inputImport").click());
  document.getElementById("inputImport").addEventListener("change", (e) => {
    if (e.target.files[0]) importarNotas(e.target.files[0]);
    e.target.value = "";
  });

  document.getElementById("modalGuardar").addEventListener("click", guardarDesdeModal);
  document.getElementById("modalCancelar").addEventListener("click", cerrarModal);
  document.getElementById("modalEliminar").addEventListener("click", eliminarDesdeModal);

  // Arrastrar y soltar un PDF EXTERNO (desde Windows) en cualquier parte de la ventana.
  // Importante: ignorar los arrastres internos (mover guardados entre carpetas).
  const esArrastreDeArchivo = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files");
  window.addEventListener("dragover", (e) => {
    if (!esArrastreDeArchivo(e)) return;
    e.preventDefault();
    document.body.classList.add("arrastrando");
  });
  window.addEventListener("dragleave", (e) => { if (e.relatedTarget === null) document.body.classList.remove("arrastrando"); });
  window.addEventListener("drop", (e) => {
    if (!esArrastreDeArchivo(e)) return; // que lo manejen las carpetas
    e.preventDefault();
    document.body.classList.remove("arrastrando");
    const archivos = [...e.dataTransfer.files];
    const pdf = archivos.find((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    if (pdf) abrirArchivo(pdf);
    else if (archivos.length) mostrarAviso("Arrastra un archivo PDF (.pdf).");
  });

  // Menú lateral en táctil / pantallas chicas
  document.getElementById("btnMenu").addEventListener("click", () => toggleSidebar());
  document.getElementById("overlaySidebar").addEventListener("click", () => toggleSidebar(false));

  // Al soltar el mouse/dedo, salir del modo selección de todas las páginas
  const finSeleccion = () => document.querySelectorAll(".capa-texto.seleccionando").forEach((e) => e.classList.remove("seleccionando"));
  document.addEventListener("mouseup", finSeleccion);
  document.addEventListener("touchend", finSeleccion);

  // Actualizar "página actual" al hacer scroll
  let t;
  document.getElementById("visor").addEventListener("scroll", () => {
    clearTimeout(t); t = setTimeout(actualizarPagInfo, 80);
  });

  renderBiblioteca();
}

document.addEventListener("DOMContentLoaded", init);
