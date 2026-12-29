import { Scene, GameObjects, Math as PMath } from "phaser";
import { World } from "@dimforge/rapier2d-compat";
import { Physics } from "./Physics";
import { InputType } from "../playerInput";

const WIDTH = 32;
const HEIGHT = 64;
const WADE_DEPTH = 28; // how much goes under water, in pixels

export class Player {
    scene: Scene;
    body: GameObjects.Rectangle;
    physics: Physics;
    inWater = false;
    private ripple: GameObjects.Ellipse;
    private sunk = 0;

    constructor(scene: Scene, world: World, x: number, y: number) {
        this.scene = scene;
        this.body = scene.add.rectangle(x, y, WIDTH, HEIGHT, 0xff0000);
        this.ripple = scene.add
            .ellipse(x, y, WIDTH + 16, 14, 0xbfeeff, 0.45)
            .setStrokeStyle(2, 0xffffff, 0.8)
            .setVisible(false);
        this.physics = new Physics(world, x, y);
    }

    update(dt: number, input: InputType) {
        this.physics.update(dt, input);
    }

    sync() {
        const pos = this.physics.rigidBody.translation();

        // Ease in and out of the water
        const target = this.inWater ? WADE_DEPTH : 0;
        this.sunk = PMath.Linear(this.sunk, target, 0.2);
        const height = HEIGHT - Math.round(this.sunk);
        const bottom = pos.y + HEIGHT / 2;

        // Shorter from the bottom up, so the legs seem to be under water
        this.body
            .setSize(WIDTH, height)
            .setOrigin(0.5, 0.5)
            .setPosition(pos.x, bottom - height / 2)
            .setDepth(pos.y + 16); // y-sort by the feet collider

        this.ripple
            .setPosition(pos.x, bottom)
            .setDepth(pos.y + 17)
            .setVisible(this.sunk > 2);
    }
}
