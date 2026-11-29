#!/usr/bin/env python3
"""
Builds js/config/galaxy/stars.js from two public catalogues:

  HYG Database v4.1 (hygdata_v41.csv)  - https://codeberg.org/astronexus/hyg   - CC BY-SA 4.0
  Open Exoplanet Catalogue (oec csv)   - https://github.com/OpenExoplanetCatalogue/oec_tables - MIT

Usage:
  python3 tools/build_galaxy.py hygdata_v41.csv open_exoplanet_catalogue.txt > js/config/galaxy/stars.js

Selection: every star system within 7 pc, plus every named (proper / Bayer / Flamsteed) system and
every exoplanet host within 25 pc. Companion stars are folded into their primary.
Coordinates are HYG equatorial cartesian parsecs.
"""
import csv, math, re, sys, json

GREEK = {'Alp': 'Alpha', 'Bet': 'Beta', 'Gam': 'Gamma', 'Del': 'Delta', 'Eps': 'Epsilon', 'Zet': 'Zeta', 'Eta': 'Eta',
         'The': 'Theta', 'Iot': 'Iota', 'Kap': 'Kappa', 'Lam': 'Lambda', 'Mu': 'Mu', 'Nu': 'Nu', 'Xi': 'Xi', 'Omi': 'Omicron',
         'Pi': 'Pi', 'Rho': 'Rho', 'Sig': 'Sigma', 'Tau': 'Tau', 'Ups': 'Upsilon', 'Phi': 'Phi', 'Chi': 'Chi', 'Psi': 'Psi', 'Ome': 'Omega'}
CON = {'And': 'Andromedae', 'Ant': 'Antliae', 'Aps': 'Apodis', 'Aqr': 'Aquarii', 'Aql': 'Aquilae', 'Ara': 'Arae', 'Ari': 'Arietis',
       'Aur': 'Aurigae', 'Boo': 'Bootis', 'Cae': 'Caeli', 'Cam': 'Camelopardalis', 'Cnc': 'Cancri', 'CVn': 'Canum Venaticorum',
       'CMa': 'Canis Majoris', 'CMi': 'Canis Minoris', 'Cap': 'Capricorni', 'Car': 'Carinae', 'Cas': 'Cassiopeiae', 'Cen': 'Centauri',
       'Cep': 'Cephei', 'Cet': 'Ceti', 'Cha': 'Chamaeleontis', 'Cir': 'Circini', 'Col': 'Columbae', 'Com': 'Comae Berenices',
       'CrA': 'Coronae Australis', 'CrB': 'Coronae Borealis', 'Crv': 'Corvi', 'Crt': 'Crateris', 'Cru': 'Crucis', 'Cyg': 'Cygni',
       'Del': 'Delphini', 'Dor': 'Doradus', 'Dra': 'Draconis', 'Equ': 'Equulei', 'Eri': 'Eridani', 'For': 'Fornacis', 'Gem': 'Geminorum',
       'Gru': 'Gruis', 'Her': 'Herculis', 'Hor': 'Horologii', 'Hya': 'Hydrae', 'Hyi': 'Hydri', 'Ind': 'Indi', 'Lac': 'Lacertae',
       'Leo': 'Leonis', 'LMi': 'Leonis Minoris', 'Lep': 'Leporis', 'Lib': 'Librae', 'Lup': 'Lupi', 'Lyn': 'Lyncis', 'Lyr': 'Lyrae',
       'Men': 'Mensae', 'Mic': 'Microscopii', 'Mon': 'Monocerotis', 'Mus': 'Muscae', 'Nor': 'Normae', 'Oct': 'Octantis',
       'Oph': 'Ophiuchi', 'Ori': 'Orionis', 'Pav': 'Pavonis', 'Peg': 'Pegasi', 'Per': 'Persei', 'Phe': 'Phoenicis', 'Pic': 'Pictoris',
       'Psc': 'Piscium', 'PsA': 'Piscis Austrini', 'Pup': 'Puppis', 'Pyx': 'Pyxidis', 'Ret': 'Reticuli', 'Sge': 'Sagittae',
       'Sgr': 'Sagittarii', 'Sco': 'Scorpii', 'Scl': 'Sculptoris', 'Sct': 'Scuti', 'Ser': 'Serpentis', 'Sex': 'Sextantis',
       'Tau': 'Tauri', 'Tel': 'Telescopii', 'Tri': 'Trianguli', 'TrA': 'Trianguli Australis', 'Tuc': 'Tucanae',
       'UMa': 'Ursae Majoris', 'UMi': 'Ursae Minoris', 'Vel': 'Velorum', 'Vir': 'Virginis', 'Vol': 'Volantis', 'Vul': 'Vulpeculae'}


def fnum(v, default=None):
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


def star_name(r):
    if r['proper']:
        return r['proper']
    con = CON.get(r['con'], r['con'])
    if r['bayer']:
        g, _, idx = r['bayer'].partition('-')
        return f"{GREEK.get(g, g)}{('-' + idx) if idx else ''} {con}"
    if r['flam']:
        return f"{r['flam']} {con}"
    gl = r['gl'].strip()
    if gl:
        gl = re.sub(r'^Gl\s*', 'Gliese ', gl)
        return gl
    if r['hd']:
        return f"HD {r['hd']}"
    if r['hip']:
        return f"HIP {r['hip']}"
    return f"HYG {r['id']}"


def catalog_alias(r, name):
    if r['proper'] and (r['bayer'] or r['flam']):          # e.g. Ran -> Epsilon Eridani
        con = CON.get(r['con'], r['con'])
        if r['bayer']:
            g, _, idx = r['bayer'].partition('-')
            return f"{GREEK.get(g, g)}{('-' + idx) if idx else ''} {con}"
        return f"{r['flam']} {con}"
    for k, fmt in (('gl', '{}'), ('hd', 'HD {}'), ('hip', 'HIP {}')):
        v = r[k].strip()
        if v:
            a = fmt.format(re.sub(r'^Gl\s*', 'Gliese ', v)) if k == 'gl' else fmt.format(v)
            if a != name:
                return a
    return ''


def sexa(s, hours):
    parts = [p for p in re.split(r'[\s:]+', s.strip()) if p]
    if not parts:
        return None
    sign = -1 if parts[0].startswith('-') else 1
    vals = [abs(float(p)) for p in parts] + [0, 0]
    deg = sign * (vals[0] + vals[1] / 60 + vals[2] / 3600)
    return deg * 15 if hours else deg


def radec_xyz(ra_deg, dec_deg, dist):
    ra, dec = math.radians(ra_deg), math.radians(dec_deg)
    return dist * math.cos(dec) * math.cos(ra), dist * math.cos(dec) * math.sin(ra), dist * math.sin(dec)


def spect_from_temp(t):
    if not t:
        return 'M'
    for lim, c in ((30000, 'O'), (10000, 'B'), (7500, 'A'), (6000, 'F'), (5200, 'G'), (3700, 'K')):
        if t >= lim:
            return c + 'V'
    return 'MV'


def planet_type(p):
    mass, rad, temp = p['mass'], p['radius'], p['temp']
    if (mass is not None and mass >= 0.15) or (rad is not None and rad >= 0.45):
        if temp is not None and temp < 160:
            return 'ice'
        return 'gas'
    if temp is not None and temp > 650:
        return 'lava'
    if temp is not None and temp < 190:
        return 'ice'
    return 'rock'


def main(hyg_path, oec_path):
    rows = list(csv.DictReader(open(hyg_path, encoding='utf-8')))
    prim = [r for r in rows if r['comp_primary'] in ('', r['id']) or r['comp'] == '1']
    systems = []
    for r in prim:
        d = fnum(r['dist'], 1e9)
        if d > 25:
            continue
        named = bool(r['proper'] or r['bayer'] or r['flam'])
        systems.append({'r': r, 'd': d, 'named': named, 'ra': float(r['ra']) * 15, 'dec': float(r['dec']), 'planets': []})

    # ---- exoplanets
    planets_by_sys = {}
    for p in csv.DictReader(open(oec_path, encoding='utf-8')):
        d = fnum(p['system_distance'])
        if d is None or d > 25.5 or not p['system_rightascension']:
            continue
        key = (p['system_rightascension'], p['system_declination'])
        planets_by_sys.setdefault(key, {'d': d, 'ra': sexa(p['system_rightascension'], True), 'dec': sexa(p['system_declination'], False),
                                        'host_t': fnum(p['hoststar_temperature']), 'planets': []})
        letter = p['name'].strip().split(' ')[-1]
        planets_by_sys[key]['planets'].append({'name': p['name'].strip(), 'l': letter, 'mass': fnum(p['mass']), 'radius': fnum(p['radius']),
                                               'a': fnum(p['semimajoraxis']), 'temp': fnum(p['temperature'])})
    extra = []
    for key, ps in planets_by_sys.items():
        best, bd = None, 0.35
        for s in systems:
            dra = (ps['ra'] - s['ra']) * math.cos(math.radians(ps['dec']))
            sep = math.hypot(dra, ps['dec'] - s['dec'])
            if sep < bd and abs(s['d'] - ps['d']) / max(ps['d'], 0.1) < 0.35:
                best, bd = s, sep
        if best:
            best['planets'] += ps['planets']
        else:
            host = re.sub(r'\s+[a-z]$', '', ps['planets'][0]['name'])
            extra.append({'name': host, 'd': ps['d'], 'ra': ps['ra'], 'dec': ps['dec'], 'sp': spect_from_temp(ps['host_t']), 'planets': ps['planets']})

    keep = [s for s in systems if s['d'] <= 7 or s['named'] or s['planets']]
    out, used = [], set()

    def slug(n):
        b = re.sub(r'[^a-z0-9]+', '-', n.lower()).strip('-')
        s, i = b, 2
        while s in used:
            s = f'{b}-{i}'; i += 1
        used.add(s)
        return s

    def pl(ps):
        res = []
        for p in sorted(ps, key=lambda q: q['a'] if q['a'] is not None else 9):
            res.append([p['l'], planet_type(p), round(p['mass'], 3) if p['mass'] is not None else None, round(p['a'], 3) if p['a'] is not None else None])
        return res

    for s in sorted(keep, key=lambda s: s['d']):
        r = s['r']; name = star_name(r)
        x, y, z = float(r['x']), float(r['y']), float(r['z'])
        out.append({'id': 'sol' if name == 'Sol' else slug(name), 'n': name, 'c': catalog_alias(r, name), 'x': round(x, 3), 'y': round(y, 3), 'z': round(z, 3),
                    'sp': (r['spect'] or 'M').strip()[:6], 'l': round(fnum(r['lum'], 0.01), 4), 'p': pl(s['planets'])})
    for e in extra:
        x, y, z = radec_xyz(e['ra'], e['dec'], e['d'])
        out.append({'id': slug(e['name']), 'n': e['name'], 'c': '', 'x': round(x, 3), 'y': round(y, 3), 'z': round(z, 3),
                    'sp': e['sp'], 'l': 0.01, 'p': pl(e['planets'])})

    print('// GENERATED by tools/build_galaxy.py - do not edit by hand.')
    print('// Star data: HYG Database v4.1 (c) David Nash / astronexus, CC BY-SA 4.0 - https://codeberg.org/astronexus/hyg')
    print('// Exoplanets: Open Exoplanet Catalogue (c) 2020 Hanno Rein, MIT License - https://github.com/OpenExoplanetCatalogue')
    print('// This data file is distributed under CC BY-SA 4.0. Fields: id, n name, c catalogue alias, x/y/z equatorial pc,')
    print('// sp spectral type, l luminosity (Sol = 1), p planets [letter, type, mass (Mjup), semi-major axis (AU)].')
    print('export const STARS = [')
    for s in out:
        print('  ' + json.dumps(s, separators=(',', ':'), ensure_ascii=False) + ',')
    print('];')
    print(f'// {len(out)} systems', file=sys.stderr)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
