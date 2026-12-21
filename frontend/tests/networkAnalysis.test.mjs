import test from 'node:test'
import assert from 'node:assert/strict'
import { computeTopology, uniqueConnections } from '../src/lib/connections.ts'
import { rankMetrics, metricDisplayValue } from '../src/lib/metrics.ts'
import { regionMembership, getRegionConnections, presetGeometry } from '../src/lib/regionConnections.ts'
import { normalizeArea, unionBounds } from '../src/lib/geo.ts'
import { buildSelection, toggleRegion } from '../src/lib/localRegion.ts'
import { starterGraph } from '../src/lib/starterScenarios.ts'

const track = starterGraph.edges.find(e => e.id === 'sample-rail')
const sea = starterGraph.edges.find(e => e.mode === 'sea')
const river = starterGraph.edges.find(e => e.mode === 'river')
const nodes = starterGraph.nodes

for (const [title, graph, componentCount, density] of [
    ['empty selection', { nodes: [], edges: [] }, 0, null],
    ['single terminal', { nodes: nodes.slice(0, 1), edges: [] }, 1, null],
    ['three isolated terminals', { nodes, edges: [] }, 3, 0],
    ['one two-way track and isolated port', { nodes, edges: [track] }, 2, 2 / 6],
    ['one-way link counts once', { nodes, edges: [sea] }, 2, 1 / 6],
    ['one-way water corridor forms one weak component', { nodes, edges: [river, sea] }, 1, 2 / 6],
    ['parallel modes do not inflate density', starterGraph, 1, 5 / 6],
    ['removing the only link splits the water corridor', { nodes, edges: [river] }, 2, 1 / 6],
]) {
    test('topology: ' + title, () => {
        assert.deepEqual(computeTopology(graph), { componentCount, density })
    })
}

test('connection lengths count the shortest track once and keep a parallel river', () => {
    const back = { ...river, id: 'back', from_node_id: 'inland', to_node_id: 'transfer', distance_km: 61 }
    const rail = starterGraph.edges.find(e => e.id === 'sample-transfer-rail')
    assert.deepEqual(uniqueConnections([back, rail, river]), [river, rail])
})

const metrics = {
    power_load: [{ node_id: 'port', degree: 2 }, { node_id: 'station', degree: 1 }],
    page_rank: { station: 0.2, port: 0.4, pier: 0.4 },
    betweenness: { station: 0, port: 0, pier: 0 },
    closeness: {},
}

test('equal leaders share first place and the next node is third', () => {
    const { pagerank } = rankMetrics(metrics)
    assert.equal(pagerank.total, 3)
    assert.equal(pagerank.byNode.get('port').rank, 1)
    assert.equal(pagerank.byNode.get('pier').rank, 1)
    assert.deepEqual(pagerank.byNode.get('station'), { raw: 0.2, value: 0.5, rank: 3 })
})

test('the card displays absolute degree and relative centrality', () => {
    const { degree, pagerank } = rankMetrics(metrics)
    assert.equal(metricDisplayValue('degree', degree.byNode.get('port')), 2)
    assert.equal(metricDisplayValue('pagerank', pagerank.byNode.get('station')), 0.5)
})

test('zero betweenness does not produce NaN in the ranking', () => {
    const { betweenness } = rankMetrics(metrics)
    assert.equal(betweenness.total, 3)
    for (const value of betweenness.byNode.values()) assert.deepEqual(value, { raw: 0, rank: 1, value: 0 })
})

test('unavailable exact metrics do not produce a fictitious ranking', () => {
    assert.deepEqual(rankMetrics(metrics).closeness, { total: 0, byNode: new Map() })
})

const regions = [
    { id: 'a', name: 'Запад', buildId: 'west', bounds: { west: 28, east: 30, south: 59, north: 61 } },
    { id: 'b', name: 'Восток', buildId: 'east', bounds: { west: 30, east: 32, south: 58, north: 60 } },
]
const bounds = { west: 28, east: 32, south: 58, north: 61 }

test('a joint selection includes all extremes of the regional outlines', () => {
    assert.deepEqual(unionBounds(regions.map(r => r.bounds)), bounds)
    assert.deepEqual(normalizeArea(presetGeometry(regions)).bounds, bounds)
})

test('removing a region drops its bounds and switches to an area request', () => {
    const remaining = toggleRegion(regions, regions[1])
    const selected = normalizeArea(presetGeometry(remaining))
    assert.deepEqual(buildSelection(remaining, selected.bounds), { bounds: regions[0].bounds })
    assert.deepEqual(regions.map(r => r.id), ['a', 'b'])
})

test('an actual outline takes precedence over the bounding rectangle', () => {
    const polygon = [[[28, 59], [30, 59], [29, 61], [28, 59]]]
    const west = { ...regions[0], geometry: { type: 'MultiPolygon', coordinates: [polygon] } }
    const selection = [west, regions[1]]
    const geometry = presetGeometry(selection)
    assert.deepEqual(geometry.coordinates[0], polygon)
    assert.deepEqual(geometry.coordinates[1][0], [[30, 58], [32, 58], [32, 60], [30, 60], [30, 58]])
    assert.deepEqual(buildSelection(selection, normalizeArea(geometry).bounds), { region_ids: ['west', 'east'] })
})

const border = { longitude: 30, latitude: 60 }
test('a border point belongs to both rectangles when no outline membership is supplied', () => {
    const graph = { regions, nodes: [{ id: 'p', coordinates: border }] }
    assert.deepEqual(regionMembership(graph).get('p'), new Set(['a', 'b']))
})

test('explicit empty membership keeps a transit node outside both regions', () => {
    const graph = { regions, nodes: [{ id: 'p', coordinates: border, region_ids: [] }] }
    assert.deepEqual(regionMembership(graph).get('p'), new Set())
})

test('a terminal shared by both regions does not create a false crossing', () => {
    const graph = { regions, edges: [track], nodes: [
        { id: 'coastal', coordinates: border, region_ids: ['a', 'b'] },
        { id: 'inland', coordinates: border, region_ids: ['b'] },
    ] }
    assert.deepEqual(getRegionConnections(graph, new Set(['rail'])), [])
})
