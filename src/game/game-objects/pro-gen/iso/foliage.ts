import { Scene, GameObjects } from "phaser";
import { Collider, ColliderDesc, World } from "@dimforge/rapier2d-compat";
import { CHUNK, toScreen, toTile } from "./config";
import { IsoGround } from "./ground";
import { TREE_FRAMES } from "./tree-frames";
import { BUSH_FRAMES } from "./bush-frames";
import {
    TREES,
    TREE_LOOK,
    BUSHES,
    MOSSY_ROCKS,
    BROWN_ROCKS,
    TUFTS as GRASS,
    DRY_GRASS_CHANCE as DRY,
} from "./terrain";
import { splitRocks } from "./rock-frames";
import { Look, recolour } from "./look";
import { DRY_TUFTS, GRASS_FRAMES, GREEN_TUFTS } from "./grass-frames";

type Kind = {
    sheet: string; // texture key
    frames: readonly (readonly number[])[];
    use: number[]; // which frames grow here
    chance: typeof TREES & { edge?: number };
    spacing: number; // tiles between spots
    // Half width of what blocks the player, 0 to walk through
    radius: (frame: readonly number[]) => number;
    scale?: number;
    look?: Look; // bigger and recoloured
    clearance?: number; // tiles it keeps from streets and buildings
    flat?: boolean; // too small to cast a shadow or cover the player
    // How much it hides around its base: half width, and height
    cover: { x: number; y: number };
    // For sheets with shadows already painted on. Replaces `frames`
    split?: (scene: Scene, sheet: string) => number[][];
    salt: number; // so each kind picks different spots
};

export const TREE: Kind = {
    sheet: "trees",
    frames: TREE_FRAMES,
    // green. yellow: 0, 2, 7, 9, 11, 18, 35, 37    orange: 5, 8, 10, 13, 16, 19
    // red: 6, 22, 25, 27, 28, 31, 32, 33, 34, 36
    use: [1, 3, 4, 12, 14, 15, 17, 20, 21, 23, 24, 26, 29, 30],
    chance: TREES,
    spacing: 3,
    radius: () => 9 * TREE_LOOK.scale,
    clearance: 5,
    scale: TREE_LOOK.scale,
    look: TREE_LOOK,
    cover: { x: 80 * TREE_LOOK.scale, y: 180 * TREE_LOOK.scale },
    salt: 0,
};

export const BUSH: Kind = {
    sheet: "bush",
    frames: BUSH_FRAMES,
    // green. pink: 8-11    pale blue: 12-15    orange: 16-19, 28-31
    // yellow: 20-23    mint: 24-27    red: 32, 33
    use: [0, 1, 2, 3, 4, 5, 6, 7],
    chance: BUSHES,
    spacing: 2,
    radius: () => 0,
    cover: { x: 45, y: 70 },
    salt: 100,
};

// Frames 0-9 are small, 10-19 medium, 20-49 big clusters.
// Small and medium are listed twice so they turn up more often
const range = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, i) => from + i);
const ROCK = {
    frames: [],
    use: [...range(0, 20), ...range(0, 20), ...range(20, 50)],
    spacing: 4,
    // Small rocks can be walked over
    radius: (frame: readonly number[]) => (frame[6] < 60 ? 0 : frame[6] * 0.35),
    split: splitRocks,
    cover: { x: 0, y: 0 }, // nothing keeps clear of rocks
};

export const MOSSY_ROCK: Kind = {
    ...ROCK,
    sheet: "mossy-rock",
    chance: MOSSY_ROCKS,
    salt: 200,
};

export const BROWN_ROCK: Kind = {
    ...ROCK,
    sheet: "brown-rock",
    chance: BROWN_ROCKS,
    salt: 300,
};

const TUFT = {
    sheet: "tufts",
    frames: GRASS_FRAMES,
    spacing: 1,
    radius: () => 0,
    cover: { x: 0, y: 0 },
    scale: 0.45,
    flat: true,
};

export const GREEN_GRASS: Kind = {
    ...TUFT,
    use: GREEN_TUFTS,
    chance: GRASS,
    salt: 400,
};

export const DRY_GRASS: Kind = {
    ...TUFT,
    use: DRY_TUFTS,
    chance: DRY,
    salt: 500,
};

const SHADOW = { x: 0.6, y: 0.3, alpha: 0.3 }; // direction and darkness

type Plant = {
    image: GameObjects.Image;
    shadow?: GameObjects.Image;
    collider?: Collider;
};

export class IsoFoliage {
    private chunks = new Map<string, Plant[]>();
    private frames: readonly (readonly number[])[];
    private shadows = new Map<number, { x: number; y: number }>(); // origins
    private sheet: string; // the texture drawn

    constructor(
        private scene: Scene,
        private world: World,
        private ground: IsoGround,
        private seed: number,
        private spawn: { x: number; y: number },
        private kind: Kind,
        private avoid: IsoFoliage[] = [], // keep these visible
    ) {
        this.sheet = kind.look
            ? recolour(scene, kind.sheet, kind.look)
            : kind.sheet;
        if (kind.split) {
            this.frames = kind.split(scene, kind.sheet);
        } else {
            this.frames = kind.frames;
            const sheet = scene.textures.get(this.sheet);
            this.frames.forEach(([x, y, w, h], i) => {
                if (!sheet.has(`${i}`)) sheet.add(`${i}`, 0, x, y, w, h);
            });
            if (!kind.flat) kind.use.forEach((i) => this.createShadow(i));
        }

        ground.onBuild.push((id, cx, cy) => this.build(id, cx, cy));
        ground.onRemove.push((id) => this.remove(id));
    }

    // Fade any plant that is in front of the player and covering them
    update(player: { x: number; y: number; depth: number }) {
        if (this.kind.flat) return;

        for (const trees of this.chunks.values()) {
            for (const { image } of trees) {
                const { displayWidth: width, displayHeight: height } = image;
                const left = image.x - image.originX * width;
                const top = image.y - image.originY * height;
                // Only trees and bushes: a rock's frame is mostly empty
                const covering =
                    !this.kind.split &&
                    image.depth > player.depth &&
                    player.x > left &&
                    player.x < left + width &&
                    player.y > top &&
                    player.y - 40 < top + height;

                const target = covering ? 0.35 : 1;
                if (image.alpha !== target) {
                    const next = image.alpha + (target - image.alpha) * 0.15;
                    image.setAlpha(
                        Math.abs(next - target) < 0.02 ? target : next,
                    );
                }
            }
        }
    }

    // Always the same "random" number for the same tile and seed
    private hash(x: number, y: number, salt: number) {
        let h =
            Math.imul(x, 374761393) ^
            Math.imul(y, 668265263) ^
            Math.imul(salt + this.kind.salt + this.seed, 1442695041);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    }

    // Percent chance of a plant on this tile, from terrain.ts
    private chance(x: number, y: number) {
        if (Math.hypot(x - this.spawn.x, y - this.spawn.y) < 4) return 0;

        // Nothing right at the water's edge
        const wet = [
            [0, 0],
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
        ].some(([dx, dy]) => this.ground.isWater(x + dx, y + dy));
        if (wet) return 0;
        if (this.ground.cleared(x, y, this.kind.clearance ?? 1)) return 0;

        // 0-2 is dirt, 3-5 is grass, each light to dark
        const surface = this.ground.landColumn(x, y);
        const { grass, dirt, edge = 0 } = this.kind.chance;
        const shades = surface < 3 ? dirt : grass;
        const base = [shades.light, shades.mid, shades.dark][surface % 3];

        // Where two shades meet, to hide the edge between them
        const onEdge = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
        ].some(([dx, dy]) => {
            const next = this.ground.landColumn(x + dx, y + dy);
            return next !== surface;
        });
        // Grass stays off ground it does not grow on, even at an edge
        if (this.kind.flat && base === 0) return 0;
        return onEdge ? Math.max(base, edge) : base;
    }

    // What grows on one spot of the grid, if anything
    private spot(x: number, y: number) {
        const { spacing, use } = this.kind;
        // Nudge off the grid
        const jitter = Math.max(spacing - 1, 1);
        const tx = x + this.hash(x, y, 2) * jitter;
        const ty = y + this.hash(x, y, 3) * jitter;
        const chance = this.chance(Math.floor(tx), Math.floor(ty));
        if (this.hash(x, y, 1) * 100 >= chance) return null;

        const i = use[Math.floor(this.hash(x, y, 4) * use.length)];
        return { tx, ty, i };
    }

    // Would a plant of this kind, standing here, cover one of ours?
    private crowds(at: { x: number; y: number }, other: Kind) {
        const { spacing } = this.kind;
        const tile = toTile(at.x, at.y);
        const near = (c: number) => Math.floor(c / spacing) * spacing;
        const reach = Math.ceil(7 / spacing) * spacing;

        for (
            let y = near(tile.y) - reach;
            y <= near(tile.y) + reach;
            y += spacing
        ) {
            for (
                let x = near(tile.x) - reach;
                x <= near(tile.x) + reach;
                x += spacing
            ) {
                const spot = this.spot(x, y);
                if (!spot) continue;

                const rock = toScreen(spot.tx, spot.ty);
                const half = this.frames[spot.i][6] / 2;
                const dy = at.y - rock.y; // above 0 means in front of it
                if (
                    Math.abs(at.x - rock.x) < half + other.cover.x &&
                    dy > -40 &&
                    dy < other.cover.y
                ) {
                    return true;
                }
            }
        }
        return false;
    }

    private build(id: string, cx: number, cy: number) {
        const { spacing } = this.kind;
        const plants: Plant[] = [];
        const first = (c: number) => Math.ceil((c * CHUNK) / spacing) * spacing;

        for (let y = first(cy); y < (cy + 1) * CHUNK; y += spacing) {
            for (let x = first(cx); x < (cx + 1) * CHUNK; x += spacing) {
                const spot = this.spot(x, y);
                if (!spot) continue;

                const at = toScreen(spot.tx, spot.ty);
                if (this.avoid.some((other) => other.crowds(at, this.kind))) {
                    continue;
                }
                plants.push(this.plant(spot.i, at));
            }
        }
        this.chunks.set(id, plants);
    }

    private plant(i: number, at: { x: number; y: number }): Plant {
        const [, , w, h, footX, footY] = this.frames[i];
        const { sheet, split } = this.kind;

        // Painted shadows line up with their frame. The others are made here
        let shadow: GameObjects.Image | undefined;
        if (split) {
            shadow = this.scene.add
                .image(at.x, at.y, `${sheet}-shadow`, `${i}`)
                .setOrigin(footX / w, footY / h);
        } else if (!this.kind.flat) {
            const origin = this.shadows.get(i)!;
            shadow = this.scene.add
                .image(at.x, at.y, `${sheet}-shadow-${i}`)
                .setOrigin(origin.x, origin.y)
                .setScale(this.kind.scale ?? 1)
                .setAlpha(SHADOW.alpha);
        }
        shadow?.setDepth(-500_000); // above the ground, below everything else

        const image = this.scene.add
            .image(at.x, at.y, split ? `${sheet}-body` : this.sheet, `${i}`)
            .setOrigin(footX / w, footY / h)
            .setScale(this.kind.scale ?? 1)
            .setDepth(at.y); // y-sort by the trunk base

        // Half as deep as it is wide, to match the tilted ground
        const radius = this.kind.radius(this.frames[i]);
        const collider = radius
            ? this.world.createCollider(
                  ColliderDesc.cuboid(radius, radius / 2).setTranslation(
                      at.x,
                      at.y - radius / 2,
                  ),
              )
            : undefined;
        return { image, shadow, collider };
    }

    private remove(id: string) {
        for (const tree of this.chunks.get(id) ?? []) {
            tree.image.destroy();
            tree.shadow?.destroy();
            if (tree.collider) {
                this.world.removeCollider(tree.collider, false);
            }
        }
        this.chunks.delete(id);
    }

    // The outline laid flat on the ground, away from the trunk base
    private createShadow(i: number) {
        const [x, y, w, h, footX, footY] = this.frames[i];
        const below = h - footY; // branches hanging lower than the trunk
        const baseX = footX + Math.ceil(SHADOW.x * below);
        const baseY = Math.ceil(SHADOW.y * below) + 4;
        const width = Math.ceil(w + SHADOW.x * h) + 2;
        const height = Math.ceil(SHADOW.y * h) + 10;
        this.shadows.set(i, { x: baseX / width, y: baseY / height });

        const key = `${this.kind.sheet}-shadow-${i}`;
        if (this.scene.textures.exists(key)) return;

        const source = this.scene.textures
            .get(this.kind.sheet)
            .getSourceImage() as HTMLImageElement;
        const texture = this.scene.textures.createCanvas(key, width, height)!;
        const ctx = texture.context;

        // Drawn a few times, slightly apart, so thin trunks still show
        for (const nudge of [-2, 0, 2]) {
            ctx.setTransform(
                1,
                0,
                -SHADOW.x,
                -SHADOW.y,
                baseX - footX + SHADOW.x * footY,
                baseY + SHADOW.y * footY + nudge,
            );
            ctx.drawImage(source, x, y, w, h, 0, 0, w, h);
        }

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = "source-in";
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, width, height);
        ctx.globalCompositeOperation = "source-over";
        texture.refresh();
    }
}
