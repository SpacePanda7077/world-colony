import { Scene, GameObjects, Textures } from "phaser";
import { toTile } from "./config";
import { IsoGround } from "./ground";
import { WATER, WATER_QUALITY, WaterQuality } from "./terrain";
import { WATER_SHADER } from "./water-shader";

const SIZE = 256; // tiles the shader knows about, in each direction
const STEP = 8; // tiles the camera moves before the map is redrawn
const MASK = "water-mask";
const OUTPUT = "water-output";
const MARGIN = 16; // world pixels drawn past the screen's edges
const FLAT_COLOR = "#1c61a8"; // shown where there is water, when off
const SAVED = "water-quality"; // localStorage key
const LEVELS = Object.keys(WATER_QUALITY) as WaterQuality[];

// A shader draws all the water, on top of the ground. It draws small, then
// gets scaled up. WATER_QUALITY in terrain.ts sets how much work it does
export class IsoWater {
    private mask: Textures.CanvasTexture;
    private origin = { x: Infinity, y: Infinity }; // tile at the mask's corner
    private shader?: GameObjects.Shader;
    private image?: GameObjects.Image;
    private button: GameObjects.Text;
    private lastDraw = 0;
    // Which tiles were water at the last redraw, and where that was
    private known?: { left: number; top: number; water: Uint8Array };
    quality: WaterQuality = "high";
    private area = [0, 0, 0, 0]; // x, y, width, height in world pixels

    constructor(
        private scene: Scene,
        private ground: IsoGround,
    ) {
        this.mask = scene.textures.exists(MASK)
            ? (scene.textures.get(MASK) as Textures.CanvasTexture)
            : scene.textures.createCanvas(MASK, SIZE, SIZE)!;

        // Tap or click to step through the settings
        this.button = scene.add
            .text(12, 12, "", {
                fontSize: "16px",
                backgroundColor: "#000000aa",
                padding: { x: 10, y: 8 },
            })
            .setScrollFactor(0)
            .setDepth(1_000_000_000)
            .setInteractive({ useHandCursor: true })
            .on("pointerdown", () => {
                const next = LEVELS.indexOf(this.quality) + 1;
                this.setQuality(LEVELS[next % LEVELS.length]);
            });

        let saved: string | null = null;
        try {
            saved = localStorage.getItem(SAVED);
        } catch {
            // storage can be blocked
        }
        this.setQuality(LEVELS.find((level) => level === saved) ?? "high");
    }

    // Remembered for next time
    setQuality(quality: WaterQuality) {
        this.quality = quality;
        try {
            localStorage.setItem(SAVED, quality);
        } catch {
            // storage can be blocked
        }
        this.button.setText(`Water: ${quality}`);
        this.create();
    }

    private get settings() {
        return WATER_QUALITY[this.quality];
    }

    // The size of the water's picture, before it is scaled up
    private size(pixel: number) {
        const { width, height } = this.scene.scale;
        return [width, height].map((v) => Math.ceil((v + MARGIN * 2) / pixel));
    }

    // Made again whenever the window size or the quality changes
    private create() {
        const { scene } = this;
        this.shader?.destroy();
        this.image?.destroy();
        this.shader = this.image = undefined;
        if (scene.textures.exists(OUTPUT)) scene.textures.remove(OUTPUT);
        this.lastDraw = -Infinity;

        const { settings } = this;
        const camera = scene.cameras.main;
        camera.setBackgroundColor(FLAT_COLOR);
        if (!settings) return;

        const { pixel, detail } = settings;
        const [width, height] = this.size(pixel);
        this.shader = scene.add.shader(
            {
                name: "water",
                fragmentSource: WATER_SHADER,
                setupUniforms: (
                    set: (name: string, value: unknown) => void,
                ) => {
                    set("uMask", 0);
                    set("uOrigin", [this.origin.x, this.origin.y]);
                    set("uView", this.area);
                    set("uTime", (scene.time.now / 1000) % 3600);
                    set("uPixel", pixel);
                    set("uDetail", detail);
                    set("uLevel", WATER.level);
                    set("uTide", WATER.tide);
                    set("uFoam", WATER.foam);
                },
            },
            0,
            0,
            width,
            height,
            [MASK],
        );
        // Drawn into a texture by update(), not straight to the screen
        this.shader.setRenderToTexture(OUTPUT);
        scene.textures.get(OUTPUT).setFilter(Textures.FilterMode.NEAREST);

        this.image = scene.add
            .image(0, 0, OUTPUT)
            .setOrigin(0)
            .setScale(pixel)
            .setDepth(-900_000); // over the ground, under shadows
    }

    // Call every frame
    update() {
        const { settings } = this;
        if (!settings) return;

        const view = this.scene.cameras.main.worldView;
        const middle = toTile(view.centerX, view.centerY);
        const x = Math.floor(middle.x / STEP) * STEP - SIZE / 2;
        const y = Math.floor(middle.y / STEP) * STEP - SIZE / 2;
        if (x !== this.origin.x || y !== this.origin.y) this.redraw(x, y);

        const { pixel, fps } = settings;
        const [width, height] = this.size(pixel);
        if (this.shader!.width !== width || this.shader!.height !== height) {
            this.create();
        }

        // Between redraws the last picture stays where it was in the world.
        // The 4ms of slack stops a 60fps screen from skipping frames
        const now = this.scene.time.now;
        if (now - this.lastDraw < 1000 / fps - 4) return;
        this.lastDraw = now;

        // Kept on the art's pixel grid so the water does not shimmer
        const left = Math.floor((view.x - MARGIN) / pixel) * pixel;
        const top = Math.floor((view.y - MARGIN) / pixel) * pixel;
        this.area = [left, top, width * pixel, height * pixel];
        this.image!.setPosition(left, top);
        this.shader!.renderImmediate();
    }

    // Red is water. Green has a bit for each neighbour that is land
    private redraw(left: number, top: number) {
        this.origin = { x: left, y: top };
        // One extra tile all round, for the neighbours of the outer ones
        const wide = SIZE + 2;
        const water = new Uint8Array(wide * wide);
        const { known } = this;
        for (let y = 0; y < wide; y++) {
            for (let x = 0; x < wide; x++) {
                // Only tiles that have just come into range are worked out
                const ox = known ? x + left - known.left : -1;
                const oy = known ? y + top - known.top : -1;
                water[y * wide + x] =
                    ox >= 0 && oy >= 0 && ox < wide && oy < wide
                        ? known!.water[oy * wide + ox]
                        : this.ground.isWater(left + x - 1, top + y - 1)
                          ? 1
                          : 0;
            }
        }

        const image = this.mask.context.createImageData(SIZE, SIZE);
        for (let y = 0; y < SIZE; y++) {
            for (let x = 0; x < SIZE; x++) {
                const at = (y + 1) * wide + x + 1;
                let bits = 0;
                let bit = 1;
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        if (!dx && !dy) continue;
                        if (!water[at + dy * wide + dx]) bits |= bit;
                        bit <<= 1;
                    }
                }
                const i = (y * SIZE + x) * 4;
                image.data[i] = water[at] * 255;
                image.data[i + 1] = bits;
                image.data[i + 3] = 255;
            }
        }
        this.known = { left, top, water };
        this.mask.context.putImageData(image, 0, 0);
        this.mask.refresh();
    }
}
