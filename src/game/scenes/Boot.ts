import { Scene } from "phaser";
import { EventBus } from "../EventBus";
import { init } from "@dimforge/rapier2d-compat";

export class Boot extends Scene {
    constructor() {
        super("Boot");
    }

    preload() {
        this.load.setPath("assets");
        this.load.image("arachnid", "enemies/aracnites/small.png");
        this.load.spritesheet(
            "arachnid-nest",
            "structures/aracnite-spawn.png",
            { frameWidth: 256, frameHeight: 256 },
        );
        this.load.atlas(
            "buildings",
            "buildings/buildings.png",
            "buildings/buildings.json",
        );
        this.load.image("iso-grass", "tileset/grass/tileset.png");
        this.load.image("iso-edges", "tileset/grass/edges.png");
        this.load.image("trees", "tileset/grass/trees.png");
        this.load.image("bush", "tileset/grass/bush.png");
        this.load.image("tufts", "tileset/grass/tufts.png");
        this.load.image("mossy-rock", "tileset/grass/rocks/mossy_rock.png");
        this.load.image("brown-rock", "tileset/grass/rocks/brown_rock.png");
    }

    create() {
        EventBus.emit("current-scene-ready", this);
        this.start();
    }

    async start() {
        await init().then(() => {
            this.scene.start("Game");
        });
    }
}
