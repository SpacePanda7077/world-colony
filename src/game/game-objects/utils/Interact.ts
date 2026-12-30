import { Scene, GameObjects } from "phaser";
import { EventBus } from "../../EventBus";
import { Player } from "../player/Player";
import { Access, IsoPois } from "../pro-gen/iso/pois";
import { toTile } from "../pro-gen/iso/config";

// Shows a building's name at its access point, and uses it on E or a tap.
// Listen for "poi-interact" on the EventBus to make something happen
export class Interact {
    private target: Access | null = null;
    private prompt: GameObjects.Text;
    private message: GameObjects.Text;

    constructor(
        private scene: Scene,
        private pois: IsoPois,
        private player: Player,
    ) {
        const text = (y: number) =>
            scene.add
                .text(0, y, "", {
                    fontSize: "18px",
                    align: "center",
                    backgroundColor: "#000000cc",
                    padding: { x: 12, y: 8 },
                })
                .setOrigin(0.5)
                .setDepth(1_000_000_000)
                .setVisible(false);
        this.prompt = text(0)
            .setInteractive({ useHandCursor: true })
            .on("pointerdown", () => this.use());
        this.message = text(0);
        scene.input.keyboard!.on("keydown-E", this.use, this);
    }

    // Call every frame
    update() {
        const { x, y } = this.player.physics.position;
        const feet = toTile(x, y + 16);
        const found = this.pois.accessAt(feet.x, feet.y);
        if (found?.name !== this.target?.name) {
            this.prompt.setText(`${found?.name}\n[E] Interact`);
        }
        this.target = found;
        this.prompt.setVisible(!!found).setPosition(x, y - 70);
        this.message.setPosition(x, y - 130);
    }

    private use() {
        if (!this.target) return;
        const { name, frame, site } = this.target;
        EventBus.emit("poi-interact", { name, frame, poi: site.type.name });

        // Something to see until a mission is hooked up
        this.message.setText(`Used: ${name}`).setVisible(true);
        this.scene.time.delayedCall(1500, () => this.message.setVisible(false));
    }
}
