// ¿Este dispositivo puede ser el del simulador? Un móvil o una tablet nunca lo es: ahí la posición llega por la nube.
export function isDesktopDevice() {
  try {
    const ua = navigator.userAgent || '';
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false;
    if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return false; // iPadOS se presenta como Mac
    return true;
  } catch { return true; }
}

/**
 * ¿La EFB está dentro del iPad 3D del simulador? El plugin vaea_efb añade ?sim=1 a la dirección; además se mira
 * el espacio `xplane` que X-Plane da a las páginas de sus pantallas, por si se abre sin ese parámetro.
 */
export const inSim = (() => {
  try {
    return new URLSearchParams(location.search).has('sim') || typeof window.xplane === 'object' || /X-Plane/i.test(navigator.userAgent || '');
  } catch { return false; }
})();
