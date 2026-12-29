/* Sincroniza los canales, los vídeos vistos y los vínculos de ASMR entre aparatos.
   No hay servidor propio: se guardan en la descripción de una lista PRIVADA de la cuenta de YouTube
   del usuario, así que basta con entrar con el mismo canal en cada aparato.
   Cada dato lleva la hora de su último cambio y gana siempre el más reciente. */
const Sincro = (() => {
  const TITULO = 'Stream Watch (sincronización)';
  const NOTA = 'Lista privada de la app Stream Watch. No la borres ni cambies este texto: mantiene iguales tus canales en todos tus aparatos.\n';
  const LIMITE = 4800, DIAS = 8 * 1440;   // YouTube admite 5000 caracteres; los vistos solo importan una semana
  let lista = null, leida = 0, ocupado = false, otra = false, reloj = 0, pendiente = false;

  const hora = m => Math.max(0, m).toString(36).padStart(5, '0');
  const minutos = () => Math.floor(Date.now() / 60000);
  const masNuevo = (a, b) => b[1][1] - a[1][1] || (a[0] < b[0] ? -1 : 1);

  /* { canales: Map(id -> [signo, minuto]), vistos: Map(...), grupos: [[...]], cuando: minuto } */
  function leer(texto) {
    const d = { canales: new Map(), vistos: new Map(), grupos: [], cuando: -1, piezas: new Set() };
    const m = /SW1\|([^|]*)\|([^|]*)\|([^|\s]*)/.exec(texto || '');
    if (!m) return d;
    for (const x of m[1].matchAll(/([+~])([\w-]{22})([0-9a-z]{5})/g)) { d.canales.set('UC' + x[2], [x[1] === '+' ? 1 : 0, parseInt(x[3], 36)]); d.piezas.add(x[0]); }
    for (const x of m[2].matchAll(/([+~])([\w-]{11})([0-9a-z]{5})/g)) { d.vistos.set(x[2], [x[1] === '+' ? 1 : 0, parseInt(x[3], 36)]); d.piezas.add(x[0]); }
    if (m[3]) {
      d.cuando = parseInt(m[3].slice(0, 5), 36);
      d.grupos = m[3].slice(5).split(';').map(g => g.split(',').filter(k => /^(y[\w-]{22}|t\d+)$/.test(k)).map(k => k[0] === 'y' ? 'yt:UC' + k.slice(1) : 'tw:' + k.slice(1))).filter(g => g.length > 1);
      d.piezas.add(m[3]);
    }
    return d;
  }
  function escribir(d) {
    const c = [...d.canales].filter(([id, [si, m]]) => /^UC[\w-]{22}$/.test(id) && (si || minutos() - m < 90 * 1440)).sort((a, b) => b[1][0] - a[1][0] || masNuevo(a, b)).map(([id, [si, m]]) => (si ? '+' : '~') + id.slice(2) + hora(m));
    const v = [...d.vistos].filter(([id, [, m]]) => /^[\w-]{11}$/.test(id) && minutos() - m < DIAS).sort(masNuevo).map(([id, [si, m]]) => (si ? '+' : '~') + id + hora(m));
    const g = d.cuando < 0 ? '' : hora(d.cuando) + d.grupos.map(x => x.map(k => k.startsWith('yt:') ? 'y' + k.slice(5) : 't' + k.slice(3)).join(',')).join(';');
    let queda = LIMITE - NOTA.length - g.length - 8;
    const caben = (xs, n) => { const k = Math.max(0, Math.min(xs.length, Math.floor(queda / n))); queda -= k * n; return xs.slice(0, k); };
    const cs = caben(c, 28), vs = caben(v, 17);
    return { texto: NOTA + 'SW1|' + cs.join('') + '|' + vs.join('') + '|' + g, piezas: [...cs, ...vs, ...(g ? [g] : [])] };
  }
  /* Deja en `aqui` lo más reciente de los dos lados; dice si ha cambiado algo de este aparato */
  function mezclar(aqui, alli) {
    let cambia = false;
    for (const k of ['canales', 'vistos'])
      for (const [id, x] of alli[k]) {
        const mio = aqui[k].get(id);
        if (mio && (mio[1] > x[1] || (mio[1] === x[1] && mio[0] >= x[0]))) continue;   // a igual hora, gana añadir
        if ((mio ? mio[0] : 0) !== x[0]) cambia = true;
        aqui[k].set(id, x);
      }
    const empate = alli.cuando === aqui.cuando && JSON.stringify(alli.grupos) > JSON.stringify(aqui.grupos);
    if (alli.cuando > aqui.cuando || empate) { cambia = true; aqui.grupos = alli.grupos; aqui.cuando = alli.cuando; }
    return cambia;
  }

  async function buscar() {
    let pagina = '', hay = [];
    do {
      const r = await YouTube.api('playlists', { part: 'snippet', mine: 'true', maxResults: 50, ...(pagina ? { pageToken: pagina } : {}) });
      hay.push(...r.items.filter(x => x.snippet.title === TITULO));
      pagina = r.nextPageToken;
    } while (pagina);
    return hay.sort((a, b) => a.snippet.publishedAt < b.snippet.publishedAt ? -1 : 1)[0] || null;   // si hubiera dos, la primera
  }

  async function sincronizar() {
    if (!YouTube.conectado()) return;
    if (ocupado) { otra = true; return; }
    ocupado = true; pendiente = false; clearTimeout(reloj); reloj = 0;
    try {
      let x = null;
      if (lista) x = (await YouTube.api('playlists', { part: 'snippet', id: lista })).items[0];
      if (!x) x = await buscar();
      lista = x ? x.id : null;
      leida = Date.now();
      const alli = leer(x && x.snippet.description);
      const aqui = { ...YouTube.estado(), ...Asmr.estado() };   // se mira después de esperar, con lo último
      if (mezclar(aqui, alli)) { YouTube.poner(aqui); Asmr.poner(aqui); }
      const e = escribir(aqui);
      if (!e.piezas.some(p => !alli.piezas.has(p))) return;
      if (lista) await YouTube.api('playlists', { part: 'snippet' }, { method: 'PUT', body: { id: lista, snippet: { title: TITULO, description: e.texto } } });
      else lista = (await YouTube.api('playlists', { part: 'snippet,status' }, { method: 'POST', body: { snippet: { title: TITULO, description: e.texto }, status: { privacyStatus: 'private' } } })).id;
    } catch { /* se intenta en la próxima ocasión */ }
    finally { ocupado = false; if (otra) { otra = false; pronto(); } }
  }

  /* Tras un cambio: se espera un poco, por si vienen más seguidos */
  function pronto(ms = 5000) {
    pendiente = true;
    clearTimeout(reloj);
    reloj = setTimeout(sincronizar, ms);
  }
  const siToca = ms => { if (!document.hidden && Date.now() - leida > ms) sincronizar(); };
  addEventListener('focus', () => siToca(30000));
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (pendiente) sincronizar(); } else siToca(15000); });
  setInterval(() => siToca(180000), 30000);

  return { pronto, siToca, sincronizar, minutos };
})();
