import assert from 'node:assert/strict'
import test from 'node:test'
import { compareRoutes, facilityCodes, getRouteLegs, searchTerminals } from '../src/lib/routePlanner.ts'
import { findShortestRoute, findShortestRouteBetween } from '../src/lib/route.ts'
import { starterGraph } from '../src/lib/starterScenarios.ts'
import { routeGeometry } from '../src/lib/mapRoutes.ts'

const terminals = [
    { id: 'a', name: 'Озёрная', external_ids: [{ namespace: 'esr', value: '001234' }] },
    { id: 'b', name: 'Озёрная', external_ids: [
        { namespace: 'unlocode', value: 'RUABC' }, { namespace: 'osm_node', value: '98765' },
    ] },
    { id: 'c', name: 'Причал', external_ids: null },
]

for (const [title, query, other, ids] of [
    ['normalizes case, whitespace and ё', '  ОЗЕРНАЯ ', null, ['a', 'b']],
    ['distinguishes namesakes by ESR with leading zeros', 'ЕСР 001234', null, ['a']],
    ['accepts partial UN/LOCODE', 'ruab', null, ['b']],
    ['excludes the opposite endpoint', 'озёр', 'a', ['b']],
    ['finds a terminal without codes', 'ичал', null, ['c']],
    ['does not expose internal OSM IDs', '98765', null, []],
    ['does not suggest terminals for blanks', '   ', null, []],
    ['does not invent a match', 'RUXYZ', null, []],
]) {
    test('terminal search: ' + title, () => {
        assert.deepEqual(searchTerminals(terminals, query, other).map(n => n.id), ids)
    })
}

test('terminal card displays both public codes without internal identifiers', () => {
    const external_ids = terminals.flatMap(node => node.external_ids ?? [])
    assert.deepEqual(facilityCodes({ external_ids }), ['ЕСР 001234', 'UN/LOCODE RUABC'])
})

test('suggestions are limited after excluding the opposite endpoint', () => {
    const nodes = Array.from({ length: 10 }, (_, i) => ({ id: String(i), name: 'Порт ' + i }))
    assert.deepEqual(searchTerminals(nodes, 'порт', '0').map(n => n.id), ['1', '2', '3', '4', '5', '6', '7', '8'])
})

// Expected kilometres for each ordered pair. null means that no route exists.
for (const [start, end, network, rail, water] of [
    ['coastal', 'inland', 163, 175, 168],
    ['inland', 'coastal', 175, 175, null],
    ['coastal', 'transfer', 110, 228, 110],
    ['transfer', 'coastal', 228, 228, null],
    ['transfer', 'inland', 53, 53, 58],
    ['inland', 'transfer', 53, 53, null],
]) {
    for (const [profile, expected] of Object.entries({ network, rail, water })) {
        test(`plan: ${start} → ${end} (${profile})`, () => {
            const { route } = compareRoutes(starterGraph, start, end).find(o => o.id === profile)
            if (expected === null) return assert.equal(route, null)
            assert.equal(route.distanceKm, expected)
            assert.equal(route.nodeIds[0], start)
            assert.equal(route.nodeIds.at(-1), end)
            assert.equal(route.segments.length, route.nodeIds.length - 1)
            assert.equal(route.segments.reduce((sum, s) => sum + s.distanceKm, 0), expected)
            route.segments.forEach((s, i) => {
                const edge = starterGraph.edges.find(e => e.id === s.edgeId)
                const forward = edge.from_node_id === s.fromNodeId && edge.to_node_id === s.toNodeId
                const reverse = edge.from_node_id === s.toNodeId && edge.to_node_id === s.fromNodeId
                assert.ok(forward || (!edge.directed && reverse), 'illegal traversal of ' + edge.id)
                assert.equal(edge.mode, s.mode)
                assert.equal(edge.distance_km, s.distanceKm)
                assert.equal(s.fromNodeId, route.nodeIds[i])
                assert.equal(s.toNodeId, route.nodeIds[i + 1])
                if (profile === 'rail') assert.equal(s.mode, 'rail')
                if (profile === 'water') assert.ok(['sea', 'river'].includes(s.mode))
            })
        })
    }
}

test('the mixed trip changes from ship to train at the port', () => {
    const [best, rail, water] = compareRoutes(starterGraph, 'coastal', 'inland')
    assert.deepEqual(getRouteLegs(best.route), [
        { fromNodeId: 'coastal', toNodeId: 'transfer', mode: 'sea', distanceKm: 110 },
        { fromNodeId: 'transfer', toNodeId: 'inland', mode: 'rail', distanceKm: 53 },
    ])
    assert.equal(getRouteLegs(rail.route).length, 1)
    assert.deepEqual(getRouteLegs(water.route).map(l => l.mode), ['sea', 'river'])
})

test('the rail detour is one leg even with an intermediate stop', () => {
    const [, rail] = compareRoutes(starterGraph, 'coastal', 'transfer')
    assert.deepEqual(getRouteLegs(rail.route), [
        { fromNodeId: 'coastal', toNodeId: 'transfer', mode: 'rail', distanceKm: 228 },
    ])
    assert.equal(rail.route.segments[0].distanceKm, 175)
})

test('return trip reverses track geometry without altering the graph', () => {
    const graph = structuredClone(starterGraph)
    const [best] = compareRoutes(graph, 'inland', 'coastal')
    const [line] = routeGeometry(graph.edges, best.route)
    assert.deepEqual(line.geometry, graph.edges.find(e => e.id === 'sample-rail').geometry.toReversed())
    assert.deepEqual(graph, starterGraph)
})

test('excluding a transfer port leaves the rail alternative', () => {
    const graph = {
        ...starterGraph,
        nodes: starterGraph.nodes.filter(n => n.id !== 'transfer'),
        edges: starterGraph.edges.filter(e => e.from_node_id !== 'transfer' && e.to_node_id !== 'transfer'),
    }
    assert.deepEqual(compareRoutes(graph, 'coastal', 'inland').map(o => o.route?.distanceKm ?? null),
        [175, 175, null])
})

test('an isolated destination stays unreachable in all profiles', () => {
    const graph = { ...starterGraph, edges: starterGraph.edges.filter(e => e.to_node_id !== 'inland') }
    assert.deepEqual(compareRoutes(graph, 'coastal', 'inland').map(o => o.route), [null, null, null])
})

test('the closest available start wins across multiple terminals', () => {
    const route = findShortestRouteBetween(starterGraph, ['missing', 'coastal', 'transfer'], ['inland'])
    assert.deepEqual(route.nodeIds, ['transfer', 'inland'])
    assert.equal(route.distanceKm, 53)
})

test('only an existing terminal has a zero-length route to itself', () => {
    assert.equal(findShortestRoute(starterGraph, 'missing', 'missing'), null)
    assert.deepEqual(findShortestRoute(starterGraph, 'inland', 'inland'),
        { nodeIds: ['inland'], segments: [], distanceKm: 0 })
})

for (const distance_km of [-1, NaN, Infinity]) {
    test('invalid distance cannot replace a real route: ' + distance_km, () => {
        const bad = { ...starterGraph.edges[0], id: 'bad', distance_km }
        const graph = { ...starterGraph, edges: [bad, ...starterGraph.edges] }
        assert.equal(findShortestRoute(graph, 'coastal', 'inland').distanceKm, 163)
    })
}
