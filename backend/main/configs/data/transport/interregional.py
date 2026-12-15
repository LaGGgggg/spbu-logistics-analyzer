"""Extract shared OSM ways and facilities for routes across regional boundaries."""
import csv
import json
from pathlib import Path
import sys
import zipfile

import osmium
import shapely

from map_rail import HERE, MAP, freight_nodes


def railway(archive):
    with zipfile.ZipFile(archive) as data, data.open('railways.geojson') as src:
        for line in src:
            if line.startswith(b'{ "type": "Feature"'):
                f = json.loads(line.rstrip(b',\r\n'))
                p = f['properties']
                kind, osm_id = p['id'].split('/')
                yield kind, int(osm_id), p, f['geometry']


def map_regions():
    regions = []
    for feature in json.loads(MAP.read_text())['features']:
        props = feature['properties']
        area = shapely.geometry.shape(feature['geometry'])
        bounds = dict(zip(('west', 'south', 'east', 'north'), area.bounds))
        if bounds['east'] > 180:
            bounds['east'] = 180
            # Match the map's limit at the antimeridian.
            clipped = shapely.make_valid(area).intersection(shapely.box(0, -90, 180, 90))
            area = shapely.MultiPolygon([p for p in shapely.get_parts(clipped) if p.geom_type == 'Polygon'])
        if area.geom_type == 'Polygon':
            area = shapely.MultiPolygon([area])
        regions.append(dict(id='map-' + str(feature['id']), name=props.get('name_ru') or props.get('name') or 'Регион',
                            geometry=shapely.geometry.mapping(area), bounds=bounds))
    (HERE / 'map-regions.json').write_text(json.dumps(regions, ensure_ascii=False, separators=(',', ':'))+'\n')


def generate(archive, book, mapping, ports, output, *supplements):
    cargo = freight_nodes(book, mapping)
    for file in HERE.glob('*-stations.json'):
        for ref in json.loads(file.read_text()):
            for key in ref['external_ids']:
                if key['namespace'] == 'osm_node' and ref['cargo']:
                    cargo.setdefault(int(key['value']), '')
    stations, detailed, water = {}, {}, {}
    # Preserve the detailed tags (including passenger and access restrictions)
    # in the regions with a full extract.
    primary = ['northwestern', 'siberian', 'tyumen', 'khmao']
    paths = [HERE / (k + '.osm.pbf') for k in primary]
    paths += sorted((HERE / 'inland').glob('*.osm.pbf'))
    keys = ('oneway', 'oneway:railway', 'railway:traffic_mode', 'access', 'hgv', 'disused', 'abandoned')
    # Supplement incomplete HOT coverage with Overpass way geometry.
    rail_extracts = []
    for supplement in supplements:
        if supplement.endswith('.osm.pbf'):
            rail_extracts.append(Path(supplement))
            continue
        with open(supplement, encoding='utf-8') as src:
            for way in json.load(src)['elements']:
                tags = way['tags']
                if way['type'] == 'way' and tags.get('railway') == 'rail':
                    coords = [(p['lon'], p['lat']) for p in way['geometry']]
                    detailed[way['id']] = (coords, {k: tags[k] for k in keys if k in tags})
    for path in paths + rail_extracts:
        inland = path.parent.name == 'inland'
        local = {}
        for f in osmium.FileProcessor(str(path)).with_locations():
            if inland and f.is_node():
                local[f.id] = (f.location.lon, f.location.lat)
            if not f.tags:
                continue
            t = dict(f.tags)
            if path in rail_extracts and 'railway' not in t:
                continue
            if f.is_node() and (t.get('railway') in ('station', 'halt', 'yard', 'container_terminal')
                                or t.get('industrial') == 'port' or 'port' in t or 'harbour' in t
                                or t.get('amenity') == 'ferry_terminal'):
                if inland and f.id in stations:
                    stations[f.id][1].setdefault('port:type', 'inland_port')
                else:
                    stations[f.id] = ((f.location.lon, f.location.lat), t)
            if not f.is_way():
                continue
            if t.get('railway') == 'rail':
                tags = {k: t[k] for k in keys if k in t}
                if len(f.nodes) >= 2 and all(p.location.valid() for p in f.nodes):
                    detailed[f.id] = ([(p.lon, p.lat) for p in f.nodes], tags)
            elif t.get('waterway') in ('river', 'canal', 'fairway') or t.get('seamark:type') == 'recommended_track' or t.get('industrial') == 'port' or t.get('port') == 'cargo':
                if inland:
                    coords = [local[p.ref] for p in f.nodes]
                elif all(p.location.valid() for p in f.nodes):
                    coords = [(p.lon, p.lat) for p in f.nodes]
                else:
                    continue
                if len(coords) >= 2:
                    water[f.id] = (coords, t)

    with zipfile.ZipFile(ports) as data:
        for f in json.load(data.open('sea_ports.geojson'))['features']:
            props = f['properties']
            if props['harbour'] == 'yes' and props['name'] and props['id'].startswith('node/'):
                stations.setdefault(int(props['id'][5:]), (f['geometry']['coordinates'],
                                    {'harbour': 'yes', 'name': props['name']}))

    # Keep all shared vertices and original vertices in station cells.
    # Simplification is only for isolated intermediate points of long lines.
    shared, seen = set(), set()
    for kind, osm_id, props, geo in railway(archive):
        if kind == 'node' and geo['type'] == 'Point':
            stations.setdefault(osm_id, (geo['coordinates'], {'railway': 'station', 'name': props['name'] or ''}))
        if kind == 'way' and geo['type'] == 'LineString' and osm_id not in detailed:
            for pos in geo['coordinates']:
                xy = tuple(pos)
                if xy in seen:
                    shared.add(xy)
                seen.add(xy)
    for coords, _ in detailed.values():
        for xy in coords:
            if xy in seen:
                shared.add(xy)
            seen.add(xy)
    with open(mapping, encoding='utf-8') as src:
        for r in csv.DictReader(src, delimiter=';'):
            if r['status'] == '1' and r['type'] == '0' and r['railway'] in ('halt', 'station') and r['name']:
                stations.setdefault(int(r['osm_id']), ((float(r['lon']), float(r['lat'])),
                                    {'name': r['name'], 'railway': r['railway']}))
    # Local buckets avoid a spatial index over millions of raw vertices.
    buckets = set()
    for xy, tags in stations.values():
        if 'railway' in tags:
            buckets.add((round(xy[0]*400), round(xy[1]*400)))
    for x, y in seen:
        if (round(x*400), round(y*400)) in buckets:
            shared.add((x, y))
    del seen
    vertices = set()
    for coords, _ in water.values():
        for xy in coords:
            if xy in vertices:
                shared.add(xy)
            vertices.add(xy)
    del vertices

    ids, lines = {}, []
    def add(osm_id, coords, tags, tolerance):
        if len(coords) > 2:
            keep = set(shapely.LineString(coords).simplify(tolerance, preserve_topology=False).coords)
            coords = [xy for xy in coords if xy in keep or xy in shared]
        refs = [ids.setdefault(xy, -len(ids)-1) for xy in coords]
        if len(refs) >= 2:
            lines.append((osm_id, refs, tags))

    for kind, osm_id, props, geo in railway(archive):
        if kind == 'way' and props['railway'] == 'rail' and geo['type'] == 'LineString' and osm_id not in detailed:
            add(osm_id, list(map(tuple, geo['coordinates'])), {'railway': 'rail'}, 0.00035)
    for osm_id, (coords, tags) in sorted(detailed.items()):
        add(osm_id, coords, {'railway': 'rail', **tags}, 0.00035)
    for osm_id, (coords, tags) in sorted(water.items()):
        add(osm_id, coords, tags, 0.00015)

    print(len(stations), len(ids), len(lines), flush=True)
    with osmium.SimpleWriter(output, overwrite=True) as writer:
        for xy, node_id in ids.items():
            writer.add_node(osmium.osm.mutable.Node(id=node_id, location=xy))
        for osm_id, (xy, tags) in sorted(stations.items()):
            if osm_id in cargo:
                tags['freight'] = 'yes'
            writer.add_node(osmium.osm.mutable.Node(id=osm_id, location=xy, tags=tags))
        for osm_id, refs, tags in lines:
            writer.add_way(osmium.osm.mutable.Way(id=osm_id, nodes=refs, tags=tags))


if __name__ == '__main__':
    map_regions()
    generate(*sys.argv[1:])
