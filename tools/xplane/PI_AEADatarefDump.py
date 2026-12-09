"""AEA · Volcado de datarefs (solo lectura).

Plugin de XPPython3 para ver qué datarefs expone el avión (Zibo, LevelUp...) y con qué valores.
No escribe nada en el simulador ni usa la red: solo crea dos archivos de texto en
  <X-Plane>/Output/AEA/dump_1.txt   (a los 30 s de cargar el plugin)
  <X-Plane>/Output/AEA/dump_2.txt   (a los 3 min)
Entre uno y otro se cambia algo en el avión (puertas, GPU, calzos...) y comparando se ve qué datarefs lo gobiernan.

Instalación: copiar este archivo a  <X-Plane>/Resources/plugins/PythonPlugins/
"""
import os
import time

from XPPython3 import xp

PLUGIN_NAME = 'AEA Datarefs Dump'
FIRST_S, SECOND_S = 30.0, 180.0
READ_TEXT = False  # leer datarefs de texto (MCDU) puede cerrar X-Plane con algunos plugins; solo se anota el tipo
CHUNK = 300        # datarefs por fotograma, para no bloquear el simulador
# Además de todo lo que pone un plugin (owner != 0, como el del Zibo), se vuelcan los de X-Plane que tocan tierra, peso y combustible.
BUILTIN_HINTS = ('weight', 'fuel', 'door', 'gpu', 'chock', 'pushback', 'tug', 'payload', 'stairs', 'jetway', 'parking_brake', 'battery', 'apu', 'external_power', 'ground')


def _log(msg):
    try:
        xp.log(msg)
    except Exception:
        print(msg)


def _value(ref, typ):
    try:
        if typ & xp.Type_Int:
            return str(xp.getDatai(ref))
        if typ & xp.Type_Double:
            return f'{xp.getDatad(ref):.6g}'
        if typ & xp.Type_Float:
            return f'{xp.getDataf(ref):.6g}'
        if typ & xp.Type_FloatArray:
            n = xp.getDatavf(ref, None, 0, 0)
            vals = []
            xp.getDatavf(ref, vals, 0, min(n, 16))
            return f'[{n}] ' + ' '.join(f'{v:.5g}' for v in vals)
        if typ & xp.Type_IntArray:
            n = xp.getDatavi(ref, None, 0, 0)
            vals = []
            xp.getDatavi(ref, vals, 0, min(n, 16))
            return f'[{n}] ' + ' '.join(str(v) for v in vals)
        if typ & xp.Type_Data and not READ_TEXT:
            return '<texto, no leído>'
        if typ & xp.Type_Data:
            n = xp.getDatab(ref)  # sin más argumentos devuelve el tamaño
            if not n:
                return '[0]'
            buf = []
            xp.getDatab(ref, buf, 0, min(n, 64))
            return f'[{n}] ' + bytes(buf).split(b'\0')[0].decode('latin-1', 'replace')
    except Exception as e:  # un dataref raro no debe parar el volcado
        return f'<error {e}>'
    return ''


class PythonInterface:
    def XPluginStart(self):
        self.stage = 0
        self.job = None
        return PLUGIN_NAME, 'es.virtualaireuropa.efb.dump', 'Vuelca los datarefs del avión a un archivo de texto (solo lectura).'

    def XPluginEnable(self):
        self.stage = 0
        self.job = None
        xp.registerFlightLoopCallback(self.loop, FIRST_S, None)
        _log(f'{PLUGIN_NAME}: primer volcado en {int(FIRST_S)} s; no toques nada hasta entonces.')
        return 1

    def XPluginDisable(self):
        try:
            xp.unregisterFlightLoopCallback(self.loop, None)
        except Exception:
            pass

    def XPluginStop(self):
        pass

    def loop(self, since_last, elapsed, counter, refcon):
        try:
            if self.job is None:
                self.stage += 1
                self.job = self.dump_gen(self.stage)
            try:
                next(self.job)
                return -1  # seguir en el siguiente fotograma
            except StopIteration:
                self.job = None
        except Exception as e:
            self.job = None
            _log(f'{PLUGIN_NAME}: error al volcar: {e!r}')
        if self.stage == 1:
            _log(f'{PLUGIN_NAME}: ahora cambia cosas en el avión (puertas, GPU, calzos...). Segundo volcado en {int(SECOND_S - FIRST_S)} s.')
            return SECOND_S - FIRST_S
        return 0

    def dump_gen(self, n):
        out_dir = os.path.join(xp.getSystemPath(), 'Output', 'AEA')
        os.makedirs(out_dir, exist_ok=True)
        path = os.path.join(out_dir, f'dump_{n}.txt')
        owners = {}
        try:
            for i in range(xp.countPlugins()):
                info = xp.getPluginInfo(xp.getNthPlugin(i))
                owners[xp.getNthPlugin(i)] = f'{info.name} ({os.path.basename(info.filePath)})'
        except Exception:
            pass
        try:
            acf_txt = ' | '.join(str(x) for x in xp.getNthAircraftModel(0))
        except Exception:
            acf_txt = '?'
        refs = list(xp.getDataRefsByIndex(0, -1))
        written = 0
        with open(path, 'w', encoding='utf-8') as f:
            f.write(f'# AEA dump {n} · {time.strftime("%Y-%m-%d %H:%M:%S")} · avión: {acf_txt}\n')
            f.write('# nombre\ttipo\tescribible\tpropietario\tvalor\n')
            for i, ref in enumerate(refs):
                try:
                    info = xp.getDataRefInfo(ref)
                    name = info.name
                    if info.owner != 0 or any(h in name.lower() for h in BUILTIN_HINTS):
                        f.write(f'{name}\t{info.type}\t{int(bool(info.writable))}\t{owners.get(info.owner, info.owner)}\t{_value(ref, info.type)}\n')
                        written += 1
                except Exception:
                    pass
                if i % CHUNK == CHUNK - 1:
                    f.flush()
                    yield
        _log(f'{PLUGIN_NAME}: {written} de {len(refs)} datarefs volcados -> {path}')
        if n == 1:
            self.probe_commands(out_dir)

    def probe_commands(self, out_dir):
        """X-Plane no permite listar comandos, así que se comprueba si existen unos nombres candidatos (solo busca, no ejecuta nada)."""
        names = []
        keys = [str(i) for i in range(10)] + [chr(c) for c in range(65, 91)] + [f'{i}{s}' for i in range(1, 7) for s in 'LR'] + [
            'exec', 'clr', 'del', 'init_ref', 'rte', 'dep_arr', 'altn', 'vnav', 'fix', 'legs', 'hold', 'prog', 'menu', 'n1_limit', 'prev_page', 'next_page',
            'plus_minus', 'period', 'slash', 'space', 'delete', 'clear', 'dot', 'minus', 'fmc_com', 'atc', 'brt', 'brt_up', 'brt_dn', 'msg', 'mcdu_menu']
        for side in ('fmc1', 'fmc2'):
            names += [f'laminar/B738/button/{side}_{k}' for k in keys]
        names += ['BetterPushback/start', 'BetterPushback/stop', 'BetterPushback/connect_first', 'BetterPushback/disconnect', 'BetterPushback/toggle_ui', 'BetterPushback/start_pb']
        names += ['laminar/B738/tab/gpu', 'laminar/B738/tab/chocks', 'laminar/B738/tab/doors', 'laminar/B738/toggle_switch/gpu', 'laminar/B738/toggle_switch/chocks']
        found = []
        for nm in names:
            try:
                if xp.findCommand(nm):
                    found.append(nm)
            except Exception:
                pass
        with open(os.path.join(out_dir, 'commands_probe.txt'), 'w', encoding='utf-8') as f:
            f.write(f'# {len(found)} de {len(names)} comandos candidatos existen\n' + '\n'.join(found) + '\n')
