"""Prepare rail-only OSM inputs for individual map regions not covered by a local extract."""
import csv
import json
import re
import sys
import zipfile
from pathlib import Path

import osmium
import shapely
import shapely.geometry
import xlrd

HERE = Path(__file__).resolve().parent
MAP = HERE.parents[4] / 'frontend/public/regions.geojson'
TR4 = 'https://www.sovetgt.org/index.php?link=65'


def freight_nodes(book, mapping):
    # Table 1 in book 2. Passenger-only and reserved codes are excluded.
    operations = re.compile(r'(?:К[12]|[1234568]|1[0-3])[нп]?')
    sheet = xlrd.open_workbook(book).sheet_by_name('РП')
    cargo = set()
    for index in range(6, sheet.nrows):
        _, _, flags, road, _, code = sheet.row_values(index)
        if '(Р)' in road and any(operations.fullmatch(f) for f in re.split(r'[,\s]+', flags)):
            cargo.add(code.strip())
    with open(mapping, encoding='utf-8') as data:
        return {int(r['osm_id']): r['esr'] for r in csv.DictReader(data, delimiter=';')
                if r['status'] == '1' and r['type'] == '0' and r['railway'] == 'station'
                and r['esr'] in cargo}


def write_region(output, key, stations, lines, freight):
    refs = []
    for node_id, _, name, _ in stations:
        if node_id in freight:
            refs.append(dict(external_ids=[dict(namespace='osm_node', value=str(node_id))],
                             name=name, modes=['rail'], cargo=True,
                             source=f"{TR4} (ЕСР {freight[node_id]})"))
    if len(refs) < 2 or not lines:
        return False
    (output / f'{key}.json').write_text(
        '[\n  ' + ',\n  '.join(json.dumps(r, ensure_ascii=False) for r in refs) + '\n]\n',
        encoding='utf-8')
    # HOT supplies way IDs and vertices, but no OSM node IDs for track geometry.
    # Use local negative IDs. Only identical vertices connect, never line crossings.
    points = {}
    ways = []
    for way_id, coordinates in lines:
        ids = [points.setdefault(tuple(p), -(len(points) + 1)) for p in coordinates]
        ways.append((way_id, ids))
    with osmium.SimpleWriter(str(output / f'{key}.osm.pbf'), overwrite=True) as writer:
        for point, node_id in points.items():
            writer.add_node(osmium.osm.mutable.Node(id=node_id, location=point))
        for node_id, point, name, kind in stations:
            tags = {'railway': kind, 'name': name}
            writer.add_node(osmium.osm.mutable.Node(id=node_id, location=point, tags=tags))
        for way_id, ids in ways:
            writer.add_way(osmium.osm.mutable.Way(id=way_id, nodes=ids, tags={'railway': 'rail'}))
    return True


def generate(archive, book, mapping, destination):
    output = Path(destination)
    output.mkdir(parents=True, exist_ok=True)
    freight = freight_nodes(book, mapping)
    # Full regional extracts take precedence, including both St Petersburg and its oblast.
    covered = {2, 12, 27, 45, 47, 53, 75, 82}
    regions = []
    for feature in json.loads(MAP.read_text())['features']:
        area = shapely.make_valid(shapely.geometry.shape(feature['geometry']))
        w, s, e, n = area.bounds
        if not feature['properties'].get('name_ru') or e - w > 180:
            continue
        if feature['id'] not in covered:
            regions.append((feature['id'], area, {}, {}))

    # Keep track geometry just outside a border for routes that leave and re-enter.
    index = shapely.STRtree([area.buffer(0.3) for _, area, _, _ in regions])
    with zipfile.ZipFile(archive) as data, data.open('railways.geojson') as source:
        for line in source:
            if not line.startswith(b'{ "type": "Feature"'):
                continue
            feature = json.loads(line.rstrip(b',\r\n'))
            properties, geo = feature['properties'], feature['geometry']
            kind, osm_id = properties['id'].split('/')
            geometry = shapely.geometry.shape(geo)
            for i in index.query(geometry, predicate='intersects'):
                _, area, stations, tracks = regions[i]
                if kind == 'node' and geo['type'] == 'Point' and area.covers(geometry):
                    stations[int(osm_id)] = (tuple(geo['coordinates']), properties['name'] or '', 'station')
                elif kind == 'way' and geo['type'] == 'LineString' and properties['railway'] == 'rail':
                    tracks[int(osm_id)] = geo['coordinates']

    # HOT includes stations but omits railway=halt. Use only confirmed
    # physical OSM nodes from the railway registry, within the same polygon.
    with open(mapping, encoding='utf-8') as data:
        for r in csv.DictReader(data, delimiter=';'):
            if r['status'] != '1' or r['type'] != '0' or r['railway'] != 'halt' or not r['name']:
                continue
            point = shapely.Point(float(r['lon']), float(r['lat']))
            for i in index.query(point, predicate='intersects'):
                _, area, stations, _ = regions[i]
                if area.covers(point):
                    stations.setdefault(int(r['osm_id']), ((point.x, point.y), r['name'], 'halt'))

    manifest = {}
    for region_id, area, stations, lines in regions:
        key = f'map-{region_id}'
        nodes = [(node, *data) for node, data in sorted(stations.items())]
        if write_region(output, key, nodes, sorted(lines.items()), freight):
            w, s, e, n = area.bounds
            manifest[key] = dict(west=w, south=s, east=e, north=n)
    if not manifest:
        raise ValueError('No matching station records or incompatible HOT GeoJSON format')
    (output / 'regions.json').write_text(json.dumps(manifest, indent=2) + '\n')
    print(f'Prepared {len(manifest)} rail extracts')


if __name__ == '__main__':
    generate(*sys.argv[1:])
