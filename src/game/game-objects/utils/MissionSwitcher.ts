import { Scene, GameObjects } from "phaser";
import { MissionArea } from "../mission/MissionArea";
import { MISSIONS } from "../mission/missions";
import { IsoPois } from "../pro-gen/iso/pois";

// For testing: shows the mission, with a button for the next one. ?mission=0
// to 4 in the address picks the first
export class MissionSwitcher {
    private index: number;
    private label: GameObjects.Text;

    constructor(
        scene: Scene,
        private area: MissionArea,
        private pois: IsoPois,
    ) {
        const asked = new URLSearchParams(window.location.search);
        this.index =
            Math.abs(Number(asked.get("mission")) || 0) % MISSIONS.length;
        const text = (y: number) =>
            scene.add
                .text(150, y, "", {
                    fontSize: "16px",
                    backgroundColor: "#000000aa",
                    padding: { x: 10, y: 8 },
                })
                .setScrollFactor(0)
                .setDepth(1_000_000_000);
        text(12)
            .setText("Next mission")
            .setInteractive({ useHandCursor: true })
            .on("pointerdown", () => {
                this.index = (this.index + 1) % MISSIONS.length;
                this.start();
            });
        this.label = text(52);
        this.start();
    }

    private start() {
        const { name, pois } = MISSIONS[this.index];
        this.area.setArea(pois);
        // Stay put if already inside, else go to where it begins
        if (!this.area.containsPlayer()) {
            this.area.moveTo(this.pois.find(pois[0]));
        }
        this.label.setText(`${name}\n${pois.join("\n")}`);
    }
}
