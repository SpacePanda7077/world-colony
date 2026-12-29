export const TILE_W = 32;
export const TILE_H = 16;
export const CHUNK = 16; // tiles per chunk
export const SCALE = 2;
export const UNIT = 32; // physics units per tile

const HW = (TILE_W / 2) * SCALE;
const HH = (TILE_H / 2) * SCALE;

export const toScreen = (tx: number, ty: number) => ({
    x: (tx - ty) * HW,
    y: (tx + ty) * HH,
});

export const toTile = (x: number, y: number) => ({
    x: (x / HW + y / HH) / 2,
    y: (y / HH - x / HW) / 2,
});
