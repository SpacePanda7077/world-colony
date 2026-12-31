// Sound effects made in code, so no audio files are needed. Swap them for
// recordings later
export class Sfx {
    muted = false;
    private context?: AudioContext;
    private noiseBuffer?: AudioBuffer;

    // Browsers only allow sound after a press, so call this from one
    wake() {
        if (!this.context) {
            this.context = new AudioContext();
            const length = this.context.sampleRate;
            this.noiseBuffer = this.context.createBuffer(1, length, length);
            const data = this.noiseBuffer.getChannelData(0);
            for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
        }
        if (this.context.state === "suspended") void this.context.resume();
    }

    shot() {
        this.noise(0.12, 2400, 300, 0.25);
        this.tone(160, 50, 0.1, 0.3, "square");
    }

    hit() {
        this.noise(0.07, 900, 200, 0.2);
    }

    kill() {
        this.noise(0.25, 700, 80, 0.3);
        this.tone(220, 40, 0.2, 0.15, "sawtooth");
    }

    hurt() {
        this.tone(130, 45, 0.25, 0.45, "triangle");
        this.noise(0.15, 500, 100, 0.3);
    }

    dive() {
        this.noise(0.28, 1400, 150, 0.22);
    }

    click(pitch: number) {
        this.tone(pitch, pitch / 2, 0.05, 0.2, "square");
    }

    heartbeat() {
        this.tone(70, 40, 0.12, 0.5, "sine");
    }

    private gain(level: number, seconds: number) {
        const context = this.context!;
        const gain = context.createGain();
        const now = context.currentTime;
        gain.gain.setValueAtTime(level, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + seconds);
        gain.connect(context.destination);
        return gain;
    }

    private tone(
        from: number,
        to: number,
        seconds: number,
        level: number,
        type: OscillatorType,
    ) {
        const context = this.context;
        if (!context || this.muted) return;
        const oscillator = context.createOscillator();
        const now = context.currentTime;
        oscillator.type = type;
        oscillator.frequency.setValueAtTime(from, now);
        oscillator.frequency.exponentialRampToValueAtTime(to, now + seconds);
        oscillator.connect(this.gain(level, seconds));
        oscillator.start(now);
        oscillator.stop(now + seconds);
    }

    // A burst of hiss that gets duller as it fades
    private noise(seconds: number, from: number, to: number, level: number) {
        const context = this.context;
        if (!context || this.muted) return;
        const source = context.createBufferSource();
        source.buffer = this.noiseBuffer!;
        const filter = context.createBiquadFilter();
        const now = context.currentTime;
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(from, now);
        filter.frequency.exponentialRampToValueAtTime(to, now + seconds);
        source.connect(filter).connect(this.gain(level, seconds));
        source.start(now, Math.random() * 0.5);
        source.stop(now + seconds);
    }
}
