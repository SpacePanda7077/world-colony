export const TERRAIN = {
    // Share of the whole map. Grass gets whatever is left
    water: 12,
    dirt: 15, // bare patches
    paths: 5, // thin trails

    // How each surface splits into shades. Each row should add up to 100
    grassShades: { light: 30, mid: 40, dark: 30 },
    dirtShades: { light: 30, mid: 40, dark: 30 },
};
