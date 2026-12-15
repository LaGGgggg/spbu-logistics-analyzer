import assert from 'node:assert/strict'
import test from 'node:test'
import { compareLinks } from '../src/lib/compareLinks.ts'
import { comparisonDirections, getRegionConnections } from '../src/lib/regionConnections.ts'

const modes = new Set(['rail', 'river'])
function edge(id, from, to, distance, mode = 'rail', directed = true) {
    return {
        id, from_node_id: from, to_node_id: to, mode, distance_km: distance, directed,
        geometry: [from, to].map(s => ({ latitude: 60, longitude: s.charCodeAt(0) })),
    }
}
const graph = {
    regions: ['a', 'b', 'c'].map(id => ({ id, name: id })),
    nodes: ['a0','a1','a2','b1','b2','b0','c0'].map(id => ({ id, coordinates: {}, region_ids: [id[0]] })),
    edges: [
        edge('approach', 'a0', 'a1', 30), edge('near', 'a0', 'a2', 2),
        edge('short', 'a1', 'b1', 3), edge('long', 'a2', 'b2', 9),
        edge('exit', 'b1', 'b0', 1), edge('arrival', 'b2', 'b0', 5),
        edge('reverse', 'b1', 'a1', 4), edge('water', 'a1', 'b2', 6, 'river'),
        edge('detour1', 'a0', 'c0', 1), edge('detour2', 'c0', 'a1', 1),
    ],
}
const direction = g => getRegionConnections(g, modes).find(c => c.label === 'a → b')

test('compares direct links by direction, then includes access distances for chosen terminals', () => {
    const original = structuredClone(graph)
    const group = direction(graph)
    const links = compareLinks(graph, group, '', '', modes)
    assert.deepEqual(links.map(o => o.distance), [3, 6, 9])
    const routes = compareLinks(graph, group, 'a0', 'b0', modes)
    assert.deepEqual(routes.map(o => o.distance), [6, 16, 34, 41])
    assert.equal(routes[0].crossing, undefined)
    assert.deepEqual(routes[0].path.map(e => e.id), ['detour1', 'detour2', 'short', 'exit'])
    assert.deepEqual(routes[1].path.map(e => e.id), ['near', 'long', 'arrival'])
    assert.deepEqual(graph, original)
})

test('respects modes and excludes unreachable terminals without inventing a reverse link', () => {
    assert.equal(compareLinks(graph, direction(graph), 'a0', 'b0', new Set(['river'])).length, 0)
    assert.deepEqual(compareLinks(graph, direction(graph), 'a2', '', modes).map(o => o.distance), [9])
    assert.equal(compareLinks(graph, direction(graph), '', 'b1', modes).length, 1)
})

test('orients a two-way crossing without modifying its source geometry', () => {
    const track = edge('back', 'b1', 'a1', 3, 'rail', false)
    const g = { ...graph, edges: [graph.edges[0], graph.edges[4], track] }
    const group = getRegionConnections(g, modes).find(c => c.label === 'a ↔ b')
    const [link] = compareLinks(g, group, 'a0', 'b0', modes)
    assert.equal(link.distance, 34)
    assert.deepEqual(link.crossing.geometry, track.geometry.toReversed())
    assert.equal(track.from_node_id, 'b1')
})

test('identical tracks count once, equal-distance alternatives stay distinct', () => {
    const line = edge('line', 'a1', 'b1', 10)
    const parallel = { ...line, id: 'other', geometry: [...line.geometry, { latitude: 59, longitude: 33 }] }
    const g = { ...graph, edges: [line, { ...line, id: 'copy' }, parallel] }
    assert.equal(compareLinks(g, direction(g), '', '', modes).length, 2)
})

test('compares regions linked only through stations outside both outlines', () => {
    const g = {
        regions: graph.regions.slice(0, 2),
        nodes: graph.nodes.map(n => n.id === 'c0' ? { ...n, region_ids: [] } : n),
        edges: [edge('out', 'a0', 'c0', 10), edge('in', 'c0', 'b0', 12)],
    }
    const [forward, reverse] = comparisonDirections(g.regions, getRegionConnections(g, modes))
    const [option] = compareLinks(g, forward, '', '', modes)
    assert.equal(option.distance, 22)
    assert.deepEqual(option.path.map(e => e.id), ['out', 'in'])
    assert.deepEqual(compareLinks(g, reverse, '', '', modes), [])
})
