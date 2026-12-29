/* Sección de Twitch: canales seguidos, su directo, su chat y sus vídeos guardados.
   Se llama Tw porque el reproductor oficial ya usa el nombre Twitch. */
const Tw = (() => {
  const HELIX = 'https://api.twitch.tv/helix/';
  const mem = memoria('ct-');
  const aviso = texto => avisar('t-aviso', texto);
  const fotos = new Map();
  let yo = null, chat = null, ocupado = false, directos = [];

  function panel(cual) {
    for (const p of ['t-config', 't-login', 't-canales']) $(p).hidden = p !== cual;
    const dentro = cual === 't-canales';
    $('t-reset').hidden = cual === 't-config';
    $('t-l-offline').hidden = !dentro;
    $('t-modos').hidden = !dentro || offline();
    $('t-buscar').hidden = !dentro || !offline();
    $('t-lupa').hidden = !dentro || offline();
    if ($('t-lupa').hidden) lupa(false);
  }

  /* La lupa enseña o esconde la casilla para abrir otro canal */
  function lupa(ver) {
    $('t-f-canal').hidden = !ver;
    $('t-reset').classList.toggle('tapado', ver);
    $('t-lupa').setAttribute('aria-expanded', ver);
    if (ver) $('t-canal').focus(); else $('t-canal').value = '';
  }
  $('t-lupa').onpointerdown = e => { if (!$('t-f-canal').hidden) e.preventDefault(); };   // que no pierda el foco antes del clic
  $('t-lupa').onclick = () => lupa($('t-f-canal').hidden);
  $('t-canal').onkeydown = e => { if (e.key === 'Escape') { lupa(false); $('t-lupa').focus(); } };
  $('t-canal').onblur = e => { if (!$('t-canal').value.trim() && e.relatedTarget !== $('t-lupa') && !$('t-f-canal').contains(e.relatedTarget)) lupa(false); };

  /* ---- Sesión ---- */
  const entrar = () => pedirPermiso('twitch', 'https://id.twitch.tv/oauth2/authorize', { client_id: mem.get('cliente'), scope: 'user:read:follows' });
  const token = datos => pedirToken('/token', mem, { client_id: mem.get('cliente'), ...datos });
  let refrescando = null;
  function refrescar() {   // el refresco es de un solo uso: que no lo pidan dos a la vez
    if (!mem.get('refresco')) return Promise.reject(new SinSesion());
    refrescando = refrescando || token({ grant_type: 'refresh_token', refresh_token: mem.get('refresco') }).finally(() => { refrescando = null; });
    return refrescando;
  }

  async function helix(ruta, reintento) {
    if (!mem.get('token')) throw new SinSesion();
    const usado = mem.get('token');
    const r = await fetch(HELIX + ruta, { headers: { Authorization: 'Bearer ' + usado, 'Client-Id': mem.get('cliente') } });
    if (r.status === 401) {
      if (reintento) throw new SinSesion();
      if (mem.get('token') === usado) await refrescar();
      return helix(ruta, true);
    }
    if (!r.ok) throw new Error('red');
    return r.json();
  }
  async function* paginas(ruta) {
    let cursor = '';
    do {
      const p = await helix(ruta + (cursor ? '&after=' + encodeURIComponent(cursor) : ''));
      yield p.data;
      cursor = p.pagination && p.pagination.cursor;
    } while (cursor);
  }
  async function entera(ruta) {
    const todo = [];
    for await (const xs of paginas(ruta)) todo.push(...xs);
    return todo;
  }
  const miId = async () => yo = yo || (await helix('users')).data[0].id;

  /* ---- Canales ---- */
  async function traerFotos(ids) {
    await Promise.all(trozos(ids.filter(id => !fotos.has(id)), 100).map(async t => {
      for (const x of (await helix('users?' + t.map(id => 'id=' + id).join('&'))).data) fotos.set(x.id, x.profile_image_url);
    }));
  }
  async function enDirecto() {
    const xs = await entera('streams/followed?first=100&user_id=' + await miId());
    await traerFotos(xs.map(d => d.user_id));
    return xs.sort((a, b) => b.viewer_count - a.viewer_count).map(d => ({
      id: d.user_id, login: d.user_login, nombre: d.user_name, foto: fotos.get(d.user_id) || '',
      titulo: d.title, juego: d.game_name, gente: d.viewer_count
    }));
  }
  let sigo = null, sigoCuando = 0;
  async function seguidos() {
    if (sigo && Date.now() - sigoCuando < 600000) return sigo;
    const xs = await entera('channels/followed?first=100&user_id=' + await miId());
    await traerFotos(xs.map(c => c.broadcaster_id));
    sigo = xs.map(c => ({ id: c.broadcaster_id, login: c.broadcaster_login, nombre: c.broadcaster_name, foto: fotos.get(c.broadcaster_id) || '' })).sort(porNombre);
    sigoCuando = Date.now();
    return sigo;
  }

  const modo = () => mem.get('modo') === 'ver' ? 'ver' : 'chat';
  const offline = () => $('t-offline').checked;
  function pintarModo() {
    $('t-modo-ver').setAttribute('aria-pressed', modo() === 'ver');
    $('t-modo-chat').setAttribute('aria-pressed', modo() === 'chat');
  }
  function abrir(c) {
    if (modo() === 'ver') ir('tw', { canal: c.login, nombre: c.nombre, foto: c.foto, desde: 'twitch' });
    else ir('chat', { canal: c.login, nombre: c.nombre, foto: c.foto, desde: 'twitch' });
  }

  function icono(c, vivo) {
    const b = crear('button', {
      className: 'app' + (vivo ? ' punto' : ''), type: 'button',
      onclick: () => vivo ? abrir(c) : ir('vods', { canal: c }),
      title: vivo ? c.titulo + '\n' + c.juego + ', ' + c.gente.toLocaleString('es-ES') + ' espectadores' : 'Ver sus directos guardados'
    }, crear('img', { alt: c.nombre, loading: 'lazy', src: c.foto }));
    b.dataset.canal = c.login;
    return crear('li', {}, b, crear('div', { className: 'rotulo' }, crear('span', { title: c.nombre }, c.nombre)));
  }
  function pintar() {
    const foco = document.activeElement && document.activeElement.dataset.canal, alto = $('t-canales').scrollTop;
    if (offline()) {
      const vivos = new Set(directos.map(d => d.id)), q = plano($('t-buscar').value.trim());
      const hay = (sigo || []).filter(c => !vivos.has(c.id) && (plano(c.nombre).includes(q) || c.login.includes(q)));
      $('t-canales').replaceChildren(...hay.map(c => icono(c, false)));
      aviso(!sigo ? 'Cargando los canales que sigues…' : hay.length ? '' : q ? 'Ninguno de los que sigues se llama así.' : 'Todos los canales que sigues están en directo.');
    } else {
      $('t-canales').replaceChildren(...directos.map(c => icono(c, true)));
      aviso(directos.length ? '' : 'Ahora mismo no hay ningún canal de los que sigues en directo.');
    }
    panel('t-canales');
    $('t-canales').scrollTop = alto;
    if (foco) { const b = $('t-canales').querySelector('[data-canal="' + foco + '"]'); if (b) b.focus({ preventScroll: true }); }
  }

  function pedirEntrar(texto) {
    mem.del('token'); mem.del('refresco'); yo = sigo = null; directos = [];
    if (actual === 'vods' || actual === 'asmrcanal') ir('twitch', null, true);
    panel('t-login');
    aviso(texto || 'Entra con Twitch para ver qué canales de los que sigues están en directo.');
  }
  const textoFallo = 'No se ha podido conectar con Twitch. Prueba otra vez en un momento.';
  function falla(e) { if (e instanceof SinSesion) { pedirEntrar(); return ''; } return textoFallo; }

  async function actualizar() {
    if (ocupado) return;
    ocupado = true;
    try {
      directos = await enDirecto();
      if (offline()) await seguidos();
      if (actual === 'twitch') pintar();
    } catch (e) {
      if (e instanceof SinSesion) pedirEntrar(); else aviso(textoFallo);
    } finally { ocupado = false; }
  }

  $('t-modo-ver').onclick = () => { mem.set('modo', 'ver'); pintarModo(); };
  $('t-modo-chat').onclick = () => { mem.set('modo', 'chat'); pintarModo(); };
  $('t-offline').onchange = async () => {
    $('t-buscar').value = '';
    $('t-canales').scrollTop = 0;
    pintar();
    if (!offline()) return;
    $('t-buscar').focus();
    try { await seguidos(); if (offline() && actual === 'twitch') pintar(); }
    catch (e) { if (e instanceof SinSesion) pedirEntrar(); else aviso(textoFallo); }
  };
  $('t-buscar').oninput = () => { $('t-canales').scrollTop = 0; pintar(); };

  /* ---- Vídeos guardados (solo directos completos, sin clips) ---- */
  function segundos(t) {
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t || '');
    return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
  }
  const medida = (url, w, h) => (url || '').replace('%{width}', w).replace('%{height}', h);
  async function* vods(canal) {
    for await (const xs of paginas('videos?type=archive&first=50&user_id=' + canal))
      for (const v of xs) yield {
        serv: 'tw', id: v.id, canal: v.user_id, nombreCanal: v.user_name, titulo: v.title, desc: v.description || '',
        fecha: Date.parse(v.created_at), dura: segundos(v.duration), estado: 'none',
        foto: medida(v.thumbnail_url, 480, 270), grande: medida(v.thumbnail_url, 1280, 720)
      };
  }
  const fila = (v, alAbrir) => filaVideo(v, { abrir: alAbrir, menu: () => [
    ...(v.grande ? [['Ver miniatura en grande', () => verMiniatura(v.grande)]] : []),
    ['Abrir en Twitch', () => { if (WEB) location.href = 'twitch://video/' + v.id; else open('https://www.twitch.tv/videos/' + v.id, '_blank', 'noopener'); }]
  ] });

  /* ---- Ver Twitch a toda ventana ---- */
  let tele = null, desde = 'twitch', mando = null;   // tele: { canal } o { video }
  const marco = src => crear('iframe', { title: 'Twitch', allow: 'autoplay; fullscreen; picture-in-picture', allowFullscreen: true, src });

  function pintarLado() {
    const directo = !!(tele && tele.canal), si = directo && mem.get('lado') === '1';
    $('w-chat').hidden = !directo;
    $('w-chat').textContent = si ? 'Ocultar chat' : 'Mostrar chat';
    $('w-lado').hidden = !si;
    $('w-lado').replaceChildren(...(si ? [crear('iframe', { title: 'Chat de ' + tele.nombre, src: urlChat(tele.canal) })] : []));
  }
  $('w-chat').onclick = () => { mem.set('lado', mem.get('lado') === '1' ? '0' : '1'); pintarLado(); };
  $('w-sig').onclick = () => Cola.siguiente();
  $('w-app').onclick = () => { location.href = tele.video ? 'twitch://video/' + tele.video.id : 'twitch://stream/' + tele.canal; };
  $('chat-app').onclick = () => { location.href = 'twitch://stream/' + chat; };

  $('w-flota').onclick = async () => {
    const d = tele, t = d.video && mando ? Math.floor(mando.getCurrentTime() || 0) : null;
    try {
      await Flotante.abrir({ s: 'tw', id: d.video && d.video.id, canal: d.canal, t }, s => { if (tele === d) { ponerReproductor(d, s); $('w-flota').hidden = false; } });
      mando = null;
      $('w-marco').replaceChildren(Flotante.aviso());
      $('w-flota').hidden = true;
    } catch { $('w-nombre').textContent = 'No se ha podido abrir la ventana flotante'; }
  };

  async function conMando(v, desde) {
    await guion('https://player.twitch.tv/js/embed/v1.js');
    if (!tele || tele.video !== v) return;
    $('w-marco').replaceChildren(crear('div', { id: 'w-hueco' }));
    const P = window.Twitch.Player;
    mando = new P('w-hueco', { video: 'v' + v.id, width: '100%', height: '100%', parent: [location.hostname], autoplay: true,
      ...(desde ? { time: Math.floor(desde / 3600) + 'h' + Math.floor(desde / 60) % 60 + 'm' + desde % 60 + 's' } : {}) });
    mando.addEventListener(P.ENDED, () => { if (tele && tele.video) Cola.siguiente(tele.video.id); });
  }
  function poner(d) {
    const seguido = d.cola && mando && tele;
    tele = { canal: d.canal, video: d.video, nombre: d.nombre || (d.video && d.video.titulo) || d.canal };
    $('w-nombre').textContent = document.title = tele.nombre;
    Flotante.cerrar();
    $('w-sig').hidden = !d.cola;
    $('w-flota').hidden = !!d.cola;
    if (seguido) mando.setVideo('v' + d.video.id, 0);
    else ponerReproductor(d, 0);
    pintarLado();
  }
  function ponerReproductor(d, desde) {
    // El oficial dice por qué segundo va y cuándo acaba; en el iPhone, para un vídeo suelto, basta el sencillo
    if (d.video && (d.cola || !WEB)) conMando(d.video, desde).catch(() => { $('w-nombre').textContent = 'No se ha podido cargar el reproductor de Twitch'; });
    else $('w-marco').replaceChildren(marco('https://player.twitch.tv/?' + (d.video ? 'video=v' + d.video.id : 'channel=' + d.canal) + '&parent=' + location.hostname + '&autoplay=true'));
  }
  /* Lo llama el modo al azar con cada vídeo que toca */
  function reproducir(v) {
    if (actual === 'tw') poner({ video: v, cola: true });
    else ir('tw', { video: v, desde: 'asmrcanal', cola: true }, actual === 'video');
  }

  /* ---- Chat ---- */
  const urlChat = canal => 'https://www.twitch.tv/embed/' + canal + '/chat?parent=' + location.hostname + '&darkpopout';
  async function abrirAparte(canal) {
    try {
      const r = await local('/abrir', canal);
      aviso(r.ok ? '' : 'No se ha podido abrir el chat de ' + canal + '.');
    } catch { aviso('El lanzador se ha cerrado. Cierra esta ventana y vuelve a abrir la app.'); }
  }

  /* ---- Vistas ---- */
  vistas.twitch = {
    padre: 'inicio',
    entrar() {
      aviso('');
      pintarModo();
      if (!mem.get('cliente')) return panel('t-config');
      if (!mem.get('token')) return pedirEntrar();
      if (directos.length) pintar();
      actualizar();
    }
  };
  /* El selector de la barra alterna entre el vídeo y el chat del mismo canal, y "volver" sigue llevando a la lista */
  let abierto = null;
  for (const b of document.querySelectorAll('[data-cambia]')) b.onclick = () => { if (abierto && actual !== b.dataset.cambia) ir(b.dataset.cambia, abierto, true); };

  vistas.chat = {
    padre: () => abierto.desde || 'twitch',
    entrar(d) {
      abierto = d;
      chat = d.canal;
      $('chat-marco').replaceChildren(crear('iframe', { title: 'Chat de ' + d.nombre, src: urlChat(d.canal) }));
      $('chat-nombre').textContent = document.title = d.nombre;
      $('chat-foto').hidden = !d.foto;
      if (d.foto) $('chat-foto').src = d.foto;
    },
    salir() { $('chat-marco').replaceChildren(); chat = null; }
  };
  vistas.tw = {
    padre: () => desde,
    entrar(d) {
      desde = d.desde;
      abierto = d.canal ? d : null;
      $('w-modos').hidden = !d.canal;   // un vídeo guardado no tiene chat en directo
      poner(d);
    },
    salir() { tele = mando = null; $('w-marco').replaceChildren(); $('w-lado').replaceChildren(); }
  };
  vistas.vods = {
    padre: 'twitch',
    entrar(d) {
      if (!d.canal) return;   // se vuelve de un vídeo: la lista sigue como estaba
      $('o-nombre').textContent = d.canal.nombre;
      $('o-foto').src = d.canal.foto;
      $('o-videos').parentElement.scrollTop = 0;
      listar('o', vods(d.canal.id), v => fila(v, () => ir('tw', { video: v, desde: 'vods' })),
        'Este canal no tiene directos guardados. Twitch los borra pasado un tiempo, y hay canales que no los guardan.', falla);
    }
  };

  $('chat-aparte').onclick = () => { const c = chat; volver(); abrirAparte(c); };
  $('t-entrar').onclick = entrar;
  $('t-f-config').onsubmit = e => {
    e.preventDefault();
    const id = $('t-cliente').value.trim();
    if (!/^[a-z0-9]{20,40}$/i.test(id)) return aviso('Ese ID de cliente no parece correcto: son unas 30 letras y números, sin espacios.');
    mem.set('cliente', id);
    entrar();
  };
  $('t-reset').onclick = () => {
    $('t-cliente').value = mem.get('cliente') || '';
    // Lo guardado no se toca hasta que se escriba otro ID y se pulse Conectar
    aviso('Tu ID actual sigue guardado. Si no quieres cambiarlo, vuelve a Inicio.');
    panel('t-config');
  };
  $('t-f-canal').onsubmit = e => {
    e.preventDefault();
    const m = $('t-canal').value.trim().match(/^(?:(?:https?:\/\/)?(?:www\.)?twitch\.tv\/)?@?([a-z0-9_]{1,30})\/?$/i);
    if (!m) return aviso('Escribe solo el nombre del canal.');
    lupa(false);
    abrir({ login: m[1].toLowerCase(), nombre: m[1] });
  };
  setInterval(() => { if (actual === 'twitch' && mem.get('token') && $('t-config').hidden) actualizar(); }, 60000);

  return {
    pedirEntrar, falla, fila, vods, seguidos, enDirecto, reproducir,
    conectado: () => !!mem.get('token'),
    codigo: (code, verificador) => token({ grant_type: 'authorization_code', code, code_verifier: verificador, redirect_uri: REDIRECT })
  };
})();
