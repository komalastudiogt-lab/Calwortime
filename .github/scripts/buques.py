"""Consulta VesselAPI y escribe buques.json para la app.

Gasta 2 consultas por ejecución. La clave llega en VESSELAPI_KEY (secreto del repositorio).
Si algo falla termina con error y no escribe nada, para conservar los últimos datos buenos.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

BASE = 'https://api.vesselapi.com/v1'
PUERTO = 'GTPBR'  # Puerto Barrios (Santo Tomás de Castilla es GTSTC)
DIAS_EN_PUERTO = 6
DIAS_EN_CAMINO = 7
CORTE = timedelta(hours=3)


def iso(d):
    return d.strftime('%Y-%m-%dT%H:%M:%SZ')


def fecha(t):
    try:
        d = datetime.fromisoformat(str(t).replace('Z', '+00:00'))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


def pedir(ruta, params):
    url = BASE + ruta + '?' + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={
        'Authorization': 'Bearer ' + os.environ['VESSELAPI_KEY'],
        'Accept': 'application/json', 'User-Agent': 'calwortime'})
    for intento in range(3):
        try:
            with urllib.request.urlopen(req, timeout=40) as r:
                print(ruta, 'consultas restantes:', r.headers.get('X-RateLimit-Remaining'))
                return json.load(r)
        except urllib.error.HTTPError as e:
            # Un 503 no descuenta consultas; los demás errores no se reintentan
            if e.code == 503 and intento < 2:
                time.sleep(6)
                continue
            sys.exit('VesselAPI respondió %s en %s' % (e.code, ruta))
        except (urllib.error.URLError, TimeoutError, ValueError) as e:
            sys.exit('No se pudo consultar %s: %s' % (ruta, e))


def clave(v, nombre):
    return v.get('mmsi') or v.get('imo') or nombre


def en_puerto(eventos):
    """Buques cuyo último evento es una llegada.

    La señal va y viene: una salida seguida de otra llegada en menos de CORTE no cuenta como salida,
    así "desde" es el inicio real de la estadía y no el último parpadeo.
    """
    por_buque = {}
    for e in eventos:
        v = e.get('vessel') or {}
        n = str(v.get('name') or '').strip().upper()
        t = fecha(e.get('timestamp'))
        if n and t:
            por_buque.setdefault(clave(v, n), []).append((t, str(e.get('event')).lower(), n))
    lista = []
    for k, evs in por_buque.items():
        desde = salida = None
        for t, ev, n in sorted(evs):
            if ev == 'arrival':
                if desde is None or (salida and t - salida >= CORTE):
                    desde = t
                salida = None
            elif ev == 'departure':
                salida = t
        if desde and not salida:
            lista.append((desde, k, n))
    return [{'k': k, 'n': n, 'desde': iso(t)} for t, k, n in sorted(lista, reverse=True, key=lambda x: x[0])]


def en_camino(etas, presentes):
    """Un registro por buque (el reporte más reciente), sin los que ya están en puerto."""
    ultimo = {}
    for v in etas:
        n = str(v.get('vessel_name') or '').strip().upper()
        eta = fecha(v.get('eta'))
        if not n or not eta:
            continue
        k = clave(v, n)
        visto = fecha(v.get('timestamp')) or datetime.min.replace(tzinfo=timezone.utc)
        if k in presentes:
            continue
        if k not in ultimo or visto > ultimo[k][0]:
            ultimo[k] = (visto, eta, n)
    return [{'n': n, 'eta': iso(eta)} for _, eta, n in sorted(ultimo.values(), key=lambda x: x[1])]


def main(salida):
    ahora = datetime.now(timezone.utc)
    ev = pedir('/portevents/port/' + PUERTO, {
        'time.from': iso(ahora - timedelta(days=DIAS_EN_PUERTO)), 'time.to': iso(ahora), 'pagination.limit': 50})
    inb = pedir('/port/' + PUERTO + '/inbound', {
        'filter.etaFrom': iso(ahora - timedelta(hours=6)),
        'filter.etaTo': iso(ahora + timedelta(days=DIAS_EN_CAMINO)), 'pagination.limit': 50})
    for nombre, r in (('eventos', ev), ('en camino', inb)):
        if r.get('nextToken'):
            print('::warning::Hay más de 50 registros de %s; la lista puede estar incompleta' % nombre)
    puerto = en_puerto(ev.get('portEvents') or [])
    camino = en_camino(inb.get('vesselETAs') or [], {b['k'] for b in puerto})
    for b in puerto:
        del b['k']
    with open(salida, 'w', encoding='utf-8') as f:
        json.dump({'v': 1, 'actualizado': iso(ahora), 'en_puerto': puerto, 'en_camino': camino},
                  f, ensure_ascii=False, indent=1)
    print('En puerto: %d, en camino: %d' % (len(puerto), len(camino)))


if __name__ == '__main__':
    main(sys.argv[1])
