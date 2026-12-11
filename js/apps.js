import { lang } from './i18n.js';

// Las aplicaciones de la EFB: aparecen como iconos en la pantalla de inicio.
// `tint` es el degradado del icono; el dibujo es siempre blanco.
export const APPS = [
  { id: 'vuelo', label: 'Flight', icon: 'flight', tint: ['#5ab0ff', '#1f6fe0'], load: () => import('./views/flight.js') },
  { id: 'mapa', label: 'Map', icon: 'map', tint: ['#5fe08f', '#1fa75a'], load: () => import('./views/map.js') },
  { id: 'tiempo', label: 'Weather', icon: 'cloud', tint: ['#6fd4ff', '#2a8fe8'], load: () => import('./views/weather.js') },
  { id: 'calculos', label: 'Performance', icon: 'calc', tint: ['#ffc659', '#fa8a1a'], load: () => import('./views/perf.js') },
  { id: 'cartas', label: 'Charts', icon: 'chart', tint: ['#b09cff', '#6a4fe6'], load: () => import('./views/charts.js') },
  { id: 'checklists', label: 'Checklists', icon: 'check', tint: ['#4fe3cf', '#14a898'], load: () => import('./views/checklists.js') },
  { id: 'logbook', label: 'Logbook', icon: 'book', tint: ['#3447b8', '#0b1236'], load: () => import('./views/logbook.js') },
  { id: 'fallos', label: lang === 'en' ? 'Failures' : 'Fallos', icon: 'warn', tint: ['#ff7f6e', '#cf2438'], load: () => import('./views/fallos.js') },
  { id: 'zibo', label: 'Zibo', icon: 'ground', tint: ['#3f8cff', '#1b3fa0'], load: () => import('./views/zibo.js') },
  { id: 'ajustes', label: 'Settings', icon: 'gear', tint: ['#b4bdc9', '#6f7b8b'], load: () => import('./views/settings.js') },
];
export const PROFILE = { id: 'perfil', label: 'Profile', icon: 'user', load: () => import('./views/profile.js') };
export const HOME = { id: 'inicio', load: () => import('./views/home.js') };
