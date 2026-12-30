export const WATER_SHADER = `
precision highp float;

uniform sampler2D uMask;
uniform vec2 uOrigin;
uniform vec4 uView;   // area drawn: x, y, width, height in world pixels
uniform float uTime;
uniform float uPixel; // screen pixels per art pixel
uniform float uLevel; // how far the water sits below the land
uniform float uTide;  // how far the waterline rises and falls
uniform float uFoam;  // foam width, in tiles
uniform float uDetail; // 0 low, 1 medium, 2 high

varying vec2 outTexCoord;

const float SIZE = 256.0;

// No sin() and only small numbers: some graphics cards lose precision
// otherwise, and the sparkles turn into rows of lines
float hash(vec2 p) {
    vec3 q = fract(vec3(mod(p.xyx, 289.0)) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

vec2 toTile(vec2 p) {
    return vec2(p.x / 32.0 + p.y / 16.0, p.y / 16.0 - p.x / 32.0) * 0.5;
}

// One read of the map. Red says if this tile is water, green has one bit
// for each of the 8 tiles around it that is land
vec2 lookUp(vec2 tile) {
    vec2 uv = (floor(tile) - uOrigin + 0.5) / SIZE;
    // Phaser stores textures upside down
    return texture2D(uMask, vec2(uv.x, 1.0 - uv.y)).rg;
}

// Distance to the closest land tile, up to 1 tile. Corners are blended round
float shore(vec2 tile, float green) {
    float bits = floor(green * 255.0 + 0.5);
    if (bits == 0.0) return 1.0; // open water

    vec2 inside = fract(tile);
    float sum = 0.0;
    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            if (x == 0 && y == 0) continue;
            float land = mod(bits, 2.0);
            bits = floor(bits / 2.0);
            if (land < 0.5) continue;

            vec2 other = vec2(float(x), float(y));
            vec2 away = max(max(other - inside, inside - other - 1.0), 0.0);
            sum += exp(-9.0 * length(away));
        }
    }
    return clamp(-log(sum) / 9.0, 0.0, 1.0);
}

void main() {
    vec2 screen = vec2(outTexCoord.x, 1.0 - outTexCoord.y) * uView.zw;
    // Snap to the art's pixel size
    vec2 p = (floor((uView.xy + screen) / uPixel) + 0.5) * uPixel;

    vec2 top = toTile(p); // at land height
    vec2 atTop = lookUp(top);
    if (atTop.r < 0.5) discard; // land

    // The waterline slowly climbs and drops along the banks
    float offset = uDetail > 0.5 ? noise(top * 0.7) * 6.28 : top.x + top.y;
    float swell = sin(uTime * 1.6 + offset);
    float level = uLevel + floor(swell * uTide / uPixel + 0.5) * uPixel;
    vec2 surface = toTile(p - vec2(0.0, level));
    vec2 atSurface = lookUp(surface);
    if (atSurface.r < 0.5) discard; // the bank above the water

    float d = min(shore(surface, atSurface.g), shore(top, atTop.g));
    float wobble = uDetail > 0.5
        ? noise(surface * 3.0 + vec2(uTime * 0.6, -uTime * 0.4))
        : 0.5;

    // Shallow turquoise to deep blue
    float depth = clamp(d + (wobble - 0.5) * 0.25, 0.0, 1.0);
    vec3 color = mix(vec3(0.36, 0.83, 0.82), vec3(0.20, 0.62, 0.82),
                     smoothstep(0.0, 0.45, depth));
    color = mix(color, vec3(0.11, 0.38, 0.66), smoothstep(0.4, 1.0, depth));

    // Drifting ripples (medium and high)
    if (uDetail > 0.5) {
        float a = noise(surface * 1.7 + vec2(uTime * 0.25, uTime * 0.1));
        float b = noise(surface * 2.9 - vec2(uTime * 0.15, uTime * 0.3));
        float ripple = 1.0 - smoothstep(0.0, 0.045, abs(a - b));
        color += ripple * mix(0.13, 0.06, depth);
    }

    // Glints that blink (high)
    if (uDetail > 1.5) {
        vec2 spot = floor(p / vec2(uPixel * 3.0, uPixel));
        float blink = sin(uTime * 2.0 + hash(spot + 7.0) * 6.28);
        if (hash(spot) > 0.995 && blink > 0.75) color += 0.35;
    }

    // Foam against the bank, breathing in and out
    float width = uFoam * (1.0 + 0.55 * swell) + (wobble - 0.5) * 0.16;
    float foam = step(d, width);

    // A thinner line that rolls out from the bank and fades (high)
    float ring = 0.0;
    if (uDetail > 1.5) {
        float roll = fract(uTime * 0.28 + noise(top * 0.4));
        ring = 1.0 - smoothstep(0.02, 0.055, abs(d - uFoam - roll * 0.6));
        ring *= (1.0 - roll)
            * smoothstep(0.35, 0.55, noise(surface * 4.0 + uTime * 0.5));
    }

    color = mix(color, vec3(0.80, 0.96, 0.96),
                step(d, width + 0.07) * (1.0 - foam) * 0.6);
    color = mix(color, vec3(0.96, 1.0, 1.0), max(foam, step(0.25, ring) * 0.75));

    // Shallows show a little of what is under them
    float alpha = mix(0.82, 1.0, smoothstep(0.0, 0.5, depth));
    alpha = max(alpha, foam);
    gl_FragColor = vec4(color * alpha, alpha);
}
`;
