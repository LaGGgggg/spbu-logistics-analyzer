import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { normalizeArea } from '../src/lib/geo.ts'
import { localRegion } from '../src/lib/localRegion.ts'

const khmao = { id: 'khmao', name: 'Ханты-Мансийский автономный округ — Югра', geometry: { type: 'MultiPolygon' } }

test('regional aliases use the local outline, but the city still uses geocoding', () => {
    for (const query of ['ХМАО', 'ХМАО — Югра', 'Югра', 'Ханты-Мансийский АО', 'Ханты-Мансийский автономный округ', khmao.name]) {
        assert.deepEqual(localRegion(query, [khmao]), khmao)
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
