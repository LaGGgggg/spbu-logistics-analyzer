import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { normalizeArea } from '../src/lib/geo.ts'
import { buildSelection, localRegion, toggleRegion } from '../src/lib/localRegion.ts'

const khmao = { id: 'khmao', name: 'Ханты-Мансийский автономный округ — Югра', geometry: { type: 'MultiPolygon' } }

test('regional aliases use the local outline, but the city still uses geocoding', () => {
    for (const query of ['ХМАО', 'ХМАО — Югра', 'Югра', 'Ханты-Мансийский АО', 'Ханты-Мансийский автономный округ', khmao.name]) {
        assert.deepEqual(localRegion(query, [khmao]), { ...khmao, buildId: khmao.id })
    }
    assert.equal(localRegion('Ханты-Мансийск', [khmao]), undefined)
})

test('map clicks match the offline source bounds exactly', () => {
    const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
    const { features } = read('../public/regions.geojson')
    const bounds = (id) => normalizeArea(features.find((feature) => feature.id === id).geometry).bounds
    const { regions } = read('../../backend/main/configs/sources.json')
    assert.deepEqual(bounds(53), regions.khmao.bounds)
    assert.deepEqual(bounds(27), regions.tyumen.bounds)
    assert.deepEqual(bounds(82), regions.komi.bounds)
    const rail = read('../../backend/main/configs/data/transport/rail/regions.json')
    for (const [name, expected] of Object.entries(rail)) {
        assert.deepEqual(bounds(Number(name.slice(4))), expected, name)
    }
})

test('multi-selection preserves every map and preset ID, never a geocoder ID', () => {
    const bounds = { west: 27, south: 51, east: 114, north: 82 }
    const ps = { id: '2', buildId: 'map-2' }
    const kr = { id: '47', buildId: 'map-47' }
    assert.deepEqual(buildSelection([ps, kr], bounds), { region_ids: ['map-2', 'map-47'] })
    assert.deepEqual(buildSelection([ps, kr, { buildId: 'khmao' }], bounds), { region_ids: ['map-2', 'map-47', 'khmao'] })
    assert.deepEqual(buildSelection([ps, { id: '12345' }], bounds), { bounds })
    assert.deepEqual(buildSelection([ps], bounds), { bounds })
})

test('server map catalog matches the map controls', () => {
    const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
    const regions = read('../../backend/main/configs/data/transport/map-regions.json')
    for (const { id, geometry } of read('../public/regions.geojson').features) {
        const entry = regions.find(r => r.id === `map-${id}`)
        assert.deepEqual(entry.bounds, normalizeArea(geometry).bounds, entry.id)
    }
})

test('map picker toggles independent regions and keeps the original selection on cancel', () => {
    const ps = { id: '2', name: 'Псковская область', buildId: 'map-2' }
    const kr = { id: '47', name: 'Красноярский край', buildId: 'map-47' }
    const ugra = { id: '53', name: khmao.name, buildId: 'map-53' }
    const original = toggleRegion(toggleRegion([], kr), ps)
    const draft = toggleRegion(original, ugra)
    assert.deepEqual(draft, [kr, ps, ugra])
    const remaining = toggleRegion(draft, { ...ps })
    assert.deepEqual(remaining, [kr, ugra])
    assert.deepEqual(buildSelection(remaining, {}), { region_ids: ['map-47', 'map-53'] })
    assert.deepEqual(original, [kr, ps])
})

test('clicking a selected preset on the map removes it even if the map uses another ID', () => {
    const preset = localRegion('Югра', [khmao])
    const polygon = { id: '53', name: khmao.name, buildId: 'map-53' }
    assert.deepEqual(toggleRegion([preset], polygon), [])
})
