/* Modo ASMR: canales de YouTube y Twitch y listas propias con esa palabra en el nombre, y reproducción al azar. */

/* ---- Reproducción al azar: pasa por todos los vídeos y vuelve a empezar ---- */
const Cola = (() => {
  let cola = [], i = -1, activa = false, ocupada = false, turno = 0;

  function barajar(lista) {
    const l = lista.slice();
    for (let k = l.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [l[k], l[j]] = [l[j], l[k]]; }
    return l;
  }
  /* De YouTube solo se saben los identificadores: los datos se piden de 50 en 50, según van tocando */
  async function preparar(desde) {
    if (cola[desde].titulo || cola[desde].malo) return;
    const grupo = cola.slice(desde).filter(x => x.serv === 'yt' && !x.titulo && !x.malo).slice(0, 50);
    const hay = new Map((await YouTube.detalles(grupo.map(x => x.id))).map(v => [v.id, v]));
    for (const x of grupo) {
      const v = hay.get(x.id);
      if (v && v.incrustable && v.estado === 'none' && (x.aMano || YouTube.sirve(v))) Object.assign(x, v); else x.malo = true;
    }
  }
  async function siguiente(acabado) {
    if (!activa || ocupada) return;
    if (acabado && (!cola[i] || cola[i].id !== acabado)) return;   // aviso repetido de un vídeo anterior
    ocupada = true;
    const mio = turno;
    try {
      for (let salto = 0; salto <= cola.length; salto++) {
        if (++i >= cola.length) { cola = barajar(cola); i = 0; }   // se han visto todos: otra vuelta
        try { await preparar(i); }
        catch (e) {
          i--;
          if (!acabado || e instanceof SinSesion) throw e;
          setTimeout(() => { if (mio === turno) siguiente(); }, 15000);   // corte de red: se reintenta
          return;
        }
        if (mio !== turno) return;
        const v = cola[i];
        if (v.malo) continue;
        for (const b of ['p-sig', 'w-sig']) $(b).title = 'Vídeo ' + (i + 1) + ' de ' + cola.length;
        (v.serv === 'yt' ? YouTube : Tw).reproducir(v);
        return;
      }
      throw new Error('vacia');
    } finally { if (mio === turno) ocupada = false; }
  }
  /* Que no se apague la pantalla mientras suena la lista */
  let despierta = null;
  async function despertar() {
    if (!activa || despierta || !navigator.wakeLock || document.hidden) return;
    try { despierta = await navigator.wakeLock.request('screen'); despierta.onrelease = () => { despierta = null; }; if (!activa) despierta.release(); }
    catch { /* no disponible */ }
  }
  document.addEventListener('visibilitychange', despertar);

  return {
    empezar(lista) { turno++; cola = barajar(lista); i = -1; activa = true; ocupada = false; if (WEB) despertar(); return siguiente(); },
    siguiente: acabado => siguiente(acabado).catch(() => { /* se queda en el vídeo actual */ }),
    parar() { if (despierta) despierta.release(); turno++; activa = ocupada = false; cola = []; }
  };
})();

(() => {
  const mem = memoria('as-');
  const PALABRA = 'asmr';
  let vinculos = mem.json('vinculos', []);   // [['yt:UC...', 'tw:123'], ...]
  let canales = [], fichas = [], listas = [], editando = false, elegidas = new Set(), abierto = null;

  const vario = { varios: true, nombre: 'Varios', partes: [] };

  /* ---- Lista de canales ---- */
  function agrupar() {
    const porClave = new Map(canales.map(c => [c.clave, c])), usadas = new Set();
    fichas = [];
    for (const g of vinculos) {
      const partes = g.map(k => porClave.get(k)).filter(Boolean);
      if (!partes.length) continue;
      partes.forEach(p => usadas.add(p.clave));
      fichas.push({ nombre: partes[0].nombre, foto: partes[0].foto, partes });
    }
    for (const c of canales) if (!usadas.has(c.clave)) fichas.push({ nombre: c.nombre, foto: c.foto, partes: [c] });
    fichas.sort(porNombre);
  }
  const claveDe = f => f.partes.map(p => p.clave).join('|');

  function filaFicha(f) {
    const clave = claveDe(f), servs = [...new Set(f.partes.map(p => p.serv))];
    const b = crear('button', { className: 'linea-canal', type: 'button', onclick: () => {
      if (!editando) return ir('asmrcanal', { ficha: f });
      if (elegidas.has(clave)) elegidas.delete(clave); else elegidas.add(clave);
      b.setAttribute('aria-pressed', elegidas.has(clave));
      pintarVincular();
    } },
      crear('span', { className: 'de' }, ...servs.map(s => logo(s === 'yt' ? 'youtube' : 'twitch'))),
      crear('img', { alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', src: f.foto }),
      crear('span', { title: f.partes.map(p => p.nombre).join(' + ') }, f.nombre));
    if (editando) b.setAttribute('aria-pressed', elegidas.has(clave));
    const vivo = f.partes.find(p => p.vivo);
    let extra = null;
    if (editando && f.partes.length > 1) {
      extra = crear('button', { className: 'suave', type: 'button', onclick: () => {
        const claves = new Set(f.partes.map(p => p.clave));
        vinculos = vinculos.filter(g => !g.some(k => claves.has(k)));
        guardar();
      } }, 'Separar');
    } else if (!editando && vivo) {
      extra = crear('button', { className: 'rec', type: 'button', title: 'En directo en Twitch: ' + vivo.vivo.titulo,
        onclick: () => ir('tw', { canal: vivo.login, nombre: vivo.nombre, desde: 'asmr' }) });
      extra.setAttribute('aria-label', 'Ver el directo de ' + f.nombre);
    }
    return crear('li', {}, b, extra);
  }
  const cabecera = texto => crear('li', { className: 'cabecera' }, crear('h2', {}, texto));
  function filaLista(l) {
    return crear('li', {}, crear('button', { className: 'linea-canal', type: 'button', onclick: () => ir('asmrcanal', { ficha: { lista: l.id, nombre: l.nombre, partes: [] } }) },
      crear('span', { className: 'de' }, logo('youtube')),
      l.foto ? crear('img', { alt: '', loading: 'lazy', referrerPolicy: 'no-referrer', src: l.foto }) : crear('span', { className: 'caja' }),
      crear('span', { title: l.nombre }, l.nombre, l.cuantos == null ? null : crear('small', {}, l.cuantos === 1 ? '1 vídeo' : l.cuantos + ' vídeos'))));
  }
  function filaVarios() {
    const caja = crear('span', { className: 'caja' });
    caja.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h18v5H3zm1 6h16v10H4zm5 2v2h6v-2z"/></svg>';
    return crear('li', {}, crear('button', { className: 'linea-canal', type: 'button', title: 'Vídeos de tus listas de ASMR, de canales que no sigues', onclick: () => ir('asmrcanal', { ficha: vario }) },
      crear('span', { className: 'de' }, logo('youtube')), caja, crear('span', {}, 'Varios')));
  }
  function pintar() {
    $('a-lista').replaceChildren(
      ...(YouTube.conectado() && !editando ? [cabecera('Mis listas'), filaVarios(), ...listas.map(filaLista)] : []),
      ...(fichas.length ? [cabecera('Canales')] : []), ...fichas.map(filaFicha));
    $('a-editar').textContent = editando ? 'Hecho' : 'Editar';
    $('a-editar').hidden = fichas.length < 2;
    pintarVincular();
  }
  function pintarVincular() {
    $('a-vincular').hidden = !editando;
    $('a-vincular').disabled = elegidas.size < 2;
    $('a-vincular').textContent = elegidas.size < 2 ? 'Vincular' : 'Vincular ' + elegidas.size;
  }
  function guardar() {
    mem.set('vinculos', JSON.stringify(vinculos));
    elegidas.clear();
    agrupar(); pintar();
  }
  $('a-editar').onclick = () => {
    editando = !editando; elegidas.clear();
    avisar('a-aviso', editando ? 'Marca los canales que sean de la misma persona y pulsa «Vincular». Saldrán como uno solo.' : '');
    pintar();
  };
  $('a-vincular').onclick = () => {
    const claves = fichas.filter(f => elegidas.has(claveDe(f))).flatMap(f => f.partes)
      .sort((a, b) => (a.serv === 'tw') - (b.serv === 'tw')).map(p => p.clave);   // manda el nombre de YouTube
    if (claves.length < 2) return;
    vinculos = vinculos.filter(g => !g.some(k => claves.includes(k)));
    vinculos.push(claves);
    guardar();
  };

  async function cargar() {
    if (!canales.length) avisar('a-aviso', 'Buscando tus canales de ASMR…');
    const [yt, tw, vivos, mias] = await Promise.allSettled([
      YouTube.conectado() ? YouTube.suscripciones() : Promise.reject(new SinSesion()),
      Tw.conectado() ? Tw.seguidos() : Promise.reject(new SinSesion()),
      Tw.conectado() ? Tw.enDirecto() : [],
      YouTube.conectado() ? YouTube.misListas(PALABRA) : []
    ]);
    if (actual !== 'asmr' || editando) return;
    const enVivo = new Map((vivos.value || []).map(d => [d.id, d]));
    const de = (r, serv) => (r.value || []).filter(c => plano(c.nombre).includes(PALABRA) || (c.login || '').includes(PALABRA))
      .map(c => ({ ...c, serv, clave: serv + ':' + c.id, vivo: serv === 'tw' ? enVivo.get(c.id) : null }));
    canales = [...de(yt, 'yt'), ...de(tw, 'tw')];
    if (mias.value) listas = mias.value;
    agrupar(); pintar();
    const faltan = [[yt, 'YouTube'], [tw, 'Twitch']].filter(([r]) => r.status === 'rejected');
    avisar('a-aviso', faltan.length
      ? 'Faltan los canales de ' + faltan.map(f => f[1]).join(' y de ') + '. ' + (faltan.every(([r]) => r.reason instanceof SinSesion) ? 'Entra en su sección desde Inicio para conectarlo.' : 'No se ha podido conectar.')
      : canales.length ? '' : 'Ninguno de los canales que sigues tiene ASMR en el nombre.');
  }

  /* ---- Vídeos de un canal ---- */
  /* Junta varias listas ordenadas por fecha en una sola, de lo más nuevo a lo más viejo */
  async function* mezclar(listas) {
    const puntas = await Promise.all(listas.map(async l => ({ l, x: await l.next() })));
    for (;;) {
      const quedan = puntas.filter(p => !p.x.done);
      if (!quedan.length) return;
      const p = quedan.reduce((a, b) => b.x.value.fecha > a.x.value.fecha ? b : a);
      yield p.x.value;
      p.x = await p.l.next();
    }
  }
  let misListas = null, cuando = 0;
  const varios = () => {
    if (Date.now() - cuando > 600000) misListas = null;   // por si se han añadido vídeos
    if (!misListas) cuando = Date.now();
    return misListas = misListas || YouTube.deMisListas(PALABRA).catch(e => { misListas = null; throw e; });
  };
  async function* videosVarios() {
    const r = await varios();
    if (abierto && abierto.varios) $('b-nombre').textContent = 'Varios' + (r.listas.length ? ': ' + r.listas.map(l => l.nombre).join(', ') : '');
    yield* YouTube.deIds(r.ids);
  }
  const fila = v => {
    const abrir = () => v.serv === 'yt' ? YouTube.ver(v, 'asmrcanal') : ir('tw', { video: v, desde: 'asmrcanal' });
    return (v.serv === 'yt' ? YouTube : Tw).fila(v, abrir);
  };
  /* Si falla un vídeo de YouTube o de Twitch se avisa aquí, sin salir de la vista */
  const falla = e => e instanceof SinSesion ? 'La sesión ha caducado. Entra otra vez en YouTube o en Twitch desde Inicio.' : YouTube.explicar(e).replace('conectar con YouTube', 'conectar');

  /* La app de YouTube sigue sonando con la pantalla bloqueada si hay Premium */
  $('b-app').onclick = async ev => {
    const { clientX, clientY } = ev, opciones = lista => lista.map(l => [l.nombre, () => YouTube.enApp('playlist?list=' + l.id)]);
    if (abierto.lista) return YouTube.enApp('playlist?list=' + abierto.lista);
    if (!abierto.varios) return YouTube.enApp('playlist?list=UU' + abierto.partes.find(p => p.serv === 'yt').id.slice(2));
    try { const r = await varios(); if (r.listas.length) abrirMenu({ preventDefault() {}, clientX, clientY }, opciones(r.listas)); }
    catch (e) { avisar('b-aviso', falla(e)); }
  };

  /* ---- Pasar datos entre el PC y el iPhone ---- */
  $('ir-datos').onclick = () => { $('x-codigo').value = ''; avisar('x-aviso', ''); $('d-datos').showModal(); };
  $('x-cerrar').onclick = () => $('d-datos').close();
  $('x-copiar').onclick = async () => {
    const texto = JSON.stringify({ app: 'chat-twitch', ...YouTube.exportar(), vinculos });
    const codigo = b64url(new TextEncoder().encode(texto));
    try { await navigator.clipboard.writeText(codigo); avisar('x-aviso', 'Copiado. Pégalo en el otro aparato.'); }
    catch { $('x-codigo').value = codigo; $('x-codigo').select(); avisar('x-aviso', 'Cópialo a mano de la casilla.'); }
  };
  $('x-f').onsubmit = e => {
    e.preventDefault();
    try {
      const crudo = atob($('x-codigo').value.trim().replace(/-/g, '+').replace(/_/g, '/'));
      const d = JSON.parse(new TextDecoder().decode(Uint8Array.from(crudo, c => c.charCodeAt(0))));
      if (d.app !== 'chat-twitch') throw new Error();
      YouTube.importar(d);
      for (const g of Array.isArray(d.vinculos) ? d.vinculos : []) {
        const claves = g.filter(k => /^(yt:UC[\w-]{22}|tw:\d+)$/.test(k));
        if (claves.length > 1 && !vinculos.some(v => v.some(k => claves.includes(k)))) vinculos.push(claves);
      }
      mem.set('vinculos', JSON.stringify(vinculos));
      $('x-codigo').value = '';
      avisar('x-aviso', 'Hecho. Ya están aquí tus canales.');
    } catch { avisar('x-aviso', 'Ese código no vale. Cópialo entero desde el otro aparato.'); }
  };

  $('b-azar').onclick = async () => {
    const f = abierto, b = $('b-azar');
    b.disabled = true;
    b.textContent = 'Preparando…';
    try {
      let lista;
      if (f.lista) lista = (await YouTube.idsDeLista(f.lista)).map(id => ({ serv: 'yt', id, aMano: true }));
      else if (f.varios) lista = (await varios()).ids.map(id => ({ serv: 'yt', id }));
      else lista = (await Promise.all(f.partes.map(async p => {
        if (p.serv === 'yt') return (await YouTube.todosIds(p.id)).map(id => ({ serv: 'yt', id }));
        const vs = [];
        for await (const v of Tw.vods(p.id)) vs.push(v);
        return vs;
      }))).flat();
      if (abierto !== f || actual !== 'asmrcanal') return;
      if (!lista.length) throw new Error('vacia');
      await Cola.empezar(lista);
    } catch (e) {
      if (actual === 'asmrcanal') avisar('b-aviso', e.message === 'vacia' ? 'No hay ningún vídeo que se pueda reproducir aquí.' : falla(e));
    } finally { b.disabled = false; b.textContent = 'Reproducir al azar'; }
  };

  vistas.asmr = {
    padre: 'inicio',
    entrar() { editando = false; elegidas.clear(); avisar('a-aviso', ''); pintar(); cargar(); }
  };
  vistas.asmrcanal = {
    padre: 'asmr',
    entrar(d) {
      if (!d.ficha) { document.title = $('b-nombre').textContent; return YouTube.repasarVistos(); }   // se vuelve de un vídeo
      abierto = d.ficha;
      $('b-nombre').textContent = document.title = abierto.nombre;
      $('b-app').hidden = !abierto.varios && !abierto.lista && !abierto.partes.some(p => p.serv === 'yt');
      $('b-videos').parentElement.scrollTop = 0;
      const it = abierto.lista ? YouTube.deLista(abierto.lista) : abierto.varios ? videosVarios()
        : mezclar(abierto.partes.map(p => p.serv === 'yt' ? YouTube.todos(p.id) : Tw.vods(p.id)));
      listar('b', it, fila, abierto.varios
        ? 'No hay vídeos. Aquí salen los de tus listas de YouTube con ASMR en el nombre, si son de canales que no sigues.'
        : abierto.lista ? 'Esta lista no tiene vídeos que se puedan ver.' : 'Este canal no tiene vídeos guardados.', falla);
    },
    salir() { $('b-videos').querySelectorAll('.fila').forEach(x => x.parar()); }
  };
})();
