import { Scene, GameObjects, Math as PMath } from "phaser";
import { Collider, ColliderDesc, World } from "@dimforge/rapier2d-compat";
import { TILE_W, TILE_H, toScreen, toTile } from "./config";
import { IsoGround } from "./ground";
import { BUILDINGS, POI_SIZE, POI_TYPES, PoiType } from "./poi-types";
import { Layout, Placed, RADIUS, ROAD, at, inside, plan } from "./poi-layout";

export const ATLAS = "buildings";
// The map is a square of plots, GRID either way from the middle one, with one
// settlement to a plot
export const REGION = RADIUS * 2 + 32; // tiles along a side of a plot
export const GRID = 1;
const SHOW = RADIUS * 64 + 1600; // pixels from the camera to build a site
const HIDE = SHOW + 600; // and to take it down again
const PAVING = {
    paved: { road: [112, 116, 124], yard: [148, 148, 146], kerb: "#c9c4b4" },
    dirt: { road: [104, 80, 62], yard: [130, 102, 76], kerb: "#5a4434" },
};

export type Site = {
    type: PoiType;
    x: number; // middle, in tiles
    y: number;
    layout: Layout;
};

// The spot by a building's door where it can be used
export type Access = {
    name: string;
    frame: string;
    site: Site;
    x: number; // in tiles
    y: number;
};

type Built = {
    images: GameObjects.Image[];
    extras: GameObjects.GameObject[];
    colliders: Collider[];
    access: Access[];
    markers: GameObjects.Graphics;
};

// One of each settlement. Living Quarters is in the middle plot, the others are
// shuffled round it
export class IsoPois {
    private plots = new Map<string, PoiType>();
    private sites = new Map<string, Site | null>();
    private jobs = new Map<string, Generator<void, Site | null>>();
    private built = new Map<Site, Built>();

    constructor(
        private scene: Scene,
        private world: World,
        private ground: IsoGround,
        private seed: number,
    ) {
        const around: string[] = [];
        for (let y = -GRID; y <= GRID; y++) {
            for (let x = -GRID; x <= GRID; x++) {
                if (x || y) around.push(`${x},${y}`);
            }
        }
        const random = this.random(0, 0, 11);
        for (let i = around.length - 1; i > 0; i--) {
            const j = Math.floor(random() * (i + 1));
            [around[i], around[j]] = [around[j], around[i]];
        }
        const [home, ...others] = POI_TYPES;
        this.plots.set("0,0", home);
        others.forEach((type, i) => this.plots.set(around[i], type));

        // Plants stay off streets and buildings
        ground.cleared = (x, y, margin) => {
            const site = this.site(region(x), region(y));
            if (!site) return false;
            const dx = x - site.x;
            const dy = y - site.y;
            return inside(dx, dy) && site.layout.near[at(dx, dy)] <= margin;
        };
        ground.overlay = (layer, tx, ty, x, y) =>
            this.pave(layer, tx, ty, x, y);
    }

    // The settlement in one region, planned the first time it is asked for
    site(rx: number, ry: number): Site | null {
        const id = `${rx},${ry}`;
        const site = this.sites.get(id);
        if (site !== undefined) return site;

        // Needed now, so finish it in one go
        const job = this.jobs.get(id) ?? this.create(rx, ry);
        let step = job.next();
        while (!step.done) step = job.next();
        this.jobs.delete(id);
        this.sites.set(id, step.value);
        return step.value;
    }

    // Plans every settlement on the map
    all(): Site[] {
        return [...this.plots.keys()].map((id) => {
            const [rx, ry] = id.split(",").map(Number);
            return this.site(rx, ry)!;
        });
    }

    // The settlement of one kind
    find(name: string): Site {
        const found = this.all().find((site) => site.type.name === name);
        if (!found) throw new Error(`No settlement called ${name}`);
        return found;
    }

    // Plans settlements a little at a time, before the player gets to them
    private prepare(tx: number, ty: number) {
        const until = performance.now() + 2;
        for (let y = -2; y <= 2; y++) {
            for (let x = -2; x <= 2; x++) {
                const [rx, ry] = [region(tx) + x, region(ty) + y];
                const id = `${rx},${ry}`;
                if (this.sites.has(id)) continue;

                let job = this.jobs.get(id);
                if (!job) this.jobs.set(id, (job = this.create(rx, ry)));
                while (performance.now() < until) {
                    const step = job.next();
                    if (!step.done) continue;
                    this.jobs.delete(id);
                    this.sites.set(id, step.value);
                    break;
                }
                return; // one at a time
            }
        }
    }

    // The site of the region a tile is in, without planning it: undefined
    // if that has not happened yet
    peek(tx: number, ty: number) {
        const id = `${region(tx)},${region(ty)}`;
        return this.plots.has(id) ? this.sites.get(id) : null;
    }

    // Is there a street, yard or building on this tile?
    paved(tx: number, ty: number) {
        const site = this.peek(tx, ty);
        if (!site) return false;
        const x = tx - site.x;
        const y = ty - site.y;
        return inside(x, y) && site.layout.near[at(x, y)] === 0;
    }

    // Every settlement planned so far
    planned(): Site[] {
        return [...this.sites.values()].filter((site) => site !== null);
    }

    nearby(tx: number, ty: number, reach = 1): Site[] {
        const found: Site[] = [];
        for (let y = -reach; y <= reach; y++) {
            for (let x = -reach; x <= reach; x++) {
                const site = this.site(region(tx) + x, region(ty) + y);
                if (site) found.push(site);
            }
        }
        return found;
    }

    // A clear street tile just in front of a site's plaza, in pixels
    entrance(site: Site) {
        const { cells } = site.layout;
        for (let d = 3; d <= RADIUS; d++) {
            for (const [x, y] of [
                [d, d],
                [0, d],
                [d, 0],
            ]) {
                if (cells[at(x, y)] === ROAD) {
                    return toScreen(site.x + x + 0.5, site.y + y + 0.5);
                }
            }
        }
        return toScreen(site.x, site.y + RADIUS);
    }

    private random(rx: number, ry: number, salt: number) {
        let state =
            (Math.imul(rx, 374761393) ^
                Math.imul(ry, 668265263) ^
                Math.imul(this.seed + salt, 1442695041)) >>>
            0;
        return () => {
            state = (state + 0x6d2b79f5) >>> 0;
            let t = Math.imul(state ^ (state >>> 15), state | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    private *create(rx: number, ry: number): Generator<void, Site | null> {
        const type = this.plots.get(`${rx},${ry}`);
        if (!type) return null;

        // The driest of several spots, kept well inside the region
        const random = this.random(rx, ry, 23);
        const room = REGION / 2 - RADIUS - 2;
        let best = { x: 0, y: 0 };
        let wettest = Infinity;
        for (let i = 0; i < 40 && wettest > 0; i++) {
            const x = rx * REGION + Math.round((random() * 2 - 1) * room);
            const y = ry * REGION + Math.round((random() * 2 - 1) * room);
            let wet = 0;
            for (let dy = -RADIUS; dy <= RADIUS; dy += 3) {
                for (let dx = -RADIUS; dx <= RADIUS; dx += 3) {
                    const middle = Math.max(Math.abs(dx), Math.abs(dy)) < 9;
                    if (this.ground.isWater(x + dx, y + dy)) {
                        wet += middle ? 8 : 1;
                    }
                }
            }
            if (wet < wettest) {
                wettest = wet;
                best = { x, y };
            }
            yield;
        }

        const layout = yield* plan(
            type,
            this.random(rx, ry, 37),
            (x, y) => this.ground.isWater(best.x + x, best.y + y),
            (frame) =>
                this.scene.textures.getFrame(ATLAS, frame).width *
                POI_SIZE.scale,
        );
        return { type, ...best, layout };
    }

    // Call every frame
    update(player: { x: number; y: number; depth: number }) {
        const view = this.scene.cameras.main.worldView;
        const tile = toTile(view.centerX, view.centerY);
        this.prepare(Math.floor(tile.x), Math.floor(tile.y));
        const distance = (site: Site) => {
            const p = toScreen(site.x, site.y);
            // Sites are twice as wide as they are tall
            return Math.hypot(p.x - view.centerX, (p.y - view.centerY) * 2);
        };

        for (const [site, built] of this.built) {
            if (distance(site) > HIDE) this.remove(site, built);
        }
        // One new site per frame
        const next = this.nearby(Math.floor(tile.x), Math.floor(tile.y)).find(
            (site) => !this.built.has(site) && distance(site) < SHOW,
        );
        if (next) this.built.set(next, this.build(next));

        const pulse = 0.65 + Math.sin(this.scene.time.now / 250) * 0.35;
        for (const { images, markers } of this.built.values()) {
            for (const image of images) this.fade(image, player);
            markers.setAlpha(pulse);
        }
    }

    // The access point within `reach` tiles of a spot, if there is one
    accessAt(tx: number, ty: number, reach = 1.3): Access | null {
        let best: Access | null = null;
        for (const { access } of this.built.values()) {
            for (const point of access) {
                const d = Math.hypot(point.x - tx, point.y - ty);
                if (d < reach) {
                    reach = d;
                    best = point;
                }
            }
        }
        return best;
    }

    // See through anything that hides the player
    private fade(
        image: GameObjects.Image,
        player: { x: number; y: number; depth: number },
    ) {
        const covering =
            image.depth > player.depth &&
            Math.abs(player.x - image.x) < image.displayWidth * 0.45 &&
            player.y > image.y - image.originY * image.displayHeight &&
            player.y < image.y + image.displayWidth / 4;
        const target = covering ? 0.4 : 1;
        if (image.alpha === target) return;
        const next = image.alpha + (target - image.alpha) * 0.15;
        image.setAlpha(Math.abs(next - target) < 0.02 ? target : next);
    }

    private build(site: Site): Built {
        const markers = this.scene.add.graphics().setDepth(-400_000);
        const shadows = this.scene.add
            .graphics()
            .setDepth(-500_000)
            .setAlpha(0.28);
        const built: Built = {
            images: [],
            extras: [shadows, markers],
            colliders: [],
            access: [],
            markers,
        };
        for (const building of site.layout.buildings) {
            this.put(site, building, shadows, built);
        }

        const top = toScreen(site.x - 12, site.y - 12);
        built.extras.push(
            this.scene.add
                .text(top.x, top.y - 160, site.type.name, {
                    fontSize: "18px",
                    backgroundColor: "#000000aa",
                    padding: { x: 8, y: 4 },
                })
                .setOrigin(0.5)
                .setDepth(900_000_000),
        );
        return built;
    }

    private put(
        site: Site,
        { frame, x, y, a, b, flip }: Placed,
        shadows: GameObjects.Graphics,
        built: Built,
    ) {
        const p = toScreen(site.x + x + 0.5, site.y + y + 0.5);
        const { width, height } = this.scene.textures.getFrame(ATLAS, frame);
        // The art's bottom corner is the front corner of the footprint
        const origin = 1 - width / 4 / height;
        built.images.push(
            this.scene.add
                .image(p.x, p.y, ATLAS, frame)
                .setOrigin(0.5, origin)
                .setFlipX(flip)
                .setScale(POI_SIZE.scale)
                .setDepth(p.y),
        );

        // Corners of the footprint: top, right, bottom, left
        const corners = (size: number) =>
            [
                [-a, -b],
                [a, -b],
                [a, b],
                [-a, b],
            ].map(([i, j]) =>
                toScreen((i / 2) * size, (j / 2) * size),
            );

        const [top, right, bottom, left] = corners(0.95);
        const fall = Math.min(height, 260) * POI_SIZE.scale * 0.3;
        const cast = (c: { x: number; y: number }) =>
            new PMath.Vector2(p.x + c.x + fall * 0.9, p.y + c.y + fall * 0.45);
        const here = (c: { x: number; y: number }) =>
            new PMath.Vector2(p.x + c.x, p.y + c.y);
        shadows
            .fillStyle(0x000000)
            .fillPoints(
                [
                    here(left),
                    here(top),
                    cast(right),
                    cast(bottom),
                    here(bottom),
                ],
                true,
            );

        this.addAccess(site, { frame, x, y, a, b, flip }, built);

        const points = corners(0.8).flatMap((c) => [p.x + c.x, p.y + c.y]);
        const shape = ColliderDesc.convexHull(new Float32Array(points));
        if (shape) built.colliders.push(this.world.createCollider(shape));
    }

    // One tile of street or yard, if a site has one here
    private pave(
        layer: () => CanvasRenderingContext2D,
        tx: number,
        ty: number,
        left: number,
        top: number,
    ) {
        const site = this.site(region(tx), region(ty));
        if (!site) return;
        const x = tx - site.x;
        const y = ty - site.y;
        const { paved } = site.layout;
        const get = (i: number, j: number) =>
            inside(i, j) ? paved[at(i, j)] : 0;
        const what = get(x, y);
        if (!what) return;

        const ctx = layer();
        const colors = PAVING[site.type.ground];
        const base = what === ROAD ? colors.road : colors.yard;
        const grain = (((x * 7 + y * 13) % 5) + 5) % 5;
        const shade = base.map((v) => v + (grain - 2) * 2);

        // A diamond, drawn in rows so its edges stay crisp
        ctx.fillStyle = `rgb(${shade})`;
        for (let row = 0; row < TILE_H; row++) {
            const half =
                row < TILE_H / 2 ? (row + 1) * 2 : (TILE_H - row) * 2;
            ctx.fillRect(left + TILE_W / 2 - half, top + row, half * 2, 1);
        }

        // A kerb wherever the paving stops
        const points = [
            [left + TILE_W / 2, top],
            [left + TILE_W, top + TILE_H / 2],
            [left + TILE_W / 2, top + TILE_H],
            [left, top + TILE_H / 2],
        ];
        const next = [
            [0, -1],
            [1, 0],
            [0, 1],
            [-1, 0],
        ];
        ctx.strokeStyle = colors.kerb;
        ctx.lineWidth = 1;
        next.forEach(([dx, dy], i) => {
            if (get(x + dx, y + dy)) return;
            ctx.beginPath();
            ctx.moveTo(points[i][0], points[i][1]);
            ctx.lineTo(points[(i + 1) % 4][0], points[(i + 1) % 4][1]);
            ctx.stroke();
        });
    }

    // A glowing tile in front of the door
    private addAccess(
        site: Site,
        { frame, x, y, a, b, flip }: Placed,
        built: Built,
    ) {
        const building = BUILDINGS[frame];
        if (!building) return;
        // Mirroring the art moves the door to the other side
        const right = !!building.doorRight !== flip;
        const tx = site.x + x + 0.5 + (right ? a / 2 + 0.6 : 0);
        const ty = site.y + y + 0.5 + (right ? 0 : b / 2 + 0.6);
        built.access.push({
            name: building.name,
            frame,
            site,
            x: tx,
            y: ty,
        });

        const diamond = [
            [-0.6, -0.6],
            [0.6, -0.6],
            [0.6, 0.6],
            [-0.6, 0.6],
        ].map(([i, j]) => {
            const p = toScreen(tx + i, ty + j);
            return new PMath.Vector2(p.x, p.y);
        });
        built.markers
            .fillStyle(0x3fe0ff, 0.4)
            .fillPoints(diamond, true)
            .lineStyle(2, 0xbdf6ff)
            .strokePoints(diamond, true);
    }

    private remove(site: Site, built: Built) {
        built.images.forEach((image) => image.destroy());
        built.extras.forEach((extra) => extra.destroy());
        built.colliders.forEach((c) => this.world.removeCollider(c, false));
        this.built.delete(site);
    }
}

// Plot 0 is centred on the start of the world
export const region = (tile: number) => Math.floor((tile + REGION / 2) / REGION);
