export const INPAINTING_GRID_SIZE = 8

export function getInpaintingBrushGeometry(size: number) {
    const cellCount = Math.max(1, Math.ceil(size / INPAINTING_GRID_SIZE))
    const startOffset = -Math.floor(cellCount / 2)

    return {
        cellCount,
        startOffset,
        centerOffset: startOffset + (cellCount - 1) / 2,
        pixelSize: cellCount * INPAINTING_GRID_SIZE,
    }
}
