"""AEA · Prueba de ground equipment para el Zibo (XPPython3).

Menú  Plugins > AEA Ground  con submenús (Puertas, Servicios, Combustible, Pushback, Diagnóstico).
No hace nada por su cuenta: solo actúa al elegir una opción. Lanza los mismos comandos que el iPad del Zibo.
Cada acción apunta en <X-Plane>/Output/AEA/ground_test.txt los datarefs que cambiaron 1,5 s después.

Instalación: copiar a  <X-Plane>/Resources/plugins/PythonPlugins/   (Zibo cargado, avión parado en tierra)
"""
import os
import time

from XPPython3 import xp

NAME = 'AEA Ground'
Z = 'laminar/B738/'
DOOR_N = {'L1 delantera izq': 1, 'R1 delantera der': 5, 'L2 trasera izq': 4, 'R2 trasera der': 8, 'Bodega delantera': 9, 'Bodega trasera': 10}

WATCH = [
    Z + 'doors/status', Z + 'gpu_hide', Z + 'fmod/gpu_deployed', Z + 'fms/chock_status', Z + 'fms/cones_hide',
    Z + 'airstairs_hide', Z + 'fwd_stairs_hide', Z + 'tab/req_fuel', Z + 'fueltruck/shift_z',
    'sim/flightmodel/weight/m_fuel', 'sim/flightmodel/weight/m_fuel_total', 'sim/flightmodel/weight/m_total',
    'sim/cockpit/electrical/gpu_on', 'bp/started', 'bp/connected',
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


class PythonInterface:
    def XPluginStart(self):
        self.pending = None
        self.snaps = {}
        self.snapjob = None
        self.menus = []
        self.actions = []
        # (submenú, [(texto, función)])
        self.layout = [
            ('Puertas', [(f'{n}: abrir', self.cmdf(f'sim/flight_controls/door_open_{c}')) for n, c in DOOR_N.items()]
                        + [(f'{n}: cerrar', self.cmdf(f'sim/flight_controls/door_close_{c}')) for n, c in DOOR_N.items()]),
            ('Servicios', [
                ('GPU: conectar / retirar', self.cmdf(Z + 'gpu_toggle')),
                ('Calzos y conos: poner / quitar', self.cmdf(Z + 'toggle_switch/chock')),
                ('Escalera: sacar / guardar', self.cmdf(Z + 'airstairs_toggle')),
                ('Aire de arranque (ASU): alternar', self.cmdf(Z + 'asu_toggle')),
            ]),
            ('Combustible', [
                ('Pedir 6000 kg y llamar al camión', lambda: self.fuel(6000)),
                ('Pedir 8000 kg y llamar al camión', lambda: self.fuel(8000)),
                ('Pedir 10000 kg y llamar al camión', lambda: self.fuel(10000)),
                ('Camión: llamar / retirar', self.cmdf(Z + 'fuel_truck_toggle')),
            ]),
            ('Pushback', [
                ('Abrir planificador', self.cmdf('BetterPushback/start_planner')),
                ('Iniciar', self.cmdf('BetterPushback/start')),
                ('Desconectar', self.cmdf('BetterPushback/disconnect')),
                ('Reconectar', self.cmdf('BetterPushback/reconnect')),
                ('Parar', self.cmdf('BetterPushback/stop')),
            ]),
            ('Diagnóstico', [
                ('Leer estado ahora', lambda: self.report('estado', snapshot(), None)),
                ('Instantánea A (antes de tocar)', lambda: self.snap('A')),
                ('Instantánea B y comparar con A', lambda: self.snap('B')),
            ]),
        ]
        return NAME, 'es.virtualaireuropa.efb.groundtest', 'Prueba de ground equipment del Zibo (solo actúa al elegir una opción).'

    def XPluginEnable(self):
        plugins = xp.findPluginsMenu()
        top = xp.createMenu(NAME, plugins, xp.appendMenuItem(plugins, NAME, 0), self.on_menu, None)
        self.menus.append(top)
        for title, items in self.layout:
            sub = xp.createMenu(title, top, xp.appendMenuItem(top, title, 0), self.on_menu, None)
            self.menus.append(sub)
            for label, fn in items:
                self.actions.append((f'{title}: {label}', fn))
                xp.appendMenuItem(sub, label, len(self.actions) - 1)
        xp.registerFlightLoopCallback(self.loop, 1.0, None)
        log('menú listo en Plugins > AEA Ground')
        return 1

    def XPluginDisable(self):
        try:
            xp.unregisterFlightLoopCallback(self.loop, None)
            for m in reversed(self.menus):
                xp.destroyMenu(m)
        except Exception:
            pass
        self.menus, self.actions = [], []

    def XPluginStop(self):
        pass

    # ---- acciones
    def cmdf(self, name):
        def run():
            c = xp.findCommand(name)
            if c:
                xp.commandOnce(c)
            else:
                log(f'comando {name} no existe')
        return run

    def fuel(self, kg):
        ref = xp.findDataRef(Z + 'tab/req_fuel')
        if ref:
            xp.setDataf(ref, float(kg))
        self.cmdf(Z + 'fuel_truck_toggle')()

    # ---- menú, registro y bucle
    def on_menu(self, menuRef, itemRef):
        if itemRef is None or itemRef >= len(self.actions):
            return
        label, fn = self.actions[itemRef]
        before = snapshot()
        try:
            fn()
        except Exception as e:
            log(f'error en «{label}»: {e!r}')
        if label.endswith('Leer estado ahora') or 'Instantánea' in label:
            self.pending = None
        else:
            self.pending = (label, before, time.time() + 1.5)

    def loop(self, since_last, elapsed, counter, refcon):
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
        return 1.0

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
            a = self.snaps['A']
            ign = ('annunciator', 'spill', 'temp', 'time', 'fuel_temp', 'fmod/', 'light', 'rpm', 'fps', 'gyro', 'adf', 'hydraulic', 'irs')
            lines = [f'--- {time.strftime("%H:%M:%S")} · cambios entre A y B ({len(vals)} datarefs)']
            for k in vals:
                if k in a and a[k] != vals[k] and not any(t in k.lower() for t in ign):
                    lines.append(f'{k}: {a[k][:60]}  ->  {vals[k][:60]}')
            self.write_text('\n'.join(lines))
        else:
            log(f'instantánea {which} guardada ({len(vals)} datarefs)')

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
        self.write_text('\n'.join(lines))

    def write_text(self, text):
        log('\n' + text)
        try:
            d = os.path.join(xp.getSystemPath(), 'Output', 'AEA')
            os.makedirs(d, exist_ok=True)
            with open(os.path.join(d, 'ground_test.txt'), 'a', encoding='utf-8') as f:
                f.write(text + '\n')
        except Exception:
            pass
