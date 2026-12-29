// import { Scene, GameObjects, Input, Math as PMath } from "phaser";

// import { tileSize, SCALE } from "../game-objects/pro-gen/constant";
// import { Structures } from "../game-objects/pro-gen/structures";

// // Add new structures here and they appear in the key automatically
// const MARKERS: Record<string, { color: number; label: string }> = {
//     player: { color: 0xffffff, label: "You" },

//     "aracnite-spawn": { color: 0xff5252, label: "Arachnid spawn" },
// };

// const SMALL_SIZE = 180; // pixels
// const SMALL_RANGE = 160; // tiles from centre to edge

// export class Minimap extends Scene {
//     private structures: Structures;
//     private player: GameObjects.Rectangle;
//     private names: GameObjects.Text[] = [];
//     private graphics: GameObjects.Graphics;
//     private legend: GameObjects.Text[] = [];
//     private big = false;
//     private bigRange = 500; // zoom level of the expanded map
//     private timer = 0;

//     constructor() {
//         super("Minimap");
//     }

//     init(data: { structures: Structures; player: GameObjects.Rectangle }) {
//         this.names = [];
//         this.structures = data.structures;
//         this.player = data.player;
//         this.big = false;
//     }

//     create() {
//         this.graphics = this.add.graphics();
//         this.legend = Object.values(MARKERS).map(({ label }) =>
//             this.add
//                 .text(0, 0, label, { fontSize: "14px", color: "#ffffff" })
//                 .setOrigin(0, 0.5)
//                 .setVisible(false),
//         );

//         this.input.keyboard?.on("keydown-M", () => this.toggle());
//         this.input.keyboard?.on("keydown-ESC", () => this.toggle(false));

//         this.input.on("pointerdown", (pointer: Input.Pointer) => {
//             const { cx, cy, half } = this.layout();
//             const inside =
//                 Math.abs(pointer.x - cx) <= half &&
//                 Math.abs(pointer.y - cy) <= half;

//             // Click the small map to open, click outside the big one to close
//             if (!this.big && inside) this.toggle(true);
//             else if (this.big && !inside) this.toggle(false);
//         });

//         this.input.on(
//             "wheel",
//             (_p: Input.Pointer, _o: unknown, _dx: number, dy: number) => {
//                 if (!this.big) return;
//                 this.bigRange = PMath.Clamp(
//                     this.bigRange + dy * 0.5,
//                     200,
//                     1200,
//                 );
//                 this.draw();
//             },
//         );

//         this.draw();
//     }

//     update(_time: number, delta: number) {
//         this.timer += delta;
//         if (this.timer < 200) return;
//         this.timer = 0;
//         this.draw();
//     }

//     private toggle(open = !this.big) {
//         this.big = open;
//         this.draw();
//     }

//     private layout() {
//         const { width, height } = this.scale;
//         const size = this.big ? Math.min(width, height) * 0.85 : SMALL_SIZE;
//         const half = size / 2;

//         return {
//             size,
//             half,
//             cx: this.big ? width / 2 : width - half - 16,
//             cy: this.big ? height / 2 : half + 16,
//             range: this.big ? this.bigRange : SMALL_RANGE,
//         };
//     }

//     private draw() {
//         const { size, half, cx, cy, range } = this.layout();
//         const px = this.player.x / (tileSize * SCALE);
//         const py = this.player.y / (tileSize * SCALE);

//         const g = this.graphics.clear();
//         g.fillStyle(0x000000, this.big ? 0.8 : 0.6);
//         g.fillRect(cx - half, cy - half, size, size);
//         g.lineStyle(2, 0xffffff, 0.5);
//         g.strokeRect(cx - half, cy - half, size, size);

//         for (const s of this.structures.findNearby(px, py, range * 1.5)) {
//             if (!MARKERS[s.key]) continue;
//             const dx = ((s.x - px) / range) * half;
//             const dy = ((s.y - py) / range) * half;
//             const outside = Math.abs(dx) > half - 4 || Math.abs(dy) > half - 4;

//             g.fillStyle(MARKERS[s.key]?.color ?? 0xaaaaaa, outside ? 0.5 : 1);
//             g.fillCircle(
//                 cx + PMath.Clamp(dx, 4 - half, half - 4),
//                 cy + PMath.Clamp(dy, 4 - half, half - 4),
//                 outside ? 2 : this.big ? 4 : 3,
//             );
//         }

//         g.fillStyle(MARKERS.player.color).fillCircle(cx, cy, 4);
//         this.drawLegend(cx - half, cy - half);
//         this.drawNames(px, py, cx, cy, half, range);
//     }
//     private drawNames(
//         px: number,
//         py: number,
//         cx: number,
//         cy: number,
//         half: number,
//         range: number,
//     ) {
//         this.names.forEach((text) => text.setVisible(false));
//         let used = 0;
//         const legendHeight = Object.keys(MARKERS).length * 22 + 16;

//         for (const poi of this.structures.findPois(px, py, range)) {
//             const dx = ((poi.x - px) / range) * half;
//             const dy = ((poi.y - py) / range) * half;
//             if (Math.abs(dx) > half - 6 || Math.abs(dy) > half - 6) continue;
//             // Keep clear of the colour key on the big map
//             if (this.big && dx < -half + 200 && dy < -half + legendHeight)
//                 continue;

//             const color = poi.name === "Nest" ? 0xff5252 : 0x4fc3f7;
//             this.graphics.fillStyle(color).fillCircle(cx + dx, cy + dy, 4);

//             const text = (this.names[used++] ??= this.add
//                 .text(0, 0, "", {
//                     color: "#ffffff",
//                     stroke: "#000000",
//                     strokeThickness: 3,
//                 })
//                 .setOrigin(0.5, 1));

//             // Kept inside the map's sides
//             text.setFontSize(this.big ? 13 : 10).setText(poi.name);
//             const edge = half - text.width / 2;
//             text.setPosition(
//                 cx + PMath.Clamp(dx, -edge, edge),
//                 cy + dy - 5,
//             ).setVisible(true);
//         }
//     }

//     private drawLegend(left: number, top: number) {
//         this.legend.forEach((text) => text.setVisible(this.big));
//         if (!this.big) return;

//         const rows = Object.values(MARKERS);
//         this.graphics
//             .fillStyle(0x000000, 0.85)
//             .fillRect(left + 8, top + 8, 160, rows.length * 22 + 8);

//         rows.forEach(({ color }, i) => {
//             const y = top + 23 + i * 22;
//             this.graphics.fillStyle(color).fillCircle(left + 22, y, 5);
//             this.legend[i].setPosition(left + 36, y);
//         });
//     }
// }
