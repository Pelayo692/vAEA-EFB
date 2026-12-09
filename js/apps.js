// Las aplicaciones de la EFB: aparecen como iconos en la pantalla de inicio.
// `tint` es el degradado del icono; el dibujo es siempre blanco.
export const APPS = [
  { id: 'vuelo', label: 'Flight', icon: 'flight', tint: ['#4a86f5', '#2559c9'], load: () => import('./views/flight.js') },
  { id: 'mapa', label: 'Map', icon: 'map', tint: ['#3ccf87', '#1b9a5c'], load: () => import('./views/map.js') },
  { id: 'tiempo', label: 'Weather', icon: 'cloud', tint: ['#5fc8f7', '#2b8fd6'], load: () => import('./views/weather.js') },
  { id: 'calculos', label: 'Performance', icon: 'calc', tint: ['#ffb84d', '#f0801c'], load: () => import('./views/perf.js') },
  { id: 'cartas', label: 'Charts', icon: 'chart', tint: ['#9b8cf7', '#6552d9'], load: () => import('./views/charts.js') },
  { id: 'checklists', label: 'Checklists', icon: 'check', tint: ['#2fd0bd', '#139588'], load: () => import('./views/checklists.js') },
  { id: 'zibo', label: 'Zibo', icon: 'ground', tint: ['#f2706b', '#c93a3a'], load: () => import('./views/zibo.js') },
  { id: 'ajustes', label: 'Settings', icon: 'gear', tint: ['#98a4b5', '#5b6879'], load: () => import('./views/settings.js') },
];
export const PROFILE = { id: 'perfil', label: 'Profile', icon: 'user', load: () => import('./views/profile.js') };
export const HOME = { id: 'inicio', load: () => import('./views/home.js') };
