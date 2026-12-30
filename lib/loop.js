// Runs a simulation: step() as many times per second as the #speed slider says,
// draw() once per frame. Wires up the #play and #step buttons, and the keys
// Space (play/pause) and N or → (step).
class Loop {
    constructor(step, draw) {
        this.step = step;
        this.draw = draw;
        this.running = false;
        this.playButton = HTML.ID("play");
        this.speed = HTML.ID("speed");
        this.playButton.addEventListener("click", () => this.Toggle());
        HTML.ID("step").addEventListener("click", () => this.Step());
        document.addEventListener("keydown", (e) => {
            // typing goes to the field, and Space on a focused button already clicks it
            if (e.target.closest("input, textarea, select, button")) return;
            if (e.key == " ") {
                e.preventDefault();
                this.Toggle();
            } else if (e.key == "n" || e.key == "ArrowRight") {
                this.Step();
            }
        });
    }

    Play() {
        if (this.running) return;
        this.running = true;
        this.playButton.textContent = "Pause";
        this.owed = 0;
        this.last = performance.now();
        this.frame = requestAnimationFrame((t) => this.Frame(t));
    }

    Pause() {
        this.running = false;
        this.playButton.textContent = "Play";
        cancelAnimationFrame(this.frame);
    }

    Toggle() {
        this.running ? this.Pause() : this.Play();
    }

    Step() {
        this.Pause();
        this.step();
        this.draw();
    }

    Frame(time) {
        // a hidden tab gets no frames, so a long gap is capped instead of caught up
        this.owed += Math.min(Math.max(time - this.last, 0), 100) / 1000 * this.speed.value;
        this.last = time;
        // step() may pause the loop, e.g. when the ant walks off the grid
        for (; this.owed >= 1 && this.running; this.owed--) this.step();
        this.draw();
        if (this.running) this.frame = requestAnimationFrame((t) => this.Frame(t));
    }
}
