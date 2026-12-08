// Microsoft Flight Simulator 2020/2024: SimConnect (viene con el simulador; no hay que instalar nada más).
import { open, Protocol, SimConnectDataType, SimConnectPeriod, SimConnectConstants } from 'node-simconnect';

const DEF = 1, REQ = 1;
const VARS = [
  ['PLANE LATITUDE', 'degrees', SimConnectDataType.FLOAT64, (v, o) => { o.lat = v; }],
  ['PLANE LONGITUDE', 'degrees', SimConnectDataType.FLOAT64, (v, o) => { o.lon = v; }],
  ['PLANE ALTITUDE', 'feet', SimConnectDataType.FLOAT64, (v, o) => { o.alt_ft = v; }],
  ['GROUND VELOCITY', 'knots', SimConnectDataType.FLOAT64, (v, o) => { o.gs_kt = v; }],
  ['PLANE HEADING DEGREES TRUE', 'degrees', SimConnectDataType.FLOAT64, (v, o) => { o.hdg_deg = (v + 360) % 360; }],
  ['VERTICAL SPEED', 'feet per minute', SimConnectDataType.FLOAT64, (v, o) => { o.vs_fpm = v; }],
  ['FUEL TOTAL QUANTITY WEIGHT', 'kilograms', SimConnectDataType.FLOAT64, (v, o) => { o.fuel_kg = v; }],
  ['SIM ON GROUND', 'bool', SimConnectDataType.INT32, (v, o) => { o.on_ground = v > 0; }],
];

export async function runMsfs({ publish, log }) {
  let announced = false;
  for (;;) {
    try {
      if (!announced) { log('Buscando MSFS (ábrelo y entra en un vuelo)…'); announced = true; }
      const { recvOpen, handle } = await open('AEA Connect', Protocol.KittyHawk);
      announced = false;
      log(`MSFS conectado (${recvOpen.applicationName}): enviando posición a la EFB.`);
      for (const [name, unit, type] of VARS) handle.addToDataDefinition(DEF, name, unit, type, 0.0, SimConnectConstants.UNUSED);
      handle.requestDataOnSimObject(REQ, DEF, SimConnectConstants.OBJECT_ID_USER, SimConnectPeriod.SECOND, 0, 0, 0, 0);
      handle.on('simObjectData', (rec) => {
        if (rec.requestID !== REQ) return;
        const out = {};
        for (const [, , type, apply] of VARS) apply(type === SimConnectDataType.INT32 ? rec.data.readInt32() : rec.data.readFloat64(), out);
        publish(out);
      });
      await new Promise((resolve) => { handle.on('quit', resolve); handle.on('close', resolve); handle.on('exception', (e) => log(`MSFS: aviso ${e?.exception ?? ''}`)); });
      log('Se perdió la conexión con MSFS. Reintentando…');
    } catch {
      if (!announced) { log('Buscando MSFS (ábrelo y entra en un vuelo)…'); announced = true; }
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
}
