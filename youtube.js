/* Sección de YouTube: canales elegidos, vídeos nuevos de la semana y reproductor. */
const YouTube = (() => {
  const API = 'https://www.googleapis.com/youtube/v3/';
  const SEMANA = 7 * 24 * 3600 * 1000;
  const CADA = 10 * 60 * 1000;          // cada cuánto se buscan vídeos nuevos
  const mem = memoria('yt-');
  const aviso = texto => avisar('y-aviso', texto);

  let canales = mem.json('canales', []);   // [{ id, nombre, foto }]
  let vistos = mem.json('vistos', {});     // { idVideo: cuándo }
  const datos = new Map();                 // idCanal: [vídeos]
  let ultima = 0, ocupado = false, fichas = false;

  const guardarCanales = () => mem.set('canales', JSON.stringify(canales));
  let cambios = mem.json('cambios', {});     // { idCanal: [1 añadido | 0 quitado, minuto] }
  let desvistos = mem.json('desvistos', {}); // { idVideo: cuándo se marcó como no visto }
  function apuntar(id, si) {
    cambios[id] = [si, Sincro.minutos()];
    mem.set('cambios', JSON.stringify(cambios));
    Sincro.pronto();
  }
  function marcar(ids, visto = true) {
    vistos = mem.json('vistos', {});
    for (const id of ids) {
      if (visto) { vistos[id] = Date.now(); delete desvistos[id]; } else { delete vistos[id]; desvistos[id] = Date.now(); }
    }
    for (const id in desvistos) if (Date.now() - desvistos[id] > 9 * 24 * 3600 * 1000) delete desvistos[id];
    mem.set('desvistos', JSON.stringify(desvistos));
    if (ids.length) Sincro.pronto(30000);
    for (const id in vistos) if (Date.now() - vistos[id] > 60 * 24 * 3600 * 1000) delete vistos[id];
    mem.set('vistos', JSON.stringify(vistos));
  }

  function panel(cual) {
    for (const p of ['y-config', 'y-login', 'y-canales']) $(p).hidden = p !== cual;
    $('y-arriba').hidden = cual !== 'y-canales';
    $('y-pie').hidden = cual === 'y-config';
  }

  /* ---- Sesión y llamadas ---- */
  /* Se vuelve con la cuenta recordada; solo se pregunta cuál la primera vez o al cambiar */
  const entrar = elegir => pedirPermiso('youtube', 'https://accounts.google.com/o/oauth2/v2/auth', {
    client_id: mem.get('cliente'), scope: 'openid https://www.googleapis.com/auth/youtube.force-ssl', access_type: 'offline',
    ...(elegir || !mem.get('cuenta') ? { prompt: 'select_account consent' } : { prompt: 'consent', login_hint: mem.get('cuenta') })
  });
  const token = d => pedirToken('/token-google', mem, { client_id: mem.get('cliente'), client_secret: mem.get('secreto'), ...d });
  let refrescando = null;
  function refrescar() {
    if (!mem.get('refresco')) return Promise.reject(new SinSesion());
    refrescando = refrescando || token({ grant_type: 'refresh_token', refresh_token: mem.get('refresco') }).finally(() => { refrescando = null; });
    return refrescando;
  }

  class FalloYT extends Error { constructor(motivo) { super(motivo); this.motivo = motivo; } }

  async function api(ruta, params, opciones = {}, reintento) {
    const r = await fetch(API + ruta + '?' + new URLSearchParams(params), {
      method: opciones.method || 'GET',
      headers: { Authorization: 'Bearer ' + mem.get('token'), ...(opciones.body ? { 'Content-Type': 'application/json' } : {}) },
      body: opciones.body ? JSON.stringify(opciones.body) : undefined
    });
    if (r.status === 401) {
      if (reintento) throw new SinSesion();
      await refrescar();
      return api(ruta, params, opciones, true);
    }
    if (r.status === 204) return null;
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new FalloYT(j.error && j.error.errors && j.error.errors[0] ? j.error.errors[0].reason : 'red');
    return j;
  }

  function explicar(e) {
    const m = e.motivo || e.message;
    if (m === 'quotaExceeded' || m === 'dailyLimitExceeded') return 'Se ha agotado el cupo diario de consultas a YouTube. Se renueva a las 9:00, más o menos.';
    if (m === 'accessNotConfigured') return 'Falta habilitar «YouTube Data API v3» en tu proyecto de Google. Si acabas de hacerlo, espera unos minutos.';
    if (m === 'insufficientPermissions') return 'Falta permiso. Entra otra vez y marca la casilla de YouTube.';
    if (m === 'version') return 'La app se ha actualizado. Cierra esta ventana y vuelve a abrirla desde su icono.';
    return 'No se ha podido conectar con YouTube. Prueba otra vez en un momento.';
  }

  /* ---- Vídeos ---- */
  function segundos(iso) {
    const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso || '');
    return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0;
  }
  function mejorFoto(t = {}) { return (t.maxres || t.standard || t.high || t.medium || t.default || {}).url || ''; }

  function convertir(v) {
    const s = segundos(v.contentDetails && v.contentDetails.duration), p = v.player || {};
    const t = v.snippet.thumbnails || {};
    return {
      serv: 'yt', id: v.id, canal: v.snippet.channelId, nombreCanal: v.snippet.channelTitle,
      titulo: v.snippet.title, desc: v.snippet.description || '', fecha: Date.parse(v.snippet.publishedAt),
      foto: (t.medium || t.high || t.default || {}).url || '', grande: mejorFoto(t),
      estado: v.snippet.liveBroadcastContent, dura: s,
      short: s > 0 && s <= 181 && +p.embedHeight > +p.embedWidth,
      incrustable: !v.status || v.status.embeddable !== false,
      gustas: v.statistics && v.statistics.likeCount != null ? +v.statistics.likeCount : null,
      visitas: v.statistics && v.statistics.viewCount != null ? +v.statistics.viewCount : null
    };
  }

  async function detalles(ids) {
    const paginas = await Promise.all(trozos(ids, 50).map(t =>
      api('videos', { part: 'snippet,contentDetails,status,statistics,player', maxHeight: 360, id: t.join(',') })));
    const hay = new Map(paginas.flatMap(p => p.items || []).map(v => [v.id, convertir(v)]));
    return ids.map(id => hay.get(id)).filter(Boolean);
  }
  const conShorts = () => mem.get('shorts') === '1';
  const sirve = v => v.estado !== 'upcoming' && (!v.short || conShorts());

  /* Recorre una lista de reproducción entera, de 50 en 50 */
  async function* lista(id, part) {
    let pagina = '';
    do {
      let r;
      try { r = await api('playlistItems', { part, maxResults: 50, playlistId: id, ...(pagina ? { pageToken: pagina } : {}) }); }
      catch (e) { if (e.motivo === 'playlistNotFound') return; throw e; }
      yield r.items;
      pagina = r.nextPageToken;
    } while (pagina);
  }
  const subidasDe = canal => 'UU' + canal.slice(2);
  async function* todos(canal) {
    for await (const xs of lista(subidasDe(canal), 'contentDetails'))
      yield* (await detalles(xs.map(x => x.contentDetails.videoId))).filter(sirve);
  }
  const todosIds = canal => idsDeLista(subidasDe(canal));
  async function idsDeLista(id) {
    const ids = [];
    for await (const xs of lista(id, 'contentDetails')) ids.push(...xs.map(x => x.contentDetails.videoId));
    return ids;
  }

  /* Vídeos de mis listas con cierta palabra en el nombre, de canales que no sigo */
  async function deMisListas(palabra) {
    const sigo = new Set((await suscripciones()).map(c => c.id)), listas = await misListas(palabra), ids = new Map();
    for (const l of listas)
      for await (const xs of lista(l.id, 'snippet'))
        for (const x of xs) {
          const de = x.snippet.videoOwnerChannelId;   // falta si el vídeo es privado o se borró
          if (de && !sigo.has(de)) ids.set(x.snippet.resourceId.videoId, Date.parse(x.snippet.publishedAt));
        }
    return { listas, ids: [...ids].sort((a, b) => b[1] - a[1]).map(x => x[0]) };
  }
  /* Mis listas de reproducción con cierta palabra en el nombre */
  async function misListas(palabra) {
    const listas = [];
    let pagina = '';
    do {
      const r = await api('playlists', { part: 'snippet,contentDetails', mine: 'true', maxResults: 50, ...(pagina ? { pageToken: pagina } : {}) });
      for (const x of r.items) if (plano(x.snippet.title).includes(palabra)) {
        const t = x.snippet.thumbnails || {};
        listas.push({ id: x.id, nombre: x.snippet.title, foto: (t.medium || t.default || {}).url || '', cuantos: x.contentDetails ? x.contentDetails.itemCount : null });
      }
      pagina = r.nextPageToken;
    } while (pagina);
    return listas.sort(porNombre);
  }
  /* Una lista entera, en su orden. Aquí los Shorts sí salen: se añadieron a mano */
  async function* deLista(id) {
    for await (const xs of lista(id, 'contentDetails'))
      yield* (await detalles(xs.map(x => x.contentDetails.videoId))).filter(v => v.estado !== 'upcoming');
  }
  async function* deIds(ids) { for (const t of trozos(ids, 50)) yield* (await detalles(t)).filter(sirve); }

  /* Los últimos vídeos de un canal están en su lista de subidas (UC... -> UU...) */
  async function ultimosIds(canal) {
    try {
      const r = await api('playlistItems', { part: 'contentDetails', maxResults: 25, playlistId: 'UU' + canal.id.slice(2) });
      return r.items.filter((x, i) => i < 5 || Date.now() - Date.parse(x.contentDetails.videoPublishedAt) < SEMANA).map(x => x.contentDetails.videoId);
    } catch (e) {
      if (e.motivo === 'playlistNotFound') return [];   // canal sin vídeos
      throw e;
    }
  }

  async function cargar() {
    const lista = canales.slice();
    if (!fichas && lista.length) {   // nombres y fotos al día, una vez por sesión
      fichas = true;   // antes de esperar: si mientras tanto llega otro canal, se volverá a pedir
      for (const t of trozos(lista, 50)) {
        const r = await api('channels', { part: 'snippet', maxResults: 50, id: t.map(c => c.id).join(',') });
        for (const x of r.items || []) {
          const c = canales.find(k => k.id === x.id);
          if (c) { c.nombre = x.snippet.title; c.foto = (x.snippet.thumbnails.medium || x.snippet.thumbnails.default).url; }
        }
      }
      guardarCanales();
    }
    const ids = [...new Set((await Promise.all(lista.map(ultimosIds))).flat())];
    const encontrados = await detalles(ids);
    const nuevos = new Map(lista.map(c => [c.id, []]));
    for (const v of encontrados) if (nuevos.has(v.canal)) nuevos.get(v.canal).push(v);
    for (const [id, vs] of nuevos) datos.set(id, vs.sort((a, b) => b.fecha - a.fecha));
  }

  const directo = id => (datos.get(id) || []).find(v => v.estado === 'live');
  const deLaSemana = id => (datos.get(id) || []).filter(v =>
    v.estado === 'none' && Date.now() - v.fecha < SEMANA && (!v.short || conShorts()));
  const porVer = id => deLaSemana(id).filter(v => !vistos[v.id]);

  /* Primero los directos, luego los canales según su vídeo sin ver más reciente, y al final los que están al día.
     El orden se guarda para que al abrir la app salga ya así, sin esperar a que carguen los datos. */
  function ordenar() {
    if (!ultima && !datos.size) return;
    const clave = c => {
      const nuevos = porVer(c.id), todos = datos.get(c.id) || [];
      const fecha = vs => vs.reduce((m, v) => Math.max(m, v.fecha), 0);
      return directo(c.id) ? [2, fecha([directo(c.id)])] : nuevos.length ? [1, fecha(nuevos)] : [0, fecha(todos.filter(v => v.estado === 'none'))];
    };
    const claves = new Map(canales.map(c => [c.id, clave(c)]));
    const antes = canales.map(c => c.id).join();
    canales = canales.slice().sort((a, b) => claves.get(b.id)[0] - claves.get(a.id)[0] || claves.get(b.id)[1] - claves.get(a.id)[1]);
    if (canales.map(c => c.id).join() !== antes) guardarCanales();
  }

  /* Cada icono viaja de donde estaba a su sitio nuevo, saliendo uno poco después del otro */
  function deslizar(antes) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ahora = [...$('y-canales').children].map(li => ({ li, es: li.getBoundingClientRect(), era: antes.get(li.dataset.canal) }));
    let turno = 0;
    for (const { li, es, era } of ahora) {
      if (!antes.size || !es.width) return;
      const x = era ? era.left - es.left : 0, y = era ? era.top - es.top : 0;
      if (era && Math.hypot(x, y) < 1) continue;
      li.animate(era
        ? [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }]
        : [{ transform: 'scale(.4)', opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 700, delay: Math.min(turno++ * 45, 900), easing: 'cubic-bezier(.65, 0, .35, 1)', fill: 'backwards' });
    }
  }

  /* Se aprovecha la imagen que ya estaba, para que no parpadee al moverse */
  function foto(c, li) {
    const img = li && li.querySelector('.app img');
    if (img && img.getAttribute('src') === c.foto) { img.alt = c.nombre; return img; }
    return crear('img', { alt: c.nombre, referrerPolicy: 'no-referrer', src: c.foto });
  }

  function pintar() {
    ordenar();
    const viejos = new Map([...$('y-canales').children].map(li => [li.dataset.canal, li]));
    const antes = new Map([...viejos].map(([id, li]) => [id, li.getBoundingClientRect()]).filter(x => x[1].width));
    const foco = document.activeElement && document.activeElement.closest('#y-canales li'), alto = $('y-canales').scrollTop;
    panel('y-canales');
    $('y-canales').replaceChildren(...canales.map(c => {
      const n = porVer(c.id).length, vivo = directo(c.id);
      const b = crear('button', {
        className: 'app', type: 'button', onclick: () => ir('canal', { id: c.id }),
        oncontextmenu: ev => abrirMenu(ev, [
          ['Marcar todo como visto', () => { marcar(porVer(c.id).map(v => v.id)); pintar(); }],
          ['Quitar canal', () => { quitar(c.id); pintar(); }]
        ])
      }, foto(c, viejos.get(c.id)),
         n ? crear('span', { className: 'globo', title: n === 1 ? '1 vídeo nuevo' : n + ' vídeos nuevos' }, String(n)) : null);
      const rec = vivo && crear('button', { className: 'rec', type: 'button', title: 'En directo: ' + vivo.titulo, onclick: () => ir('video', { video: vivo, desde: 'youtube' }) });
      if (rec) rec.setAttribute('aria-label', 'Ver el directo de ' + c.nombre);
      const li = crear('li', {}, b, crear('div', { className: 'rotulo' }, crear('span', { title: c.nombre }, c.nombre), rec || null));
      li.dataset.canal = c.id;
      return li;
    }));
    $('y-canales').scrollTop = alto;
    if (foco) { const li = [...$('y-canales').children].find(x => x.dataset.canal === foco.dataset.canal); if (li) li.querySelector('.app').focus({ preventScroll: true }); }
    deslizar(antes);
    if (!canales.length) aviso('Pulsa «Añadir canal» y elige los que más ves de tus suscripciones.');
  }

  /* Con qué canal se ha entrado: una cuenta de Google puede tener varios */
  function pintarQuien() {
    const q = mem.get('quien');
    $('y-quien').textContent = q || '';
    $('y-quien').title = 'Canal con el que has entrado';
    $('y-quien').hidden = !q || !mem.get('token');
    $('y-cambiar').hidden = !q && !mem.get('token');
    $('y-entrar').textContent = q ? 'Entrar como ' + q : 'Entrar con Google';
  }
  async function averiguarQuien() {
    if (mem.get('quien')) return;
    try {
      const r = await api('channels', { part: 'snippet', mine: 'true' });
      mem.set('quien', r.items && r.items[0] ? r.items[0].snippet.title : 'una cuenta sin canal');
      pintarQuien();
    } catch { /* solo es informativo */ }
  }

  function pedirEntrar(texto) {
    mem.del('token'); mem.del('refresco'); pintarQuien();   // se recuerda quién era
    if ($('d-anadir').open) $('d-anadir').close();
    if (['canal', 'video', 'asmrcanal'].includes(actual)) ir('youtube', null, true);
    panel('y-login');
    aviso(texto || (mem.get('quien') ? 'Google pide renovar el acceso cada 7 días. Tus canales siguen guardados.' : '') || 'Entra con tu cuenta de Google para ver tus suscripciones.');
  }

  let repetir = false;
  async function actualizar(forzar) {
    if (ocupado && forzar) repetir = true;
    if (ocupado || !mem.get('token') || (!forzar && Date.now() - ultima < CADA)) return;
    ocupado = true;
    const antes = canales.length;
    try {
      await cargar();
      ultima = Date.now();
      aviso('');
      if (actual === 'youtube') pintar();
    } catch (e) {
      if (e instanceof SinSesion) pedirEntrar(); else aviso(explicar(e));
    } finally { ocupado = false; }
    if (repetir || canales.length > antes) { repetir = false; actualizar(true); }   // se añadió otro mientras cargaba
  }

  /* ---- Añadir canales ---- */
  let subs = null;
  async function suscripciones() {
    if (subs) return subs;
    const todas = [];
    let pagina = '';
    do {
      const r = await api('subscriptions', { part: 'snippet', mine: 'true', maxResults: 50, order: 'alphabetical', ...(pagina ? { pageToken: pagina } : {}) });
      for (const x of r.items) {
        const t = x.snippet.thumbnails || {};
        todas.push({ id: x.snippet.resourceId.channelId, nombre: x.snippet.title, foto: (t.medium || t.high || t.default || {}).url || '' });
      }
      pagina = r.nextPageToken;
    } while (pagina);
    return subs = todas.sort(porNombre);
  }
  function quitar(id) { canales = canales.filter(c => c.id !== id); datos.delete(id); guardarCanales(); apuntar(id, 0); }

  function filaSub(s) {
    const b = crear('button', { className: 'boton', type: 'button' });
    const poner = () => {
      const esta = canales.some(c => c.id === s.id);
      b.textContent = esta ? 'Quitar' : 'Añadir';
      b.setAttribute('aria-pressed', esta);
      b.setAttribute('aria-label', b.textContent + ' ' + s.nombre);
    };
    b.onclick = () => {
      if (canales.some(c => c.id === s.id)) quitar(s.id);
      else { canales.push({ ...s }); guardarCanales(); apuntar(s.id, 1); }
      poner();
    };
    poner();
    return crear('li', {}, crear('img', { alt: '', loading: 'lazy', src: s.foto, referrerPolicy: 'no-referrer' }), crear('span', { title: s.nombre }, s.nombre), b);
  }
  function filtrar() {
    const q = plano($('d-buscar').value.trim());
    const hay = (subs || []).filter(s => plano(s.nombre).includes(q));
    $('d-lista').replaceChildren(...hay.map(filaSub));
    $('d-lista').scrollTop = 0;
    return hay.length;
  }
  function contar() {
    const n = filtrar();
    $('d-aviso').textContent = !subs.length ? 'Tu cuenta no tiene suscripciones. Si usas varios canales, entra con el que las tenga.'
      : !n ? 'Ninguna suscripción se llama así.' : n + (n === 1 ? ' canal' : ' canales');
  }
  async function abrirAnadir() {
    $('d-buscar').value = '';
    $('d-lista').replaceChildren();
    $('d-anadir').showModal();
    if (subs) return contar();
    $('d-aviso').textContent = 'Cargando tus suscripciones…';
    try {
      await suscripciones();
      contar();
    } catch (e) {
      if (e instanceof SinSesion) pedirEntrar(); else $('d-aviso').textContent = explicar(e);
    }
  }
  $('y-anadir').onclick = abrirAnadir;
  $('d-buscar').oninput = () => { if (subs) contar(); };
  $('d-cerrar').onclick = () => $('d-anadir').close();
  $('d-anadir').onclose = () => {
    if (actual !== 'youtube' || !mem.get('token')) return;
    aviso(''); pintar();
    if (canales.some(c => !datos.has(c.id))) actualizar(true);
  };

  const enlaceDe = v => 'https://www.youtube.com/watch?v=' + v.id;

  /* ---- Vídeos de un canal ---- */
  let canal = null, conVistos = false, completo = false;

  function fila(v, abrir) {
    const visto = !!vistos[v.id] && v.estado !== 'live';
    return filaVideo(v, { abrir, visto, menu: () => [
      ['Ver miniatura en grande', () => verMiniatura(v.grande)],
      ...(v.estado === 'live' ? [] : [[vistos[v.id] ? 'Marcar como no visto' : 'Marcar como visto', () => {
        marcar([v.id], !vistos[v.id]);
        if (actual === 'canal' && !completo) pintarCanal(); else repasarVistos();
      }]]),
      ['Abrir en YouTube', () => abrirFuera(v)]
    ] });
  }
  /* Abre la app de YouTube del iPhone, que respeta Premium y sigue con la pantalla bloqueada */
  const enApp = ruta => { location.href = 'youtube://' + ruta; };
  function abrirFuera(v, segundo) {
    if (!WEB) return open(enlaceDe(v), '_blank', 'noopener');
    marcar([v.id]);
    if (actual === 'canal' && !completo) pintarCanal(); else repasarVistos();
    enApp('watch?v=' + v.id + (segundo ? '&t=' + segundo : ''));
  }
  const filaCanal = v => fila(v, () => ir('video', { video: v, desde: 'canal' }));

  /* Pone al día lo ya visto sin volver a cargar la lista */
  function repasarVistos() {
    for (const li of document.querySelectorAll('.vista:not([hidden]) .videos > .fila')) {
      if (li.querySelector('.vivo')) continue;
      const si = !!vistos[li.dataset.video], meta = li.querySelector('.meta');
      li.classList.toggle('visto', si);
      meta.textContent = meta.textContent.replace(', ya visto', '') + (si ? ', ya visto' : '');
    }
  }

  function pintarCanal() {
    const vivo = directo(canal), nuevos = porVer(canal), semana = deLaSemana(canal), ya = semana.length - nuevos.length;
    if (listados.c) listados.c();
    avisar('c-aviso', '');
    $('c-modo').textContent = 'Todos los vídeos';
    $('c-videos').replaceChildren(...(vivo ? [vivo] : []).concat(conVistos ? semana : nuevos).map(filaCanal));
    $('c-vacio').hidden = !!nuevos.length;
    $('c-todo').hidden = !nuevos.length;
    $('c-vistos').hidden = !ya;
    $('c-vistos').textContent = conVistos ? 'Ocultar los ya vistos' : 'Mostrar los ya vistos (' + ya + ')';
  }
  function pintarCompleto() {
    $('c-modo').textContent = 'Solo los nuevos';
    for (const x of ['c-vacio', 'c-todo', 'c-vistos']) $(x).hidden = true;
    listar('c', todos(canal), filaCanal, 'Este canal no tiene vídeos.', falla);
  }
  $('c-modo').onclick = () => {
    completo = !completo;
    if (completo) pintarCompleto(); else pintarCanal();
    $('c-videos').parentElement.scrollTop = 0;
  };
  /* Para las listas: texto del fallo, o vuelta a la entrada si ha caducado la sesión */
  function falla(e) { if (e instanceof SinSesion) { pedirEntrar(); return ''; } return explicar(e); }
  $('c-vistos').onclick = () => { conVistos = !conVistos; pintarCanal(); };
  $('c-todo').onclick = () => { marcar(porVer(canal).map(v => v.id)); pintarCanal(); };

  /* ---- Reproductor ---- */
  let video = null, desde = 'youtube', voto = 'none', suma = 0, cargados = false, siguiente = '';

  function modo(pagina) {
    $('v-video').classList.toggle('pagina', pagina);
    $('p-modo').textContent = pagina ? 'Solo vídeo' : video.estado === 'live' ? 'Ver chat y más' : 'Ver comentarios y más';
    if (!pagina) $('p-cuerpo').scrollTop = 0;
    if (pagina && !cargados) { cargados = true; if (video.estado === 'live') chatDirecto(); else comentarios(); }
  }
  $('p-modo').onclick = () => modo(!$('v-video').classList.contains('pagina'));

  function pintarVoto() {
    $('p-gusta').setAttribute('aria-pressed', voto === 'like');
    $('p-nogusta').setAttribute('aria-pressed', voto === 'dislike');
    $('p-gusta-n').textContent = video.gustas == null ? 'Me gusta' : corto(video.gustas + suma);
    $('p-gusta').title = 'Me gusta';
    $('p-gusta').setAttribute('aria-label', 'Me gusta');
  }
  async function votar(cual) {
    const v = video, antes = voto, sumaAntes = suma;
    voto = voto === cual ? 'none' : cual;
    suma += (voto === 'like') - (antes === 'like');
    pintarVoto();
    try { await api('videos/rate', { id: v.id, rating: voto }, { method: 'POST' }); }
    catch (e) {
      if (video !== v) return;
      voto = antes; suma = sumaAntes; pintarVoto();
      modo(true); avisar('p-aviso', e.motivo === 'videoRatingDisabled' ? 'Este vídeo no admite valoraciones.' : 'No se ha guardado tu valoración. ' + explicar(e));
    }
  }
  $('p-gusta').onclick = () => votar('like');
  $('p-nogusta').onclick = () => votar('dislike');

  /* Texto con las direcciones convertidas en enlaces */
  function conEnlaces(texto) {
    return texto.split(/(https?:\/\/[^\s<>"]+)/).map((t, i) => i % 2 ? crear('a', { href: t, target: '_blank', rel: 'noopener' }, t) : t);
  }

  function pintarComentario(id, s, respuestas) {
    const cuerpo = crear('div', {},
      crear('div', { className: 'quien' }, crear('b', {}, s.authorDisplayName), ' ' + hace(Date.parse(s.publishedAt)) + (s.likeCount ? ', ' + corto(s.likeCount) + ' me gusta' : '')),
      crear('p', {}, s.textDisplay));
    if (respuestas) {
      const b = crear('button', { className: 'enlace', type: 'button' }, respuestas === 1 ? 'Ver 1 respuesta' : 'Ver ' + respuestas + ' respuestas');
      b.onclick = async () => {
        b.disabled = true;
        try {
          const r = await api('comments', { part: 'snippet', parentId: id, maxResults: 100, textFormat: 'plainText' });
          b.replaceWith(crear('ul', {}, ...r.items.map(x => pintarComentario(x.id, x.snippet))));
        } catch (e) { b.disabled = false; avisar('p-aviso', explicar(e)); }
      };
      cuerpo.append(b);
    }
    return crear('li', { className: 'comentario' }, crear('img', { alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', src: s.authorProfileImageUrl }), cuerpo);
  }
  const hilo = x => pintarComentario(x.id, x.snippet.topLevelComment.snippet, x.snippet.totalReplyCount);

  async function comentarios() {
    const v = video;
    $('p-mas').disabled = true;
    try {
      const r = await api('commentThreads', { part: 'snippet', videoId: v.id, order: 'relevance', maxResults: 30, textFormat: 'plainText', ...(siguiente ? { pageToken: siguiente } : {}) });
      if (video !== v) return;
      $('p-comentarios').append(...r.items.map(hilo));
      siguiente = r.nextPageToken || '';
      $('p-mas').hidden = !siguiente;
      avisar('p-aviso', $('p-comentarios').children.length ? '' : 'Todavía no hay comentarios.');
    } catch (e) {
      if (video !== v) return;
      if (e.motivo === 'commentsDisabled') { $('p-f-comentar').hidden = true; avisar('p-aviso', 'Este vídeo tiene los comentarios desactivados.'); }
      else if (e instanceof SinSesion) pedirEntrar();
      else { cargados = !!siguiente; avisar('p-aviso', explicar(e)); }
    } finally { $('p-mas').disabled = false; }
  }
  $('p-mas').onclick = comentarios;

  $('p-f-comentar').onsubmit = async e => {
    e.preventDefault();
    const texto = $('p-comentario').value.trim(), v = video, boton = $('p-f-comentar').querySelector('button');
    if (!texto || boton.disabled) return;
    boton.disabled = true;
    try {
      const r = await api('commentThreads', { part: 'snippet' }, { method: 'POST', body: { snippet: { videoId: v.id, topLevelComment: { snippet: { textOriginal: texto } } } } });
      if (video !== v) return;
      $('p-comentario').value = '';
      avisar('p-aviso', '');
      $('p-comentarios').prepend(hilo(r));
    } catch (x) { if (video === v) avisar('p-aviso', 'No se ha publicado el comentario. ' + explicar(x)); }
    finally { boton.disabled = false; }
  };

  function chatDirecto() {
    $('p-comentarios').replaceChildren(crear('li', {}, crear('iframe', { id: 'p-chat', title: 'Chat en directo',
      src: 'https://www.youtube.com/live_chat?v=' + video.id + '&embed_domain=' + location.hostname + '&dark_theme=1' })));
  }

  /* Reproductor oficial, solo para el modo al azar: avisa cuando acaba un vídeo */
  let mando = null;
  async function conMando(v) {
    await guion('https://www.youtube.com/iframe_api');
    await new Promise(ok => {
      const mirar = () => window.YT && window.YT.Player ? ok() : setTimeout(mirar, 50);
      mirar();
    });
    if (video !== v || actual !== 'video') return;
    const marco = crear('iframe', { id: 'p-iframe', title: v.titulo, allow: 'autoplay; fullscreen; encrypted-media; picture-in-picture', allowFullscreen: true,
      src: 'https://www.youtube.com/embed/' + v.id + '?enablejsapi=1&autoplay=1&playsinline=1&rel=0&hl=es&origin=' + encodeURIComponent(location.origin) });
    $('p-marco').replaceChildren(marco);
    const m = new window.YT.Player(marco, { events: {
      onReady: () => { if (video) mando = m; },
      onStateChange: e => { if (e.data === 0 && video) Cola.siguiente(video.id); },
      onError: () => { if (video) Cola.siguiente(video.id); }
    } });
  }
  /* Lo llama el modo al azar con cada vídeo que toca */
  function reproducir(v) {
    if (actual === 'video') abrirVideo(v, true);
    else ir('video', { video: v, desde: 'asmrcanal', cola: true }, actual === 'tw');
  }
  $('p-sig').onclick = () => Cola.siguiente();

  let segundo = () => 0;
  function ponerMarco(v, desde) {
    if (!v.incrustable) return $('p-marco').replaceChildren(crear('div', { className: 'sin-incrustar' }, 'Este canal no permite ver el vídeo fuera de YouTube.',
      crear('button', { className: 'boton', type: 'button', onclick: () => abrirFuera(v) }, 'Verlo en YouTube')));
    const marco = crear('iframe', { title: v.titulo, allow: 'autoplay; fullscreen; encrypted-media; picture-in-picture', allowFullscreen: true,
      src: 'https://www.youtube.com/embed/' + v.id + '?autoplay=1&enablejsapi=1&playsinline=1&rel=0&hl=es' + (desde ? '&start=' + desde : '') + '&origin=' + encodeURIComponent(location.origin) });
    $('p-marco').replaceChildren(marco);
    segundo = seguirTiempo(marco);
  }
  $('p-flota').onclick = async () => {
    const v = video, t = v.estado === 'live' ? null : segundo();
    try {
      await Flotante.abrir({ s: 'yt', id: v.id, t }, s => { if (video === v) { ponerMarco(v, s); $('p-flota').hidden = false; } });
      $('p-marco').replaceChildren(Flotante.aviso());
      $('p-flota').hidden = true;
    } catch { avisar('p-aviso', 'No se ha podido abrir la ventana flotante.'); modo(true); }
  };
  $('p-youtube').onclick = e => { if (WEB) { e.preventDefault(); abrirFuera(video, segundo()); } };

  async function abrirVideo(v, cola) {
    const seguido = cola && mando && video, pagina = !!seguido && $('v-video').classList.contains('pagina');
    video = v; voto = 'none'; suma = 0; cargados = false; siguiente = '';
    marcar([v.id]);
    document.title = v.titulo;
    $('p-titulo-barra').textContent = $('p-titulo').textContent = v.titulo;
    $('p-meta').textContent = [v.nombreCanal, v.visitas == null ? '' : corto(v.visitas) + ' visualizaciones', v.estado === 'live' ? 'en directo' : hace(v.fecha)].filter(Boolean).join(', ');
    $('p-descripcion').replaceChildren(...conEnlaces(v.desc));
    $('p-descripcion').hidden = !v.desc;
    $('p-youtube').href = enlaceDe(v);
    $('p-comentarios').replaceChildren();
    $('p-comentario').value = '';
    $('p-mas').hidden = true;
    $('p-f-comentar').hidden = v.estado === 'live';
    $('p-h-comentarios').textContent = v.estado === 'live' ? 'Chat en directo' : 'Comentarios';
    avisar('p-aviso', '');
    Flotante.cerrar();
    $('p-sig').hidden = !cola;
    $('p-flota').hidden = !!cola || !v.incrustable;
    segundo = () => 0;
    if (seguido) mando.loadVideoById(v.id);   // sin recargar el reproductor
    else if (cola) conMando(v).catch(() => avisar('p-aviso', 'No se ha podido cargar el reproductor de YouTube.'));
    else ponerMarco(v, 0);
    pintarVoto();
    modo(pagina || (!seguido && estrecho()));   // en vertical, el vídeo arriba y lo demás debajo
    try {
      const r = await api('videos/getRating', { id: v.id });
      if (video === v && voto === 'none' && suma === 0) { voto = r.items[0].rating === 'unspecified' ? 'none' : r.items[0].rating; pintarVoto(); }
    } catch { /* sin la valoración se puede ver igual */ }
  }

  /* ---- Vistas ---- */
  vistas.youtube = {
    padre: 'inicio',
    entrar() {
      if (!mem.get('cliente')) { aviso(''); return panel('y-config'); }
      if (!mem.get('token')) return pedirEntrar();
      aviso(canales.length && !ultima ? 'Buscando vídeos nuevos…' : '');
      pintar();
      pintarQuien();
      actualizar();
      averiguarQuien();
      Sincro.siToca(15000);
    }
  };
  vistas.canal = {
    padre: 'youtube',
    entrar(d) {
      if (d.id) { canal = d.id; conVistos = completo = false; }
      const c = canales.find(x => x.id === canal);
      if (!c) return ir('youtube', null, true);   // se quitó desde otro aparato
      $('c-foto').src = c.foto;
      $('c-nombre').textContent = document.title = c.nombre;
      if (completo) repasarVistos(); else pintarCanal();
    },
    salir() { $('c-videos').querySelectorAll('.fila').forEach(f => f.parar()); }   // corta las vistas previas
  };
  vistas.video = {
    padre: () => desde,
    entrar(d) { desde = d.desde; abrirVideo(d.video, d.cola); },
    salir() { $('p-marco').replaceChildren(); $('p-comentarios').replaceChildren(); video = mando = null; }
  };

  $('y-entrar').onclick = () => entrar(false);
  $('y-cambiar').onclick = () => entrar(true);
  $('y-f-config').onsubmit = e => {
    e.preventDefault();
    const id = $('y-cliente').value.trim(), secreto = $('y-secreto').value.trim();
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) return aviso('Ese ID de cliente no parece correcto: debe terminar en .apps.googleusercontent.com.');
    mem.set('cliente', id); mem.set('secreto', secreto);
    entrar(true);
  };
  $('y-reset').onclick = () => {
    $('y-cliente').value = mem.get('cliente') || '';
    $('y-secreto').value = '';
    // Las claves guardadas no se tocan hasta que se escriban otras y se pulse Conectar
    aviso('Tus claves actuales siguen guardadas. Si no quieres cambiarlas, vuelve a Inicio.');
    panel('y-config');
  };
  $('y-shorts').checked = mem.get('shorts') === '1';
  $('y-shorts').onchange = () => { mem.set('shorts', $('y-shorts').checked ? '1' : '0'); if (mem.get('token')) pintar(); };
  setInterval(() => { if (actual === 'youtube') actualizar(); }, 30000);

  return {
    pedirEntrar, explicar, falla, fila, enApp, api, repasarVistos, reproducir, sirve,
    suscripciones, todos, todosIds, detalles, deMisListas, deIds, misListas, deLista, idsDeLista,
    /* Para sincronizar con los demás aparatos */
    estado() {
      const m = new Map(Object.entries(cambios).filter(([, x]) => !x[0]));
      for (const c of canales) m.set(c.id, cambios[c.id] && cambios[c.id][0] ? cambios[c.id] : [1, 0]);
      const v = new Map(Object.entries(vistos).map(([id, t]) => [id, [1, Math.floor(t / 60000)]]));
      for (const id in desvistos) v.set(id, [0, Math.floor(desvistos[id] / 60000)]);
      return { canales: m, vistos: v };
    },
    poner(d) {
      let nuevos = false;
      for (const [id, x] of d.canales) {
        cambios[id] = x;
        const esta = canales.some(c => c.id === id);
        if (x[0] && !esta) { canales.push({ id, nombre: '…', foto: '' }); nuevos = true; }
        if (!x[0] && esta) { canales = canales.filter(c => c.id !== id); datos.delete(id); }
      }
      mem.set('cambios', JSON.stringify(cambios));
      guardarCanales();
      for (const [id, [si, t]] of d.vistos) {
        if (si) { vistos[id] = vistos[id] || t * 60000; delete desvistos[id]; } else { delete vistos[id]; desvistos[id] = t * 60000; }
      }
      mem.set('vistos', JSON.stringify(vistos)); mem.set('desvistos', JSON.stringify(desvistos));
      if (nuevos) fichas = false;   // faltan sus nombres y fotos
      if (actual === 'youtube' && !$('y-canales').hidden) { aviso(''); pintar(); }
      if (nuevos) actualizar(true);
    },
    conectado: () => !!mem.get('token'),
    codigo: async (code, verificador) => {
      const t = await token({ grant_type: 'authorization_code', code, code_verifier: verificador, redirect_uri: REDIRECT });
      mem.del('quien');   // puede ser otro canal
      mem.del('cuenta');
      try { mem.set('cuenta', JSON.parse(atob(t.id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub); } catch { /* se preguntará la próxima vez */ }
    }
  };
})();
