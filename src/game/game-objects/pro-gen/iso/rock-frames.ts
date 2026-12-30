import { Scene } from "phaser";

// Rock sheets are a grid of 10 x 5 cells
const CELL = 192;
const COLUMNS = 10;
const ROWS = 5;

// The shadow painted into the sheets: one see-through colour
const isShadow = (data: Uint8ClampedArray, i: number) =>
    data[i + 3] > 0 && data[i + 3] < 200;

// Splits a sheet into "<sheet>-body", which y-sorts, and "<sheet>-shadow",
// which lies on the ground. Returns each rock as
// [x, y, width, height, base x, base y, rock width]
export function splitRocks(scene: Scene, sheet: string) {
    const source = scene.textures.get(sheet).getSourceImage();
    const { width, height } = source;
    const [body, shadow] = ["body", "shadow"].map((layer) => {
        const texture = scene.textures.createCanvas(
            `${sheet}-${layer}`,
            width,
            height,
        )!;
        texture.context.drawImage(source as HTMLImageElement, 0, 0);
        const pixels = texture.context.getImageData(0, 0, width, height);
        return { texture, pixels };
    });

    for (let i = 0; i < body.pixels.data.length; i += 4) {
        const { data } = body.pixels;
        if (isShadow(data, i)) data[i + 3] = 0;
        else shadow.pixels.data[i + 3] = 0;
    }

    const frames: number[][] = [];
    for (let row = 0; row < ROWS; row++) {
        for (let col = 0; col < COLUMNS; col++) {
            // Find the rock inside its cell
            let [left, right, top, bottom] = [CELL, 0, CELL, 0];
            for (let y = 0; y < CELL; y++) {
                for (let x = 0; x < CELL; x++) {
                    const at = (row * CELL + y) * width + col * CELL + x;
                    if (body.pixels.data[at * 4 + 3] === 0) continue;
                    [left, right] = [Math.min(left, x), Math.max(right, x)];
                    [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
                }
            }
            // The base sits a little above the lowest pixel
            const base = bottom - Math.min((bottom - top) * 0.25, 24);
            frames.push([
                col * CELL,
                row * CELL,
                CELL,
                CELL,
                Math.round((left + right) / 2),
                Math.round(base),
                right - left + 1,
            ]);
        }
    }

    for (const { texture, pixels } of [body, shadow]) {
        texture.context.putImageData(pixels, 0, 0);
        texture.refresh();
        frames.forEach(([x, y, w, h], i) => texture.add(`${i}`, 0, x, y, w, h));
    }
    return frames;
}
