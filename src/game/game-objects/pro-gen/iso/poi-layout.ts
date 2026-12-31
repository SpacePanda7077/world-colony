import { POI_SIZE, PoiType, WALL } from "./poi-types";

// Plans one settlement on a grid of tiles. No drawing happens here

export const RADIUS = POI_SIZE.radius;
const SIZE = RADIUS * 2 + 1;
const WALL_AT = RADIUS - 2;
const CLEAR_MAX = 6;

export const EMPTY = 0;
export const ROAD = 1;
export const YARD = 2; // paved ground around a building
export const BUILT = 3;
const WET = 4;

export type Placed = {
    frame: string;
    x: number; // middle of its footprint, in tiles from the site's middle
    y: number;
    a: number; // footprint in tiles, along x and y
    b: number;
    flip: boolean;
};

export type Layout = {
    cells: Uint8Array;
    paved: Uint8Array; // EMPTY, ROAD or YARD
    near: Uint8Array; // tiles to the nearest road or building, capped
    buildings: Placed[];
};

export const at = (x: number, y: number) =>
    (y + RADIUS) * SIZE + (x + RADIUS);
export const inside = (x: number, y: number) =>
    Math.abs(x) <= RADIUS && Math.abs(y) <= RADIUS;

// Pauses between steps, so it can be spread over several frames
export function* plan(
    type: PoiType,
    random: () => number,
    isWater: (x: number, y: number) => boolean, // tiles from the middle
    widthOf: (frame: string) => number, // of its art, in pixels
): Generator<void, Layout> {
    const cells = new Uint8Array(SIZE * SIZE);
    const paved = new Uint8Array(SIZE * SIZE);
    const buildings: Placed[] = [];
    // Water, with a tile of dry margin round it
    for (let y = -RADIUS - 1; y <= RADIUS + 1; y++) {
        for (let x = -RADIUS - 1; x <= RADIUS + 1; x++) {
            if (!isWater(x, y)) continue;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    if (inside(x + dx, y + dy)) {
                        cells[at(x + dx, y + dy)] = WET;
                    }
                }
            }
        }
    }

    yield;

    const pave = (x: number, y: number, what: number) => {
        if (!inside(x, y) || cells[at(x, y)] === WET) return;
        if (paved[at(x, y)] !== ROAD) paved[at(x, y)] = what;
        if (what === ROAD && cells[at(x, y)] === EMPTY) cells[at(x, y)] = ROAD;
    };
    const rect = (
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        what: number,
    ) => {
        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) pave(x, y, what);
        }
    };

    // Footprint of a building that is `n` tiles square, from its corner
    const stamp = (frame: string, x0: number, y0: number, n: number) => {
        for (let y = y0; y < y0 + n; y++) {
            for (let x = x0; x < x0 + n; x++) cells[at(x, y)] = BUILT;
        }
        rect(x0 - 1, y0 - 1, x0 + n, y0 + n, YARD); // its doorstep
        const mid = (v: number) => v + (n - 1) / 2;
        buildings.push({
            frame,
            x: mid(x0),
            y: mid(y0),
            a: widthOf(frame) / 64,
            b: widthOf(frame) / 64,
            flip: random() < 0.5,
        });
    };
    const tiles = (frame: string) =>
        Math.max(2, Math.ceil(widthOf(frame) / 64 - 0.25));

    // The plaza and its landmark
    const big = tiles(type.landmark);
    const corner = -Math.floor(big / 2);
    const plaza = Math.floor(big / 2) + 4;
    stamp(type.landmark, corner, corner, big);
    rect(-plaza, -plaza, plaza, plaza, ROAD);

    // Two main streets, then a side street off each arm
    rect(-RADIUS, -2, RADIUS, 2, ROAD);
    rect(-2, -RADIUS, 2, RADIUS, ROAD);
    const end = type.walled ? WALL_AT - 3 : RADIUS - 2;
    for (const side of [-1, 1]) {
        for (const alongX of [true, false]) {
            const off = side * (17 + Math.floor(random() * 4));
            const way = random() < 0.5 ? -1 : 1;
            const length = 14 + Math.floor(random() * (end - 13));
            const [from, to] = way < 0 ? [-length, 0] : [0, length];
            if (alongX) rect(from, off, to, off + 2, ROAD);
            else rect(off, from, off + 2, to, ROAD);
        }
    }

    // Running totals, so counting the tiles in any square is instant
    const wide = SIZE + 1;
    const tally = (match: (cell: number) => boolean) => {
        const total = new Int32Array(wide * wide);
        for (let y = 0; y < SIZE; y++) {
            for (let x = 0; x < SIZE; x++) {
                total[(y + 1) * wide + x + 1] =
                    (match(cells[y * SIZE + x]) ? 1 : 0) +
                    total[y * wide + x + 1] +
                    total[(y + 1) * wide + x] -
                    total[y * wide + x];
            }
        }
        // How many match in the square from (x0, y0), `n` tiles wide
        return (x0: number, y0: number, n: number) => {
            const clamp = (v: number) =>
                Math.max(0, Math.min(SIZE, v + RADIUS));
            const [l, r] = [clamp(x0), clamp(x0 + n)];
            const [t, b] = [clamp(y0), clamp(y0 + n)];
            return (
                total[b * wide + r] -
                total[t * wide + r] -
                total[b * wide + l] +
                total[t * wide + l]
            );
        };
    };

    // Puts a building beside a street, as near the middle as it fits
    const quarters = [0, 0, 0, 0];
    const place = (frame: string, spread: number) => {
        const n = tiles(frame);
        const limit = type.walled ? WALL_AT - 2 : RADIUS;
        let best: { x: number; y: number; q: number } | null = null;
        let bestScore = Infinity;

        const taken = tally((c) => c !== EMPTY);
        const builtOn = tally((c) => c === BUILT);
        const street = tally((c) => c === ROAD);

        for (let y = -limit; y <= limit - n + 1; y++) {
            for (let x = -limit; x <= limit - n + 1; x++) {
                const cx = x + n / 2;
                const cy = y + n / 2;
                const q = (cx > 0 ? 1 : 0) + (cy > 0 ? 2 : 0);
                const score =
                    Math.hypot(cx, cy) + quarters[q] * 1.5 + random() * spread;
                if (score >= bestScore) continue;
                if (taken(x, y, n)) continue;
                // Room to walk between buildings, and a street close by
                const { gap } = POI_SIZE;
                if (builtOn(x - gap, y - gap, n + gap * 2)) continue;
                if (!street(x - 3, y - 3, n + 6)) continue;
                best = { x, y, q };
                bestScore = score;
            }
        }
        if (!best) return; // full
        quarters[best.q]++;
        stamp(frame, best.x, best.y, n);
    };

    for (const frame of type.core) {
        place(frame, 6);
        yield;
    }
    const [min, max] = type.extras;
    const count = min + Math.floor(random() * (max - min + 1));
    for (let i = 0; i < count; i++) {
        place(type.extra[Math.floor(random() * type.extra.length)], 8);
        yield;
    }
    for (const frame of type.props) {
        place(frame, 30);
        yield;
    }

    if (type.walled) walls(buildings, cells);

    // How far every tile is from anything built or paved
    const near = new Uint8Array(SIZE * SIZE).fill(CLEAR_MAX);
    for (let i = 0; i < near.length; i++) {
        if (paved[i] || cells[i] === BUILT) near[i] = 0;
    }
    for (let step = 1; step < CLEAR_MAX; step++) {
        for (let y = -RADIUS; y <= RADIUS; y++) {
            for (let x = -RADIUS; x <= RADIUS; x++) {
                if (near[at(x, y)] < CLEAR_MAX) continue;
                const touches = [-1, 0, 1].some((dx) =>
                    [-1, 0, 1].some(
                        (dy) =>
                            inside(x + dx, y + dy) &&
                            near[at(x + dx, y + dy)] === step - 1,
                    ),
                );
                if (touches) near[at(x, y)] = step;
            }
        }
    }

    return { cells, paved, near, buildings };
}

// A wall round the site, open where the main streets leave it
function walls(buildings: Placed[], cells: Uint8Array) {
    const add = (
        frame: string,
        x: number,
        y: number,
        a: number,
        b: number,
        flip = false,
    ) => {
        const px = Math.round(x);
        const py = Math.round(y);
        if (cells[at(px, py)] === WET) return;
        cells[at(px, py)] = BUILT;
        buildings.push({ frame, x, y, a, b, flip });
    };

    const { scale } = POI_SIZE;
    const long = 3.4 * scale;
    const thick = 0.7 * scale;
    const step = Math.floor(3 * scale);
    for (const side of [-WALL_AT, WALL_AT]) {
        // From each corner towards the gateway in the middle
        for (const way of [-1, 1]) {
            for (let d = WALL_AT - 3; d >= 7; d -= step) {
                add(WALL.segment, way * d, side, long, thick);
                add(WALL.segment, side, way * d, thick, long, true);
            }
        }
        for (const other of [-WALL_AT, WALL_AT]) {
            add(WALL.tower, side, other, 1.8 * scale, 1.8 * scale);
        }
    }
    // Checkpoints beside the two gateways nearest the camera
    const gate = 2.5 * scale;
    add(WALL.gate, 5, WALL_AT - 2, gate, gate);
    add(WALL.gate, WALL_AT - 2, 5, gate, gate, true);
}
