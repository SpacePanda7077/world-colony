import { Scene } from "phaser";
import { World } from "@dimforge/rapier2d-compat";
import { EventBus } from "../EventBus";
import { PlayerInput } from "../game-objects/playerInput";
import { Player } from "../game-objects/player/Player";
import { RapierDebugDrawer } from "../game-objects/utils/Rapier-Debug";
import { Profiler } from "../game-objects/utils/Profiler";
import { IsoGround } from "../game-objects/pro-gen/iso/ground";
import {
    BROWN_ROCK,
    BUSH,
    DRY_GRASS,
    GREEN_GRASS,
    IsoFoliage,
    MOSSY_ROCK,
    TREE,
} from "../game-objects/pro-gen/iso/foliage";
import { IsoWater } from "../game-objects/pro-gen/iso/water";
import { toScreen, toTile } from "../game-objects/pro-gen/iso/config";
import { IsoPois } from "../game-objects/pro-gen/iso/pois";
import { PoiVisitor } from "../game-objects/utils/PoiVisitor";
import { Interact } from "../game-objects/utils/Interact";

export class Game extends Scene {
    playerInput: PlayerInput;
    world: World;
    player: Player;
    debug: RapierDebugDrawer;
    profiler: Profiler;

    ground: IsoGround;
    water: IsoWater;
    pois: IsoPois;
    interact: Interact;
    trees: IsoFoliage;
    bushes: IsoFoliage;
    rocks: IsoFoliage[];

    constructor() {
        super("Game");
    }

    create() {
        this.world = new World({ x: 0, y: 0 });
        this.debug = new RapierDebugDrawer(this, this.world);
        const seed = Math.floor(Math.random() * 1e9);
        this.ground = new IsoGround(this, seed);
        this.water = new IsoWater(this, this.ground);

        this.pois = new IsoPois(this, this.world, this.ground, seed);
        // Start at the living quarters, if there is room for them
        const home = this.pois.site(0, 0);
        const dry = this.ground.findSpawn();
        const spawn = home ? this.pois.entrance(home) : toScreen(dry.x, dry.y);
        const tile = toTile(spawn.x, spawn.y);
        this.player = new Player(this, this.world, spawn.x, spawn.y - 16);
        new PoiVisitor(this, this.pois, this.player);
        this.interact = new Interact(this, this.pois, this.player);

        const plant = [this, this.world, this.ground, seed, tile] as const;
        this.rocks = [MOSSY_ROCK, BROWN_ROCK].map(
            (kind) => new IsoFoliage(...plant, kind),
        );
        this.trees = new IsoFoliage(...plant, TREE, this.rocks);
        this.bushes = new IsoFoliage(...plant, BUSH, this.rocks);

        // Grass never needs updating, only planting
        [GREEN_GRASS, DRY_GRASS].forEach(
            (kind) => new IsoFoliage(...plant, kind),
        );

        this.playerInput = new PlayerInput(this);

        this.cameras.main.startFollow(this.player.body);
        this.profiler = new Profiler(this);
        EventBus.emit("current-scene-ready", this);
    }

    update(_time: number, delta: number): void {
        const dt = delta / 1000;
        const { profiler } = this;

        profiler.time("player", () => {
            this.player.update(dt, this.playerInput.read());
        });
        profiler.time("physics", () => this.world.step());
        profiler.time("player", () => {
            const pos = this.player.physics.position;
            const feet = toTile(pos.x, pos.y + 16);
            this.player.inWater = this.ground.isWater(
                Math.floor(feet.x),
                Math.floor(feet.y),
            );
            this.player.sync();
        });

        profiler.time("ground", () => this.ground.update());
        profiler.time("water", () => this.water.update());
        profiler.time("pois", () => {
            this.pois.update(this.player.body);
            this.interact.update();
        });
        profiler.time("foliage", () => {
            this.trees.update(this.player.body);
            this.bushes.update(this.player.body);
        });
        profiler.time("debug", () => this.debug.update());
    }
}
