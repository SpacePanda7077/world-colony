import { Scene, GameObjects } from "phaser";
import { Collider, ColliderDesc, World } from "@dimforge/rapier2d-compat";
import { CHUNK, toScreen } from "./config";
import { IsoGround } from "./ground";
import { TREE_FRAMES } from "./tree-frames";
import { TREES } from "./terrain";

// Which trees grow here (frame numbers from tree-frames.ts)
const USE = [1, 3, 4, 12, 14, 15, 17, 20, 21, 23, 24, 26, 29, 30]; // green
// yellow: 0, 2, 7, 9, 11, 18, 35, 37    orange: 5, 8, 10, 13, 16, 19
// red: 6, 22, 25, 27, 28, 31, 32, 33, 34, 36

const SPACING = 3; // tiles between spots
const SHADOW = { x: 0.6, y: 0.3, alpha: 0.3 }; // direction and darkness

type Tree = {
    image: GameObjects.Image;
    shadow: GameObjects.Image;
    collider: Collider;
};

export class IsoTrees {
    private chunks = new Map<string, Tree[]>();
    private shadows = new Map<number, { x: number; y: number }>(); // origins

    constructor(
        private scene: Scene,
        private world: World,
        private ground: IsoGround,
        private seed: number,
        private spawn: { x: number; y: number },
    ) {
        const sheet = scene.textures.get("trees");
        TREE_FRAMES.forEach(([x, y, w, h], i) => {
            if (!sheet.has(`${i}`)) sheet.add(`${i}`, 0, x, y, w, h);
        });
        USE.forEach((i) => this.createShadow(i));

        ground.onBuild = (id, cx, cy) => this.build(id, cx, cy);
        ground.onRemove = (id) => this.remove(id);
    }

    // Fade any tree that is in front of the player and covering them
    update(player: { x: number; y: number; depth: number }) {
        for (const trees of this.chunks.values()) {
            for (const { image } of trees) {
                const left = image.x - image.originX * image.width;
                const top = image.y - image.originY * image.height;
                const covering =
                    image.depth > player.depth &&
                    player.x > left &&
                    player.x < left + image.width &&
                    player.y > top &&
                    player.y - 40 < top + image.height;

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
            Math.imul(salt + this.seed, 1442695041);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    }

    // Percent chance of a tree on this tile, from TREES in terrain.ts
    private chance(x: number, y: number) {
        if (Math.hypot(x - this.spawn.x, y - this.spawn.y) < 4) return 0;

        // No trees right at the water's edge
        const wet = [
            [0, 0],
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
        ].some(([dx, dy]) => this.ground.isWater(x + dx, y + dy));
        if (wet) return 0;

        // 0-2 is dirt, 3-5 is grass, each light to dark
        const surface = this.ground.landColumn(x, y);
        const shades = surface < 3 ? TREES.dirt : TREES.grass;
        return [shades.light, shades.mid, shades.dark][surface % 3];
    }

    private build(id: string, cx: number, cy: number) {
        const trees: Tree[] = [];
        const first = (c: number) => Math.ceil((c * CHUNK) / SPACING) * SPACING;

        for (let y = first(cy); y < (cy + 1) * CHUNK; y += SPACING) {
            for (let x = first(cx); x < (cx + 1) * CHUNK; x += SPACING) {
                // Nudge off the grid
                const tx = x + this.hash(x, y, 2) * (SPACING - 1);
                const ty = y + this.hash(x, y, 3) * (SPACING - 1);
                const chance = this.chance(Math.floor(tx), Math.floor(ty));
                if (this.hash(x, y, 1) * 100 >= chance) continue;

                const i = USE[Math.floor(this.hash(x, y, 4) * USE.length)];
                trees.push(this.plant(i, toScreen(tx, ty)));
            }
        }
        this.chunks.set(id, trees);
    }

    private plant(i: number, at: { x: number; y: number }): Tree {
        const [, , w, h, footX, footY] = TREE_FRAMES[i];
        const origin = this.shadows.get(i)!;

        const shadow = this.scene.add
            .image(at.x, at.y, `tree-shadow-${i}`)
            .setOrigin(origin.x, origin.y)
            .setAlpha(SHADOW.alpha)
            .setDepth(-500_000); // above the ground, below everything else

        const image = this.scene.add
            .image(at.x, at.y, "trees", `${i}`)
            .setOrigin(footX / w, footY / h)
            .setDepth(at.y); // y-sort by the trunk base

        const collider = this.world.createCollider(
            ColliderDesc.ball(9).setTranslation(at.x, at.y - 4),
        );
        return { image, shadow, collider };
    }

    private remove(id: string) {
        for (const tree of this.chunks.get(id) ?? []) {
            tree.image.destroy();
            tree.shadow.destroy();
            this.world.removeCollider(tree.collider, false);
        }
        this.chunks.delete(id);
    }

    // The tree's outline laid flat on the ground, away from the trunk base
    private createShadow(i: number) {
        const [x, y, w, h, footX, footY] = TREE_FRAMES[i];
        const below = h - footY; // branches hanging lower than the trunk
        const baseX = footX + Math.ceil(SHADOW.x * below);
        const baseY = Math.ceil(SHADOW.y * below) + 4;
        const width = Math.ceil(w + SHADOW.x * h) + 2;
        const height = Math.ceil(SHADOW.y * h) + 10;
        this.shadows.set(i, { x: baseX / width, y: baseY / height });

        const key = `tree-shadow-${i}`;
        if (this.scene.textures.exists(key)) return;

        const source = this.scene.textures
            .get("trees")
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
