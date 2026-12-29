import { Scene, GameObjects } from "phaser";
import FastNoiseLite from "fastnoise-lite";
import { CHUNK, SCALE, TILE_W, TILE_H, toScreen, toTile } from "./config";
import { TERRAIN } from "./terrain";

// Land shades, lowest first: 0-2 dirt, 3-5 grass (light to dark).
// A higher shade draws its edge over a lower one.

// tileset.png holds groups of 3x4 tiles. Each group is one shade (the key)
// drawn with edges showing the shade below it
const GROUP: Record<number, number> = { 1: 0, 2: 1, 3: 2, 5: 3 };
// Shades with no art of their own borrow a group and swap its colours
const RECOLOR: Record<number, { from: number; colors: string[] }> = {
    0: { from: 1, colors: ["#da8f49", "#b87638", "#97602e"] }, // top, left, right
    4: { from: 5, colors: ["#71ac51", "#5e9242", "#466d31"] },
};

type Cell = [row: number, col: number];
const PLAIN: Cell = [3, 1];
const INNER_BOTTOM: Cell = [3, 2]; // only the tile diagonally below is lower

// Which sides of the top face touch a lower tile
const TOP_LEFT = 1;
const TOP_RIGHT = 2;
const BOTTOM_RIGHT = 4;
const BOTTOM_LEFT = 8;

const tl: Cell = [0, 0];
const tr: Cell = [0, 2];
const bl: Cell = [2, 0];
const br: Cell = [2, 2];
const top: Cell = [0, 1];
const left: Cell = [1, 0];
const right: Cell = [1, 2];
const bottom: Cell = [1, 1];

// Tiles to layer for each combination of sides (the index is the sum).
// Three or four lower sides have no art, and layering leaves only stray
// shadow lines, so those tiles stay plain
const EDGES: Cell[][] = [
    [], // none
    [tl],
    [tr],
    [top], // tl + tr
    [br],
    [tl, br],
    [right], // tr + br
    [], // tl + tr + br
    [bl],
    [left], // tl + bl
    [tr, bl],
    [], // tl + tr + bl
    [bottom], // br + bl
    [], // tl + br + bl
    [], // tr + br + bl
    [], // all four
];

type Chunk = { image: GameObjects.Image; key: string };

export class IsoGround {
    onBuild?: (id: string, cx: number, cy: number) => void;
    onRemove?: (id: string) => void;
    private noise: FastNoiseLite;
    private chunks = new Map<string, Chunk>();
    private bed: HTMLCanvasElement;
    private water: HTMLCanvasElement;
    private blocks: HTMLCanvasElement[];
    private edges = new Map<string, HTMLCanvasElement>();

    private cuts: {
        water: number;
        dirt: number;
        grass: [number, number];
        soil: [number, number];
    };

    constructor(
        private scene: Scene,
        seed: number,
    ) {
        this.noise = new FastNoiseLite(seed);
        this.noise.SetNoiseType(FastNoiseLite.NoiseType.Perlin);
        this.noise.SetFrequency(0.04);
        this.blocks = [0, 1, 2, 3, 4, 5].map((shade) => this.block(shade));
        this.bed = this.diamond("#2a7fa8");
        this.water = this.diamond("rgba(66, 193, 236, 0.5)");
        this.getCuts();
    }

    getCuts() {
        // The value that `percent` of all tiles fall below
        const sample = (value: (x: number, y: number) => number) => {
            const all: number[] = [];
            for (let i = 0; i < 150; i++) {
                for (let j = 0; j < 150; j++) all.push(value(i * 7.3, j * 7.3));
            }
            all.sort((a, b) => a - b);
            return (percent: number) => {
                const i = Math.floor((percent / 100) * all.length);
                return all[Math.max(0, Math.min(all.length - 1, i))];
            };
        };

        const height = sample((x, y) => this.noise.GetNoise(x, y));
        const patch = sample((x, y) => this.patchNoise(x, y));
        const shade = sample((x, y) => this.shadeNoise(x, y));

        const { water, dirt, grassShades, dirtShades } = TERRAIN;
        const land = 100 - water;
        const shades = (s: {
            light: number;
            dark: number;
        }): [number, number] => [shade(s.light), shade(100 - s.dark)];

        this.cuts = {
            water: height(water),
            dirt: patch(100 - (dirt / land) * 100),
            grass: shades(grassShades),
            soil: shades(dirtShades),
        };
    }

    private get source() {
        return this.scene.textures
            .get("iso-grass")
            .getSourceImage() as HTMLImageElement;
    }

    // The 32x32 pixels of one tile in the tileset
    private cell(group: number, [row, col]: Cell) {
        const canvas = document.createElement("canvas");
        canvas.width = TILE_W;
        canvas.height = 32;
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(
            this.source,
            32 + 128 * group + 32 * col,
            2 + 32 * row,
            TILE_W,
            32,
            0,
            0,
            TILE_W,
            32,
        );
        return ctx.getImageData(0, 0, TILE_W, 32);
    }

    private colorAt(image: ImageData, x: number, y: number) {
        const [r, g, b] = image.data.slice((y * TILE_W + x) * 4);
        return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
    }

    // A new canvas with each pixel painted by `color` (null leaves it empty)
    private paint(height: number, color: (i: number) => string | null) {
        const canvas = document.createElement("canvas");
        canvas.width = TILE_W;
        canvas.height = height;
        const ctx = canvas.getContext("2d")!;
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < TILE_W; x++) {
                const fill = color((y * TILE_W + x) * 4);
                if (!fill) continue;
                ctx.fillStyle = fill;
                ctx.fillRect(x, y, 1, 1);
            }
        }
        return canvas;
    }

    // The plain block of one shade
    private block(shade: number) {
        const swap = RECOLOR[shade];
        const art = this.cell(GROUP[swap ? swap.from : shade], PLAIN);
        // Top, left side and right side of the art
        const faces = [
            this.colorAt(art, 16, 8),
            this.colorAt(art, 8, 22),
            this.colorAt(art, 24, 22),
        ];

        return this.paint(32, (i) => {
            if (art.data[i + 3] === 0) return null;
            const x = (i / 4) % TILE_W;
            const y = Math.floor(i / 4 / TILE_W);
            const color = this.colorAt(art, x, y);
            return swap ? swap.colors[faces.indexOf(color)] : color;
        });
    }

    // A flat tile shape filled with one colour
    private diamond(color: string) {
        const art = this.cell(0, PLAIN);
        const middle = this.colorAt(art, 16, 8);
        // The top face is every pixel matching the one in its middle
        return this.paint(TILE_H, (i) =>
            this.colorAt(art, (i / 4) % TILE_W, Math.floor(i / 4 / TILE_W)) ===
                middle && art.data[i + 3] > 0
                ? color
                : null,
        );
    }

    // The edge from one tile of the art, showing the `lower` shade
    private edge(shade: number, lower: number, cell: Cell) {
        const key = `${shade}:${lower}:${cell}`;
        let piece = this.edges.get(key);
        if (piece) return piece;

        const group = GROUP[RECOLOR[shade]?.from ?? shade];
        const art = this.cell(group, cell);
        const plain = this.cell(group, PLAIN);
        const artOwn = this.colorAt(plain, 16, 8);
        const artLower = this.colorAt(this.cell(group, top), 16, 4);
        const own = this.colorAt(this.blockData(shade), 16, 8);
        const other = this.colorAt(this.blockData(lower), 16, 8);
        const rgb = (hex: string) =>
            [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

        piece = this.paint(TILE_H, (i) => {
            const x = (i / 4) % TILE_W;
            const y = Math.floor(i / 4 / TILE_W);
            // Only the top face changes
            if (this.colorAt(plain, x, y) !== artOwn || !art.data[i + 3]) {
                return null;
            }
            const color = this.colorAt(art, x, y);
            if (color === artOwn) return null;
            if (color === artLower) return other;
            // Anything else is the shadow lip: darken our own colour the same
            const [a, base, mine] = [rgb(color), rgb(artOwn), rgb(own)];
            const mixed = mine.map((v, c) => Math.round((v * a[c]) / base[c]));
            return `rgb(${mixed.join(", ")})`;
        });
        this.edges.set(key, piece);
        return piece;
    }

    private blockData(shade: number) {
        return this.blocks[shade]
            .getContext("2d")!
            .getImageData(0, 0, TILE_W, 32);
    }

    // Draw one land tile with its edges
    private drawLand(
        ctx: CanvasRenderingContext2D,
        tx: number,
        ty: number,
        shade: number,
        x: number,
        y: number,
    ) {
        ctx.drawImage(this.blocks[shade], x, y);

        // Water counts as -1 and gets no edge
        const below = (dx: number, dy: number) => {
            const n = this.landColumn(tx + dx, ty + dy);
            return n >= 0 && n < shade ? n : -1;
        };
        const sides = [below(-1, 0), below(0, -1), below(1, 0), below(0, 1)];
        const mask =
            (sides[0] >= 0 ? TOP_LEFT : 0) +
            (sides[1] >= 0 ? TOP_RIGHT : 0) +
            (sides[2] >= 0 ? BOTTOM_RIGHT : 0) +
            (sides[3] >= 0 ? BOTTOM_LEFT : 0);

        const lower = Math.max(...sides);
        for (const cell of EDGES[mask]) {
            ctx.drawImage(this.edge(shade, lower, cell), x, y);
        }

        const corner = below(1, 1);
        if (corner >= 0 && !(mask & (BOTTOM_RIGHT | BOTTOM_LEFT))) {
            ctx.drawImage(this.edge(shade, corner, INNER_BOTTOM), x, y);
        }
    }

    private patchNoise(x: number, y: number) {
        return this.noise.GetNoise(x - 700, y - 700);
    }

    private shadeNoise(x: number, y: number) {
        return this.noise.GetNoise(x * 2 + 900, y * 2);
    }

    isWater(x: number, y: number) {
        return this.noise.GetNoise(x, y) < this.cuts.water;
    }

    // -1 for water
    landColumn(x: number, y: number) {
        if (this.isWater(x, y)) return -1;

        const bare = this.patchNoise(x, y) > this.cuts.dirt;

        const [low, high] = bare ? this.cuts.soil : this.cuts.grass;
        const value = this.shadeNoise(x, y);
        const level = value < low ? 0 : value > high ? 2 : 1; // light to dark

        return (bare ? 0 : 3) + level;
    }

    // A dry spot, in tiles
    findSpawn() {
        let x = 0;
        const dry = (cx: number) =>
            [-1, 0, 1].every((dx) =>
                [-1, 0, 1].every((dy) => !this.isWater(cx + dx, dy)),
            );
        while (!dry(x) && x < 1000) x++;
        return { x: x + 0.5, y: 0.5 };
    }

    // Call every frame
    update() {
        const view = this.scene.cameras.main.worldView;
        const corners = [
            toTile(view.x, view.y),
            toTile(view.right, view.y),
            toTile(view.x, view.bottom),
            toTile(view.right, view.bottom),
        ];
        const range = (values: number[]) => [
            Math.floor(Math.min(...values) / CHUNK),
            Math.floor(Math.max(...values) / CHUNK),
        ];
        const [minX, maxX] = range(corners.map((c) => c.x));
        const [minY, maxY] = range(corners.map((c) => c.y));

        const wanted = new Set<string>();
        const width = CHUNK * (TILE_W / 2) * SCALE;
        const height = CHUNK * (TILE_H / 2) * SCALE;
        const margin = 128;
        let built = false;

        for (let cy = minY; cy <= maxY; cy++) {
            for (let cx = minX; cx <= maxX; cx++) {
                const { x, y } = toScreen(cx * CHUNK, cy * CHUNK);
                // Skip chunks that are off screen
                if (
                    x + width < view.x - margin ||
                    x - width > view.right + margin ||
                    y + height * 2 < view.y - margin ||
                    y > view.bottom + margin + 256
                )
                    continue;

                const id = `${cx},${cy}`;
                wanted.add(id);
                // One new chunk per frame
                if (!built && !this.chunks.has(id)) {
                    this.chunks.set(id, this.build(cx, cy));
                    this.onBuild?.(id, cx, cy);
                    built = true;
                }
            }
        }

        for (const [id, chunk] of this.chunks) {
            if (wanted.has(id)) continue;
            chunk.image.destroy();
            this.scene.textures.remove(chunk.key);
            this.chunks.delete(id);
            this.onRemove?.(id);
        }
    }

    // Paint the whole chunk into one image
    private build(cx: number, cy: number): Chunk {
        const key = `iso-chunk:${cx},${cy}`;
        const texture = this.scene.textures.createCanvas(
            key,
            CHUNK * TILE_W,
            CHUNK * TILE_H + 32,
        )!;
        const ctx = texture.context;

        for (let j = 0; j < CHUNK; j++) {
            for (let i = 0; i < CHUNK; i++) {
                const tx = cx * CHUNK + i;
                const ty = cy * CHUNK + j;
                const x = (i - j + CHUNK - 1) * (TILE_W / 2);
                const y = (i + j) * (TILE_H / 2);

                const col = this.landColumn(tx, ty);
                if (col < 0) {
                    ctx.drawImage(this.bed, x, y + 16);
                    ctx.drawImage(this.water, x, y + 8);
                } else {
                    this.drawLand(ctx, tx, ty, col, x, y);
                }
            }
        }
        texture.refresh();

        const image = this.scene.add
            .image(
                (cx - cy - 1) * CHUNK * (TILE_W / 2) * SCALE,
                (cx + cy) * CHUNK * (TILE_H / 2) * SCALE,
                key,
            )
            .setOrigin(0)
            .setScale(SCALE)
            .setDepth(-1_000_000 + cx + cy);

        return { image, key };
    }
}
