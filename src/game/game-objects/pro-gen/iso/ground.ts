import { Scene, GameObjects } from "phaser";
import FastNoiseLite from "fastnoise-lite";
import { CHUNK, SCALE, TILE_W, TILE_H, toScreen, toTile } from "./config";
import { TERRAIN } from "./terrain";

// Position in tileset.png: column 0-2 dirt, 3-5 grass (light to dark)
const column = (i: number) => 32 + 32 * i;
const FULL_Y = 209; // full blocks, 32px tall
const FLAT_Y = 161; // flat diamonds, 16px tall

type Chunk = { image: GameObjects.Image; key: string };

export class IsoGround {
    private noise: FastNoiseLite;
    private chunks = new Map<string, Chunk>();
    private bed: HTMLCanvasElement;
    private water: HTMLCanvasElement;

    private cuts: {
        water: number;
        path: number;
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
        const trail = sample((x, y) => Math.abs(this.pathNoise(x, y)));
        const patch = sample((x, y) => this.patchNoise(x, y));
        const shade = sample((x, y) => this.shadeNoise(x, y));

        const { water, dirt, paths, grassShades, dirtShades } = TERRAIN;
        const land = 100 - water;
        const shades = (s: {
            light: number;
            dark: number;
        }): [number, number] => [shade(s.light), shade(100 - s.dark)];

        this.cuts = {
            water: height(water),
            path: trail((paths / land) * 100),
            dirt: patch(100 - (dirt / (land - paths)) * 100),
            grass: shades(grassShades),
            soil: shades(dirtShades),
        };
    }

    private get source() {
        return this.scene.textures
            .get("iso-grass")
            .getSourceImage() as HTMLImageElement;
    }

    // A flat tile shape filled with one colour
    private diamond(color: string) {
        const canvas = document.createElement("canvas");
        canvas.width = TILE_W;
        canvas.height = TILE_H;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(
            this.source,
            column(0),
            FLAT_Y,
            TILE_W,
            TILE_H,
            0,
            0,
            TILE_W,
            TILE_H,
        );
        ctx.globalCompositeOperation = "source-in";
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, TILE_W, TILE_H);
        return canvas;
    }

    private pathNoise(x: number, y: number) {
        return this.noise.GetNoise(x + 500, y + 500);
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

    private landColumn(x: number, y: number) {
        const bare =
            Math.abs(this.pathNoise(x, y)) < this.cuts.path ||
            this.patchNoise(x, y) > this.cuts.dirt;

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
                    y > view.bottom + margin
                )
                    continue;

                const id = `${cx},${cy}`;
                wanted.add(id);
                // One new chunk per frame
                if (!built && !this.chunks.has(id)) {
                    this.chunks.set(id, this.build(cx, cy));
                    built = true;
                }
            }
        }

        for (const [id, chunk] of this.chunks) {
            if (wanted.has(id)) continue;
            chunk.image.destroy();
            this.scene.textures.remove(chunk.key);
            this.chunks.delete(id);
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

                if (this.isWater(tx, ty)) {
                    ctx.drawImage(this.bed, x, y + 16);
                    ctx.drawImage(this.water, x, y + 8);
                } else {
                    ctx.drawImage(
                        this.source,
                        column(this.landColumn(tx, ty)),
                        FULL_Y,
                        TILE_W,
                        32,
                        x,
                        y,
                        TILE_W,
                        32,
                    );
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
