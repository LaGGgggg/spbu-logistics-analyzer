import assert from 'node:assert/strict'
import test from 'node:test'
import { findShortestRoute } from '../src/lib/route.ts'
import { mapLines, routeGeometry, selectedPaths } from '../src/lib/mapRoutes.ts'

function leg(id, positions) {
    return { id, mode: 'sea', geometry: positions.map(([latitude, longitude]) => ({ latitude, longitude })) }
}

test('both lanes remain separate even with shared endpoints', () => {
    const east = [[60, 28], [60.02, 29], [60, 30]]
    const west = [[60, 30], [60.04, 29], [60, 28]]
    assert.deepEqual(mapLines([leg('east', east), leg('west', west)]), [['sea', [east, west]]])
})

test('a selected route stays continuous across the date line, preserving original coordinates', () => {
    const first = leg('first', [[60, 179], [61, -179]])
    const second = leg('second', [[61, -179], [62, -178]])
    const paths = selectedPaths([first, second])
    assert.deepEqual(paths.map(path => path.positions), [[[60, 179], [61, 181]], [[61, 181], [62, 182]]])
    assert.equal(first.geometry[1].longitude, -179)
})

test('analysis follows the selected direction without reversing the source geometry', () => {
    const nodes = ['a', 'b', 'c'].map(id => ({ id }))
    const edges = [
        { ...leg('ferry', [[1, 2], [1, 3]]), from_node_id: 'b', to_node_id: 'c', distance_km: 10, directed: true },
        { ...leg('track', [[1, 2], [1, 1]]), from_node_id: 'b', to_node_id: 'a', distance_km: 8, directed: false, mode: 'rail' },
    ]
    const graph = { nodes, edges }
    const route = findShortestRoute(graph, 'a', 'c')
    assert.equal(route.distanceKm, 18)
    assert.deepEqual(selectedPaths(routeGeometry(edges, route)), [
        { id: 'track', positions: [[1, 1], [1, 2]] },
        { id: 'ferry', positions: [[1, 2], [1, 3]] },
    ])
    assert.equal(edges[1].geometry[0].longitude, 2)
    assert.equal(findShortestRoute(graph, 'c', 'a'), null)
    assert.equal(findShortestRoute(graph, 'a', 'c', new Set(['rail'])), null)
})
