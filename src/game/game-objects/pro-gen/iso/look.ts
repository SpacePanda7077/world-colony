import { Scene } from "phaser";

export type Look = {
    scale: number;
    saturation: number;
    contrast: number;
    brightness: number;
    rim: number;
};

// A recoloured copy of a sheet, made once. Returns its texture key
export function recolour(scene: Scene, sheet: string, look: Look) {
    const key = `${sheet}-look`;
    if (scene.textures.exists(key)) return key;

    const source = scene.textures
        .get(sheet)
        .getSourceImage() as HTMLImageElement;
    const { width, height } = source;
    const texture = scene.textures.createCanvas(key, width, height)!;
    const ctx = texture.context;
    ctx.drawImage(source, 0, 0);
    const image = ctx.getImageData(0, 0, width, height);
    const { data } = image;
    const alpha = data.slice(); // to find edges while pixels change
    const clear = (x: number, y: number) =>
        x < 0 ||
        y < 0 ||
        x >= width ||
        y >= height ||
        alpha[(y * width + x) * 4 + 3] < 128;

    const { saturation, contrast, brightness, rim } = look;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            if (!data[i + 3]) continue;

            const grey =
                data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
            const edge =
                clear(x - 1, y) ||
                clear(x + 1, y) ||
                clear(x, y - 1) ||
                clear(x, y + 1);
            for (let c = i; c < i + 3; c++) {
                const rich = grey + (data[c] - grey) * saturation;
                const value = ((rich - 128) * contrast + 128) * brightness;
                data[c] = edge ? value * rim : value; // clamped by the array
            }
        }
    }
    ctx.putImageData(image, 0, 0);
    texture.refresh();
    return key;
}
