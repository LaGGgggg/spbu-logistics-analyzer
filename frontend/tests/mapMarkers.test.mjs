import assert from 'node:assert/strict'
import test from 'node:test'
import { markerStyles } from '../src/lib/mapMarkers.ts'

const point = (x, weight = 1) => ({ x, y: 0, weight })

test('isolated stops and weighted hubs shrink at regional zoom and recover at street zoom', () => {
    const nodes = [point(0), point(100, 25)]
    const radii = zoom => markerStyles(nodes, zoom).map(marker => marker.radius)
    assert.deepEqual(radii(4), [2, 3])
    assert.deepEqual(radii(12), [7, 22])
    assert.deepEqual(radii(4), [2, 3])
})

test('equally weighted neighbors across a grid boundary shrink without hiding either stop', () => {
    const markers = markerStyles([point(-1), point(2), point(100)], 5)
    assert.deepEqual(markers.map(m => m.radius), [1, 1, 2])
    assert.ok(markers.every(m => !m.faded))
})

test('only lighter overlapping markers fade at minimum radius, independent of order', () => {
    const nodes = [point(0), point(0, 10), point(20)]
    const markers = markerStyles(nodes, 4)
    assert.deepEqual(markers.map(m => m.faded), [true, false, false])
    assert.deepEqual(markerStyles(nodes.reverse(), 4).reverse(), markers)
})
