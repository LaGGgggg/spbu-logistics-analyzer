"""Build a self-contained transport OSM PBF with pyosmium 4.4.

Usage: python extract.py SOURCE.osm[.pbf] REGION.osm.pbf
"""
import sys
import osmium


def relevant(obj):
    tags = obj.tags
    if tags.get("amenity") == "ferry_terminal" or tags.get("landuse") == "port":
        return True
    if any(k in tags for k in ("railway", "industrial", "port", "cargo", "harbour")):
        return not obj.is_relation() or tags.get("type") in ("multipolygon", "site")
    if not obj.is_way():
        return False
    if tags.get("seamark:type") == "recommended_track" or tags.get("waterway") == "fairway":
        return True
    return tags.get("waterway") in ("river", "canal") and (
        "CEMT" in tags or "ship" in tags or tags.get("boat") == "yes"
        or tags.get("motorboat") == "yes"
    )


if __name__ == "__main__":
    source, target = sys.argv[1:]
    keys = osmium.filter.KeyFilter("railway", "industrial", "port", "cargo",
                                   "harbour", "waterway", "seamark:type", "amenity", "landuse")
    with osmium.BackReferenceWriter(target, source) as writer:
        for obj in osmium.FileProcessor(source).with_filter(keys):
            if relevant(obj):
                writer.add(obj)
