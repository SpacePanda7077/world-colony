import { Scene, Scenes } from "phaser";
import { Player } from "../player/Player";
import { IsoGround } from "../pro-gen/iso/ground";
import { IsoPois } from "../pro-gen/iso/pois";
import { BUILT, ROAD, at, inside } from "../pro-gen/iso/poi-layout";
import { toTile } from "../pro-gen/iso/config";
import { Monsters } from "../monsters/Monsters";
import { MissionArea } from "../mission/MissionArea";

const BLOCK = 32; // tiles; terrain is drawn once per block, at 1px a tile
const SMALL_RANGE = 70; // tiles from the middle to the side of the small map
const BIG_RANGE = { start: 250, min: 45, max: 300 };

const WATER = "#1c61a8";
// Dirt, then grass, each light to dark (see IsoGround)
const LAND = ["#a88a6e", "#8a664d", "#66452f", "#8a9a2a", "#6f8420", "#55701c"];

const MARKERS: Record<string, string> = {
    "Living Quarters": "#4fc3f7",
    "Military Base": "#ff5252",
    "Communication Zone": "#ba68c8",
    Workshop: "#ffa726",
    "Supply Depot": "#fff176",
    Mines: "#bcaaa4",
    "Power Plant": "#69f0ae",
    "Research Lab": "#f48fb1",
};

type Block = { canvas: HTMLCanvasElement; complete: boolean };

// A map in the corner. Tap it or press M to open the big one; scroll to zoom.
// It is turned the same way as the game, so up on the map is up on screen
export class Minimap {
    private canvas = document.createElement("canvas");
    private blocks = new Map<string, Block>();
    private big = false;
    private bigRange = BIG_RANGE.start;
    private lastDraw = 0;

    constructor(
        scene: Scene,
        private ground: IsoGround,
        private pois: IsoPois,
        private player: Player,
        private monsters: Monsters,
        private mission: MissionArea,
    ) {
        document.body.append(this.canvas);
        this.canvas.addEventListener("pointerdown", () =>
            this.toggle(!this.big),
        );
        this.canvas.addEventListener("wheel", this.zoom, { passive: true });
        window.addEventListener("keydown", this.onKey);

        const remove = () => {
            window.removeEventListener("keydown", this.onKey);
            this.canvas.remove();
        };
        scene.events.once(Scenes.Events.SHUTDOWN, remove);
        scene.events.once(Scenes.Events.DESTROY, remove);
        this.layout();
    }

    private onKey = (event: KeyboardEvent) => {
        if (event.repeat) return;
        if (event.code === "KeyM") this.toggle(!this.big);
        if (event.code === "Escape") this.toggle(false);
    };

    private zoom = (event: WheelEvent) => {
        if (!this.big) return;
        const { min, max } = BIG_RANGE;
        const next = this.bigRange + event.deltaY * 0.2;
        this.bigRange = Math.min(max, Math.max(min, next));
        this.lastDraw = 0;
    };

    private toggle(open: boolean) {
        this.big = open;
        this.lastDraw = 0;
        this.layout();
    }

    private layout() {
        const room = Math.min(window.innerWidth, window.innerHeight);
        const size = Math.round(
            this.big ? room * 0.85 : Math.min(190, room * 0.35),
        );
        if (this.canvas.width !== size) {
            this.canvas.width = this.canvas.height = size;
        }
        const place = this.big
            ? "top:50%;left:50%;transform:translate(-50%,-50%);"
            : "top:12px;right:12px;";
        const style =
            `position:fixed;${place}z-index:9;cursor:pointer;` +
            "border:2px solid #fff8;border-radius:8px;background:#000;";
        if (this.canvas.dataset.style !== style) {
            this.canvas.style.cssText = this.canvas.dataset.style = style;
        }
    }

    // Call every frame
    update() {
        const now = performance.now();
        if (now - this.lastDraw < 100) return;
        this.lastDraw = now;
        this.layout();

        const size = this.canvas.width;
        const half = size / 2;
        const range = this.big ? this.bigRange : SMALL_RANGE;
        const k = half / range; // map pixels per tile
        const position = this.player.physics.position;
        const me = toTile(position.x, position.y + 16);
        const context = this.canvas.getContext("2d")!;
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, size, size);
        context.imageSmoothingEnabled = false;

        // The small map follows the player; the big one shows the whole map
        const centre = this.big ? { x: 0, y: 0 } : me;

        // Where a tile lands on the map
        const toMap = (x: number, y: number) => ({
            x: half + (x - centre.x - (y - centre.y)) * k,
            y: half + ((x - centre.x + (y - centre.y)) * k) / 2,
        });

        // Terrain, nearest blocks first, making a few new ones each time
        const reach = Math.ceil((range * 1.5) / BLOCK) + 1;
        const wanted: { bx: number; by: number; d: number }[] = [];
        for (let y = -reach; y <= reach; y++) {
            for (let x = -reach; x <= reach; x++) {
                const bx = Math.floor(centre.x / BLOCK) + x;
                const by = Math.floor(centre.y / BLOCK) + y;
                const middle = toMap((bx + 0.5) * BLOCK, (by + 0.5) * BLOCK);
                const spare = BLOCK * k;
                if (
                    Math.abs(middle.x - half) > half + spare ||
                    Math.abs(middle.y - half) > half + spare
                ) {
                    continue;
                }
                wanted.push({ bx, by, d: Math.hypot(x, y) });
            }
        }
        wanted.sort((a, b) => a.d - b.d);

        const until = now + 3;
        for (const { bx, by } of wanted) {
            const id = `${bx},${by}`;
            let block = this.blocks.get(id);
            const stale =
                block &&
                !block.complete &&
                this.pois.peek(bx * BLOCK, by * BLOCK) !== undefined;
            if ((!block || stale) && performance.now() < until) {
                if (this.blocks.size > 900) this.blocks.clear();
                block = this.paint(bx, by);
                this.blocks.set(id, block);
            }
            if (!block) continue;
            const corner = toMap(bx * BLOCK, by * BLOCK);
            context.setTransform(k, k / 2, -k, k / 2, corner.x, corner.y);
            // A touch larger, so no gaps show between blocks
            context.drawImage(block.canvas, 0, 0, BLOCK + 0.3, BLOCK + 0.3);
        }
        context.setTransform(1, 0, 0, 1, 0, 0);

        this.edge(context, toMap);
        this.nests(context, toMap, centre, range, size);
        this.markers(context, toMap, me, size);

        context.fillStyle = "#fff";
        context.strokeStyle = "#000";
        context.lineWidth = 2;
        context.beginPath();
        const dot = toMap(me.x, me.y);
        context.arc(dot.x, dot.y, this.big ? 6 : 4, 0, Math.PI * 2);
        context.fill();
        context.stroke();

        context.font = "12px monospace";
        context.textAlign = "left";
        context.fillStyle = "#fff";
        context.strokeStyle = "#000";
        context.lineWidth = 3;
        const hint = this.big ? "M / tap to close, scroll to zoom" : "M";
        context.strokeText(hint, 6, size - 7);
        context.fillText(hint, 6, size - 7);
    }

    private markers(
        context: CanvasRenderingContext2D,
        toMap: (x: number, y: number) => { x: number; y: number },
        me: { x: number; y: number },
        size: number,
    ) {
        const half = size / 2;
        const edge = half - 8;
        // Far ones first, so near ones are drawn on top
        const sites = this.pois
            .planned()
            .map((site) => ({
                site,
                d: Math.hypot(site.x - me.x, site.y - me.y),
            }))
            .sort((a, b) => b.d - a.d);

        for (const { site, d } of sites) {
            const p = toMap(site.x, site.y);
            const dx = p.x - half;
            const dy = p.y - half;
            const far = Math.max(Math.abs(dx), Math.abs(dy)) / edge;
            // One off the map is pinned to the side it lies towards
            const x = far > 1 ? half + dx / far : p.x;
            const y = far > 1 ? half + dy / far : p.y;

            context.fillStyle = MARKERS[site.type.name] ?? "#fff";
            context.strokeStyle = "#000";
            context.lineWidth = 2;
            context.beginPath();
            const radius = far > 1 ? 3.5 : this.big ? 7 : 5;
            context.arc(x, y, radius, 0, Math.PI * 2);
            context.fill();
            context.stroke();

            // Those in the mission have a ring round them
            if (this.mission.includes(site)) {
                context.strokeStyle = "#fff";
                context.beginPath();
                context.arc(x, y, radius + 3, 0, Math.PI * 2);
                context.stroke();
                context.strokeStyle = "#000";
            }

            if (!this.big) continue;
            const label = `${site.type.name} ${Math.round(d)}m`;
            context.font = "12px monospace";
            context.textAlign = "center";
            context.lineWidth = 3;
            const wide = context.measureText(label).width / 2 + 4;
            const tx = Math.min(size - wide, Math.max(wide, x));
            const ty = y < 30 ? y + 20 : y - 11;
            context.strokeText(label, tx, ty);
            context.fillStyle = "#fff";
            context.fillText(label, tx, ty);
        }
    }

    // The mission area, dashed
    private edge(
        context: CanvasRenderingContext2D,
        toMap: (x: number, y: number) => { x: number; y: number },
    ) {
        context.strokeStyle = "#ff2d4a";
        context.lineWidth = 2;
        context.setLineDash([6, 4]);
        context.beginPath();
        for (const [ax, ay, bx, by] of this.mission.edges()) {
            const from = toMap(ax, ay);
            const to = toMap(bx, by);
            context.moveTo(from.x, from.y);
            context.lineTo(to.x, to.y);
        }
        context.stroke();
        context.setLineDash([]);
    }

    // Monster spawns: red diamonds
    private nests(
        context: CanvasRenderingContext2D,
        toMap: (x: number, y: number) => { x: number; y: number },
        me: { x: number; y: number },
        range: number,
        size: number,
    ) {
        const r = this.big ? 7 : 5;
        context.fillStyle = "#e0103a";
        context.strokeStyle = "#fff";
        context.lineWidth = 1.5;
        const found = this.monsters.nests(me.x, me.y, range * 1.5);
        for (const nest of found) {
            const { x, y } = toMap(nest.x, nest.y);
            context.beginPath();
            context.moveTo(x, y - r);
            context.lineTo(x + r, y);
            context.lineTo(x, y + r);
            context.lineTo(x - r, y);
            context.closePath();
            context.fill();
            context.stroke();
        }
        if (!this.big) return;

        context.font = "12px monospace";
        context.textAlign = "right";
        context.lineWidth = 3;
        context.strokeStyle = "#000";
        context.fillStyle = "#ff5c7a";
        const key = "\u25c6 Arachnid nest";
        context.strokeText(key, size - 8, size - 7);
        context.fillText(key, size - 8, size - 7);
    }

    // One block of terrain, streets and buildings, a pixel to a tile
    private paint(bx: number, by: number): Block {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = BLOCK;
        const context = canvas.getContext("2d")!;
        let complete = true;

        for (let y = 0; y < BLOCK; y++) {
            for (let x = 0; x < BLOCK; x++) {
                const tx = bx * BLOCK + x;
                const ty = by * BLOCK + y;
                let color = LAND[this.ground.sample(tx, ty)] ?? WATER;

                const site = this.pois.peek(tx, ty);
                if (site === undefined) complete = false;
                else if (site && inside(tx - site.x, ty - site.y)) {
                    const i = at(tx - site.x, ty - site.y);
                    const { cells, paved } = site.layout;
                    const dirt = site.type.ground === "dirt";
                    if (cells[i] === BUILT) color = "#e8e4d8";
                    else if (paved[i] === ROAD) {
                        color = dirt ? "#584232" : "#62666e";
                    } else if (paved[i]) color = dirt ? "#82664c" : "#969694";
                }
                context.fillStyle = color;
                context.fillRect(x, y, 1, 1);
            }
        }
        return { canvas, complete };
    }
}
