import { Scene } from "phaser";
import { Player } from "../player/Player";
import { IsoPois, Site } from "../pro-gen/iso/pois";
import { toTile } from "../pro-gen/iso/config";

// For testing: a button that jumps to each settlement near the start in turn.
// Delete this and its line in Game.ts when you no longer need it
export class PoiVisitor {
    constructor(scene: Scene, pois: IsoPois, player: Player) {
        let next = 0;
        let sites: Site[] | undefined;

        const button = scene.add
            .text(150, 12, "Visit next POI", {
                fontSize: "16px",
                backgroundColor: "#000000aa",
                padding: { x: 10, y: 8 },
            })
            .setScrollFactor(0)
            .setDepth(1_000_000_000)
            .setInteractive({ useHandCursor: true });

        button.on("pointerdown", () => {
            const here = player.physics.position;
            const tile = toTile(here.x, here.y);
            sites ??= pois.nearby(Math.floor(tile.x), Math.floor(tile.y));
            const site = sites[next++ % sites.length];
            const to = pois.entrance(site);
            player.physics.rigidBody.setTranslation(
                { x: to.x, y: to.y - 16 },
                true,
            );
            button.setText(`Visit next POI (at ${site.type.name})`);
        });
    }
}
