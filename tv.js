/* Modo TV: canales españoles en directo. Los que dejan incrustar su emisión se ven aquí;
   los demás piden entrar en su web, así que se abre su directo oficial en otra ventana. */
const Tv = (() => {
  const fb = pagina => 'https://graph.facebook.com/' + pagina + '/picture?width=300&height=300';
  const rtve = c => 'https://rtvelivestream.rtve.es/rtvesec/' + c + '/' + c + '_main_dvr.m3u8';
  /* senal: emisión directa. marco: reproductor oficial incrustado. marcoPc: página que pide cuenta y solo
     se incrusta en el PC (Safari no deja entrar con cuenta dentro de otra web). Sin ninguno: se abre web. */
  const canales = [
    { id: 'la1', nombre: 'La 1', corto: '1', foto: fb('la1detve'), senal: rtve('la1'), web: 'https://www.rtve.es/play/videos/directo/la-1/' },
    { id: 'la2', nombre: 'La 2', corto: '2', foto: fb('la2detve'), senal: rtve('la2'), web: 'https://www.rtve.es/play/videos/directo/la-2/' },
    { id: 'antena3', nombre: 'Antena 3', corto: 'A3', foto: fb('antena3'), marcoPc: 'https://www.atresplayer.com/directos/antena3/?forceAutoplay', web: 'https://www.atresplayer.com/directos/antena3/' },
    { id: 'cuatro', nombre: 'Cuatro', corto: '4', foto: fb('cuatro'), web: 'https://www.mediasetinfinity.es/directo/cuatro/' },
    { id: 'telecinco', nombre: 'Telecinco', corto: '5', foto: fb('tele5'), web: 'https://www.mediasetinfinity.es/directo/telecinco/' },
    { id: 'lasexta', nombre: 'La Sexta', corto: '6', foto: fb('lasexta'), marcoPc: 'https://www.atresplayer.com/directos/lasexta/?forceAutoplay', web: 'https://www.atresplayer.com/directos/lasexta/' },
    { id: 'laseptima', nombre: 'La Séptima', corto: '7', foto: 'https://pbs.twimg.com/profile_images/2074450480743297024/UTvLXCSQ_400x400.jpg',
      marco: 'https://www.youtube.com/embed/live_stream?channel=UCOCGPFW1UqPP9zdol7vEK1A&autoplay=1&playsinline=1&hl=es', web: 'https://laseptima.com/la-septima-tv-directo/' },
    { id: 'telemadrid', nombre: 'Telemadrid', corto: 'TM', foto: fb('telemadrid'),
      marco: 'https://players.brightcove.net/6416060453001/2rfYSrHC79_default/index.html?videoId=6389770581112&autoplay=any&playsinline', web: 'https://www.telemadrid.es/emision-en-directo/' }
  ];
  const marcoDe = c => c.marco || (!WEB && c.marcoPc);
  const dentro = c => !!(c.senal || marcoDe(c));

  function icono(c) {
    const b = crear('button', { className: dentro(c) ? 'app' : 'app fuera', type: 'button', title: dentro(c) ? c.nombre : c.nombre + ' (se abre en su web)', onclick: () => abrir(c) },
      crear('span', { className: 'siglas' }, c.corto));
    b.setAttribute('aria-label', b.title);
    b.dataset.tv = c.id;
    const img = crear('img', { alt: '', referrerPolicy: 'no-referrer', onload: () => b.firstChild.replaceWith(img) });
    img.src = c.foto;   // si no carga, se quedan las siglas
    return crear('li', {}, b, crear('div', { className: 'rotulo' }, crear('span', {}, c.nombre)));
  }
  function abrir(c) { if (dentro(c)) ir('tvcanal', { canal: c }); else abrirFuera(c); }

  async function abrirFuera(c) {
    if (WEB) return void open(c.web, '_blank', 'noopener');
    try {
      const r = await local('/abrir', 'tv:' + c.id);
      avisar('tv-aviso', r.ok ? '' : 'No se ha podido abrir ' + c.nombre + '.');
    } catch { avisar('tv-aviso', 'El lanzador se ha cerrado. Cierra esta ventana y vuelve a abrir la app.'); }
  }

  /* ---- Canal a toda la app ---- */
  let canal = null, hls = null;
  const IOS = 'ongesturestart' in window;   // Safari ya sabe reproducir estas emisiones

  function quitar() {
    if (hls) { hls.destroy(); hls = null; }
    const v = $('tv-marco').querySelector('video');
    if (v) { v.onerror = null; v.pause(); v.removeAttribute('src'); v.load(); }
    $('tv-marco').replaceChildren();
  }
  function fallo(c) {
    if (canal !== c) return;
    quitar();
    $('tv-marco').replaceChildren(crear('div', { className: 'sin-incrustar' }, c.nombre + ' no responde ahora mismo. Solo emite para España, y a veces corta algún programa por derechos.',
      crear('button', { className: 'boton', type: 'button', onclick: () => poner(c) }, 'Reintentar'),
      crear('button', { className: 'enlace', type: 'button', onclick: () => abrirFuera(c) }, 'Abrir su web')));
  }
  async function poner(c) {
    quitar();
    if (marcoDe(c)) {
      return $('tv-marco').replaceChildren(crear('iframe', { title: c.nombre, allow: 'autoplay; fullscreen; encrypted-media; picture-in-picture', allowFullscreen: true, src: marcoDe(c) }));
    }
    const v = crear('video', { controls: true, autoplay: true, playsInline: true });
    const tocar = () => v.play().catch(e => { if (e.name === 'NotAllowedError') { v.muted = true; v.play().catch(() => {}); } });
    $('tv-marco').replaceChildren(v);
    if (IOS) { v.onerror = () => fallo(c); v.src = c.senal; return tocar(); }
    try { await guion('hls.js?1.7.5'); } catch { return fallo(c); }
    if (canal !== c || !v.isConnected) return;   // se ha salido mientras cargaba
    const h = hls = new window.Hls();
    let arreglos = 0;
    h.on(window.Hls.Events.ERROR, (_, d) => {
      if (!d.fatal || hls !== h) return;
      if (d.type === 'mediaError' && arreglos++ < 2) h.recoverMediaError(); else fallo(c);
    });
    h.on(window.Hls.Events.MANIFEST_PARSED, tocar);
    h.loadSource(c.senal);
    h.attachMedia(v);
  }

  $('tv-aparte').onclick = () => { const c = canal; volver(); abrirFuera(c); };

  vistas.tv = {
    padre: 'inicio',
    entrar() { avisar('tv-aviso', ''); if (!$('tv-canales').children.length) $('tv-canales').replaceChildren(...canales.map(icono)); }
  };
  vistas.tvcanal = {
    padre: 'tv',
    entrar(d) { canal = d.canal; $('tv-nombre').textContent = document.title = canal.nombre; $('tv-aparte').hidden = !canal.marcoPc; poner(canal); },
    salir() { canal = null; quitar(); }
  };
  return { canales };
})();
