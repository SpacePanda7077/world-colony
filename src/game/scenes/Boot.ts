import { Scene } from "phaser";
import { EventBus } from "../EventBus";
import { init } from "@dimforge/rapier2d-compat";

export class Boot extends Scene {
    constructor() {
        super("Boot");
    }

    preload() {
        this.load.setPath("assets");
        this.load.image("iso-grass", "tileset/grass/tileset.png");
        this.load.image("trees", "tileset/grass/trees.png");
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
