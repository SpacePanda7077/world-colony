import { Scene } from "phaser";
import { World } from "@dimforge/rapier2d-compat";
import { EventBus } from "../EventBus";
import { PlayerInput } from "../game-objects/playerInput";
import { Player } from "../game-objects/player/Player";
import { RapierDebugDrawer } from "../game-objects/utils/Rapier-Debug";
import { IsoGround } from "../game-objects/pro-gen/iso/ground";
import { IsoTrees } from "../game-objects/pro-gen/iso/trees";
import { toScreen, toTile } from "../game-objects/pro-gen/iso/config";

export class Game extends Scene {
    playerInput: PlayerInput;
    world: World;
    player: Player;
    debug: RapierDebugDrawer;

    ground: IsoGround;
    trees: IsoTrees;

    constructor() {
        super("Game");
    }

    create() {
        this.world = new World({ x: 0, y: 0 });
        this.debug = new RapierDebugDrawer(this, this.world);
        const seed = Math.floor(Math.random() * 1e9);
        this.ground = new IsoGround(this, seed);

        const tile = this.ground.findSpawn();
        const spawn = toScreen(tile.x, tile.y);
        this.player = new Player(this, this.world, spawn.x, spawn.y - 16);

        this.trees = new IsoTrees(this, this.world, this.ground, seed, tile);

        this.playerInput = new PlayerInput(this);

        this.cameras.main.startFollow(this.player.body);
        EventBus.emit("current-scene-ready", this);
    }

    update(_time: number, delta: number): void {
        const dt = delta / 1000;
        const input = this.playerInput.read();

        this.player.update(dt, input);
        this.world.step();
        const pos = this.player.physics.position;
        const feet = toTile(pos.x, pos.y + 16);
        this.player.inWater = this.ground.isWater(
            Math.floor(feet.x),
            Math.floor(feet.y),
        );

        this.player.sync();

        this.ground.update();
        this.trees.update(this.player.body);
        this.debug.update();
    }
}
