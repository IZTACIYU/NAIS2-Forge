import assert from 'node:assert/strict'
import { getInpaintingBrushGeometry } from '../src/lib/inpainting-brush.ts'

const sizes = [15, 20, 30, 35]
const geometries = sizes.map(getInpaintingBrushGeometry)

assert.deepEqual(geometries.map(({ pixelSize }) => pixelSize), [16, 24, 32, 40])
assert.ok(geometries.every(({ pixelSize, cellCount }) => pixelSize === cellCount * 8))
assert.ok(geometries.every((geometry, index) => index === 0 || geometry.pixelSize > geometries[index - 1].pixelSize))

console.log('Inpainting brush sizes increase consistently at the reported slider values.')
