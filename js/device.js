// ¿Este dispositivo puede ser el del simulador? Un móvil o una tablet nunca lo es: ahí la posición llega por la nube.
export function isDesktopDevice() {
  try {
    const ua = navigator.userAgent || '';
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false;
    if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return false; // iPadOS se presenta como Mac
    return true;
  } catch { return true; }
}
