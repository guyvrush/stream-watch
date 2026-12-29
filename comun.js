/* Lo que comparten las secciones: vistas, menú, sesión y programa local.
   El mismo código vale para el PC (con su programa en localhost) y para la web del móvil. */
const WEB = location.hostname !== 'localhost';
document.documentElement.classList.add(WEB ? 'web' : 'pc');
if (!window.documentPictureInPicture) document.documentElement.classList.add('sin-flotar');
if (navigator.standalone) {   // abierta desde el icono del iPhone
  const medir = () => {
    const lados = [screen.width, screen.height], alta = matchMedia('(orientation: portrait)').matches;
    document.documentElement.style.setProperty('--alto', (alta ? Math.max(...lados) : Math.min(...lados)) + 'px');
  };
  document.documentElement.classList.add('ios-app');
  medir();
  addEventListener('resize', medir);
}
const APP = 'Stream Watch';   // el programa busca la ventana por este título
const REDIRECT = WEB ? location.origin + location.pathname.replace(/index\.html$/, '') : 'http://localhost:8377';
const estrecho = () => innerWidth <= 560;
const $ = id => document.getElementById(id);

function memoria(prefijo) {
  return {
    get: k => localStorage.getItem(prefijo + k),
    set: (k, v) => localStorage.setItem(prefijo + k, v),
    del: k => localStorage.removeItem(prefijo + k),
    json: (k, porDefecto) => { try { return JSON.parse(localStorage.getItem(prefijo + k)) ?? porDefecto; } catch { return porDefecto; } }
  };
}

/* crear('button', { className: 'x', onclick }, hijo, 'texto') */
function crear(tipo, props = {}, ...hijos) {
  const e = Object.assign(document.createElement(tipo), props);
  e.append(...hijos.filter(h => h != null));
  return e;
}
function avisar(id, texto) { $(id).textContent = texto || ''; $(id).hidden = !texto; if (texto) $(id).scrollIntoView({ block: 'nearest' }); }

/* ---- Vistas ---- */
const vistas = {};      // nombre: { padre, entrar(datos), salir() }
let actual = 'inicio';

function ir(nombre, datos, alVolver) {
  cerrarMenu();
  if (nombre !== 'video' && nombre !== 'tw') Cola.parar();   // al salir del reproductor se acaba el modo al azar
  const antes = vistas[actual];
  if (antes && antes.salir) antes.salir();
  actual = nombre;
  document.querySelectorAll('.vista').forEach(v => { v.hidden = v.id !== 'v-' + nombre; });
  document.title = APP;
  document.documentElement.dataset.vista = nombre;
  if (!alVolver) history.pushState(null, '');   // para el botón "atrás" del ratón
  if (vistas[nombre].entrar) vistas[nombre].entrar(datos || {});
}
function volver() {
  const abierto = document.querySelector('dialog[open]');
  if (abierto) return abierto.close();
  const v = vistas[actual];
  const padre = typeof v.padre === 'function' ? v.padre() : v.padre;
  if (padre) ir(padre, null, true);
}
addEventListener('popstate', volver);
document.querySelectorAll('[data-volver]').forEach(b => { b.onclick = volver; });

/* ---- Menú del botón derecho ---- */
function cerrarMenu() { $('menu').hidden = true; }
function abrirMenu(ev, opciones) {
  ev.preventDefault();
  const m = $('menu');
  m.replaceChildren(...opciones.map(([texto, accion]) => {
    const b = crear('button', { type: 'button', onclick: () => { cerrarMenu(); accion(); } }, texto);
    b.setAttribute('role', 'menuitem');
    return b;
  }));
  m.hidden = false;
  m.style.left = Math.max(4, Math.min(ev.clientX, innerWidth - m.offsetWidth - 8)) + 'px';
  m.style.top = Math.max(4, Math.min(ev.clientY, innerHeight - m.offsetHeight - 8)) + 'px';
  m.firstChild.focus();
}
addEventListener('pointerdown', e => { if (!$('menu').contains(e.target)) cerrarMenu(); }, true);

/* En el iPhone no hay botón derecho: mantener pulsado hace lo mismo */
(() => {
  let reloj, x, y, comer = false;
  const soltar = () => clearTimeout(reloj);
  addEventListener('touchstart', e => {
    comer = false; soltar();
    const b = e.target.closest('.mini, .app');
    if (!b || !b.oncontextmenu || e.touches.length > 1) return;
    ({ clientX: x, clientY: y } = e.touches[0]);
    reloj = setTimeout(() => { comer = true; b.oncontextmenu({ preventDefault() {}, clientX: x, clientY: y }); }, 500);
  }, { passive: true });
  addEventListener('touchmove', e => { if (Math.hypot(e.touches[0].clientX - x, e.touches[0].clientY - y) > 10) soltar(); }, { passive: true });
  addEventListener('touchend', e => { soltar(); if (comer) { e.preventDefault(); comer = false; } }, { passive: false });
  addEventListener('touchcancel', soltar);
})();
addEventListener('blur', cerrarMenu);
addEventListener('scroll', cerrarMenu, true);
addEventListener('keydown', e => {
  if ($('menu').hidden) return;
  if (e.key === 'Escape') { e.preventDefault(); return cerrarMenu(); }
  const paso = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!paso) return;
  e.preventDefault();
  const bs = [...$('menu').children];
  bs[(bs.indexOf(document.activeElement) + paso + bs.length) % bs.length].focus();
});

/* ---- Barras de desplazamiento que se esconden solas ---- */
addEventListener('scroll', e => {
  const c = e.target;
  if (!c.classList || !c.classList.contains('auto-scroll')) return;
  c.classList.add('moviendo');
  clearTimeout(c.reloj);
  c.reloj = setTimeout(() => c.classList.remove('moviendo'), 900);
}, true);

/* ---- Logos de Twitch y YouTube ---- */
const logos = {};
function logo(servicio) {
  const hueco = crear('span', { className: 'logo', title: servicio === 'twitch' ? 'Twitch' : 'YouTube' });
  hueco.dataset.logo = servicio;
  ponerLogo(hueco);
  return hueco;
}
function ponerLogo(hueco) {
  const s = hueco.dataset.logo;
  if (logos[s]) hueco.replaceChildren(crear('img', { alt: hueco.title, src: logos[s] }));
  else hueco.textContent = s === 'twitch' ? 'T' : 'Y';
}
for (const s of ['twitch', 'youtube']) {
  const idApp = { twitch: '460177396', youtube: '544007664' }[s];
  (WEB ? fetch('https://itunes.apple.com/lookup?country=es&id=' + idApp).then(r => r.json()).then(j => j.results[0].artworkUrl512)
    : fetch('/icono/' + s).then(r => r.ok ? r.blob() : Promise.reject()).then(b => URL.createObjectURL(b))).then(url => {
    logos[s] = url;
    document.querySelectorAll('[data-logo=' + s + ']').forEach(ponerLogo);
  }).catch(() => { /* se queda la letra */ });
}

/* ---- Textos ---- */
const plano = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const porNombre = (a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base', numeric: true });
const rel = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
function hace(ms) {
  const s = (ms - Date.now()) / 1000;
  for (const [u, n] of [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]])
    if (Math.abs(s) >= n) return rel.format(Math.trunc(s / n), u);
  return 'ahora mismo';
}
const corto = n => n.toLocaleString('es-ES', { notation: 'compact', maximumFractionDigits: 1 });
function reloj(s) {
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = String(s % 60).padStart(2, '0');
  return h ? h + ':' + String(m).padStart(2, '0') + ':' + ss : m + ':' + ss;
}
const trozos = (lista, n) => Array.from({ length: Math.ceil(lista.length / n) }, (_, i) => lista.slice(i * n, i * n + n));

/* ---- Filas de vídeo (valen para YouTube y para Twitch) ---- */
function verMiniatura(url) {
  $('d-miniatura').querySelector('img').src = url;
  $('d-miniatura').showModal();
}
$('d-miniatura').onclick = () => $('d-miniatura').close();

function filaVideo(v, { abrir, menu, visto }) {
  const vivo = v.estado === 'live';
  const b = crear('button', { className: 'mini', type: 'button', onclick: abrir },
    v.foto ? crear('img', { alt: '', loading: 'lazy', src: v.foto }) : null,
    crear('span', { className: 'dura' + (vivo ? ' vivo' : '') }, vivo ? 'EN DIRECTO' : reloj(v.dura)));
  b.setAttribute('aria-label', 'Ver ' + v.titulo);
  let espera, previo;
  const parar = () => { clearTimeout(espera); if (previo) previo.remove(); previo = null; };
  if (v.serv === 'yt' && v.incrustable) b.onpointerenter = ev => {
    if (ev.pointerType !== 'mouse') return;   // con el dedo no hay vista previa
    parar();
    espera = setTimeout(() => {   // medio segundo, para no arrancar al pasar de largo
      previo = crear('iframe', { allow: 'autoplay', tabIndex: -1, title: 'Vista previa',
        src: 'https://www.youtube.com/embed/' + v.id + '?autoplay=1&mute=1&controls=0&disablekb=1&fs=0&playsinline=1&rel=0' });
      b.append(previo);
    }, 500);
  };
  b.onpointerleave = parar;
  b.oncontextmenu = ev => { parar(); abrirMenu(ev, menu()); };
  const li = crear('li', { className: 'fila' + (visto ? ' visto' : '') }, b, crear('div', {},
    crear('button', { className: 'titulo', type: 'button', onclick: abrir }, v.titulo),
    crear('p', { className: 'meta' }, (vivo ? 'En directo ahora' : hace(v.fecha)) + (visto ? ', ya visto' : '')),
    crear('p', { className: 'desc' }, (v.desc || '').replace(/\s*\n\s*/g, '\n').trim())));
  li.dataset.video = v.id;
  li.parar = parar;
  return li;
}

/* Va pintando lo que da un iterador según se baja por la lista.
   `letra` es el prefijo de la vista: usa <letra>-videos, <letra>-mas y <letra>-aviso. */
const listados = {};
function listar(letra, iterador, fila, vacio, explicar) {
  if (listados[letra]) listados[letra]();
  const ul = $(letra + '-videos'), boton = $(letra + '-mas');
  let vivo = true, cargando = false, n = 0;
  const vista = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) mas(); }, { rootMargin: '300px' });
  const parar = () => { vivo = false; vista.disconnect(); boton.hidden = true; };
  listados[letra] = parar;
  ul.replaceChildren();
  avisar(letra + '-aviso', '');
  boton.hidden = false;
  boton.textContent = 'Cargando…';
  async function mas() {
    if (!vivo || cargando) return;
    cargando = true;
    const nuevas = [];
    let fin = false, fallo = null;
    try {
      while (nuevas.length < 20 && !fin) {
        const r = await iterador.next();
        if (!vivo) return;
        if (r.done) fin = true; else nuevas.push(fila(r.value));
      }
    } catch (e) { fallo = e; }
    if (!vivo) return;
    ul.append(...nuevas);
    n += nuevas.length;
    cargando = false;
    if (fallo) { parar(); return avisar(letra + '-aviso', explicar(fallo)); }
    if (fin) { parar(); return avisar(letra + '-aviso', n ? '' : vacio); }
    vista.unobserve(boton); vista.observe(boton);   // si aún se ve el final, sigue
  }
  boton.onclick = mas;
  vista.observe(boton);
  return parar;
}

/* Carga una sola vez un programa de fuera (los reproductores oficiales) */
const guiones = {};
function guion(url) {
  return guiones[url] = guiones[url] || new Promise((ok, mal) => {
    document.head.append(crear('script', { src: url, onload: ok, onerror: () => { delete guiones[url]; mal(new Error('red')); } }));
  });
}

/* ---- Ventana flotante, siempre encima de las demás (solo en el PC) ---- */
const Flotante = (() => {
  let ventana = null;
  function cerrar() { const w = ventana; ventana = null; if (w) w.close(); }
  /* datos: { s: 'yt' | 'tw', id, canal, t }. alCerrar recibe el segundo por el que iba. */
  async function abrir(datos, alCerrar) {
    cerrar();
    const w = await window.documentPictureInPicture.requestWindow({ width: 480, height: 300 });
    ventana = w;
    const f = w.document.createElement('iframe');
    f.allow = 'autoplay; encrypted-media; fullscreen';
    f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;background:#000';
    f.src = location.origin + '/flotante.html?' + new URLSearchParams(Object.entries(datos).filter(x => x[1] != null));
    w.document.body.append(f);
    let t = datos.t || 0;   // se va apuntando: al cerrarse ya no se puede preguntar
    const reloj = setInterval(() => { try { t = f.contentWindow.tiempo() || t; } catch { /* aún no ha cargado */ } }, 500);
    w.addEventListener('pagehide', () => {
      clearInterval(reloj);
      const mia = ventana === w;
      if (mia) { ventana = null; alCerrar(Math.floor(t || 0)); }
    });
  }
  const aviso = () => crear('div', { className: 'sin-incrustar' }, 'Se está viendo en la ventana flotante.',
    crear('button', { className: 'boton', type: 'button', onclick: () => ventana && ventana.close() }, 'Volver a verlo aquí'));
  return { abrir, cerrar, aviso };
})();

/* Segundo por el que va un vídeo de YouTube incrustado */
function seguirTiempo(marco) {
  let ahora = 0, oido = false;
  const oir = e => {
    if (e.source !== marco.contentWindow || typeof e.data !== 'string') return;
    try { const d = JSON.parse(e.data); oido = true; if (d.info && d.info.currentTime) ahora = d.info.currentTime; } catch { /* otro mensaje */ }
  };
  addEventListener('message', oir);
  const pedir = setInterval(() => {
    if (!marco.isConnected) { clearInterval(pedir); removeEventListener('message', oir); return; }
    if (!oido) marco.contentWindow.postMessage('{"event":"listening","id":1}', 'https://www.youtube.com');
  }, 1000);
  return () => Math.floor(ahora);
}

/* ---- El programa de este PC ---- */
function local(ruta, cuerpo = '') {
  if (WEB) return Promise.reject(new Error('red'));
  return fetch(ruta, { method: 'POST', headers: { 'X-Chat-Twitch': '1', 'Content-Type': 'text/plain' }, body: cuerpo });
}

/* ---- Sesión (OAuth con PKCE) ---- */
class SinSesion extends Error {}
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const azar = () => b64url(crypto.getRandomValues(new Uint8Array(48)));

async function pedirPermiso(servicio, direccion, datos) {
  const verificador = azar(), estado = azar();
  sessionStorage.setItem('ct-pkce', JSON.stringify({ servicio, verificador, estado }));
  const reto = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verificador))));
  location.href = direccion + '?' + new URLSearchParams({
    response_type: 'code', redirect_uri: REDIRECT, state: estado,
    code_challenge: reto, code_challenge_method: 'S256', ...datos
  });
}

/* Cambia un código o un refresco por una sesión nueva, y la guarda */
const EMISORES = { '/token': 'https://id.twitch.tv/oauth2/token', '/token-google': 'https://oauth2.googleapis.com/token' };
async function pedirToken(ruta, mem, datos) {
  const cuerpo = new URLSearchParams(datos);
  const r = WEB ? await fetch(EMISORES[ruta], { method: 'POST', body: cuerpo }) : await local(ruta, cuerpo.toString());
  if (r.status === 404 && !WEB) throw new Error('version');
  if (r.status >= 500) throw new Error('red');
  if (!r.ok) throw new SinSesion();
  const t = await r.json();
  mem.set('token', t.access_token);
  if (t.refresh_token) mem.set('refresco', t.refresh_token);
  return t;
}

/* ---- Tamaño de la ventana ---- */
const ANCHO = 0.32, ALTO = 0.38;   // parte de la pantalla que ocupa
const ZONAS = 3;                   // en un monitor vertical: franjas apaisadas en las que se reparte
function ajustarVentana() {
  if (WEB) return;
  if (sessionStorage.getItem('ct-tamano')) return;   // solo al abrir, no al recargar
  sessionStorage.setItem('ct-tamano', '1');
  const { availWidth: aw, availHeight: ah, availLeft: x0 = 0, availTop: y0 = 0 } = screen;
  if (ah > aw) {
    // Chrome la abre donde se cerró: se queda en la franja donde cae su centro
    const alto = Math.floor(ah / ZONAS);
    const zona = Math.min(ZONAS - 1, Math.max(0, Math.floor((screenY + outerHeight / 2 - y0) / alto)));
    resizeTo(aw, alto);
    moveTo(x0, y0 + zona * alto);
    return;
  }
  const w = Math.round(Math.max(520, aw * ANCHO));
  const h = Math.round(Math.max(420, ah * ALTO));
  resizeTo(w, h);
  moveTo(Math.round(x0 + (aw - w) / 2), Math.round(y0 + (ah - h) / 2));
}
