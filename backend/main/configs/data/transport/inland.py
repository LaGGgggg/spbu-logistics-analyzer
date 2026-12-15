"""Prepare regional OSM river lines and named landings from the two HOT GeoJSON archives."""
import json
import math
import sys
import zipfile
from pathlib import Path

import osmium
import shapely as sh
import shapely.geometry

BASE = Path(__file__).resolve().parent
MAP = BASE.parents[4] / 'frontend/public/regions.geojson'
# Selected main rivers. A river axis is approximate, not a certified fairway.
RIVERS = set("""Нева|Малая Нева|Большая Невка|Средняя Невка|Малая Невка|Волхов|Свирь|Великая|Печора|Вычегда|Северная Двина|Малая Северная Двина|Сухона|Волга|Ока|Москва|Кама|Шексна|Дон|Вятка|Белая|Ангара|Енисей|Лена|Амур|Зея|Бия|Обь|Иртыш|Томь|Тобол|Конда|Казым|Вах|Северная Сосьва|Малая Обь|Большая Обь|Большой Юган|протока Алешкинская|протока Малая Обь|протока Большой Нюрик|протока Покур|протока Юганская Обь|протока Кривуля|протока Черная|протока Казенная|протока Полой|протока Неулева""".split('|'))


def rivers(archive):
    with zipfile.ZipFile(archive) as z, z.open('waterways.geojson') as src:
        for line in src:
            if b'"waterway": "river"' not in line or b'"LineString"' not in line:
                continue
            f = json.loads(line.rstrip(b',\r\n'))
            p = f['properties']
            if p['name'] in RIVERS and p['id'].startswith('way/') and p.get('tunnel') != 'yes':
                yield int(p['id'].split('/')[1]), p['name'], f['geometry']['coordinates']


def landings(archive):
    with zipfile.ZipFile(archive) as z:
        for f in json.load(z.open('sea_ports.geojson'))['features']:
            p = f['properties']
            if p['amenity'] != 'ferry_terminal' or not p['name'] or not p['id'].startswith('node/'):
                continue
            yield int(p['id'].split('/')[1]), p['name'], sh.geometry.shape(f['geometry'])


def write(path, ways, ports, primary):
    # Connect a new way to an existing one only at an identical vertex.
    existing, ids = set(), {}
    if primary:
        for way in osmium.FileProcessor(str(primary)).with_locations():
            if way.is_way() and way.tags.get('waterway') in ('river', 'canal', 'fairway'):
                existing.add(way.id)
                for p in way.nodes:
                    ids[(p.lon, p.lat)] = p.ref
    points, lines = {}, []
    for way_id, (name, geometry) in sorted(ways.items()):
        if way_id in existing:
            continue
        nodes = []
        for xy in geometry.coords:
            node_id = points.setdefault(xy, ids.get(xy, -len(points)-1))
            nodes.append(node_id)
        lines.append((way_id, name, nodes))
    with osmium.SimpleWriter(str(path), overwrite=True) as writer:
        for xy, node_id in points.items():
            writer.add_node(osmium.osm.mutable.Node(id=node_id, location=xy))
        for node_id, (name, point) in sorted(ports.items()):
            writer.add_node(osmium.osm.mutable.Node(id=node_id, location=(point.x, point.y),
                            tags={'amenity': 'ferry_terminal', 'name': name, 'port:type': 'inland_port'}))
        for way_id, name, nodes in lines:
            writer.add_way(osmium.osm.mutable.Way(id=way_id, nodes=nodes,
                           tags={'waterway': 'river', 'name': name}))


def generate(lines, terminals, output):
    output.mkdir(parents=True, exist_ok=True)
    mapping = {53: 'khmao', 82: 'komi', 27: 'tyumen', 47: 'siberian',
               2: 'northwestern', 75: 'northwestern', 12: 'northwestern', 45: 'northwestern'}
    rail = json.loads((BASE / 'rail/regions.json').read_text())
    areas = {}
    for f in json.loads(MAP.read_text())['features']:
        key = mapping.get(f['id'], 'map-' + str(f['id']))
        if key in mapping.values() or key in rail:
            areas.setdefault(key, []).append(sh.make_valid(sh.geometry.shape(f['geometry'])))
    regions = [(key, sh.union_all(parts), {}, {}) for key, parts in areas.items()]
    index = sh.STRtree([area.buffer(0.08) for _, area, _, _ in regions])
    for way_id, name, points in lines:
        if name not in RIVERS:
            continue
        line = sh.LineString(points)
        for i in index.query(line, predicate='intersects'):
            regions[i][2][way_id] = (name, line)
    for node_id, name, point in terminals:
        for i in index.query(point, predicate='intersects'):
            key, area, ways, ports = regions[i]
            if area.covers(point):
                ports[node_id] = (name, point)
    selected = {}
    for key, _, ways, ports in regions:
        if not ways:
            continue
        tree = sh.STRtree([line for _, line in ways.values()])
        for node, (_, pt) in list(ports.items()):
            if not len(tree.query(pt, predicate='dwithin', distance=0.018 / math.cos(math.radians(pt.y)))):
                del ports[node]
        if len(ports) < 2:
            continue
        source = 'northwestern' if key == 'komi' else key
        primary = None if key in rail else BASE / (source + '.osm.pbf')
        write(output / (key + '.osm.pbf'), ways, ports, primary)
        selected[{'siberian': 'krasnoyarsk-krai'}.get(key, key)] = key + '.osm.pbf'
        if key == 'northwestern':
            selected['spb-leningrad'] = selected[key]
    (output / 'index.json').write_text(json.dumps(selected, sort_keys=True, indent=2)+'\n')


if __name__ == '__main__':
    generate(rivers(sys.argv[1]), landings(sys.argv[2]), Path(sys.argv[3]))
