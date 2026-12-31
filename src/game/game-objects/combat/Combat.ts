import { Scene, Scenes, GameObjects, Input } from "phaser";
import { EventBus } from "../../EventBus";
import { Player } from "../player/Player";
import { MissionArea } from "../mission/MissionArea";
import { Monsters } from "../monsters/Monsters";
import { IsoPois } from "../pro-gen/iso/pois";
import { BUILT, at, inside } from "../pro-gen/iso/poi-layout";
import { toTile } from "../pro-gen/iso/config";
import { Sfx } from "./Sfx";

export const GUN = {
    damage: 10,
    rate: 8, // shots a second
    speed: 900, // pixels a second
    range: 520, // pixels
    spread: 0.03, // radians either way, on the first shot
    bloom: 0.012, // added by each shot
    worst: 0.14, // as wide as it gets
    magazine: 30,
    reload: 1600, // ms
};
export const HEALTH = {
    max: 100,
    regen: 4, // a second
    delay: 8000, // ms without being hurt before it comes back
};
// How fast the player moves, as a share of normal
export const SLOW = {
    firing: 0.45,
    reloading: 0.75,
    staggered: 0.4,
    hurt: 0.8, // while health is low
};
// What a bite does to the body
export const IMPACT = {
    knock: 360, // pixels a second, away from it
    stagger: 350, // ms
    hits: 3, // this many within `within` ms knock the player down
    within: 1300,
    down: 800, // ms on the ground
    safe: 2500, // ms after that before it can happen again
};
// A leap out of the way, landing flat. Bites miss while in the air
export const DIVE = {
    speed: 460, // pixels a second
    air: 320, // ms
    prone: 420, // ms on the ground after
    rest: 500, // ms after getting up before the next
    height: 22, // pixels off the ground at the top
};
const LOW = 35; // health
const HEIGHT = 12; // of the gun above the middle of the player, in pixels
const DROP = 28; // and above the ground

type Bullet = {
    line: GameObjects.Rectangle;
    vx: number;
    vy: number;
    left: number; // pixels still to fly
};

// The player's gun and health. Hold the mouse button to fire, R to reload.
// Listen for "player-died" on the EventBus
export class Combat {
    health = HEALTH.max;
    private ammo = GUN.magazine;
    private reloading = 0; // ms left
    private wait = 0; // ms before the next shot
    private unhurt = 0; // ms
    private holding = false;
    private bullets: Bullet[] = [];
    private gun: GameObjects.Rectangle;
    private bar: GameObjects.Graphics;
    private label: GameObjects.Text;
    private cross: GameObjects.Graphics;
    private blood: GameObjects.Graphics;
    private sfx = new Sfx();
    private speed: number;
    private color: number;
    private bloom = 0;
    private kick = 0; // how far the gun is thrown back
    private jolt = { x: 0, y: 0 }; // and the camera
    private lean = { x: 0, y: 0 }; // the camera looks towards the aim
    private stagger = 0; // ms
    private down = 0; // ms
    private safe = 0; // ms
    private slow = 1;
    private recent: number[] = []; // when the last bites landed
    private clock = 0;
    private flash = 0; // ms the body stays white
    private pain = 0; // 0 to 1, of red round the screen
    private from = 0; // the direction of the last bite
    private marker = 0; // ms the hit marker shows
    private killed = false;
    private beat = 0;
    private diving = 0; // ms left in the air
    private prone = 0; // ms left flat after it
    private rest = 0; // ms before another
    private leap = { x: 1, y: 0 };
    private keys: Input.Keyboard.Key[];
    private notice: GameObjects.Text;

    constructor(
        private scene: Scene,
        private player: Player,
        private monsters: Monsters,
        private pois: IsoPois,
        private mission: MissionArea,
    ) {
        this.gun = scene.add
            .rectangle(0, 0, 30, 8, 0x222831)
            .setStrokeStyle(2, 0x000000)
            .setOrigin(0.15, 0.5);
        const hud = <T extends GameObjects.Graphics | GameObjects.Text>(
            item: T,
        ) => item.setScrollFactor(0).setDepth(1_000_000_000) as T;
        this.bar = hud(scene.add.graphics());
        const style = {
            fontSize: "16px",
            backgroundColor: "#000000aa",
            padding: { x: 8, y: 4 },
        };
        this.label = hud(scene.add.text(12, 0, "", style));
        this.notice = hud(
            scene.add.text(0, 0, "", { ...style, fontSize: "24px" }),
        )
            .setOrigin(0.5)
            .setVisible(false);
        monsters.hot = (x, y) => mission.near(x, y, 40);
        this.blood = hud(scene.add.graphics());
        this.cross = hud(scene.add.graphics());
        this.speed = player.physics.speed;
        this.color = player.body.fillColor;
        scene.input.setDefaultCursor("none");
        this.keys = ["w", "a", "s", "d"].map((key) =>
            scene.input.keyboard!.addKey(key),
        );
        scene.input.keyboard!.on("keydown-SPACE", this.dive);

        // Not when the press is on a button
        scene.input.on("pointerdown", this.press);
        scene.input.on("pointerup", this.release);
        scene.input.on("pointerupoutside", this.release);
        scene.input.keyboard!.on("keydown-R", this.reload);
        scene.input.keyboard!.on("keydown-N", () => {
            this.sfx.muted = !this.sfx.muted;
        });
        scene.input.keyboard!.on("keydown", () => this.sfx.wake());
        EventBus.on("monster-attack", this.hurt);
        EventBus.on("bug-breach", this.warn);
        const off = () => {
            EventBus.off("monster-attack", this.hurt);
            EventBus.off("bug-breach", this.warn);
        };
        scene.events.once(Scenes.Events.SHUTDOWN, off);
        scene.events.once(Scenes.Events.DESTROY, off);
    }

    private press = (_: Input.Pointer, over: GameObjects.GameObject[]) => {
        this.sfx.wake();
        this.holding = over.length === 0;
    };

    private release = () => {
        this.holding = false;
    };

    private reload = () => {
        if (this.reloading > 0 || this.ammo === GUN.magazine) return;
        this.reloading = GUN.reload;
        this.sfx.click(500);
    };

    // The way the player is running, or else the way they are aiming
    private dive = () => {
        if (this.down > 0 || this.diving > 0 || this.rest > 0) return;
        const [w, a, s, d] = this.keys.map((key) => (key.isDown ? 1 : 0));
        let x = d - a;
        let y = s - w;
        if (!x && !y) {
            const pointer = this.scene.input.activePointer;
            const target = this.scene.cameras.main.getWorldPoint(
                pointer.x,
                pointer.y,
            );
            x = target.x - this.player.body.x;
            y = target.y - this.player.body.y;
        }
        const far = Math.hypot(x, y) || 1;
        this.leap = { x: x / far, y: y / far };
        this.diving = DIVE.air;
        this.rest = DIVE.air + DIVE.prone + DIVE.rest;
        this.stagger = 0;
        this.sfx.wake();
        this.sfx.dive();
    };

    // In the air, then flat on the ground
    private fall(delta: number) {
        this.rest -= delta;
        this.prone -= delta;
        if (this.diving <= 0) return;
        this.diving -= delta;
        const push = this.player.physics.push;
        push.x = this.leap.x * DIVE.speed;
        push.y = this.leap.y * DIVE.speed;
        if (this.diving > 0) return;

        // Landed
        this.prone = DIVE.prone;
        push.x *= 0.4;
        push.y *= 0.4;
        const feet = this.player.physics.position.y + 30;
        this.spray(this.player.body.x, feet, -Math.PI / 2, 0xb9a48a);
        this.scene.cameras.main.shake(90, 0.004);
    }

    private say(text: string) {
        const { width, height } = this.scene.scale;
        this.notice
            .setText(text)
            .setPosition(width / 2, height * 0.15)
            .setVisible(true);
        this.scene.time.delayedCall(2000, () => this.notice.setVisible(false));
    }

    private warn = () => this.say("BUG BREACH");

    private hurt = ({
        damage,
        x,
        y,
    }: {
        damage: number;
        x?: number;
        y?: number;
    }) => {
        if (this.diving > 0) return; // it missed
        this.health -= damage;
        this.unhurt = 0;
        this.pain = 1;
        this.flash = 90;
        this.sfx.hurt();
        this.scene.cameras.main.shake(160, 0.009);

        // Thrown away from what bit
        const body = this.player.body;
        this.from = Math.atan2((y ?? body.y) - body.y, (x ?? body.x) - body.x);
        const push = this.player.physics.push;
        push.x -= Math.cos(this.from) * IMPACT.knock;
        push.y -= Math.sin(this.from) * IMPACT.knock;
        const force = Math.hypot(push.x, push.y);
        const most = IMPACT.knock * 2;
        if (force > most) {
            push.x *= most / force;
            push.y *= most / force;
        }
        this.stagger = IMPACT.stagger;
        this.bloom = GUN.worst - GUN.spread; // aim is thrown off
        this.spray(body.x, body.y, this.from + Math.PI);

        this.recent = this.recent.filter((t) => this.clock - t < IMPACT.within);
        this.recent.push(this.clock);
        if (this.recent.length >= IMPACT.hits && this.safe <= 0) {
            this.recent = [];
            this.down = IMPACT.down;
            this.safe = IMPACT.down + IMPACT.safe;
            this.scene.cameras.main.shake(300, 0.016);
        }
        if (this.health > 0) return;

        this.health = HEALTH.max;
        this.ammo = GUN.magazine;
        this.reloading = 0;
        this.down = this.stagger = this.pain = 0;
        this.diving = this.prone = 0;
        this.recent = [];
        push.x = push.y = 0;
        this.monsters.clear();
        this.mission.moveTo(this.mission.nearest());
        this.say("YOU DIED");
        EventBus.emit("player-died");
    };

    // Call every frame
    update(delta: number) {
        const ms = Math.min(delta, 100);
        this.clock += ms;
        this.stagger -= ms;
        this.down -= ms;
        this.safe -= ms;
        this.flash -= ms;
        this.marker -= ms;
        this.fall(ms);

        const body = this.player.body;
        const hand = {
            x: body.x,
            y: this.player.physics.position.y - HEIGHT,
        };
        const pointer = this.scene.input.activePointer;
        const camera = this.scene.cameras.main;
        const target = camera.getWorldPoint(pointer.x, pointer.y);
        const angle = Math.atan2(target.y - hand.y, target.x - hand.x);
        const firing = this.holding && pointer.isDown && this.down <= 0;

        this.wait -= ms;
        if (this.reloading > 0) {
            this.reloading -= ms;
            if (this.reloading <= 0) {
                this.ammo = GUN.magazine;
                this.sfx.click(900);
            }
        } else if (firing && this.wait <= 0) {
            this.wait = 1000 / GUN.rate;
            this.fire(hand, angle);
        }

        this.move(firing, ms);
        this.pose(hand, angle, ms);
        this.aim(pointer, ms);
        this.fly(ms);

        this.unhurt += ms;
        if (this.unhurt > HEALTH.delay) {
            const healed = this.health + (HEALTH.regen * ms) / 1000;
            this.health = Math.min(HEALTH.max, healed);
        }
        if (this.health <= LOW && (this.beat -= ms) <= 0) {
            this.beat = 800;
            this.sfx.heartbeat();
        }
        this.bleed(ms);
        this.draw();
    }

    // Shooting and being bitten slow the player down
    private move(firing: boolean, delta: number) {
        let slow = 1;
        // Nothing to steer with in the air or on the ground
        if (this.diving > 0 || this.prone > 0) this.slow = slow = 0;
        else if (firing && this.reloading <= 0) slow = SLOW.firing;
        else if (this.reloading > 0) slow = SLOW.reloading;
        if (this.stagger > 0) slow = Math.min(slow, SLOW.staggered);
        if (this.health <= LOW) slow *= SLOW.hurt;
        // Eases between speeds, so it feels like weight
        this.slow += (slow - this.slow) * Math.min(1, delta / 90);
        this.player.physics.speed =
            this.down > 0 || this.diving > 0 || this.prone > 0 ? 0 : this.speed * this.slow;
    }

    // The body and gun
    private pose(
        hand: { x: number; y: number },
        angle: number,
        delta: number,
    ) {
        const body = this.player.body;
        body.setFillStyle(this.flash > 0 ? 0xffffff : this.color);
        // Flat on the ground, then up again
        const side = this.leap.x < 0 ? -1 : 1;
        const flat = this.diving > 0 || this.prone > 0;
        body.setRotation(
            this.down > 0 ? Math.PI / 2 : flat ? (side * Math.PI) / 2 : 0,
        );
        if (this.diving > 0) {
            const air = Math.sin((this.diving / DIVE.air) * Math.PI);
            body.y -= air * DIVE.height;
            hand.y -= air * DIVE.height;
        } else if (this.prone > 0) {
            body.y += 16;
            hand.y += 16;
        }

        this.kick *= Math.exp(-delta / 45);
        this.gun
            .setVisible(this.down <= 0)
            .setPosition(
                hand.x - Math.cos(angle) * this.kick,
                hand.y - Math.sin(angle) * this.kick,
            )
            .setRotation(angle)
            .setDepth(body.depth + (Math.sin(angle) < 0 ? -1 : 2));
    }

    // The crosshair, and the camera
    private aim(pointer: Input.Pointer, delta: number) {
        this.bloom *= Math.exp(-delta / 220);
        const fade = Math.exp(-delta / 70);
        this.jolt.x *= fade;
        this.jolt.y *= fade;
        const { width, height } = this.scene.scale;
        const reach = Math.min(1, delta / 160);
        const toX = ((pointer.x - width / 2) / width) * 90;
        const toY = ((pointer.y - height / 2) / height) * 70;
        this.lean.x += (toX - this.lean.x) * reach;
        this.lean.y += (toY - this.lean.y) * reach;
        // The offset is taken away from where the camera looks
        this.scene.cameras.main.setFollowOffset(
            Math.round(-this.lean.x - this.jolt.x),
            Math.round(-this.lean.y - this.jolt.y),
        );

        const gap = 6 + (this.bloom + GUN.spread) * 140;
        const { x, y } = pointer;
        this.cross.clear().lineStyle(2, 0xffffff, 0.9);
        for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
        ]) {
            this.cross.lineBetween(
                x + dx * gap,
                y + dy * gap,
                x + dx * (gap + 7),
                y + dy * (gap + 7),
            );
        }
        this.cross.fillStyle(0xffffff).fillCircle(x, y, 1.5);
        if (this.marker > 0) {
            this.cross.lineStyle(3, this.killed ? 0xff3b30 : 0xffffff);
            for (const [dx, dy] of [
                [1, 1],
                [-1, 1],
                [1, -1],
                [-1, -1],
            ]) {
                this.cross.lineBetween(
                    x + dx * 5,
                    y + dy * 5,
                    x + dx * 12,
                    y + dy * 12,
                );
            }
        }
    }

    private fire(hand: { x: number; y: number }, angle: number) {
        const spread = GUN.spread + this.bloom;
        const aim = angle + (Math.random() - 0.5) * 2 * spread;
        const [cos, sin] = [Math.cos(aim), Math.sin(aim)];
        const line = this.scene.add
            .rectangle(hand.x + cos * 30, hand.y + sin * 30, 24, 3, 0xffe27a)
            .setRotation(aim);
        this.bullets.push({
            line,
            vx: cos * GUN.speed,
            vy: sin * GUN.speed,
            left: GUN.range,
        });

        this.bloom = Math.min(GUN.worst - GUN.spread, this.bloom + GUN.bloom);
        this.kick = 7;
        this.jolt.x = -cos * 5;
        this.jolt.y = -sin * 5;
        this.scene.cameras.main.shake(60, 0.0018);
        this.sfx.shot();

        const depth = this.player.body.depth + 3;
        const flash = this.scene.add
            .star(line.x, line.y, 5, 4, 14, 0xfff3b0)
            .setRotation(Math.random() * Math.PI)
            .setDepth(depth);
        this.scene.time.delayedCall(45, () => flash.destroy());

        // The spent case
        const shell = this.scene.add
            .rectangle(hand.x, hand.y, 5, 3, 0xd9a441)
            .setDepth(depth);
        const side = cos < 0 ? 1 : -1;
        this.scene.tweens.add({
            targets: shell,
            x: hand.x + side * (18 + Math.random() * 16),
            y: { value: hand.y + DROP, ease: "Bounce.Out" },
            angle: 360 * side,
            duration: 380,
            onComplete: () =>
                this.scene.time.delayedCall(900, () => shell.destroy()),
        });

        if (--this.ammo === 0) this.reload();
    }

    private fly(delta: number) {
        this.bullets = this.bullets.filter((bullet) => {
            const { line, vx, vy } = bullet;
            const travel = (GUN.speed * delta) / 1000;
            // In short hops, so nothing is jumped over
            const steps = Math.ceil(travel / 12);
            for (let i = 0; i < steps; i++) {
                line.x += (vx * delta) / 1000 / steps;
                line.y += (vy * delta) / 1000 / steps;
                bullet.left -= travel / steps;
                if (this.walled(line.x, line.y + DROP)) {
                    this.spray(line.x, line.y, Math.atan2(-vy, -vx), 0xffd166);
                    line.destroy();
                    return false;
                }
                const result = this.monsters.hit(
                    line.x,
                    line.y,
                    GUN.damage,
                    vx / GUN.speed,
                    vy / GUN.speed,
                );
                if (result) {
                    this.marker = result === "kill" ? 220 : 90;
                    this.killed = result === "kill";
                    if (this.killed) this.sfx.kill();
                    else this.sfx.hit();
                }
                if (result || bullet.left <= 0) {
                    line.destroy();
                    return false;
                }
            }
            line.setDepth(line.y + DROP);
            return true;
        });
    }

    // Drops or sparks thrown one way
    private spray(x: number, y: number, angle: number, color = 0xd7263d) {
        for (let i = 0; i < 5; i++) {
            const drop = this.scene.add
                .circle(x, y, 2 + Math.random() * 2, color)
                .setDepth(y + 60);
            const a = angle + (Math.random() - 0.5) * 1.4;
            const far = 16 + Math.random() * 26;
            this.scene.tweens.add({
                targets: drop,
                x: x + Math.cos(a) * far,
                y: y + Math.sin(a) * far,
                alpha: 0,
                duration: 240,
                onComplete: () => drop.destroy(),
            });
        }
    }

    // Red round the edges, and an arc towards whatever bit
    private bleed(delta: number) {
        this.pain *= Math.exp(-delta / 260);
        const low = this.health <= LOW ? 0.45 : 0;
        const strength = Math.max(this.pain, low);
        this.blood.clear();
        if (strength < 0.02) return;

        const { width, height } = this.scene.scale;
        for (let i = 0; i < 8; i++) {
            const inset = i * 9 + 4.5;
            this.blood
                .lineStyle(9, 0xc1121f, strength * 0.55 * (1 - i / 8))
                .strokeRect(
                    inset,
                    inset,
                    width - inset * 2,
                    height - inset * 2,
                );
        }
        if (this.pain < 0.05) return;
        this.blood
            .lineStyle(10, 0xff2d3f, this.pain)
            .beginPath()
            .arc(
                width / 2,
                height / 2,
                95,
                this.from - 0.45,
                this.from + 0.45,
            )
            .strokePath();
    }

    // Is there a building on the ground here?
    private walled(px: number, py: number) {
        const tile = toTile(px, py);
        const tx = Math.floor(tile.x);
        const ty = Math.floor(tile.y);
        const site = this.pois.peek(tx, ty);
        if (!site) return false;
        const [i, j] = [tx - site.x, ty - site.y];
        return inside(i, j) && site.layout.cells[at(i, j)] === BUILT;
    }

    private draw() {
        const y = this.scene.scale.height - 40;
        const full = 220;
        this.bar
            .clear()
            .fillStyle(0x000000, 0.7)
            .fillRect(12, y, full + 4, 18)
            .fillStyle(this.health > LOW ? 0x46d160 : 0xe5383b)
            .fillRect(14, y + 2, (full * this.health) / HEALTH.max, 14);
        const ammo =
            this.reloading > 0
                ? "Reloading..."
                : `Ammo ${this.ammo}/${GUN.magazine}  (R reload, Space dive, N mute)`;
        this.label.setPosition(12, y - 30);
        if (this.label.text !== ammo) this.label.setText(ammo);
    }
}
