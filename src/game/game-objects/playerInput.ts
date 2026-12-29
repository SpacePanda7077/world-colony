import { Input, Scene } from "phaser";

export type InputType = {
    horizontal: number;
    vertical: number;
    dodge: boolean;
};

export class PlayerInput {
    left: Phaser.Input.Keyboard.Key;
    right: Phaser.Input.Keyboard.Key;
    up: Phaser.Input.Keyboard.Key;
    down: Phaser.Input.Keyboard.Key;
    dodge: Phaser.Input.Keyboard.Key;
    constructor(scene: Scene) {
        this.left = scene.input.keyboard!.addKey("a");
        this.right = scene.input.keyboard!.addKey("d");
        this.up = scene.input.keyboard!.addKey("w");
        this.down = scene.input.keyboard!.addKey("s");
        this.dodge = scene.input.keyboard!.addKey(
            Input.Keyboard.KeyCodes.SPACE,
        );
    }

    read() {
        return {
            horizontal: this.left.isDown ? -1 : this.right.isDown ? 1 : 0,
            vertical: this.up.isDown ? -1 : this.down.isDown ? 1 : 0,
            dodge: Input.Keyboard.JustDown(this.dodge),
        };
    }
}
