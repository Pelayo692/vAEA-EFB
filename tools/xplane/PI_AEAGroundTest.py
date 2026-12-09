"""AEA · Prueba de ground equipment para el Zibo (XPPython3).

Menú  Plugins > AEA Ground  con submenús (Puertas, Servicios, Combustible, Pushback, Diagnóstico).
No hace nada por su cuenta: solo actúa al elegir una opción. Lanza los mismos comandos que el iPad del Zibo.
Cada acción apunta en <X-Plane>/Output/AEA/ground_test.txt los datarefs que cambiaron 1,5 s después.

Además sube el estado a la nube de la EFB (con el código de emparejamiento de AEA Connect) para controlar el avión desde el móvil o la tablet.
Abre también un servidor local (127.0.0.1:8765) para que el EFB lea el estado y mande órdenes.
Solo acepta peticiones desde el EFB (pelayo692.github.io) o desde localhost.

Instalación: copiar a  <X-Plane>/Resources/plugins/PythonPlugins/   (Zibo cargado, avión parado en tierra)
"""
import json
import os
import queue
import re
import threading
import time
import urllib.request
import xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from XPPython3 import xp

NAME = 'AEA Ground'
Z = 'laminar/B738/'
DOOR_N = {'L1 delantera izq': 1, 'R1 delantera der': 5, 'L2 trasera izq': 4, 'R2 trasera der': 8, 'Bodega delantera': 9, 'Bodega trasera': 10}

WATCH = [
    Z + 'doors/status', Z + 'gpu_hide', Z + 'fmod/gpu_deployed', Z + 'fms/chock_status', Z + 'fms/cones_hide',
    Z + 'airstairs_hide', Z + 'fwd_stairs_hide', Z + 'aft_stairs_hide', Z + 'tab/req_fuel', Z + 'fueltruck/shift_z',
    'sim/flightmodel/weight/m_fuel', 'sim/flightmodel/weight/m_fuel_total', 'sim/flightmodel/weight/m_total',
    'sim/cockpit/electrical/gpu_on', 'bp/started', 'bp/connected',
    Z + 'engine/hide_asu', Z + 'engine/engine_air_start', Z + 'engine/engine_air_starter', Z + 'asu_test',
]


PORT = 8765
ALLOWED = ('https://pelayo692.github.io', 'http://localhost', 'http://127.0.0.1')
DOORS = {'L1': 1, 'R1': 5, 'L2': 4, 'R2': 8, 'FwdCargo': 9, 'AftCargo': 10}
DOOR_DR = {'L1': 'L1', 'R1': 'R1', 'L2': 'L2', 'R2': 'R2', 'FwdCargo': 'Fwd_Cargo', 'AftCargo': 'aft_Cargo'}
ACTIONS = {
    'gpu': Z + 'gpu_toggle', 'chocks': Z + 'toggle_switch/chock', 'stairs': Z + 'airstairs_toggle', 'asu': Z + 'asu_toggle',
    'fuel_truck': Z + 'fuel_truck_toggle',
    'pb_planner': 'BetterPushback/start_planner', 'pb_start': 'BetterPushback/start', 'pb_disconnect': 'BetterPushback/disconnect',
    'pb_reconnect': 'BetterPushback/reconnect', 'pb_stop': 'BetterPushback/stop',
}


def _origin_ok(origin):
    if not origin:
        return True
    return any(origin == a or origin.startswith(a + ':') for a in ALLOWED)


CLOUD_URL = 'https://vaea-efb-sync.vaea-efb.workers.dev'
CODE_RE = re.compile(r'^[A-Z2-9]{5}-[A-Z2-9]{5}$')


def pair_codes(system_path=''):
    """Códigos de emparejamiento: los de AEA Connect (si está instalado) y los que se pongan en Output/AEA/pair_code.txt."""
    found = []
    sources = []
    base = os.environ.get('LOCALAPPDATA') or os.path.join(os.path.expanduser('~'), 'AppData', 'Local')
    sources.append(os.path.join(base, 'AEA Connect', 'aea-connect.json'))
    try:
        with open(sources[0], encoding='utf-8') as f:
            cfg = json.load(f)
        raw = list(cfg.get('codes') or []) + ([cfg['code']] if cfg.get('code') else [])
    except Exception:
        raw = []
    try:
        with open(os.path.join(system_path, 'Output', 'AEA', 'pair_code.txt'), encoding='utf-8') as f:
            raw += re.split(r'[\s,;]+', f.read())
    except Exception:
        pass
    for c in raw:
        t = re.sub(r'[^A-Z0-9]', '', str(c).upper())
        if len(t) == 10 and CODE_RE.match(f'{t[:5]}-{t[5:]}') and f'{t[:5]}-{t[5:]}' not in found:
            found.append(f'{t[:5]}-{t[5:]}')
    return found


class CloudLink(threading.Thread):
    """Sube el estado a la nube y recoge las órdenes de la EFB. Solo toca Shared (nunca la API de X-Plane)."""
    daemon = True

    def __init__(self, system_path):
        super().__init__(name='AEA-Ground-Cloud')
        self.system_path = system_path
        self.stop_flag = threading.Event()

    def stop(self):
        self.stop_flag.set()

    def status(self, msg):
        if Shared.stats.get('cloud') != msg:
            Shared.stats['cloud'] = msg
            Shared.stats['cloud_new'] = msg

    def run(self):
        wait = 2.0
        while not self.stop_flag.wait(wait):
            wait = 10.0
            codes = pair_codes(self.system_path)
            if not codes:
                self.status('sin código de emparejamiento (instala AEA Connect con el código de la EFB, o escríbelo en Output/AEA/pair_code.txt)')
                continue
            st = Shared.state
            if not st.get('ok'):
                continue
            body = json.dumps(st).encode()
            watch = False
            for code in codes:
                try:
                    req = urllib.request.Request(CLOUD_URL + '/ground', data=body, method='PUT',
                                                 headers={'X-Pair': code, 'Content-Type': 'application/json', 'User-Agent': 'AEA-Ground-Plugin/1'})
                    with urllib.request.urlopen(req, timeout=6) as r:
                        res = json.loads(r.read() or b'{}')
                    for cmd in res.get('cmds') or []:
                        if isinstance(cmd, dict):
                            Shared.inbox.put(cmd)
                    watch = watch or bool(res.get('watch'))
                    self.status(f'conectado a la nube ({code})')
                except urllib.error.HTTPError as e:
                    self.status(f'la nube respondió {e.code} con el código {code}' + (' (código desconocido: genera uno nuevo en la EFB)' if e.code == 403 else ''))
                except Exception as e:
                    self.status(f'sin conexión con la nube: {type(e).__name__}')
            wait = 1.0 if watch else 10.0



# ── UPLINK del tablet del Zibo (b738x.xml). Idea y formato del plugin SimBrief2Zibo de Antonio Golfari (BSD-3-Clause);
#    esta es una reescritura propia y reducida: sin rutas CO ROUTE, D-ATIS ni PDF.
UPLINK_DROP = ('fetch', 'aircraft', 'times', 'impacts', 'crew', 'notams', 'weather', 'sigmets', 'tracks', 'database_updates', 'files', 'images',
               'links', 'prefile', 'vatsim_prefile', 'ivao_prefile', 'pilotedge_prefile', 'poscon_prefile', 'map_data')
USER_RE = re.compile(r'^[A-Za-z0-9_.-]{1,40}$')


def _descent_winds(source, layout):
    """Vientos de descenso: dependen del formato (layout) del OFP. Si no se reconocen se dejan en blanco."""
    try:
        if any(k in layout for k in ('RYR', 'LIDO', 'THY', 'ACA')):
            text = source.split('DESCENT')[1].split('\n\n')[0]
            return [tuple(l.split()[-3:]) for l in text.split('\n')[1:] if l.strip()]
        if layout == 'KLM':
            text = source.split('CRZ ALT')[1].split('DEFRTE')[0]
            return [(*l.split()[-2:], '+15') for l in text.replace('FL', '').split('\n')[:3]]
    except Exception:
        pass
    return [('', '', '')] * 5


# ── Tiempo de llegada: las MISMAS fuentes y reglas que la EFB (js/wx.js, js/atis.js, flight.js › wxCard):
#    METAR: primero VATSIM (metar.vatsim.net) y, si no lo tiene, NOAA (aviationweather.gov).
#    ATIS: el de VATSIM del aeropuerto. Si hay ATIS con datos, su viento, QNH, visibilidad y temperatura mandan sobre el METAR;
#    si no hay ATIS, solo el METAR, siempre igual.
VATSIM_METAR = 'https://metar.vatsim.net/metar.php?id='
NOAA_METAR = 'https://aviationweather.gov/api/data/metar?format=raw&ids='
VATSIM_FEED = 'https://data.vatsim.net/v3/vatsim-data.json'


def atis_weather(text):
    """Port de atisWeather() de js/atis.js."""
    t = ' '.join(str(text or '').upper().split())
    out = {'wind': None, 'qnh': None, 'vis': None, 'cavok': False, 'temp': None, 'dew': None, 'time': None}
    m = (re.search(r'\bWIND\s*:?\s*(VRB|\d{3})\s*(?:/|DEG(?:REES)?)?\s*(\d{2,3})(?:\s*G\s*(\d{2,3}))?\s*(?:KT|KTS|KNOTS)\b', t)
         or re.search(r'\b(VRB|\d{3})/(\d{2,3})(?:G(\d{2,3}))?\s*KTS?\b', t)
         or re.search(r'\b(VRB|\d{3})(\d{2,3})(?:G(\d{2,3}))?KT\b', t))
    if m:
        out['wind'] = (m.group(1), int(m.group(2)), int(m.group(3)) if m.group(3) else None)
    m = re.search(r'\b(?:QNH|Q)\s*:?\s*(\d{3,4})(?:\s*HPA)?\b', t)
    if m and 900 <= int(m.group(1)) <= 1100:
        out['qnh'] = int(m.group(1))
    if re.search(r'\bCAVOK\b', t):
        out['cavok'] = True
        out['vis'] = 9999
    else:
        m = re.search(r'\bVIS(?:IBILITY)?\s*:?\s*(\d+(?:\.\d+)?)\s*(KM|M)\b', t)
        if m:
            out['vis'] = round(float(m.group(1)) * (1000 if m.group(2) == 'KM' else 1))
    m = re.search(r'\bT\s*(M?\d{1,2})\s*DP\s*(M?\d{1,2})\b', t) or re.search(r'\bTEMP(?:ERATURE)?\s*:?\s*(M?\d{1,2})\s*(?:/|DEW(?:\s*POINT)?|DP)\s*(M?\d{1,2})\b', t)
    if m:
        n = (lambda v: -int(v[1:]) if v.startswith('M') else int(v))
        out['temp'], out['dew'] = n(m.group(1)), n(m.group(2))
    m = re.search(r'\b(\d{2})(\d{2})Z\b', t)
    if m:
        out['time'] = f'{m.group(1)}:{m.group(2)}Z'
    return out


def merge_atis(metar, aw):
    """Aplica al METAR los datos del ATIS (viento, QNH, visibilidad, temperatura). Devuelve (metar, usó_atis)."""
    if not aw or not (aw['wind'] or aw['qnh'] or aw['vis'] is not None):
        return metar, False
    toks = metar.split()
    changed = False
    done = set()
    for i, tk in enumerate(toks):
        if i < 2:
            continue
        if 'wind' not in done and aw['wind'] and re.match(r'^(VRB|\d{3})\d{2,3}(G\d{2,3})?KT$', tk):
            d, spd, g = aw['wind']
            new = f"{d}{spd:02d}{'G%02d' % g if g else ''}KT"
            changed |= new != tk
            toks[i] = new
            done.add('wind')
        elif 'qnh' not in done and aw['qnh'] and re.match(r'^[QA]\d{4}$', tk):
            new = f"Q{aw['qnh']}"
            changed |= new != tk
            toks[i] = new
            done.add('qnh')
        elif 'vis' not in done and aw['vis'] is not None and not aw['cavok'] and re.match(r'^\d{4}$', tk):
            new = f"{min(9999, aw['vis']):04d}"
            changed |= new != tk
            toks[i] = new
            done.add('vis')
        elif 'temp' not in done and aw['temp'] is not None and re.match(r'^M?\d{2}/M?\d{2}$', tk):
            f = (lambda v: ('M%02d' % -v) if v < 0 else '%02d' % v)
            new = f"{f(aw['temp'])}/{f(aw['dew'])}"
            changed |= new != tk
            toks[i] = new
            done.add('temp')
    return ' '.join(toks), changed


def build_uplink(xml_text, out_dir, metar_raw=None):
    """Convierte el OFP de SimBrief en el b738x.xml que lee el UPLINK del Zibo. Devuelve un resumen."""
    data = ET.fromstring(xml_text)
    for tag in UPLINK_DROP:
        for el in data.findall(tag):
            data.remove(el)
    for tag in ('origin', 'destination', 'alternate'):
        el = data.find(tag)
        if el is not None:
            for sub in list(el):
                if sub.tag in ('taf', 'notam'):
                    el.remove(sub)
    layout = (data.findtext('params/ofp_layout') or '').strip()
    dest = (data.findtext('destination/icao_code') or '').strip()
    orig = (data.findtext('origin/icao_code') or '').strip()
    fixes = data.findall('navlog/fix')
    try:
        if fixes and (fixes[-1].findtext('ident') or '') == dest:
            isa = int(fixes[-1].findtext('oat_isa_dev'))
        else:
            isa = int(data.findtext('general/avg_temp_dev'))
    except (TypeError, ValueError):
        isa = 0
    metar = (metar_raw or data.findtext('destination/metar') or '').split()
    if metar:
        metar = metar[1:]
        if metar:
            metar[0] = metar[0].replace('Z', ' ')
    plan = data.find('text/plan_html')
    if plan is None:
        raise ValueError('el OFP no trae plan_html')
    winds = _descent_winds(plan.text or '', layout)
    plan.text = (
        '<div style="line-height:14px;font-size:13px"><pre><!--BKMK///OFP///0--><!--BKMK///Summary and Fuel///1--><b>[ OFP ]\n'
        + '-' * 68 + '</b>\nOFP 1\n\n'
        + f"AVG ISA       {'M' if isa < 0 else 'P'}{abs(isa):03d}\n\n"
        + '<h2 style="page-break-after: always;"> </h2><!--BKMK///Wind Information///1-->' + '-' * 68 + '\n WIND INFORMATION \nDESCENT\n'
        + '\n'.join(' '.join(w) for w in winds) + '\n\n'
        + '<h2 style="page-break-after: always;"> </h2><!--BKMK///Airport WX List///0--><b>[ Airport WX List ]\n' + '-' * 68
        + f"</b>\nDestination:\n{dest}\nSA  {' '.join(metar)}\n")
    out_dir.mkdir(parents=True, exist_ok=True)
    ET.ElementTree(data).write(out_dir / 'b738x.xml', encoding='utf-8', xml_declaration=True)
    w = data.find('weights')
    g = (lambda k: (w.findtext(k) if w is not None else None) or '?')
    return {'origin': orig, 'destination': dest, 'callsign': data.findtext('atc/callsign') or '', 'units': data.findtext('params/units') or '',
            'pax': g('pax_count_actual'), 'cargo': g('cargo'), 'zfw': g('est_zfw'), 'tow': g('est_tow'), 'layout': layout,
            'winds': any(any(c for c in x) for x in winds), 'metar': ' '.join(metar), 'request_id': data.findtext('params/request_id') or ''}


class Shared:
    """Estado compartido entre el hilo del servidor y el bucle de X-Plane (la API de X-Plane solo se toca desde el bucle)."""
    state = {'ok': False}
    inbox = queue.Queue()
    stats = {'last_cmd': None}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _cors(self):
        origin = self.headers.get('Origin', '')
        if _origin_ok(origin) and origin:
            self.send_header('Access-Control-Allow-Origin', origin)
            self.send_header('Vary', 'Origin')
        self.send_header('Access-Control-Allow-Private-Network', 'true')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Cache-Control', 'no-store')

    def _send(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self._cors()
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        if not _origin_ok(self.headers.get('Origin', '')):
            return self._send(403, {'error': 'origen no permitido'})
        if self.path.startswith('/state'):
            return self._send(200, Shared.state)
        self._send(404, {'error': 'no existe'})

    def do_POST(self):
        if not _origin_ok(self.headers.get('Origin', '')):
            return self._send(403, {'error': 'origen no permitido'})
        if not self.path.startswith('/do'):
            return self._send(404, {'error': 'no existe'})
        try:
            n = int(self.headers.get('Content-Length', '0'))
            msg = json.loads(self.rfile.read(n) or b'{}')
        except Exception:
            return self._send(400, {'error': 'JSON no válido'})
        a = msg.get('a')
        if a in ACTIONS or a in ('door_open', 'door_close', 'fuel', 'board', 'board_stop', 'uplink', 'catering'):
            Shared.inbox.put(msg)
            return self._send(200, {'queued': a})
        self._send(400, {'error': 'acción desconocida'})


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
        self.cat = {'active': False, 'until': 0.0, 'opened': False}
        self.up_user = ''
        self.up_busy = False
        self.up_force = False
        self.up_err = ''
        self.up_rid = ''
        self.up_cache_ok = False
        self.up_info = {}
        self.up_last_ofp = 0
        self.up_last_metar = 0
        self.up_ofp_at = 0
        self.up_metar_at = 0
        self.bd = {'active': False, 'pax_t': 0, 'cargo_t': 0, 'speed': 'real', 'wait': 0.0, 'pf': 0.0, 't': time.time()}
        self.pending = None
        self.up_load_user()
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
            ('Plan SimBrief (UPLINK)', [
                ('Actualizar plan y METAR de llegada ahora', lambda: setattr(self, 'up_force', True)),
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
        self.start_server()
        self.start_cloud()
        xp.registerFlightLoopCallback(self.loop, 0.5, None)
        log('menú listo en Plugins > AEA Ground')
        return 1

    def XPluginDisable(self):
        try:
            if getattr(self, 'cloud', None):
                self.cloud.stop()
                self.cloud = None
        except Exception:
            pass
        try:
            if getattr(self, 'server', None):
                self.server.shutdown()
                self.server.server_close()
                self.server = None
        except Exception:
            pass
        try:
            xp.unregisterFlightLoopCallback(self.loop, None)
            for m in reversed(self.menus):
                xp.destroyMenu(m)
        except Exception:
            pass
        self.menus, self.actions = [], []

    def XPluginStop(self):
        pass

    # ---- servidor local
    def start_cloud(self):
        try:
            self.cloud = CloudLink(xp.getSystemPath())
            self.cloud.start()
        except Exception as e:
            self.cloud = None
            log(f'no se pudo iniciar la conexión con la nube: {e!r}')

    def start_server(self):
        try:
            self.server = ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
            threading.Thread(target=self.server.serve_forever, daemon=True).start()
            log(f'servidor local en http://127.0.0.1:{PORT}')
        except Exception as e:
            self.server = None
            log(f'no se pudo abrir el servidor local: {e!r}')

    def build_state(self):
        def num(name, idx=None, d=0.0):
            ref = xp.findDataRef(name)
            if not ref:
                return d
            try:
                t = xp.getDataRefTypes(ref)
                if idx is not None:
                    if t & xp.Type_FloatArray:
                        v = []
                        xp.getDatavf(ref, v, idx, 1)
                        return float(v[0])
                    if t & xp.Type_IntArray:
                        v = []
                        xp.getDatavi(ref, v, idx, 1)
                        return float(v[0])
                if t & xp.Type_Int:
                    return float(xp.getDatai(ref))
                if t & xp.Type_Float:
                    return float(xp.getDataf(ref))
                if t & xp.Type_Double:
                    return float(xp.getDatad(ref))
            except Exception:
                pass
            return d
        try:
            acf = xp.getNthAircraftModel(0)[0]
        except Exception:
            acf = ''
        return {
            'ok': True, 'v': 1, 't': time.time(), 'acf': acf,
            'gs': num('sim/flightmodel/position/groundspeed'),
            'onGround': num('sim/flightmodel/failures/onground_any') > 0,
            'doors': {k: round(num('737u/doors/' + dr), 2) for k, dr in DOOR_DR.items()},
            'gpu': {'on': num(Z + 'fmod/gpu_deployed') > 0, 'avail': num(Z + 'gpu_available') > 0},
            'chocks': num(Z + 'fms/chock_status') > 0,
            'stairs': num(Z + 'airstairs_hide', d=1) == 0 or num(Z + 'fwd_stairs_hide', d=1) == 0,
            'stairsAft': num(Z + 'aft_stairs_hide', d=1) == 0,
            'asu': num(Z + 'engine/engine_air_start') > 0 or num(Z + 'engine/hide_asu', d=1) == 0,
            'asuRaw': {'hide': num(Z + 'engine/hide_asu', d=-1), 'start': num(Z + 'engine/engine_air_start', d=-1), 'starter': num(Z + 'engine/engine_air_starter', d=-1)},
            'board': self.board_state(),
            'uplink': self.uplink_state(),
            'catering': self.cat_state(),
            'fuel': {'total': round(num('sim/flightmodel/weight/m_fuel_total'), 1), 'left': round(num('sim/flightmodel/weight/m_fuel', 0), 1),
                     'center': round(num('sim/flightmodel/weight/m_fuel', 1), 1), 'right': round(num('sim/flightmodel/weight/m_fuel', 2), 1),
                     'req': round(num(Z + 'tab/req_fuel'), 1), 'truck': num(Z + 'fueltruck_hide', d=1) == 0},
            'pb': {'started': num('bp/started') > 0, 'connected': num('bp/connected') > 0},
            'weight': round(num('sim/flightmodel/weight/m_total'), 0),
            'last': Shared.stats['last_cmd'],
        }

    def run_msg(self, msg):
        a = msg.get('a') if isinstance(msg, dict) else None
        if not (a in ACTIONS or a in ('door_open', 'door_close', 'fuel', 'board', 'board_stop', 'uplink', 'catering')):
            return
        try:
            if a in ACTIONS:
                self.cmdf(ACTIONS[a])()
            elif a in ('door_open', 'door_close'):
                n = DOORS.get(msg.get('door'))
                if n:
                    self.cmdf(f"sim/flight_controls/{'door_open' if a == 'door_open' else 'door_close'}_{n}")()
            elif a == 'fuel':
                self.fuel(max(0, min(float(msg.get('kg', 0)), 20800)))
            elif a == 'board':
                self.board_cmd(msg)
            elif a == 'catering':
                self.cat_cmd(msg.get('speed'))
            elif a == 'uplink':
                self.uplink_cmd(msg)
            elif a == 'board_stop':
                self.bd['active'] = False
            Shared.stats['last_cmd'] = {'a': a, 'door': msg.get('door'), 'at': time.time()}
            log(f'orden del EFB: {a} {msg.get("door", "")}')
        except Exception as e:
            log(f'orden del EFB fallida {a}: {e!r}')



    # ---- UPLINK automático al tablet del Zibo (como SimBrief2Zibo, pero el METAR de llegada se refresca solo)
    UP_OFP_EVERY = 60       # s: busca un OFP nuevo (solo en tierra con motores parados)
    UP_METAR_EVERY = 300    # s: refresca el METAR de llegada (también en vuelo)

    def up_dir(self):
        from pathlib import Path
        return Path(xp.getSystemPath()) / 'Output' / 'AEA'

    def plans_dir(self):
        from pathlib import Path
        return Path(xp.getPrefsPath()).parent.parent / 'FMS plans'

    def up_load_user(self):
        try:
            self.up_user = (self.up_dir() / 'simbrief_user.txt').read_text(encoding='utf-8').strip()
        except Exception:
            self.up_user = ''
        try:
            root = ET.fromstring((self.up_dir() / 'ofp_cache.xml').read_text(encoding='utf-8'))
            self.up_rid = root.findtext('params/request_id') or ''
            self.up_info = {'origin': root.findtext('origin/icao_code') or '', 'destination': root.findtext('destination/icao_code') or ''}
            self.up_cache_ok = bool(self.up_info['destination'])
        except Exception:
            pass

    def uplink_cmd(self, msg):
        """La EFB (o el menú) indica el usuario de SimBrief; se guarda y se actualiza el plan al momento."""
        user = str(msg.get('user', '')).strip()
        if user and USER_RE.match(user) and user != self.up_user:
            self.up_user = user
            try:
                self.up_dir().mkdir(parents=True, exist_ok=True)
                (self.up_dir() / 'simbrief_user.txt').write_text(user, encoding='utf-8')
            except Exception as e:
                log(f'no pude guardar el usuario de SimBrief: {e!r}')
            self.up_last_ofp = 0
        self.up_force = True

    def up_tick(self):
        """Se llama desde el bucle del plugin; lanza las descargas en un hilo aparte."""
        if self.up_busy or not self.up_user:
            return
        now = time.time()
        gate = self._getn('sim/flightmodel2/gear/on_ground', 0) > 0 and self._getn('sim/flightmodel2/engines/engine_is_burning_fuel', 0) < 1 \
            and self._getn('sim/flightmodel2/engines/engine_is_burning_fuel', 1) < 1
        want_ofp = self.up_force or (gate and now - self.up_last_ofp > self.UP_OFP_EVERY)
        want_metar = self.up_cache_ok and (self.up_force or now - self.up_last_metar > self.UP_METAR_EVERY)
        if want_ofp or want_metar:
            self.up_busy = True
            self.up_force = False
            threading.Thread(target=self._up_job, args=(self.up_user, want_ofp), daemon=True).start()

    def _http(self, url):
        req = urllib.request.Request(url, headers={'User-Agent': 'AEA-Ground/1'})
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.read().decode('utf-8', 'replace')


    def _arrival_weather(self, dest):
        """(METAR final, etiqueta de la fuente). Mismas reglas que la EFB; si no hay METAR devuelve (None, ...) y se deja el del plan."""
        metar, src = None, ''
        try:
            for ln in self._http(VATSIM_METAR + dest).splitlines():
                if ln.strip().startswith(dest):
                    metar, src = ln.strip(), 'METAR VATSIM'
                    break
        except Exception as e:
            log(f'METAR VATSIM no disponible: {e!r}')
        if not metar:
            try:
                for ln in self._http(NOAA_METAR + dest).splitlines():
                    if ln.strip().startswith(dest):
                        metar, src = ln.strip(), 'METAR NOAA'
                        break
            except Exception as e:
                log(f'METAR NOAA no disponible: {e!r}')
        if not metar:
            return None, 'plan de SimBrief'
        try:
            feed = json.loads(self._http(VATSIM_FEED))
            atis = [a for a in feed.get('atis') or [] if str(a.get('callsign', '')).upper().startswith(dest + '_')]
            # el ATIS de llegada (_A_) o el general; si solo hay uno de salida (_D_) no es el de aquí
            arr = [a for a in atis if not re.search(r'_D_ATIS$', a['callsign'].upper())]
            for a in arr:
                aw = atis_weather(' '.join(a.get('text_atis') or []))
                merged, used = merge_atis(metar, aw)
                if aw['wind'] or aw['qnh'] or aw['vis'] is not None:
                    code = a.get('atis_code') or ''
                    return merged, (f'ATIS {code} + {src}'.replace('  ', ' ') if used else f'{src} (coincide con el ATIS {code})'.replace('  ', ' '))
        except Exception as e:
            log(f'ATIS de VATSIM no disponible: {e!r}')
        return metar, src

    def _up_job(self, user, want_ofp):
        now = time.time()
        try:
            cache = self.up_dir() / 'ofp_cache.xml'
            self.up_dir().mkdir(parents=True, exist_ok=True)
            if want_ofp:
                self.up_last_ofp = now
                q = ('userid=' if user.isdigit() else 'username=') + user
                text = self._http(f'https://www.simbrief.com/api/xml.fetcher.php?{q}')
                rid = ET.fromstring(text).findtext('params/request_id') or ''
                if rid != self.up_rid:
                    cache.write_text(text, encoding='utf-8')
                    self.up_rid = rid
                    self.up_cache_ok = True
                    info = build_uplink(text, self.plans_dir())
                    self.up_info = {k: info[k] for k in ('origin', 'destination', 'callsign', 'layout', 'winds')}
                    self.up_ofp_at = now
                    log(f"UPLINK: plan nuevo {info['origin']}-{info['destination']} escrito en {self.plans_dir()}")
            if self.up_cache_ok:
                text = cache.read_text(encoding='utf-8')
                dest = self.up_info.get('destination') or ''
                metar, src = (self._arrival_weather(dest) if dest else (None, ''))
                self.up_last_metar = now
                info = build_uplink(text, self.plans_dir(), metar)
                self.up_info['metar'] = info['metar']
                self.up_info['wxSrc'] = src
                self.up_metar_at = now
                log(f'UPLINK: tiempo de {dest} ({src}): {info["metar"][:70]}')
            self.up_err = ''
        except Exception as e:
            log(f'UPLINK fallido: {e!r}')
            self.up_err = str(e)[:120]
        finally:
            self.up_busy = False

    def uplink_state(self):
        i = self.up_info
        return {'user': self.up_user, 'busy': self.up_busy, 'err': self.up_err, 'ofpAt': self.up_ofp_at, 'metarAt': self.up_metar_at,
                'origin': i.get('origin', ''), 'destination': i.get('destination', ''), 'winds': i.get('winds'), 'metar': i.get('metar', ''), 'wxSrc': i.get('wxSrc', '')}


    # ---- catering: abre la R2 (trasera derecha); el Zibo saca solo el camión de catering con la puerta abierta
    CAT_SECONDS = {'real': 360, 'fast': 60, 'instant': 8}

    def cat_cmd(self, speed):
        speed = speed if speed in self.CAT_SECONDS else 'real'
        if not self._door_open('R2'):
            self.cmdf('sim/flight_controls/door_open_8')()
            self.cat['opened'] = True
        self.cat.update({'active': True, 'until': time.time() + self.CAT_SECONDS[speed]})
        log(f'catering: R2 abierta {self.CAT_SECONDS[speed]} s ({speed})')

    def cat_step(self):
        c = self.cat
        if c['active'] and time.time() >= c['until']:
            c['active'] = False
            if c.get('opened'):
                self.cmdf('sim/flight_controls/door_close_8')()
            c['opened'] = False
            log('catering terminado: R2 cerrada')

    def cat_state(self):
        c = self.cat
        return {'active': bool(c['active']), 'remain': round(max(0.0, c['until'] - time.time())) if c['active'] else 0}

    # ---- embarque propio (pasajeros y bodegas) con tiempos realistas
    BOARD_RATE = {'real': (0.2, 4.0, 30.0), 'fast': (1.2, 24.0, 5.0)}  # pax/s, kg/s, espera inicial (s)

    def _zone_caps(self):
        ref = xp.findDataRef(Z + 'std_pax_num')
        caps = []
        try:
            if ref:
                v = []
                t = xp.getDataRefTypes(ref)
                if t & xp.Type_IntArray:
                    xp.getDatavi(ref, v, 0, 5)
                else:
                    xp.getDatavf(ref, v, 0, 5)
                caps = [max(0, int(x)) for x in v]
        except Exception:
            caps = []
        if len(caps) != 5 or sum(caps) == 0:
            caps = [24, 30, 36, 36, 30]
        return caps

    def _getn(self, name, idx=None):
        ref = xp.findDataRef(name)
        if not ref:
            return 0.0
        try:
            t = xp.getDataRefTypes(ref)
            if idx is not None:
                v = []
                if t & xp.Type_FloatArray:
                    xp.getDatavf(ref, v, idx, 1)
                else:
                    xp.getDatavi(ref, v, idx, 1)
                return float(v[0])
            return float(xp.getDataf(ref)) if t & xp.Type_Float else float(xp.getDatai(ref))
        except Exception:
            return 0.0

    def _setn(self, name, val, idx=None):
        ref = xp.findDataRef(name)
        if not ref:
            return
        try:
            t = xp.getDataRefTypes(ref)
            if idx is not None:
                if t & xp.Type_FloatArray:
                    xp.setDatavf(ref, [float(val)], idx, 1)
                else:
                    xp.setDatavi(ref, [int(val)], idx, 1)
            elif t & xp.Type_Float:
                xp.setDataf(ref, float(val))
            else:
                xp.setDatai(ref, int(val))
        except Exception as e:
            log(f'no pude escribir {name}: {e!r}')

    def board_now(self):
        caps = self._zone_caps()
        pax = sum(self._getn(Z + f'tab/zone{z}_payload', k) for z in range(1, 6) for k in range(3))
        cargo = self._getn(Z + 'tab/zone_cargo1_payload') + self._getn(Z + 'tab/zone_cargo2_payload')
        return int(round(pax)), cargo, sum(caps)

    def board_state(self):
        pax, cargo, cap = self.board_now()
        b = self.bd
        return {'pax': pax, 'cargo': round(cargo), 'paxMax': cap, 'cargoMax': self.CARGO_MAX, 'active': bool(b['active']),
                'paxTarget': b['pax_t'], 'cargoTarget': b['cargo_t'], 'speed': b['speed'], 'wait': round(max(0.0, b['wait']))}

    CARGO_MAX = 8500


    def _door_open(self, key):
        return self._getn('737u/doors/' + DOOR_DR[key]) > 0.02

    def _open_for(self, pax_work, cargo_work):
        """Abre lo que hace falta para cargar: L1 y escalera para pasajeros, las dos bodegas para carga."""
        opened = self.bd.setdefault('opened', set())
        if pax_work:
            if not self._door_open('L1'):
                self.cmdf('sim/flight_controls/door_open_1')()
                opened.add('L1')
            if not self._door_open('L2'):
                # el Zibo saca solo la escalera trasera al abrirse L2 (si los servicios de tierra están activos)
                self.cmdf('sim/flight_controls/door_open_4')()
                opened.add('L2')
        if cargo_work:
            for key, n in (('FwdCargo', 9), ('AftCargo', 10)):
                if not self._door_open(key):
                    self.cmdf(f'sim/flight_controls/door_open_{n}')()
                    opened.add(key)

    def _close_opened(self, which=('pax', 'cargo')):
        """Cierra lo que abrió el embarque: 'pax' = L1 y escalera, 'cargo' = bodegas."""
        opened = self.bd.get('opened') or set()
        if 'pax' in which:
            if 'L1' in opened:
                self.cmdf('sim/flight_controls/door_close_1')()
            if 'L2' in opened:
                self.cmdf('sim/flight_controls/door_close_4')()
            opened.discard('L1')
            opened.discard('L2')
            opened.discard('stairs')
        if 'cargo' in which:
            for key, n in (('FwdCargo', 9), ('AftCargo', 10)):
                if key in opened:
                    self.cmdf(f'sim/flight_controls/door_close_{n}')()
                opened.discard(key)

    def board_cmd(self, msg):
        pax, cargo, cap = self.board_now()
        what = msg.get('what', 'all')
        b = self.bd
        speed = msg.get('speed') if msg.get('speed') in ('real', 'fast', 'instant') else 'real'
        if what in ('pax', 'all') and msg.get('pax') is not None:
            b['pax_t'] = max(0, min(int(float(msg['pax'])), cap))
        if what in ('cargo', 'all') and msg.get('cargo') is not None:
            b['cargo_t'] = max(0, min(int(float(msg['cargo'])), self.CARGO_MAX))
        if what == 'pax':
            b['cargo_t'] = int(cargo)
        elif what == 'cargo':
            b['pax_t'] = pax
        b['speed'] = speed
        b['wait'] = 0.0 if speed == 'instant' else self.BOARD_RATE[speed][2]
        b['active'] = True
        b['t'] = time.time()
        self._open_for(b['pax_t'] != pax, abs(b['cargo_t'] - cargo) >= 1)
        if what == 'all' and b['pax_t'] > 0:
            self.cat_cmd(speed)
        log(f"embarque: pax {pax}->{b['pax_t']} cargo {cargo:.0f}->{b['cargo_t']} ({speed})")

    def board_step(self):
        b = self.bd
        now = time.time()
        dt = min(5.0, max(0.0, now - b['t']))
        b['t'] = now
        if not b['active']:
            return
        pax, cargo, cap = self.board_now()
        if b['wait'] > 0:
            b['wait'] -= dt
            return
        if b['speed'] == 'instant':
            npax, ncargo = b['pax_t'], float(b['cargo_t'])
        else:
            rp, rc, _ = self.BOARD_RATE[b['speed']]
            b['pf'] += rp * dt
            step = int(b['pf'])
            b['pf'] -= step
            npax = pax + min(step, b['pax_t'] - pax) if b['pax_t'] > pax else pax - min(step, pax - b['pax_t'])
            dc = rc * dt
            ncargo = min(b['cargo_t'], cargo + dc) if b['cargo_t'] > cargo else max(b['cargo_t'], cargo - dc)
        if npax != pax:
            caps = self._zone_caps()
            tot = sum(caps)
            zs = [npax * c // tot for c in caps]
            rem = npax - sum(zs)
            i = 0
            while rem > 0:
                if zs[i % 5] < caps[i % 5]:
                    zs[i % 5] += 1
                    rem -= 1
                i += 1
            for z in range(5):
                for k in range(3):
                    self._setn(Z + f'tab/zone{z + 1}_payload', zs[z] if k == 0 else 0, k)
        if abs(ncargo - cargo) >= 1:
            fwd = round(ncargo * 0.45)
            self._setn(Z + 'tab/zone_cargo1_payload', fwd)
            self._setn(Z + 'tab/zone_cargo2_payload', round(ncargo) - fwd)
        pax_done = npax == b['pax_t']
        cargo_done = abs(ncargo - b['cargo_t']) < 1
        # Lo que termine antes se recoge sin esperar al resto
        if pax_done:
            self._close_opened(('pax',))
        if cargo_done:
            self._close_opened(('cargo',))
        if pax_done and cargo_done:
            b['active'] = False
            log('embarque terminado')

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
        try:
            while True:
                self.run_msg(Shared.inbox.get_nowait())
        except queue.Empty:
            pass
        except Exception as e:
            log(f'error con las órdenes: {e!r}')
        msg = Shared.stats.pop('cloud_new', None)
        if msg:
            log('nube: ' + msg)
        try:
            self.cat_step()
        except Exception as e:
            log(f'error de catering: {e!r}')
        try:
            self.up_tick()
        except Exception as e:
            log(f'error de UPLINK: {e!r}')
        try:
            self.board_step()
        except Exception as e:
            log(f'error de embarque: {e!r}')
        try:
            Shared.state = self.build_state()
        except Exception as e:
            log(f'error al leer el estado: {e!r}')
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
        return 0.5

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
