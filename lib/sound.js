// Short beeps, e.g. for the sorting visualizer. Browsers only allow sound after a click or key
// press, so the audio starts on the first Tone() after one.
class Sound{
    // pitch from 0 (low) to 1 (high)
    static Tone(pitch){
        if (!this.ctx) this.ctx = new AudioContext();
        var osc = this.ctx.createOscillator(), gain = this.ctx.createGain(), t = this.ctx.currentTime;
        osc.frequency.value = 200 + pitch * 800;
        gain.gain.setValueAtTime(0.05, t);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
        osc.connect(gain).connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.08);
    }
}
