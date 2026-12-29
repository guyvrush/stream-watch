/* Pone la app en marcha: iconos, pantalla de inicio y vuelta del inicio de sesión. */
vistas.inicio = { padre: null };
$('ir-twitch').onclick = () => ir('twitch');
$('ir-youtube').onclick = () => ir('youtube');
$('ir-asmr').onclick = () => ir('asmr');


(async () => {
  ajustarVentana();
  document.querySelectorAll('.vuelta').forEach(c => { c.textContent = REDIRECT; });
  if (!WEB) setInterval(() => local('/ping').catch(() => {}), 30000);

  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return;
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
