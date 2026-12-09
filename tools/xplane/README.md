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
La EFB muestra la app **Zibo › Ground** (puertas, GPU, calzos, escalera, combustible, pushback). Debe usarse en el mismo ordenador que X-Plane.

## Embarque (Zibo › Ground › Embarque)
El plugin escribe él mismo la carga del Zibo (`laminar/B738/tab/zone1..5_payload`, `zone_cargo1/2_payload`) poco a poco:
- Realista: 0,2 pasajeros/s (≈ 12/min), 4 kg/s de carga y 30 s de espera inicial. Rápido: ×6. Instantáneo: de golpe.
- Cantidades: las del plan de SimBrief (pasajeros y bodegas = payload − pasajeros × peso por pasajero) o las que escribas.
- Reparte pasajeros entre las 5 zonas según `laminar/B738/std_pax_num`, y la carga 45 % delantera / 55 % trasera.
- Al empezar abre L1 y L2 (el Zibo saca solo las escaleras al abrirse las puertas) para pasajeros, y las dos bodegas para carga; cierra cada grupo en cuanto termina su parte.
- Catering: botón «Catering (R2)» (y automático con «Todo»): abre la puerta trasera derecha, el Zibo saca solo el camión de catering, y la cierra a los 6 min (rápido 1 min, instantáneo 8 s). Es solo visual: no cambia pesos.

## Plan en el Zibo (UPLINK automático)
El plugin hace lo que SimBrief2Zibo, sin botón en la EFB (desactiva SimBrief2Zibo si lo tienes: escriben el mismo archivo):
- La EFB le pasa una vez tu usuario de SimBrief (Ajustes); se guarda en `Output/AEA/simbrief_user.txt`.
- En tierra con los motores parados busca cada minuto un OFP nuevo y escribe `Output/FMS plans/b738x.xml`.
- Cada 5 minutos (también en vuelo) refresca el tiempo del aeropuerto de llegada y reescribe el archivo, con las mismas fuentes y reglas que la EFB:
  METAR de VATSIM (si no lo tiene, NOAA); si el aeropuerto de llegada tiene ATIS de VATSIM con datos, su viento, QNH, visibilidad y temperatura mandan sobre el METAR; sin ATIS, solo el METAR. Si no hay ni METAR, se queda el del plan.
 
  así el UPLINK del FMC o del tablet trae el tiempo actual y no el de la salida.
- Menú de X-Plane › AEA Ground › Plan SimBrief (UPLINK): «Actualizar ahora».
- En el FMC se usa el UPLINK de siempre del Zibo; no se pueden añadir páginas nuevas al MCDU desde fuera.
