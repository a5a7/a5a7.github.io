const video = HTML.ID("camera");
const canvas = document.createElement("canvas"); // the camera frame, shrunk to one pixel per character
const ctx = canvas.getContext("2d", {willReadFrequently: true});

const ascii = " `.-':_,^=;+!rc*/z?sLTv)J7(|Fi{C}fI31tlu[neoZ5Yxjya]2ESwqkP6h9d4VpOGbUAKXHm8RD#$Bg0MNWQ%&@";
const darkness = [0, 0.0751, 0.0829, 0.0848, 0.1227, 0.1403, 0.1559, 0.185, 0.2183, 0.2417, 0.2571, 0.2852, 0.2902, 0.2919, 0.3099, 0.3192, 0.3232, 0.3294, 0.3384, 0.3609, 0.3619, 0.3667, 0.3737, 0.3747, 0.3838, 0.3921, 0.396, 0.3984, 0.3993, 0.4075, 0.4091, 0.4101, 0.42, 0.423, 0.4247, 0.4274, 0.4293, 0.4328, 0.4382, 0.4385, 0.442, 0.4473, 0.4477, 0.4503, 0.4562, 0.458, 0.461, 0.4638, 0.4667, 0.4686, 0.4693, 0.4703, 0.4833, 0.4881, 0.4944, 0.4953, 0.4992, 0.5509, 0.5567, 0.5569, 0.5591, 0.5602, 0.5602, 0.565, 0.5776, 0.5777, 0.5818, 0.587, 0.5972, 0.5999, 0.6043, 0.6049, 0.6093, 0.6099, 0.6465, 0.6561, 0.6595, 0.6631, 0.6714, 0.6759, 0.6809, 0.6816, 0.6925, 0.7039, 0.7086, 0.7235, 0.7302, 0.7332, 0.7602, 0.7834, 0.8037, 0.9999];

// the character whose ink matches how dark the pixel is; pure black gets the darkest one
function characterFromGrayscale(x){
    var decimal = 1-(x/256);
    for (var i = 1; i < ascii.length; i++){
        if (darkness[i] > decimal){
            return ascii[i];
        }
    }
    return ascii[ascii.length - 1];
}

let stream = null;
let lastTime = 0;
let requestFrame;
let frame = {chars: [], colors: [], width: 0}; // the last frame, for the snapshot buttons

const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

function render(currentTime){
    requestFrame = requestAnimationFrame(render);
    if ((currentTime - lastTime) < 1000 / HTML.ID("fps").value) return;
    lastTime = currentTime;
    ctx.save();
    if (HTML.ID("mirror").checked){
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    ctx.restore();
    let data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let mode = HTML.ID("mode").value;
    // dense glyphs are dark on a light page and bright on a dark one
    let invert = HTML.ID("invert").checked != (document.documentElement.dataset.theme == "dark");
    let chars = [], colors = [], html = "", run = "", runColor = null;
    for (var i = 0; i < data.length; i += 4){
        var g = (data[i] + data[i+1] + data[i+2])/3;
        var ch = characterFromGrayscale(invert ? 255 - g : g);
        // colors are rounded, so neighbours share a span and there are far fewer of them
        var q = (v) => (v >> 4) * 17;
        var color = mode == "color" ? `rgb(${q(data[i])},${q(data[i+1])},${q(data[i+2])})` : mode == "gray" ? `rgb(${q(g)},${q(g)},${q(g)})` : null;
        if ((i/4) % canvas.width == canvas.width - 1) ch += "\n";
        chars.push(ch);
        colors.push(color);
        if (color != runColor){
            if (run) html += `<span style="color:${runColor}">${escape(run)}</span>`;
            run = "";
            runColor = color;
        }
        run += ch;
    }
    if (mode == "plain"){
        HTML.ID("ascii-image").textContent = chars.join("");
    }else{
        HTML.ID("ascii-image").innerHTML = html + `<span style="color:${runColor}">${escape(run)}</span>`;
    }
    frame = {chars, colors, width: canvas.width};
}

// the frame is sampled at one pixel per character, with fewer rows since characters are taller than wide
function resize(){
    var scale = +HTML.ID("scale").value;
    canvas.width = Math.round(video.videoWidth / scale);
    canvas.height = Math.round(video.videoHeight / scale * 0.6);
}

function setStatus(text){
    HTML.ID("status").textContent = text;
}

async function start(){
    var button = HTML.ID("stop-start");
    try {
        stream = await navigator.mediaDevices.getUserMedia({video: true, audio: false});
    } catch (err){
        setStatus(err.name == "NotAllowedError" ? "Camera access was blocked. Allow it in your browser's site settings, then press Start camera."
            : err.name == "NotFoundError" ? "No camera was found."
            : `Couldn't start the camera: ${err.message}`);
        return;
    }
    setStatus("");
    video.srcObject = stream;
    button.textContent = "Stop camera";
    video.onloadedmetadata = () => {
        resize();
        requestFrame = requestAnimationFrame(render);
    };
}

// stopping the tracks turns the camera, and its light, off
function stop(){
    cancelAnimationFrame(requestFrame);
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
    HTML.ID("stop-start").textContent = "Start camera";
}

HTML.ID("stop-start").addEventListener("click", () => stream ? stop() : start());
HTML.ID("scale").addEventListener("input", () => stream && resize());
HTML.ID("font").addEventListener("input", (e) => HTML.ID("ascii-image").style.fontSize = `${e.target.value}px`);

HTML.ID("copy").addEventListener("click", () => {
    navigator.clipboard.writeText(frame.chars.join("")).then(
        () => setStatus("Copied the frame as text."),
        () => setStatus("Couldn't reach the clipboard."),
    );
});

// draws the last frame's characters onto a canvas, in their colors
HTML.ID("download").addEventListener("click", () => {
    if (!frame.width) return setStatus("There's no frame yet.");
    var size = 10, out = document.createElement("canvas"), c = out.getContext("2d");
    var style = getComputedStyle(HTML.ID("ascii-image"));
    c.font = `900 ${size}px ${style.fontFamily}`;
    var w = c.measureText("M").width, rows = frame.chars.length / frame.width;
    out.width = Math.ceil(w * frame.width);
    out.height = rows * size;
    c.fillStyle = getComputedStyle(document.body).backgroundColor;
    c.fillRect(0, 0, out.width, out.height);
    c.font = `900 ${size}px ${style.fontFamily}`;
    c.textBaseline = "top";
    frame.chars.forEach((ch, i) => {
        c.fillStyle = frame.colors[i] || style.color;
        c.fillText(ch.trim(), (i % frame.width) * w, Math.floor(i / frame.width) * size);
    });
    var a = document.createElement("a");
    a.href = out.toDataURL();
    a.download = "ascii.png";
    a.click();
});

start();
