export const TERRAIN = {
    // Share of the whole map. Grass gets whatever is left
    water: 12,
    dirt: 25, // bare patches

    // How each surface splits into shades. Each row should add up to 100
    grassShades: { light: 30, mid: 40, dark: 30 },
    dirtShades: { light: 30, mid: 40, dark: 30 },
};

export const WATER = {
    level: 14, // pixels the water sits below the land
    tide: 4, // how far the waterline moves up and down
    foam: 0.13, // foam width, in tiles
};

export type WaterQuality = "high" | "medium" | "low" | "off";

// pixel: screen pixels per water pixel (bigger is faster). fps: how often the
// water is redrawn. detail: which effects the shader runs
export const WATER_QUALITY = {
    high: { pixel: 2, fps: 60, detail: 2 },
    medium: { pixel: 2, fps: 30, detail: 1 },
    low: { pixel: 4, fps: 15, detail: 0 },
    off: null, // one flat colour, no shader
};

// Chance of a tree on each spot, in percent (0 = none, 100 = every spot)
export const TREES = {
    grass: { light: 30, mid: 50, dark: 75 },
    dirt: { light: 0, mid: 0, dark: 3 },
};

// How trees look, so they stand apart from bushes and grass.
// 1 leaves a value as it is; rim 1 means no darker edge
export const TREE_LOOK = {
    scale: 1.75,
    saturation: 2.5,
    contrast: 1.15,
    brightness: 1.05,
    rim: 1, // how bright the pixels round the outside are
};

// Same for bushes. "edge" is the chance where two shades meet
export const BUSHES = {
    grass: { light: 6, mid: 10, dark: 18 },
    dirt: { light: 0, mid: 0, dark: 4 },
    edge: 40,
};

// Small tufts of grass. These are tried on every tile
export const TUFTS = {
    grass: { light: 12, mid: 18, dark: 25 },
    dirt: { light: 0, mid: 0, dark: 0 },
    edge: 45,
};
export const DRY_GRASS_CHANCE = {
    grass: { light: 0, mid: 0, dark: 0 },
    dirt: { light: 4, mid: 5, dark: 8 },
};

// Mossy rocks sit on grass, brown rocks on dirt
export const MOSSY_ROCKS = {
    grass: { light: 12, mid: 10, dark: 8 },
    dirt: { light: 0, mid: 0, dark: 0 },
};
export const BROWN_ROCKS = {
    grass: { light: 0, mid: 0, dark: 0 },
    dirt: { light: 18, mid: 18, dark: 18 },
};
