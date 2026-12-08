#!/usr/bin/env python3
"""Genera data/tracons.json y data/firs.json (áreas de control de VATSIM) para el mapa.
Uso: python3 tools/build-boundaries.py <simaware-tracon-project> <vatspy-data-project> [airports.csv de OurAirports]
(Los dos son copias de https://github.com/vatsimnetwork/... ; los datos son de VATSIM, licencia CC-BY-SA.)"""
import glob, json, os, sys

tracon_dir, vatspy_dir = sys.argv[1], sys.argv[2]
ours = sys.argv[3] if len(sys.argv) > 3 else None
out = os.path.join(os.path.dirname(__file__), '..', 'data')

def ring(r):
    pts, last = [], None
    for lon, lat in r:
        p = [round(lat, 3), round(lon, 3)]
        if p != last: pts.append(p)
        last = p
    return pts if len(pts) >= 3 else None

def polys(geom):
    mp = geom['coordinates'] if geom['type'] == 'MultiPolygon' else [geom['coordinates']]
    res = []
    for poly in mp:
        rings = [x for x in (ring(r) for r in poly) if x]
        if rings: res.append(rings)
    return res

tr = []
for f in sorted(glob.glob(os.path.join(tracon_dir, 'Boundaries', '**', '*.json'), recursive=True)):
    try: j = json.load(open(f))
    except Exception: continue
    feats = j.get('features') if j.get('type') == 'FeatureCollection' else [j]
    for ft in feats:
        pr = ft.get('properties') or {}
        if not pr.get('prefix') or not ft.get('geometry'): continue
        tr.append({'id': pr.get('id'), 'p': pr['prefix'], 's': pr.get('suffix') or 'APP', 'n': pr.get('name', ''), 'c': polys(ft['geometry'])})
json.dump(tr, open(os.path.join(out, 'tracons.json'), 'w'), separators=(',', ':'), ensure_ascii=False)

fir_rows, sect = [], None
ap_names = {}
ap_pos = {}
for line in open(os.path.join(vatspy_dir, 'VATSpy.dat'), encoding='utf-8', errors='ignore'):
    line = line.strip()
    if line.startswith('['): sect = line; continue
    if sect == '[Airports]' and line and not line.startswith(';'):
        c = line.split('|')
        if len(c) >= 7 and c[6] != '1' and c[1]:
            ap_names[c[0]] = c[1].strip()
            try: ap_pos[c[0]] = [round(float(c[2]), 4), round(float(c[3]), 4)]
            except ValueError: pass
    if sect == '[FIRs]' and line and not line.startswith(';'):
        c = line.split('|')
        if len(c) >= 4: fir_rows.append(c)
bounds = {ft['properties']['id']: polys(ft['geometry']) for ft in json.load(open(os.path.join(vatspy_dir, 'Boundaries.geojson')))['features']}
mapping = {}
names = {}
for c in fir_rows:
    bid = c[3] or c[0]
    if bid in bounds:
        mapping.setdefault(c[2] or c[0], bid)
        mapping[c[0]] = bid  # el indicativo habitual de un centro es su propio ID (LECM_CTR)
        # Nombre de la estación: lo que va tras " - " (o el nombre entero) sin paréntesis; p. ej. "Madrid".
        nm = c[1].split(' - ')[-1].split('(')[0].strip()
        names[bid] = nm
used = {b: bounds[b] for b in set(mapping.values())}
json.dump({'map': mapping, 'b': used, 'n': {b: names.get(b, '') for b in used}}, open(os.path.join(out, 'firs.json'), 'w'), separators=(',', ':'))
json.dump(ap_names, open(os.path.join(out, 'airport-names.json'), 'w'), separators=(',', ':'), ensure_ascii=False)
json.dump(ap_pos, open(os.path.join(out, 'airport-pos.json'), 'w'), separators=(',', ':'))
for n in ('tracons', 'firs', 'airport-names', 'airport-pos'): print(n, os.path.getsize(os.path.join(out, n + '.json')) // 1024, 'KB')

if ours:  # ciudad (en inglés) de cada aeropuerto: sirve para nombrar las posiciones ("Copenhagen Tower")
    import csv
    city = {}
    with open(ours, encoding='utf-8', newline='') as fh:
        for r in csv.DictReader(fh):
            ic = r.get('icao_code') or r.get('ident')
            if ic in ap_names and r.get('municipality'): city[ic] = r['municipality'].strip()
    json.dump(city, open(os.path.join(out, 'airport-city.json'), 'w'), separators=(',', ':'), ensure_ascii=False)
    print('airport-city', os.path.getsize(os.path.join(out, 'airport-city.json')) // 1024, 'KB', len(city))
