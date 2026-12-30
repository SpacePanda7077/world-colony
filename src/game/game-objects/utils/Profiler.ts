import { Core, Scene, Scenes } from "phaser";

const HISTORY = 120; // frames kept for the averages and the graph
const REFRESH = 250; // ms between updates of the panel
const BUDGET = 1000 / 60; // ms per frame at 60fps
const DRAWS = [
    "drawArrays",
    "drawElements",
    "drawArraysInstanced",
    "drawElementsInstanced",
];

// An overlay showing where each frame's time goes. Press ` or tap the
// "Profiler" button. It is plain HTML, so it adds no draw calls of its own
export class Profiler {
    private on = false;
    private button = document.createElement("button");
    private panel = document.createElement("div");
    private text = document.createElement("pre");
    private graph = document.createElement("canvas");

    private sections = new Map<string, number[]>();
    private now = new Map<string, number>(); // ms spent in this frame
    private frames: number[] = []; // ms from one frame to the next
    private js: number[] = []; // ms of work in each frame
    private start = 0;
    private renderStart = 0;
    private draws = 0;
    private lastDraws = 0;
    private lastRefresh = 0;

    constructor(private scene: Scene) {
        const box = "position:fixed;left:12px;z-index:10;";
        const look = "background:#000c;color:#fff;font:12px monospace;border:0;";
        this.button.textContent = "Profiler";
        this.button.style.cssText = `${box}${look}top:56px;padding:8px 10px;cursor:pointer;`;
        this.panel.style.cssText = `${box}${look}top:94px;padding:8px;display:none;pointer-events:none;`;
        this.text.style.cssText = "margin:0 0 6px;font:inherit;";
        this.graph.width = HISTORY * 2;
        this.graph.height = 48;
        this.panel.append(this.text, this.graph);
        document.body.append(this.button, this.panel);

        this.button.onclick = () => this.toggle();
        window.addEventListener("keydown", this.onKey);
        const { events } = scene.game;
        events.on(Core.Events.PRE_STEP, this.preStep, this);
        events.on(Core.Events.PRE_RENDER, this.preRender, this);
        events.on(Core.Events.POST_RENDER, this.postRender, this);
        this.countDraws();

        const remove = () => {
            window.removeEventListener("keydown", this.onKey);
            events.off(Core.Events.PRE_STEP, this.preStep, this);
            events.off(Core.Events.PRE_RENDER, this.preRender, this);
            events.off(Core.Events.POST_RENDER, this.postRender, this);
            this.button.remove();
            this.panel.remove();
        };
        scene.events.once(Scenes.Events.SHUTDOWN, remove);
        scene.events.once(Scenes.Events.DESTROY, remove);
    }

    // Times one piece of the frame: profiler.time("water", () => ...)
    time(name: string, work: () => void) {
        if (!this.on) return work();
        const from = performance.now();
        work();
        this.add(name, performance.now() - from);
    }

    private add(name: string, ms: number) {
        this.now.set(name, (this.now.get(name) ?? 0) + ms);
    }

    private onKey = (event: KeyboardEvent) => {
        if (event.code === "Backquote" && !event.repeat) this.toggle();
    };

    private toggle() {
        this.on = !this.on;
        this.panel.style.display = this.on ? "block" : "none";
        this.sections.clear();
        this.now.clear();
        this.frames = [];
        this.js = [];
        this.start = 0;
    }

    // Wraps the WebGL draw functions to count the calls
    private countDraws() {
        const gl = (this.scene.game.renderer as { gl?: unknown }).gl as
            | (Record<string, any> & { counted?: { draws: number } })
            | undefined;
        if (!gl) return;
        // Wrapped once only, however often the scene restarts
        if (!gl.counted) {
            const counted = (gl.counted = { draws: 0 });
            for (const name of DRAWS) {
                const draw = gl[name]?.bind(gl);
                if (!draw) continue;
                gl[name] = (...args: unknown[]) => {
                    counted.draws++;
                    return draw(...args);
                };
            }
        }
        this.counter = gl.counted;
    }

    private counter?: { draws: number };

    private preStep() {
        const time = performance.now();
        if (this.on && this.start) push(this.frames, time - this.start);
        this.start = time;
        this.draws = this.counter?.draws ?? 0;
    }

    private preRender() {
        this.renderStart = performance.now();
    }

    // The last thing in a frame
    private postRender() {
        if (!this.on || !this.start) return;
        const time = performance.now();
        this.add("render", time - this.renderStart);
        push(this.js, time - this.start);
        this.lastDraws = (this.counter?.draws ?? 0) - this.draws;

        for (const [name, ms] of this.now) {
            if (!this.sections.has(name)) this.sections.set(name, []);
            push(this.sections.get(name)!, ms);
        }
        this.now.clear();

        if (time - this.lastRefresh < REFRESH || !this.frames.length) return;
        this.lastRefresh = time;
        this.show();
    }

    private show() {
        const frame = average(this.frames);
        const list = this.scene.children.list as { visible?: boolean }[];
        const memory = (performance as { memory?: { usedJSHeapSize: number } })
            .memory;
        const row = (name: string, values: number[]) =>
            `${name.padEnd(10)}${average(values).toFixed(2).padStart(7)}` +
            `${Math.max(...values).toFixed(2).padStart(8)}`;

        this.text.textContent = [
            `FPS ${(1000 / frame).toFixed(1)}   frame ${frame.toFixed(1)}ms`,
            "",
            `${"ms".padEnd(10)}${"avg".padStart(7)}${"worst".padStart(8)}`,
            ...[...this.sections].map(([name, values]) => row(name, values)),
            row("JS total", this.js),
            `${"outside".padEnd(10)}${Math.max(0, frame - average(this.js)).toFixed(2).padStart(7)}`,
            "",
            `draw calls ${this.counter ? this.lastDraws : "n/a"}`,
            `objects    ${list.length} (${list.filter((o) => o.visible !== false).length} visible)`,
            `textures   ${this.scene.textures.getTextureKeys().length}`,
            ...(memory
                ? [`JS memory  ${(memory.usedJSHeapSize / 1048576).toFixed(0)}MB`]
                : []),
        ].join("\n");
        this.drawGraph();
    }

    // One bar per frame. The line is 60fps; red bars are under 30fps
    private drawGraph() {
        const { width, height } = this.graph;
        const context = this.graph.getContext("2d")!;
        const scale = height / (BUDGET * 4);
        context.clearRect(0, 0, width, height);
        this.frames.forEach((ms, i) => {
            context.fillStyle =
                ms > BUDGET * 2 ? "#f55" : ms > BUDGET * 1.2 ? "#fc4" : "#5d6";
            const bar = Math.min(height, ms * scale);
            context.fillRect(i * 2, height - bar, 2, bar);
        });
        context.fillStyle = "#fff8";
        context.fillRect(0, height - BUDGET * scale, width, 1);
    }
}

const push = (list: number[], value: number) => {
    list.push(value);
    if (list.length > HISTORY) list.shift();
};

const average = (list: number[]) =>
    list.reduce((sum, value) => sum + value, 0) / (list.length || 1);
