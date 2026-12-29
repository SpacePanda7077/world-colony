export const TERRAIN = {
    // Share of the whole map. Grass gets whatever is left
    water: 12,
    dirt: 15, // bare patches

    // How each surface splits into shades. Each row should add up to 100
    grassShades: { light: 30, mid: 40, dark: 30 },
    dirtShades: { light: 30, mid: 40, dark: 30 },
};

// Chance of a tree on each spot, in percent (0 = none, 100 = every spot)
export const TREES = {
    grass: { light: 30, mid: 50, dark: 75 },
    dirt: { light: 0, mid: 0, dark: 3 },
};
