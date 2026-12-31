import { Scene, GameObjects } from "phaser";
import FastNoiseLite from "fastnoise-lite";
import { CHUNK, SCALE, TILE_W, TILE_H, toScreen, toTile } from "./config";
import { TERRAIN } from "./terrain";

// Land, lowest first: 0-2 is bare dirt, 3-5 is dirt with grass on it, each
// light to dark. A darker dirt draws its edge over a lighter one.

// tileset.png: three dirt blocks, each with its grass above it
const BLOCK_Y = 81;
const GRASS_Y = 49;
const GRASS_RISE = 16; // how far grass sticks up above its tile

// edges.png only gives the edge shapes, which are recoloured to match. It
// holds groups of 3x4 tiles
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

const BUDGET = 4; // ms per frame spent making chunks
const AHEAD = 384; // pixels past the screen that chunks are made
const JUMP = 600; // camera movement in one frame that counts as teleporting

type Chunk = {
    cx: number;
    cy: number;
    key: string;
    image?: GameObjects.Image;
    top?: GameObjects.Image; // the layer for paving
    job?: Generator<void, void>; // still being made
};

export class IsoGround {
    onBuild: ((id: string, cx: number, cy: number) => void)[] = [];
    onRemove: ((id: string) => void)[] = [];
    // True where something is built, or within `margin` tiles of it
    cleared = (_x: number, _y: number, _margin: number) => false;
    // Draws anything that lies flat on a land tile, such as paving
    // It gets its own layer over all the ground, made only if asked for
    overlay = (
        _layer: () => CanvasRenderingContext2D,
        _tx: number,
        _ty: number,
        _x: number,
        _y: number,
    ) => {};
    private noise: FastNoiseLite;
    private chunks = new Map<string, Chunk>();
    private last = { x: Infinity, y: Infinity }; // camera, last frame
    // Land colours already worked out, as they are asked for over and over
    private columns = new Map<string, number>();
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

    private image(key: string) {
        return this.scene.textures
            .get(key)
            .getSourceImage() as HTMLImageElement;
    }

    // The 32x32 pixels of one tile in edges.png
    private cell(group: number, [row, col]: Cell) {
        const canvas = document.createElement("canvas");
        canvas.width = TILE_W;
        canvas.height = 32;
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(
            this.image("iso-edges"),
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

    // The top colour of one of the dirt blocks
    private dirtColor(shade: number) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        const x = 64 + TILE_W * shade + 16;
        ctx.drawImage(
            this.image("iso-grass"),
            x,
            BLOCK_Y + 8,
            1,
            1,
            0,
            0,
            1,
            1,
        );
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        return `rgb(${r}, ${g}, ${b})`;
    }

    // The edge shape from one tile of the art, in the `lower` dirt colour
    private edge(shade: number, lower: number, cell: Cell) {
        const key = `${shade}:${lower}:${cell}`;
        let piece = this.edges.get(key);
        if (piece) return piece;

        const group = shade - 1;
        const art = this.cell(group, cell).data;
        const plain = this.cell(group, PLAIN).data;
        // A pixel that is certainly the lower colour in the art
        const sample = this.cell(group, top).data;
        const at = (4 * TILE_W + 16) * 4;
        const middle = (8 * TILE_W + 16) * 4;
        const same = (
            a: Uint8ClampedArray,
            i: number,
            b: Uint8ClampedArray,
            j: number,
        ) => [0, 1, 2, 3].every((c) => a[i + c] === b[j + c]);

        piece = document.createElement("canvas");
        piece.width = TILE_W;
        piece.height = TILE_H;
        const ctx = piece.getContext("2d")!;
        ctx.fillStyle = this.dirtColor(lower);
        for (let y = 0; y < TILE_H; y++) {
            for (let x = 0; x < TILE_W; x++) {
                const i = (y * TILE_W + x) * 4;
                // Only the top face changes
                if (same(plain, i, plain, middle) && same(art, i, sample, at)) {
                    ctx.fillRect(x, y, 1, 1);
                }
            }
        }
        this.edges.set(key, piece);
        return piece;
    }

    // Draw one land tile: dirt, its edges, then any grass
    private drawLand(
        ctx: CanvasRenderingContext2D,
        tx: number,
        ty: number,
        column: number,
        x: number,
        y: number,
    ) {
        const shade = column % 3;
        const sheet = this.image("iso-grass");
        const from = 64 + TILE_W * shade;
        ctx.drawImage(sheet, from, BLOCK_Y, TILE_W, 32, x, y, TILE_W, 32);

        // Water counts as -1 and gets no edge
        const below = (dx: number, dy: number) => {
            const n = this.landColumn(tx + dx, ty + dy);
            return n >= 0 && n % 3 < shade ? n % 3 : -1;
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

        if (column >= 3) this.drawGrass(ctx, tx, ty, from, x, y);
    }

    // Mirrored and nudged differently on each tile, so no grid shows
    private drawGrass(
        ctx: CanvasRenderingContext2D,
        tx: number,
        ty: number,
        from: number,
        x: number,
        y: number,
    ) {
        let n = Math.imul(tx, 374761393) ^ Math.imul(ty, 668265263);
        n = Math.imul(n ^ (n >>> 13), 1103515245) >>> 8;
        const flip = n & 1 ? -1 : 1;
        const nudgeX = ((n >> 1) % 7) - 3; // -3 to 3 art pixels
        const nudgeY = ((n >> 5) % 5) - 2; // -2 to 2

        ctx.save();
        ctx.translate(x + TILE_W / 2 + nudgeX, y - GRASS_RISE + nudgeY);
        ctx.scale(flip, 1);
        ctx.drawImage(
            this.image("iso-grass"),
            from,
            GRASS_Y,
            TILE_W,
            32,
            -TILE_W / 2,
            0,
            TILE_W,
            32,
        );
        ctx.restore();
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
        const id = `${x},${y}`;
        let column = this.columns.get(id);
        if (column === undefined) {
            if (this.columns.size > 60_000) this.columns.clear();
            column = this.findColumn(x, y);
            this.columns.set(id, column);
        }
        return column;
    }

    // Like landColumn, but not remembered. For looking far afield
    sample(x: number, y: number) {
        return this.columns.get(`${x},${y}`) ?? this.findColumn(x, y);
    }

    private findColumn(x: number, y: number) {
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

    // Call every frame. New chunks are made a little at a time, so no single
    // frame has to do a whole one
    update() {
        const view = this.scene.cameras.main.worldView;
        // At the start, or after a jump, there is nothing to show yet
        const jumped =
            Math.hypot(view.centerX - this.last.x, view.centerY - this.last.y) >
            JUMP;
        this.last = { x: view.centerX, y: view.centerY };

        for (const [id, chunk] of this.chunks) {
            // Kept a while longer than it takes to ask for one
            if (this.within(chunk.cx, chunk.cy, AHEAD + 300)) continue;
            chunk.image?.destroy();
            chunk.top?.destroy();
            for (const key of [chunk.key, `${chunk.key}:top`]) {
                if (this.scene.textures.exists(key)) {
                    this.scene.textures.remove(key);
                }
            }
            this.chunks.delete(id);
            this.onRemove.forEach((remove) => remove(id));
        }

        const corners = [
            toTile(view.x - AHEAD, view.y - AHEAD),
            toTile(view.right + AHEAD, view.y - AHEAD),
            toTile(view.x - AHEAD, view.bottom + AHEAD),
            toTile(view.right + AHEAD, view.bottom + AHEAD),
        ];
        const range = (values: number[]) => [
            Math.floor(Math.min(...values) / CHUNK),
            Math.floor(Math.max(...values) / CHUNK),
        ];
        const [minX, maxX] = range(corners.map((c) => c.x));
        const [minY, maxY] = range(corners.map((c) => c.y));
        for (let cy = minY; cy <= maxY; cy++) {
            for (let cx = minX; cx <= maxX; cx++) {
                const id = `${cx},${cy}`;
                if (this.chunks.has(id) || !this.within(cx, cy, AHEAD)) {
                    continue;
                }
                const chunk: Chunk = { cx, cy, key: `iso-chunk:${id}` };
                chunk.job = this.build(id, chunk);
                this.chunks.set(id, chunk);
            }
        }

        // Nearest first
        const middle = toTile(view.centerX, view.centerY);
        const distance = (c: Chunk) =>
            Math.hypot(
                (c.cx + 0.5) * CHUNK - middle.x,
                (c.cy + 0.5) * CHUNK - middle.y,
            );
        const waiting = [...this.chunks.values()]
            .filter((chunk) => chunk.job)
            .sort((a, b) => distance(a) - distance(b));

        const until = jumped ? Infinity : performance.now() + BUDGET;
        for (const chunk of waiting) {
            while (chunk.job) {
                if (chunk.job.next().done) chunk.job = undefined;
                if (performance.now() >= until) return;
            }
        }
    }

    // Is any of this chunk within `margin` pixels of the screen?
    private within(cx: number, cy: number, margin: number) {
        const view = this.scene.cameras.main.worldView;
        const width = CHUNK * (TILE_W / 2) * SCALE;
        const height = CHUNK * (TILE_H / 2) * SCALE;
        const { x, y } = toScreen(cx * CHUNK, cy * CHUNK);
        return !(
            x + width < view.x - margin ||
            x - width > view.right + margin ||
            y + height * 2 < view.y - margin ||
            y > view.bottom + margin + 256
        );
    }

    // Paint the whole chunk into one image, pausing between small pieces
    private *build(id: string, chunk: Chunk): Generator<void, void> {
        const { cx, cy, key } = chunk;
        const canvas = (name: string) =>
            this.scene.textures.createCanvas(
                name,
                CHUNK * TILE_W,
                CHUNK * TILE_H + 32 + GRASS_RISE,
            )!;
        const texture = canvas(key);
        const ctx = texture.context;
        let paving: ReturnType<typeof canvas> | undefined;
        const layer = () => (paving ??= canvas(`${key}:top`)).context;
        const each = function* (
            draw: (tx: number, ty: number, x: number, y: number) => void,
        ) {
            for (let j = 0; j < CHUNK; j++) {
                for (let i = 0; i < CHUNK; i++) {
                    const x = (i - j + CHUNK - 1) * (TILE_W / 2);
                    const y = (i + j) * (TILE_H / 2) + GRASS_RISE;
                    draw(cx * CHUNK + i, cy * CHUNK + j, x, y);
                }
                yield;
            }
        };

        yield* each((tx, ty, x, y) => {
            const col = this.landColumn(tx, ty);
            // Water is left empty for IsoWater to fill
            if (col >= 0) this.drawLand(ctx, tx, ty, col, x, y);
        });
        yield* each((tx, ty, x, y) => this.overlay(layer, tx, ty, x, y));

        const show = (name: string, depth: number) =>
            this.scene.add
                .image(
                    (cx - cy - 1) * CHUNK * (TILE_W / 2) * SCALE,
                    ((cx + cy) * CHUNK * (TILE_H / 2) - GRASS_RISE) * SCALE,
                    name,
                )
                .setOrigin(0)
                .setScale(SCALE)
                .setDepth(depth);
        texture.refresh();
        chunk.image = show(key, -1_000_000 + cx + cy);
        if (paving) {
            paving.refresh();
            // Over every chunk's grass, so none of it pokes through
            chunk.top = show(`${key}:top`, -800_000);
        }
        yield;

        // Then whatever grows on it, one kind at a time
        for (const build of this.onBuild) {
            build(id, cx, cy);
            yield;
        }
    }
}
