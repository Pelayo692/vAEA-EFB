# Volcado de datarefs del avión (X-Plane 12)

Solo lectura: no escribe nada en el simulador ni usa la red.

1. Instala XPPython3 si no lo tienes (xppython3.org).
2. Copia `PI_AEADatarefDump.py` a `X-Plane 12/Resources/plugins/PythonPlugins/`.
3. Arranca X-Plane con el avión (Zibo), sin tocar nada durante los primeros 30 s. Se crea `Output/AEA/dump_1.txt`.
4. Entre los 30 s y los 3 min cambia cosas del avión: abre puertas, conecta GPU y aire, pon calzos, pide combustible o carga desde el iPad, etc.
5. A los 3 min se crea `Output/AEA/dump_2.txt`.
6. Envía los dos archivos. Comparándolos se ve qué datarefs gobierna cada cosa.

El registro del plugin está en `Log.txt` de X-Plane (busca "AEA Datarefs Dump").

# Prueba de ground equipment (PI_AEAGroundTest.py)

Menú `Plugins > AEA Ground` (submenús). Solo escribe cuando eliges una opción (GPU, calzos, puertas, combustible, BetterPushback).
Cada acción deja en `Output/AEA/ground_test.txt` (y en `Log.txt`) los datarefs antes y 1,5 s después.

## Conexión con la EFB

`PI_AEAGroundTest.py` abre un servidor local (`127.0.0.1:8765`) que solo acepta peticiones de la EFB (`pelayo692.github.io`) o de localhost.
La EFB muestra la pestaña **Vuelo › Tierra** (puertas, GPU, calzos, escalera, combustible, pushback). Debe usarse en el mismo ordenador que X-Plane.
