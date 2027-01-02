/* Pone la app en marcha: iconos, pantalla de inicio y vuelta del inicio de sesión. */
vistas.inicio = { padre: null };
$('ir-twitch').onclick = () => ir('twitch');
$('ir-youtube').onclick = () => ir('youtube');
$('ir-tv').onclick = () => ir('tv');
$('ir-asmr').onclick = () => ir('asmr');


/* La web del iPhone se actualiza sola: iOS la deja viva en segundo plano y seguiría con la versión vieja.
   Al volver a ella se mira si hay otra y, si no se está viendo nada, se recarga en la misma sección. */
(() => {
  const mia = document.querySelector('meta[name=version]');
  if (!WEB || !mia) return;
  const SECCIONES = ['inicio', 'twitch', 'youtube', 'asmr', 'tv'];
  let mirada = Date.now();
  async function mirar() {
    if (document.hidden || Date.now() - mirada < 20000 || !SECCIONES.includes(actual) || document.querySelector('dialog[open]')) return;
    mirada = Date.now();
    try {
      const nueva = (await (await fetch('version.txt?' + Date.now(), { cache: 'no-store' })).text()).trim();
      const probada = JSON.parse(sessionStorage.getItem('ct-version') || '{}');
      if (!/^[0-9a-f]{10}$/.test(nueva) || nueva === mia.content) return;
      if (probada.v === nueva && Date.now() - probada.t < 120000) return;   // GitHub tarda en repartirla: sin insistir
      if (!SECCIONES.includes(actual)) return;
      sessionStorage.setItem('ct-version', JSON.stringify({ v: nueva, t: Date.now() }));
      sessionStorage.setItem('ct-seccion', actual);
      location.reload();
    } catch { /* sin conexión */ }
  }
  document.addEventListener('visibilitychange', mirar);
  addEventListener('pageshow', mirar);
  setInterval(mirar, 60000);
})();

(async () => {
  ajustarVentana();
  document.querySelectorAll('.vuelta').forEach(c => { c.textContent = REDIRECT; });
  if (!WEB) setInterval(() => local('/ping').catch(() => {}), 30000);

  const q = new URLSearchParams(location.search);
  const seccion0 = sessionStorage.getItem('ct-seccion');
  sessionStorage.removeItem('ct-seccion');
  if (!q.has('code') && !q.has('error')) { if (vistas[seccion0] && seccion0 !== 'inicio') ir(seccion0); return; }
  history.replaceState(null, '', location.pathname);
  const guardado = JSON.parse(sessionStorage.getItem('ct-pkce') || 'null');
  sessionStorage.removeItem('ct-pkce');
  if (!guardado) return;
  const [servicio, seccion] = guardado.servicio === 'youtube' ? [YouTube, 'youtube'] : [Tw, 'twitch'];
  try {
    if (!q.has('code') || q.get('state') !== guardado.estado) throw new SinSesion();
    await servicio.codigo(q.get('code'), guardado.verificador);
    ir(seccion);
  } catch (e) {
    ir(seccion);
    servicio.pedirEntrar(e instanceof SinSesion ? 'No se ha completado la conexión. Prueba otra vez o revisa las claves.'
      : e.message === 'version' ? YouTube.explicar(e) : 'No se ha podido conectar. Prueba otra vez.');
  }
})();
