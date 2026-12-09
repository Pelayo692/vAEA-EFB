"""AEA · Prueba de ground equipment para el Zibo (XPPython3).

Añade el menú  Plugins > AEA Ground test  con acciones sueltas. NO hace nada por su cuenta:
solo escribe cuando pulsas una opción. Cada acción apunta en Log.txt (busca "AEA Ground") y en
  <X-Plane>/Output/AEA/ground_test.txt
el valor de los datarefs antes y 1 s después, para ver si el avión respondió de verdad.

Instalación: copiar a  <X-Plane>/Resources/plugins/PythonPlugins/   (con el Zibo cargado y el avión parado)
"""
import os
import time

from XPPython3 import xp

NAME = 'AEA Ground test'
Z = 'laminar/B738/'
WING_MAX = 3897.8     # kg por depósito de ala en el Zibo (según el volcado)
U_DOORS = ['L1', 'R1', 'L2', 'R2', 'Fwd_Cargo', 'aft_Cargo']
WATCH_U = ['737u/doors/' + d for d in U_DOORS]
FUEL = 'sim/flightmodel/weight/m_fuel'
DOORS = Z + 'doors/status'

# datarefs que se leen antes/después de cada acción
WATCH = WATCH_U + [
    Z + 'tab/req_fuel', Z + 'fueltruck/shift_z',
    Z + 'fwd_stairs_hide',
    Z + 'gpu_hide', Z + 'gpu_available', Z + 'fmod/gpu_deployed', 'sim/cockpit/electrical/gpu_on',
    Z + 'fms/chock_status', Z + 'fms/cones_hide', DOORS, Z + 'doors/lock',
    'sim/flightmodel2/misc/door_open_ratio', 'sim/cockpit2/switches/door_open_ratio',
    FUEL, 'sim/flightmodel/weight/m_fuel_total', Z + 'fueltruck/shift_z', 'sim/flightmodel/weight/m_total',
]


def log(msg):
    try:
        xp.log(f'{NAME}: {msg}')
    except Exception:
        print(msg)


def read(name):
    ref = xp.findDataRef(name)
    if not ref:
        return 'no existe'
    t = xp.getDataRefTypes(ref)
    try:
        if t & xp.Type_IntArray:
            v = []
            xp.getDatavi(ref, v, 0, xp.getDatavi(ref, None, 0, 0))
            return ' '.join(str(x) for x in v)
        if t & xp.Type_FloatArray:
            v = []
            xp.getDatavf(ref, v, 0, xp.getDatavf(ref, None, 0, 0))
            return ' '.join(f'{x:.1f}' for x in v)
        if t & xp.Type_Int:
            return str(xp.getDatai(ref))
        if t & xp.Type_Float:
            return f'{xp.getDataf(ref):.2f}'
        if t & xp.Type_Double:
            return f'{xp.getDatad(ref):.2f}'
    except Exception as e:
        return f'error {e}'
    return '?'


def snapshot():
    return {n: read(n) for n in WATCH}


def set_int(name, value):
    ref = xp.findDataRef(name)
    if not ref:
        log(f'no existe {name}')
        return
    xp.setDatai(ref, int(value))


def set_door(idx, value):
    ref = xp.findDataRef(DOORS)
    if ref:
        xp.setDatavi(ref, [int(value)], idx, 1)


def set_fuel_total(total):
    """Alas a la vez hasta el máximo y el resto al depósito central."""
    ref = xp.findDataRef(FUEL)
    if not ref:
        return
    total = max(0.0, total)
    wing = min(WING_MAX, total / 2)
    ctr = max(0.0, total - 2 * wing)
    xp.setDatavf(ref, [wing, ctr, wing], 0, 3)


def fuel_total():
    ref = xp.findDataRef('sim/flightmodel/weight/m_fuel_total')
    return xp.getDataf(ref) if ref else 0.0


class PythonInterface:
    def XPluginStart(self):
        self.pending = None
        self.snaps = {}
        self.snapjob = None
        self.fill = None          # objetivo de repostaje gradual
        self.actions = [
            ('GPU: conectar', lambda: self.gpu(True)),
            ('GPU: desconectar', lambda: self.gpu(False)),
            ('Calzos y conos: poner', lambda: self.chocks(True)),
            ('Calzos y conos: quitar', lambda: self.chocks(False)),
            ('Puertas: cerrar todas (0-11)', lambda: self.doors(0)),
            ('Puertas: abrir todas (0-11)', lambda: self.doors(2)),
            ('Puerta 0: cerrar (probar índice)', lambda: self.door1(0, 0)),
            ('Puerta 0: abrir', lambda: self.door1(0, 2)),
            ('Puertas 737u (L1 R1 L2 R2 cargas): a 1', lambda: self.udoors(1)),
            ('Puertas 737u: a 0', lambda: self.udoors(0)),
            ('Puertas 737u: solo L1 a 1', lambda: self.udoors(1, ['L1'])),
            ('Combustible: ir a 6000 kg (de golpe)', lambda: self.fuel_now(6000)),
            ('Combustible: ir a 9000 kg (de golpe)', lambda: self.fuel_now(9000)),
            ('Combustible: subir a 12000 kg, gradual', lambda: self.fuel_gradual(12000)),
            ('Combustible: bajar a 6000 kg, gradual', lambda: self.fuel_gradual(6000)),
            ('BetterPushback: start', lambda: self.cmd('BetterPushback/start')),
            ('BetterPushback: stop', lambda: self.cmd('BetterPushback/stop')),
            ('CMD puerta delantera izq (L1): abrir', lambda: self.cmd('sim/flight_controls/door_open_1')),
            ('CMD puerta delantera izq (L1): cerrar', lambda: self.cmd('sim/flight_controls/door_close_1')),
            ('CMD puerta delantera der (R1): abrir', lambda: self.cmd('sim/flight_controls/door_open_5')),
            ('CMD puerta delantera der (R1): cerrar', lambda: self.cmd('sim/flight_controls/door_close_5')),
            ('CMD puerta trasera izq (L2): abrir', lambda: self.cmd('sim/flight_controls/door_open_4')),
            ('CMD puerta trasera izq (L2): cerrar', lambda: self.cmd('sim/flight_controls/door_close_4')),
            ('CMD bodega delantera: abrir', lambda: self.cmd('sim/flight_controls/door_open_9')),
            ('CMD bodega delantera: cerrar', lambda: self.cmd('sim/flight_controls/door_close_9')),
            ('CMD GPU alternar (comando del Zibo)', lambda: self.cmd('laminar/B738/gpu_toggle')),
            ('CMD calzos alternar (comando del Zibo)', lambda: self.cmd('laminar/B738/toggle_switch/chock')),
            ('CMD escalera alternar', lambda: self.cmd('laminar/B738/airstairs_toggle')),
            ('Zibo: pedir 8000 kg (req_fuel) y camión', lambda: self.zibo_fuel(8000)),
            ('Zibo: llamar/retirar camión de combustible', lambda: self.cmd('laminar/B738/fuel_truck_toggle')),
            ('Puerta L1 vía iPad (efb[22]) = 1 (abrir)', lambda: self.efb(22, 1)),
            ('Puerta L1 vía iPad (efb[22]) = 0 (cerrar)', lambda: self.efb(22, 0)),
            ('Instantánea A (antes de tocar en el iPad)', lambda: self.snap('A')),
            ('Instantánea B y comparar con A', lambda: self.snap('B')),
            ('Leer estado ahora', lambda: self.report('estado', snapshot(), None)),
        ]
        return NAME, 'es.virtualaireuropa.efb.groundtest', 'Prueba de GPU, calzos, puertas, combustible y pushback (solo actúa al elegir una opción).'

    def XPluginEnable(self):
        self.menu = xp.createMenu(NAME, xp.findPluginsMenu(), xp.appendMenuItem(xp.findPluginsMenu(), NAME, 0), self.on_menu, None)
        for i, (label, _) in enumerate(self.actions):
            xp.appendMenuItem(self.menu, label, i)
        xp.registerFlightLoopCallback(self.loop, 1.0, None)
        log('menú listo en Plugins > AEA Ground test')
        return 1

    def XPluginDisable(self):
        try:
            xp.unregisterFlightLoopCallback(self.loop, None)
            xp.destroyMenu(self.menu)
        except Exception:
            pass

    def XPluginStop(self):
        pass

    # ---- acciones
    def gpu(self, on):
        v = 1 if on else 0
        set_int(Z + 'gpu_hide', 0 if on else 1)
        set_int(Z + 'fmod/gpu_deployed', v)
        set_int(Z + 'gpu_available', v)

    def chocks(self, on):
        set_int(Z + 'fms/chock_status', 1 if on else 0)
        set_int(Z + 'fms/cones_hide', 0 if on else 1)

    def doors(self, value):
        for i in range(12):
            set_door(i, value)

    def udoors(self, value, only=None):
        for d in (only or U_DOORS):
            set_int('737u/doors/' + d, value)

    def zibo_fuel(self, kg):
        ref = xp.findDataRef(Z + 'tab/req_fuel')
        if ref:
            xp.setDataf(ref, float(kg))
        self.cmd('laminar/B738/fuel_truck_toggle')

    def efb(self, idx, value):
        ref = xp.findDataRef(Z + 'efb')
        if ref:
            xp.setDatavi(ref, [int(value)], idx, 1)
        else:
            log('no existe laminar/B738/efb')

    def door1(self, idx, value):
        set_door(idx, value)

    def fuel_now(self, total):
        self.fill = None
        set_fuel_total(total)

    def fuel_gradual(self, target):
        self.fill = float(target)

    def snap(self, which):
        self.snapjob = self.snap_gen(which)
        log(f'instantánea {which}: leyendo datarefs de plugins…')

    def snap_gen(self, which):
        vals = {}
        refs = list(xp.getDataRefsByIndex(0, -1))
        for i, ref in enumerate(refs):
            try:
                info = xp.getDataRefInfo(ref)
                if info.owner != 0 and not (info.type & xp.Type_Data):
                    vals[info.name] = read(info.name)
            except Exception:
                pass
            if i % 300 == 299:
                yield
        self.snaps[which] = vals
        if which == 'B' and 'A' in self.snaps:
            a, b = self.snaps['A'], vals
            ign = ('annunciator', 'spill', 'temp', 'time', 'fuel_temp', 'fmod/', 'light', 'rpm', 'fps')
            lines = [f'--- {time.strftime("%H:%M:%S")} · cambios entre A y B ({len(b)} datarefs)']
            for k in b:
                if k in a and a[k] != b[k] and not any(t in k.lower() for t in ign):
                    lines.append(f'{k}: {a[k][:60]}  ->  {b[k][:60]}')
            self.write_text('\n'.join(lines))
        else:
            log(f'instantánea {which} guardada ({len(vals)} datarefs)')

    def write_text(self, text):
        log('\n' + text)
        try:
            d = os.path.join(xp.getSystemPath(), 'Output', 'AEA')
            os.makedirs(d, exist_ok=True)
            with open(os.path.join(d, 'ground_test.txt'), 'a', encoding='utf-8') as f:
                f.write(text + '\n')
        except Exception:
            pass

    def cmd(self, name):
        c = xp.findCommand(name)
        if c:
            xp.commandOnce(c)
        else:
            log(f'comando {name} no existe')

    # ---- menú, registro y bucle
    def on_menu(self, menuRef, itemRef):
        label, fn = self.actions[itemRef]
        before = snapshot()
        try:
            fn()
        except Exception as e:
            log(f'error en «{label}»: {e!r}')
        self.pending = (label, before, time.time() + 1.5)
        if label == 'Leer estado ahora' or label.startswith('Instant'):
            self.pending = None

    def loop(self, since_last, elapsed, counter, refcon):
        # repostaje gradual: ~35 kg/s mientras haya objetivo
        if self.fill is not None:
            cur = fuel_total()
            step = 35.0 * max(since_last, 0.05)
            if abs(self.fill - cur) <= step:
                set_fuel_total(self.fill)
                log(f'repostaje gradual terminado en {self.fill:.0f} kg')
                self.fill = None
            else:
                set_fuel_total(cur + (step if self.fill > cur else -step))
        if self.snapjob is not None:
            try:
                next(self.snapjob)
                return -1
            except StopIteration:
                self.snapjob = None
            except Exception as e:
                log(f'error en instantánea: {e!r}')
                self.snapjob = None
        if self.pending and time.time() >= self.pending[2]:
            label, before, _ = self.pending
            self.pending = None
            self.report(label, before, snapshot())
        return 0.2 if self.fill is not None else 1.0

    def report(self, label, before, after):
        lines = [f'--- {time.strftime("%H:%M:%S")} · {label}']
        for n in WATCH:
            b = before.get(n)
            a = None if after is None else after.get(n)
            if a is None:
                lines.append(f'{n}: {b}')
            elif a != b:
                lines.append(f'{n}: {b}  ->  {a}')
        if after is not None and len(lines) == 1:
            lines.append('(ningún dataref vigilado cambió)')
        text = '\n'.join(lines)
        log('\n' + text)
        try:
            d = os.path.join(xp.getSystemPath(), 'Output', 'AEA')
            os.makedirs(d, exist_ok=True)
            with open(os.path.join(d, 'ground_test.txt'), 'a', encoding='utf-8') as f:
                f.write(text + '\n')
        except Exception:
            pass
