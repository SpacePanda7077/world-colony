import { Scene, GameObjects } from "phaser";
import { EventBus } from "../../EventBus";
import { Player } from "../player/Player";
import { IsoPois, REGION, Site, region } from "../pro-gen/iso/pois";
import { toScreen, toTile } from "../pro-gen/iso/config";

export const MISSION = {
    grace: 10, // seconds allowed outside
};

export type Edge = [ax: number, ay: number, bx: number, by: number]; // tiles

const SIDES = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
];

// Where the mission is played: the plots of its settlements and those on the
// way between them. Leaving starts a countdown, and when that runs out the
// player is brought back to the nearest of the mission's settlements
export class MissionArea {
    private left = MISSION.grace;
    private outside = false;
    private warning: GameObjects.Text;
    private line: GameObjects.Graphics;
    private sites: Site[] = [];
    private plots = new Set<string>();

    constructor(
        private scene: Scene,
        private pois: IsoPois,
        private player: Player,
    ) {
        this.line = scene.add.graphics().setDepth(-400_000);
        this.warning = scene.add
            .text(0, 0, "", {
                fontSize: "28px",
                fontStyle: "bold",
                align: "center",
                color: "#ffffff",
                backgroundColor: "#b00020dd",
                padding: { x: 20, y: 12 },
            })
            .setOrigin(0.5)
            .setScrollFactor(0)
            .setDepth(1_000_000_000)
            .setVisible(false);
    }

    // Makes the area cover these settlements. Call again during a mission to
    // widen it to the next one
    setArea(names: string[]) {
        this.sites = names.map((name) => this.pois.find(name));
        this.plots.clear();
        let x = region(this.sites[0].x);
        let y = region(this.sites[0].y);
        this.plots.add(`${x},${y}`);
        for (const site of this.sites) {
            const [toX, toY] = [region(site.x), region(site.y)];
            while (x !== toX || y !== toY) {
                if (x !== toX) x += Math.sign(toX - x);
                else y += Math.sign(toY - y);
                this.plots.add(`${x},${y}`);
            }
        }
        this.left = MISSION.grace;
        this.drawEdge();
    }

    includes(site: Site) {
        return this.sites.includes(site);
    }

    contains(tx: number, ty: number) {
        return this.plots.has(`${region(tx)},${region(ty)}`);
    }

    containsPlayer() {
        const { x, y } = this.player.physics.position;
        const feet = toTile(x, y + 16);
        return this.contains(feet.x, feet.y);
    }

    // The mission's settlement closest to the player
    nearest(): Site {
        const { x, y } = this.player.physics.position;
        const me = toTile(x, y + 16);
        const away = (s: Site) => Math.hypot(s.x - me.x, s.y - me.y);
        return [...this.sites].sort((a, b) => away(a) - away(b))[0];
    }

    // Is this tile within `range` of one of the mission's settlements?
    near(tx: number, ty: number, range: number) {
        return this.sites.some((s) => Math.hypot(s.x - tx, s.y - ty) < range);
    }

    // Puts the player on the street at one of the mission's settlements
    moveTo(site: Site) {
        const to = this.pois.entrance(site);
        this.player.physics.rigidBody.setTranslation(
            { x: to.x, y: to.y - 16 },
            true,
        );
    }

    // The outline of the area
    edges(): Edge[] {
        const found: Edge[] = [];
        for (const id of this.plots) {
            const [rx, ry] = id.split(",").map(Number);
            const [cx, cy] = [rx * REGION, ry * REGION];
            const h = REGION / 2;
            for (const [dx, dy] of SIDES) {
                if (this.plots.has(`${rx + dx},${ry + dy}`)) continue;
                found.push([
                    cx + (dx || -1) * h,
                    cy + (dy || -1) * h,
                    cx + (dx || 1) * h,
                    cy + (dy || 1) * h,
                ]);
            }
        }
        return found;
    }

    // Call every frame
    update() {
        if (this.containsPlayer()) {
            if (this.outside) EventBus.emit("mission-area-returned");
            this.outside = false;
            this.left = MISSION.grace;
            this.warning.setVisible(false);
            return;
        }

        if (!this.outside) EventBus.emit("mission-area-left");
        this.outside = true;
        // Real time, so a slow frame rate doesn't stretch the countdown
        this.left -= Math.min(this.scene.game.loop.rawDelta, 500) / 1000;
        if (this.left <= 0) {
            this.bringBack();
            return;
        }
        const { width, height } = this.scene.scale;
        this.warning
            .setText(`Return to the mission area\n${Math.ceil(this.left)}`)
            .setPosition(width / 2, height * 0.25)
            .setVisible(true);
    }

    private bringBack() {
        this.moveTo(this.nearest());
        this.left = MISSION.grace;
        EventBus.emit("mission-area-timeout");
    }

    // A dashed red line on the ground
    private drawEdge() {
        this.line.clear().lineStyle(5, 0xff2d4a, 0.85);
        for (const [ax, ay, bx, by] of this.edges()) {
            const dashes = REGION / 2;
            for (let d = 0; d < dashes; d++) {
                const at = (t: number) =>
                    toScreen(ax + (bx - ax) * t, ay + (by - ay) * t);
                const from = at(d / dashes);
                const to = at((d + 0.6) / dashes);
                this.line.lineBetween(from.x, from.y, to.x, to.y);
            }
        }
    }
}
