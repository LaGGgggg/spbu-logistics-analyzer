import assert from 'node:assert/strict'
import test from 'node:test'
import { mapLines, selectedPaths } from '../src/lib/mapRoutes.ts'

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
