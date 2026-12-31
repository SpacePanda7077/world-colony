import { Scene, GameObjects, Animations } from "phaser";
import { Collider, ColliderDesc, World } from "@dimforge/rapier2d-compat";
import { EventBus } from "../../EventBus";
import { Player } from "../player/Player";
import { IsoGround } from "../pro-gen/iso/ground";
import { GRID, IsoPois, REGION } from "../pro-gen/iso/pois";
import { BUILT, RADIUS, at, inside } from "../pro-gen/iso/poi-layout";
import { toScreen, toTile } from "../pro-gen/iso/config";

export const NESTS = {
    count: 2, // in each plot of the map
    health: 200,
    wake: 18, // tiles from a nest at which it puts out guards
    sleep: 32, // and at which it goes quiet again
    guards: 4, // at a time
    every: 5000, // ms to replace a dead one
};
export const ARACHNID = {
    scale: 1.25,
    health: 40,
    damage: 12, // a bite
    wander: 1, // tiles a second
    march: 1.6, // on patrol
    chase: 3.6,
    sight: 11, // tiles at which it goes for the player
    lose: 20, // tiles at which it gives up
    reach: 1.5, // tiles at which it attacks
};
// Roaming groups that come in from off screen
export const PATROL = {
    first: 10, // seconds before the first
    every: 40, // seconds between them
    heat: 0.77, // of that, near a nest or a mission settlement (30% more often)
    size: [5, 8],
    near: 20, // tiles from the player that they appear
    far: 30,
    despawn: 45, // tiles; one that has not seen the player is removed
};
// An arachnid that sees the player calls for help. Kill it to stop the call
export const BREACH = {
    call: 2000, // ms the call takes
    size: 12,
    near: 6, // tiles from the player that they dig up
    far: 10,
    cooldown: 45, // seconds
    interrupted: 4, // seconds before another may try
};
export const MAX_ALIVE = 40;
// How those after the player spread out round them
export const SURROUND = {
    from: 16, // tiles from the player at which they take up places
    close: 6, // how many go in to bite; the rest wait round them
    outer: 4.5, // tiles out that they wait
    lead: 0.6, // seconds ahead of a running player that they aim
    room: 1.1, // tiles they try to keep from each other
};

const CLEAR = RADIUS + 3; // tiles from a settlement's middle to a nest
// Which frames of the sheet do what
const FRAMES = 29;
const ANIMS = {
    idle: { from: 0, to: 4, rate: 8 },
    attack: { from: 5, to: 13, rate: 14 },
    walk: { from: 14, to: 28, rate: 18 },
};

export type Nest = { id: string; x: number; y: number }; // in tiles

type Point = { x: number; y: number };

type Arachnid = {
    sprite: GameObjects.Sprite;
    shadow: GameObjects.Ellipse;
    x: number; // in tiles
    y: number;
    goalX: number;
    goalY: number;
    kind: "guard" | "patrol" | "breach";
    nest?: Nest; // a guard's
    alert: boolean; // has seen the player
    health: number;
    rest: number; // ms before wandering on
    cooldown: number; // ms before attacking again
    stun: number; // ms left reeling from a hit
    pace: number; // some are quicker than others
    turn: number; // which way round things in the way
    place?: { angle: number; radius: number }; // round the player
};

type Active = {
    image: GameObjects.Image;
    timer: number;
};

type Call = {
    caller: Arachnid;
    left: number; // ms
    mist: GameObjects.Ellipse;
    mark: GameObjects.Text;
};

// Arachnid nests, their guards, patrols and breaches. Listen on the EventBus
// for "monster-attack", "bug-breach" and "nest-destroyed"
export class Monsters {
    // Says whether a tile is somewhere that draws more patrols
    hot: (x: number, y: number) => boolean = () => false;
    private list: Nest[];
    private active = new Map<Nest, Active>();
    private bugs: Arachnid[] = [];
    private damaged = new Map<Nest, number>();
    private dead = new Set<Nest>();
    private colliders = new Map<Nest, Collider>();
    private patrolIn = PATROL.first; // seconds
    private breachIn = 0;
    private call: Call | null = null;
    private me: Point = { x: 0, y: 0 };
    private velocity = { x: 0, y: 0 }; // the player's, in tiles a second
    private wave = 0; // changes when a breach still digging is called off

    constructor(
        private scene: Scene,
        private world: World,
        private ground: IsoGround,
        private pois: IsoPois,
        private seed: number,
    ) {
        const sheet = scene.textures.get("arachnid");
        const { width, height } = sheet.getSourceImage();
        for (let i = 0; i < FRAMES; i++) {
            const left = Math.round((i * width) / FRAMES);
            const right = Math.round(((i + 1) * width) / FRAMES);
            sheet.add(i, 0, left, 0, right - left, height);
        }
        for (const [name, { from, to, rate }] of Object.entries(ANIMS)) {
            const key = `arachnid-${name}`;
            if (scene.anims.exists(key)) continue;
            scene.anims.create({
                key,
                frames: Array.from({ length: to - from + 1 }, (_, i) => ({
                    key: "arachnid",
                    frame: from + i,
                })),
                frameRate: rate,
                repeat: name === "attack" ? 0 : -1,
            });
        }

        this.list = this.scatter();

        // Plants keep clear of the nests
        const built = ground.cleared;
        ground.cleared = (x, y, margin) => {
            if (built(x, y, margin)) return true;
            return this.list.some(
                (n) => Math.hypot(x - n.x, y - n.y) < 3 + margin / 2,
            );
        };
    }

    // In the wild between the settlements
    private scatter() {
        let state = Math.imul(this.seed, 83492791) >>> 0;
        const random = () => {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
            return state / 4294967296;
        };
        const sites = this.pois.all();
        const taken = (x: number, y: number) =>
            sites.some(
                (s) => Math.max(Math.abs(x - s.x), Math.abs(y - s.y)) < CLEAR,
            );
        const found: Nest[] = [];
        for (let py = -GRID; py <= GRID; py++) {
            for (let px = -GRID; px <= GRID; px++) {
                let placed = 0;
                for (let i = 0; i < 40 && placed < NESTS.count; i++) {
                    const x = Math.round((px + random() * 0.9 - 0.45) * REGION);
                    const y = Math.round((py + random() * 0.9 - 0.45) * REGION);
                    const close = found.some(
                        (n) => Math.hypot(x - n.x, y - n.y) < 24,
                    );
                    if (close || taken(x, y)) continue;
                    const wet = [-2, 0, 2].some((dx) =>
                        [-2, 0, 2].some((dy) =>
                            this.ground.isWater(x + dx, y + dy),
                        ),
                    );
                    if (wet) continue;
                    found.push({ id: `${found.length}`, x, y });
                    placed++;
                }
            }
        }
        return found;
    }

    // Living nests within `range` tiles, for the minimap
    nests(x: number, y: number, range: number): Nest[] {
        return this.list.filter(
            (n) =>
                !this.dead.has(n) &&
                Math.abs(n.x - x) <= range &&
                Math.abs(n.y - y) <= range,
        );
    }

    // Shoots whatever is at a point on screen, with a shot travelling along
    // (dx, dy). Says what it did, or null if nothing was there
    hit(
        px: number,
        py: number,
        damage: number,
        dx = 0,
        dy = 0,
    ): "hit" | "kill" | null {
        for (const bug of this.bugs) {
            const { sprite } = bug;
            if (Math.hypot(px - sprite.x, py - (sprite.y - 20)) > 30) continue;
            bug.health -= damage;
            bug.alert = true;
            this.splat(px, py, dx, dy);
            if (bug.health <= 0) {
                this.stain(sprite.x, sprite.y);
                this.kill(bug);
                return "kill";
            }
            this.flash(sprite);
            this.flinch(bug, dx, dy);
            return "hit";
        }
        for (const [nest, { image }] of this.active) {
            if (Math.hypot(px - image.x, py - (image.y - 50)) > 60) continue;
            const health = (this.damaged.get(nest) ?? NESTS.health) - damage;
            this.damaged.set(nest, health);
            this.splat(px, py, dx, dy);
            if (health <= 0) {
                this.destroy(nest);
                return "kill";
            }
            this.flash(image);
            return "hit";
        }
        return null;
    }

    // Removes every arachnid, as when the player is brought back to life
    clear() {
        for (const bug of [...this.bugs]) this.remove(bug);
        this.endCall();
        this.wave++;
        this.patrolIn = PATROL.first;
        this.breachIn = BREACH.interrupted;
    }

    // Call every frame
    update(player: Player, delta: number) {
        const ms = Math.min(delta, 100);
        const position = player.physics.position;
        const me = toTile(position.x, position.y + 16);
        this.track(me, ms);
        this.me = me;

        this.updateNests(me, ms);
        this.updatePatrols(me, ms);
        this.surround(me);
        for (const bug of [...this.bugs]) {
            // A death part way through removes the rest
            if (bug.sprite.active) this.think(bug, me, ms);
        }
        this.spread(ms);
        this.updateBreach(me, ms);
    }

    // How fast the player is running, smoothed
    private track(me: Point, delta: number) {
        let x = ((me.x - this.me.x) / delta) * 1000;
        let y = ((me.y - this.me.y) / delta) * 1000;
        if (Math.hypot(x, y) > 12) x = y = 0; // moved there all at once
        const blend = Math.min(1, delta / 200);
        this.velocity.x += (x - this.velocity.x) * blend;
        this.velocity.y += (y - this.velocity.y) * blend;
    }

    // Gives each one after the player its own place round them
    private surround(me: Point) {
        const away = (a: Arachnid) => Math.hypot(a.x - me.x, a.y - me.y);
        const after = this.bugs
            .filter((a) => a.alert && this.call?.caller !== a)
            .filter((a) => away(a) < SURROUND.from)
            .sort((a, b) => away(a) - away(b));
        for (const a of this.bugs) a.place = undefined;
        this.share(after.slice(0, SURROUND.close), me, 1.3);
        this.share(after.slice(SURROUND.close), me, SURROUND.outer);
    }

    // Evenly round the player, in the order they are already in, turned to
    // whichever angle asks the least walking
    private share(bugs: Arachnid[], me: Point, radius: number) {
        const ordered = bugs
            .map((bug) => ({
                bug,
                angle: Math.atan2(bug.y - me.y, bug.x - me.x),
            }))
            .sort((a, b) => a.angle - b.angle);
        const gap = (Math.PI * 2) / ordered.length;
        let sin = 0;
        let cos = 0;
        ordered.forEach(({ angle }, i) => {
            sin += Math.sin(angle - i * gap);
            cos += Math.cos(angle - i * gap);
        });
        const turn = Math.atan2(sin, cos);
        ordered.forEach(({ bug }, i) => {
            bug.place = { angle: turn + i * gap, radius };
        });
    }

    // Where one heads for to get to its place without cutting through
    private approach(a: Arachnid, me: Point): Point {
        const { angle, radius } = a.place!;
        let lx = this.velocity.x * SURROUND.lead;
        let ly = this.velocity.y * SURROUND.lead;
        // Close in, go for where the player is
        if (Math.hypot(a.x - me.x, a.y - me.y) < 2) lx = ly = 0;
        const centre = { x: me.x + lx, y: me.y + ly };
        const d = Math.hypot(a.x - centre.x, a.y - centre.y);
        const now = Math.atan2(a.y - centre.y, a.x - centre.x);
        const off = Math.atan2(Math.sin(angle - now), Math.cos(angle - now));
        const at = (bearing: number, out: number) => ({
            x: centre.x + Math.cos(bearing) * out,
            y: centre.y + Math.sin(bearing) * out,
        });
        // Far off, fan out; nearer, circle round to the place; then close
        if (d > radius + 5) return at(angle, radius + 2.5);
        if (Math.abs(off) > 0.5) {
            const out = Math.max(radius + 1.2, Math.min(d, radius + 2.5));
            return at(now + Math.max(-0.7, Math.min(0.7, off)), out);
        }
        return at(angle, radius);
    }

    // Pushes apart any that are on top of each other
    private spread(delta: number) {
        const most = (2.5 * delta) / 1000;
        for (let i = 0; i < this.bugs.length; i++) {
            const a = this.bugs[i];
            // Not inside the player either
            const px = a.x - this.me.x;
            const py = a.y - this.me.y;
            const gap = Math.hypot(px, py);
            if (gap > 0.01 && gap < 1) {
                const out = Math.min(most, 1 - gap) / gap;
                this.nudge(a, px * out, py * out);
            }
            for (let j = i + 1; j < this.bugs.length; j++) {
                const b = this.bugs[j];
                let dx = b.x - a.x;
                let dy = b.y - a.y;
                let d = Math.hypot(dx, dy);
                if (d >= SURROUND.room) continue;
                if (d < 0.01) [dx, dy, d] = [1, 0, 1];
                const push = Math.min(most, (SURROUND.room - d) / 2);
                this.nudge(a, (-dx / d) * push, (-dy / d) * push);
                this.nudge(b, (dx / d) * push, (dy / d) * push);
            }
        }
    }

    private nudge(a: Arachnid, dx: number, dy: number) {
        if (this.blocked(a.x + dx, a.y + dy)) return;
        a.x += dx;
        a.y += dy;
        this.put(a);
    }

    private updateNests(me: Point, delta: number) {
        for (const nest of this.nests(me.x, me.y, NESTS.wake)) {
            if (this.active.has(nest)) continue;
            if (Math.hypot(nest.x - me.x, nest.y - me.y) >= NESTS.wake) {
                continue;
            }
            this.active.set(nest, this.wake(nest));
            // Its guards are already about
            for (let i = this.guards(nest); i < NESTS.guards; i++) {
                this.fromNest(nest);
            }
        }

        for (const [nest, active] of this.active) {
            if (Math.hypot(nest.x - me.x, nest.y - me.y) > NESTS.sleep) {
                active.image.destroy();
                this.active.delete(nest);
                for (const bug of [...this.bugs]) {
                    if (bug.nest === nest && !bug.alert) this.remove(bug);
                }
                continue;
            }
            if (this.guards(nest) >= NESTS.guards) {
                active.timer = NESTS.every;
                continue;
            }
            active.timer -= delta;
            if (active.timer <= 0) {
                active.timer = NESTS.every;
                this.fromNest(nest);
            }
        }
    }

    private guards(nest: Nest) {
        return this.bugs.filter((bug) => bug.nest === nest).length;
    }

    private fromNest(nest: Nest) {
        if (this.bugs.length >= MAX_ALIVE) return;
        const x = nest.x + 0.5 + (Math.random() - 0.5) * 3;
        const y = nest.y + 1.8 + Math.random();
        this.spawn("guard", x, y, nest);
    }

    private wake(nest: Nest): Active {
        const p = toScreen(nest.x + 0.5, nest.y + 0.5);
        const image = this.scene.add
            .image(p.x, p.y, "arachnid-nest", (nest.x + nest.y) & 1)
            .setOrigin(0.5, 0.92)
            .setScale(0.8)
            .setDepth(p.y);
        // The collider stays; a nest is woken many times
        if (!this.colliders.has(nest)) {
            const shape = ColliderDesc.ball(28).setTranslation(p.x, p.y - 8);
            this.colliders.set(nest, this.world.createCollider(shape));
        }
        return { image, timer: NESTS.every };
    }

    private destroy(nest: Nest) {
        this.dead.add(nest);
        const { image } = this.active.get(nest)!;
        this.burst(image.x, image.y - 20, 40);
        image.destroy();
        this.active.delete(nest);
        const collider = this.colliders.get(nest);
        if (collider) this.world.removeCollider(collider, false);
        EventBus.emit("nest-destroyed", nest);
    }

    private updatePatrols(me: Point, delta: number) {
        const near = this.nests(me.x, me.y, 30).length > 0;
        const rate = near || this.hot(me.x, me.y) ? 1 / PATROL.heat : 1;
        this.patrolIn -= (delta / 1000) * rate;
        if (this.patrolIn > 0) return;
        this.patrolIn = PATROL.every;

        // From the side the nearest nest is on
        const away = (n: Nest) => Math.hypot(n.x - me.x, n.y - me.y);
        const nest = this.list
            .filter((n) => !this.dead.has(n))
            .sort((a, b) => away(a) - away(b))[0];
        let start: Point | null = null;
        for (let i = 0; i < 24 && !start; i++) {
            const angle =
                nest && i < 12
                    ? Math.atan2(nest.y - me.y, nest.x - me.x) +
                      (Math.random() - 0.5) * 1.2
                    : Math.random() * Math.PI * 2;
            start = this.around(me, angle, PATROL.near, PATROL.far);
        }
        if (!start) {
            this.patrolIn = 5; // nowhere to put it; try again soon
            return;
        }

        // Heading past the player, not straight at them
        const goalX = me.x * 2 - start.x + (Math.random() - 0.5) * 16;
        const goalY = me.y * 2 - start.y + (Math.random() - 0.5) * 16;
        const [min, max] = PATROL.size;
        const size = min + Math.floor(Math.random() * (max - min + 1));
        for (let i = 0; i < size && this.bugs.length < MAX_ALIVE; i++) {
            const ox = (Math.random() - 0.5) * 3;
            const oy = (Math.random() - 0.5) * 3;
            const bug = this.spawn("patrol", start.x + ox, start.y + oy);
            bug.goalX = goalX + ox;
            bug.goalY = goalY + oy;
        }
    }

    // A clear spot at some distance from a point
    private around(from: Point, angle: number, near: number, far: number) {
        const d = near + Math.random() * (far - near);
        const x = from.x + Math.cos(angle) * d;
        const y = from.y + Math.sin(angle) * d;
        return this.blocked(x, y) ? null : { x, y };
    }

    private updateBreach(me: Point, delta: number) {
        const call = this.call;
        if (call) {
            call.left -= delta;
            const { x, y } = call.caller.sprite;
            const pulse = 1 + Math.sin(this.scene.time.now / 90) * 0.25;
            call.mist.setPosition(x, y - 20).setScale(pulse);
            call.mist.setDepth(y + 1);
            call.mark.setPosition(x, y - 75).setScale(pulse);
            if (call.left <= 0) {
                this.endCall();
                this.breach(me);
            }
            return;
        }

        this.breachIn -= delta / 1000;
        if (this.breachIn > 0) return;
        const caller = this.bugs.find(
            (bug) => bug.alert && Math.hypot(me.x - bug.x, me.y - bug.y) > 2,
        );
        if (!caller) return;
        caller.sprite.play("arachnid-idle");
        this.call = {
            caller,
            left: BREACH.call,
            mist: this.scene.add.ellipse(0, 0, 90, 60, 0xff8c1a, 0.45),
            mark: this.scene.add
                .text(0, 0, "!", {
                    fontSize: "34px",
                    fontStyle: "bold",
                    color: "#ffb02e",
                    stroke: "#000000",
                    strokeThickness: 5,
                })
                .setOrigin(0.5)
                .setDepth(900_000_000),
        };
    }

    private endCall() {
        this.call?.mist.destroy();
        this.call?.mark.destroy();
        this.call = null;
    }

    private breach(me: Point) {
        this.breachIn = BREACH.cooldown;
        const wave = this.wave;
        let holes = 0;
        for (let i = 0; i < 40 && holes < BREACH.size; i++) {
            const angle = Math.random() * Math.PI * 2;
            const spot = this.around(me, angle, BREACH.near, BREACH.far);
            if (!spot) continue;
            // They dig up one after another
            this.scene.time.delayedCall(holes++ * 250, () => {
                if (wave !== this.wave || this.bugs.length >= MAX_ALIVE) return;
                const bug = this.spawn("breach", spot.x, spot.y);
                bug.alert = true;
                this.burst(bug.sprite.x, bug.sprite.y, 24);
            });
        }
        EventBus.emit("bug-breach");
    }

    private spawn(
        kind: Arachnid["kind"],
        x: number,
        y: number,
        nest?: Nest,
    ) {
        const shadow = this.scene.add
            .ellipse(0, 0, 48, 20, 0x000000, 0.3)
            .setDepth(-500_000);
        const sprite = this.scene.add
            .sprite(0, 0, "arachnid", 0)
            .setOrigin(0.5, 0.88)
            .setScale(ARACHNID.scale);
        const bug: Arachnid = {
            sprite,
            shadow,
            x,
            y,
            goalX: x,
            goalY: y,
            kind,
            nest,
            alert: false,
            health: ARACHNID.health,
            rest: 0,
            cooldown: 0,
            stun: 0,
            pace: 0.9 + Math.random() * 0.25,
            turn: Math.random() < 0.5 ? -1 : 1,
        };
        this.put(bug);
        this.bugs.push(bug);
        return bug;
    }

    private think(a: Arachnid, me: Point, delta: number) {
        const toPlayer = Math.hypot(me.x - a.x, me.y - a.y);
        if (toPlayer < ARACHNID.sight) a.alert = true;
        else if (toPlayer > ARACHNID.lose * (a.kind === "breach" ? 2 : 1)) {
            a.alert = false;
        }
        if (!a.alert && a.kind !== "guard" && toPlayer > PATROL.despawn) {
            this.remove(a);
            return;
        }

        a.cooldown -= delta;
        a.rest -= delta;
        a.stun -= delta;
        if (a.stun > 0) return;
        // Stands still while calling
        if (this.call?.caller === a) return;
        const attacking =
            a.sprite.anims.currentAnim?.key === "arachnid-attack" &&
            a.sprite.anims.isPlaying;
        if (attacking) return;

        if (a.alert && toPlayer < ARACHNID.reach) {
            if (a.cooldown <= 0) {
                a.cooldown = 900;
                a.sprite.play("arachnid-attack");
                a.sprite.once(Animations.Events.ANIMATION_COMPLETE, () =>
                    a.sprite.play("arachnid-idle"),
                );
                // The bite lands part way through, so it can be escaped
                this.scene.time.delayedCall(220, () => this.bite(a));
            }
            return;
        }

        const arrived = Math.hypot(a.goalX - a.x, a.goalY - a.y) < 0.3;
        if (a.alert) {
            const goal = a.place ? this.approach(a, me) : me;
            a.goalX = goal.x;
            a.goalY = goal.y;
        } else if (a.rest <= 0 && arrived) {
            // Guards stay by their nest; a patrol that is there drifts on
            const home = a.nest ?? a;
            a.goalX = home.x + (Math.random() - 0.5) * 10;
            a.goalY = home.y + (Math.random() - 0.5) * 10;
            a.rest = 1000 + Math.random() * 3000;
        }

        const dx = a.goalX - a.x;
        const dy = a.goalY - a.y;
        const far = Math.hypot(dx, dy);
        if (far < 0.3) {
            a.sprite.play("arachnid-idle", true);
            // Waiting ones watch the player
            if (a.alert) a.sprite.setFlipX(me.x - a.x - (me.y - a.y) < 0);
            return;
        }
        const speed = a.alert
            ? ARACHNID.chase
            : a.kind === "patrol"
              ? ARACHNID.march
              : ARACHNID.wander;
        const step = Math.min(far, (speed * a.pace * delta) / 1000);
        // No path finding yet: feel for a way round whatever is in the way,
        // keeping to one side so it doesn't dither
        const ahead = Math.atan2(dy, dx);
        let moved = false;
        const stuck = this.blocked(a.x, a.y); // free to walk out
        for (const veer of [0, 0.8, 1.6, -0.8, -1.6]) {
            const bearing = ahead + veer * a.turn;
            const x = a.x + Math.cos(bearing) * step;
            const y = a.y + Math.sin(bearing) * step;
            // Looks a little further than the step, so as not to hug walls
            const lookX = a.x + Math.cos(bearing) * 0.6;
            const lookY = a.y + Math.sin(bearing) * 0.6;
            const shut = this.blocked(x, y) || this.blocked(lookX, lookY);
            if (shut && !stuck) continue;
            if (veer < 0) a.turn = -a.turn;
            a.x = x;
            a.y = y;
            moved = true;
            break;
        }
        if (!moved) {
            a.goalX = a.x;
            a.goalY = a.y;
            a.sprite.play("arachnid-idle", true);
            return;
        }
        a.sprite.play("arachnid-walk", true);
        a.sprite.setFlipX(dx - dy < 0); // towards the left of the screen
        this.put(a);
    }

    private bite(a: Arachnid) {
        if (!a.sprite.active || a.stun > 0) return;
        const far = Math.hypot(this.me.x - a.x, this.me.y - a.y);
        if (far > ARACHNID.reach + 0.4) return;
        EventBus.emit("monster-attack", {
            type: "arachnid",
            damage: ARACHNID.damage,
            x: a.sprite.x, // where it came from, on screen
            y: a.sprite.y,
        });
    }

    // Knocked back a little, and held for a moment
    private flinch(a: Arachnid, dx: number, dy: number) {
        a.stun = 110;
        const to = toTile(a.sprite.x + dx * 7, a.sprite.y + dy * 7);
        if (this.blocked(to.x, to.y)) return;
        a.x = to.x;
        a.y = to.y;
        this.put(a);
    }

    // Spray out of the far side of a wound
    private splat(x: number, y: number, dx: number, dy: number) {
        for (let i = 0; i < 4; i++) {
            const drop = this.scene.add
                .circle(x, y, 2 + Math.random() * 2, 0x9be22d)
                .setDepth(y + 40);
            this.scene.tweens.add({
                targets: drop,
                x: x + dx * 30 + (Math.random() - 0.5) * 30,
                y: y + dy * 30 + (Math.random() - 0.3) * 30,
                alpha: 0,
                duration: 220,
                onComplete: () => drop.destroy(),
            });
        }
    }

    // What a dead one leaves on the ground for a while
    private stain(x: number, y: number) {
        const stain = this.scene.add
            .ellipse(x, y - 4, 46, 22, 0x4f7d12, 0.6)
            .setDepth(-450_000);
        this.scene.tweens.add({
            targets: stain,
            alpha: 0,
            delay: 6000,
            duration: 2000,
            onComplete: () => stain.destroy(),
        });
    }

    // Water or a building
    private blocked(x: number, y: number) {
        const tx = Math.floor(x);
        const ty = Math.floor(y);
        if (this.ground.isWater(tx, ty)) return true;
        const site = this.pois.peek(tx, ty);
        if (!site) return false;
        const [i, j] = [tx - site.x, ty - site.y];
        return inside(i, j) && site.layout.cells[at(i, j)] === BUILT;
    }

    private put({ sprite, shadow, x, y }: Arachnid) {
        const p = toScreen(x, y);
        sprite.setPosition(p.x, p.y).setDepth(p.y);
        shadow.setPosition(p.x, p.y - 4);
    }

    private flash(target: GameObjects.Sprite | GameObjects.Image) {
        target.setTint(0xff5555);
        this.scene.time.delayedCall(80, () => {
            if (target.active) target.clearTint();
        });
    }

    // Bits flying up, for a death or a breach
    private burst(x: number, y: number, size: number) {
        for (let i = 0; i < 6; i++) {
            const bit = this.scene.add
                .circle(x, y, size / 6, 0x6b4a32)
                .setDepth(y + 2);
            const angle = (i / 6) * Math.PI * 2;
            this.scene.tweens.add({
                targets: bit,
                x: x + Math.cos(angle) * size,
                y: y + Math.sin(angle) * size * 0.5 - size / 3,
                alpha: 0,
                duration: 350,
                onComplete: () => bit.destroy(),
            });
        }
    }

    private kill(bug: Arachnid) {
        this.burst(bug.sprite.x, bug.sprite.y - 16, 30);
        if (this.call?.caller === bug) {
            this.endCall();
            this.breachIn = BREACH.interrupted;
        }
        this.remove(bug);
    }

    private remove(bug: Arachnid) {
        const index = this.bugs.indexOf(bug);
        if (index < 0) return;
        this.bugs.splice(index, 1);
        if (this.call?.caller === bug) this.endCall();
        bug.sprite.destroy();
        bug.shadow.destroy();
    }
}
