// Night sky editor: a photo editor for night sky photos that runs on the GPU with WebGL 2.
//
// When a photo is opened, analyse() measures its sky on a coarse grid of blocks, using the darker
// pixels of each block so stars don't count, and learnLens() fits the lens falloff across every open
// photo. The develop shader then splits each pixel into sky (from those maps) and stars (the photo
// minus the sky), adjusts each with the sliders and adds them back together. The view shader draws
// the result with the crop, the zoom and the before/after split.
//
// Everything sits in one block, so none of it leaks into the page's globals.
{
    const $ = (i) => document.getElementById(i),
        clamp = (v, a, b) => Math.min(b, Math.max(a, v)),
        EPS = 0.0015;

    /* ---------- controls ---------- */
    // each slider: key, label, min, max, default, step, track colors
    const CONTROLS = [
        [
            "Sky",
            [
                ["lens", "Vignette fix", 0, 100, 100],
                ["glow", "Glow removal", 0, 100, 85],
                ["ord", "Glow detail", 1, 4, 2],
                ["keep", "Protect Milky Way", 0, 100, 100],
                ["sky", "Sky brightness", 0, 45, 14],
                ["temp", "Sky color", -100, 100, -18, 1, "#4d7fd6,#777,#d08a4a"],
                ["tint", "Sky tint", -100, 100, 18, 1, "#4c9a5c,#777,#b85cae"],
                ["mw", "Milky Way", 0, 400, 170],
                ["fine", "Fine structure", 0, 400, 130],
                ["sksat", "Sky color depth", 0, 300, 80],
            ],
        ],
        [
            "Stars",
            [
                ["star", "Brightness", -100, 100, 15],
                ["faint", "Faint stars", -100, 100, -15],
                ["size", "Shrink stars", 0, 100, 0],
                ["scol", "Star color", 0, 300, 140],
                ["green", "Remove green cast", 0, 100, 80],
                ["noise", "Noise cleanup", 0, 100, 35],
            ],
        ],
        [
            "Trail repair",
            [
                ["trail", "Shorten trails (px)", 0, 12, 0, 0.5],
                ["tang", "Trail angle", 0, 180, 90],
            ],
        ],
        [
            "Light",
            [
                ["exp", "Exposure", -3, 3, 0, 0.05],
                ["stretch", "Stretch shadows", 0, 100, 0],
                ["con", "Contrast", -50, 100, 14],
                ["hi", "Protect highlights", 0, 100, 40],
                ["blk", "Black point", 0, 30, 0],
                ["sat", "Saturation", 0, 200, 100],
                ["vig", "Add vignette", 0, 100, 0],
            ],
        ],
    ];
    // PER_PHOTO sliders depend on the photo, so "Edit all together" leaves them alone
    const CONTROL = Object.fromEntries(CONTROLS.flatMap((g) => g[1]).map((c) => [c[0], c])),
        PER_PHOTO = ["trail", "tang", "ord", "keep", "star"];
    const defaults = () => Object.fromEntries(Object.values(CONTROL).map((c) => [c[0], c[4]]));
    const LOOKS = {
        Natural: {},
        "Milky Way": { mw: 290, fine: 210, sky: 13, temp: -28, sksat: 170, faint: -35, con: 22 },
        "Deep black": { sky: 6, mw: 150, temp: -10, faint: -45, con: 20, noise: 55 },
        "Star color": { sky: 10, scol: 270, faint: -55, mw: 120, noise: 50, size: 10 },
        "Blue night": { sky: 20, temp: -75, tint: 30, mw: 200, sksat: 130, con: 15 },
        "Few stars": { sky: 11, faint: -100, size: 35, mw: 230, fine: 170, noise: 80 },
    };

    /* ---------- state ---------- */
    let photos = [], // the open photos
        current = 0, // index of the one shown
        tool = "", // "", "crop" or "line" (streaks)
        splitAt = 0.5, // before/after divider, as a fraction of the view's width
        comparing = false,
        showOriginal = false, // while Space is held
        view = { x: 0, y: 0, z: 1 }, // the view's center in view space, and its zoom
        fitted = true, // whether the view refits when the window changes size
        aspect = "Free", // the crop's aspect ratio choice
        streakWidth = 8, // width for new streaks, in pixels of a 2576 wide photo
        drawnStreak = null, // the streak being drawn
        snapshots = [], // undo history
        snapshotAt = -1;
    // The crop ("geo"): a is the straighten angle, q the quarter turns, f is -1 when mirrored, and
    // x, y, w, h the crop's center and size in view space (photo pixels around the photo's center).
    const fullFrame = (p) => ({ a: 0, q: 0, f: 1, x: 0, y: 0, w: p.W, h: p.H });
    // undo history: each edit stores the whole state as JSON, with crops scaled to the photo width
    const snapshot = () =>
        JSON.stringify({
            link: $("link").checked,
            e: photos.map((p) => ({
                n: p.name,
                adj: p.adj,
                geo: scaleGeo(p.geo, 1 / p.W),
                streaks: p.streaks,
            })),
        });
    const scaleGeo = (g, s) => ({ ...g, x: g.x * s, y: g.y * s, w: g.w * s, h: g.h * s });
    function restore(js) {
        const s = JSON.parse(js);
        $("link").checked = s.link !== false;
        for (const e of s.e || []) {
            const p = photos.find((p) => p.name === e.n);
            if (p) {
                p.adj = { ...defaults(), ...e.adj };
                p.geo = scaleGeo(e.geo, p.W);
                p.streaks = e.streaks || [];
            }
        }
    }
    function commit() {
        if (!photos.length) return;
        const s = snapshot();
        if (s === snapshots[snapshotAt]) return;
        snapshots = snapshots.slice(Math.max(0, snapshotAt - 79), snapshotAt + 1);
        snapshots.push(s);
        snapshotAt = snapshots.length - 1;
        updateUndo();
    }
    const updateUndo = () => {
        $("undo").disabled = snapshotAt <= 0;
        $("redo").disabled = snapshotAt >= snapshots.length - 1;
    };
    function undoRedo(d) {
        if (snapshotAt + d < 0 || snapshotAt + d >= snapshots.length) return;
        snapshotAt += d;
        restore(snapshots[snapshotAt]);
        updateUndo();
        syncPanel();
        if (fitted) fitView();
        invalidate();
    }
    let messageTimer;
    const showMessage = (t, ms = 2600) => {
        $("msg").textContent = t;
        $("msg").hidden = !t;
        clearTimeout(messageTimer);
        if (ms) messageTimer = setTimeout(() => ($("msg").hidden = true), ms);
    };

    /* ---------- analysis: split stars from sky, learn lens falloff ---------- */
    const SRGB_TO_LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
        const c = i / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    // separable gaussian blur of an rgba float image
    function blur(a, w, h, r) {
        const k = [];
        let s = 0;
        for (let i = (-3 * r) | 0; i <= 3 * r; i++) {
            const g = Math.exp((-i * i) / (2 * r * r));
            k.push(g);
            s += g;
        }
        const R = k.length >> 1;
        let b = a;
        for (const [dx, dy] of [
            [1, 0],
            [0, 1],
        ]) {
            const o = new Float32Array(a.length);
            for (let y = 0; y < h; y++)
                for (let x = 0; x < w; x++)
                    for (let c = 0; c < 3; c++) {
                        let v = 0;
                        for (let i = -R; i <= R; i++)
                            v +=
                                k[i + R] *
                                b[(clamp(y + dy * i, 0, h - 1) * w + clamp(x + dx * i, 0, w - 1)) * 4 + c];
                        o[(y * w + x) * 4 + c] = v / s;
                    }
            b = o;
        }
        for (let i = 3; i < a.length; i += 4) b[i] = a[i];
        return b;
    }
    // Builds the photo's sky maps. The photo is cut into blocks about 8 pixels across; each block
    // keeps the mean of its darker 60% (so stars drop out) and a noise estimate in alpha. A median
    // over neighbouring blocks removes bright stars that are left, and two blurs of the result give
    // the sky and the broad sky. The broad sky is also sampled on a grid, for fitting the lens and glow.
    function analyse(p, px) {
        const { W, H } = p,
            block = Math.max(2, Math.round(W / 322)),
            skyW = Math.ceil(W / block),
            skyH = Math.ceil(H / block),
            blocks = new Float32Array(skyW * skyH * 4),
            sorted = new Uint32Array(block * block);
        for (let j = 0; j < skyH; j++)
            for (let i = 0; i < skyW; i++) {
                let n = 0;
                const x0 = Math.min(i * block, W - block),
                    y0 = Math.min(j * block, H - block);
                for (let y = y0; y < y0 + block; y++)
                    for (let x = x0; x < x0 + block; x++) {
                        const o = (y * W + x) * 4;
                        sorted[n++] =
                            ((px[o] * 2 + px[o + 1] * 5 + px[o + 2]) << 12) | ((y - y0) * block + x - x0);
                    }
                sorted.sort();
                const m = Math.max(1, (n * 0.6) | 0);
                let r = 0,
                    g = 0,
                    b = 0;
                for (let q = 0; q < m; q++) {
                    const id = sorted[q] & 4095,
                        o = ((y0 + ((id / block) | 0)) * W + x0 + (id % block)) * 4;
                    r += SRGB_TO_LINEAR[px[o]];
                    g += SRGB_TO_LINEAR[px[o + 1]];
                    b += SRGB_TO_LINEAR[px[o + 2]];
                }
                const md = SRGB_TO_LINEAR[(sorted[(n * 0.5) | 0] >> 12) >> 3],
                    lo = SRGB_TO_LINEAR[(sorted[(n * 0.16) | 0] >> 12) >> 3],
                    k = (j * skyW + i) * 4;
                blocks[k] = r / m;
                blocks[k + 1] = g / m;
                blocks[k + 2] = b / m;
                blocks[k + 3] = Math.max(md - lo, 0.0012);
            }
        // 5x5 median removes bright stars left in blocks
        const median = new Float32Array(blocks.length),
            neighbours = new Float32Array(25);
        for (let y = 0; y < skyH; y++)
            for (let x = 0; x < skyW; x++)
                for (let c = 0; c < 4; c++) {
                    let n = 0;
                    for (let v = -2; v <= 2; v++)
                        for (let u = -2; u <= 2; u++)
                            neighbours[n++] =
                                blocks[
                                    (clamp(y + v, 0, skyH - 1) * skyW + clamp(x + u, 0, skyW - 1)) * 4 + c
                                ];
                    neighbours.sort();
                    median[(y * skyW + x) * 4 + c] = c < 3 ? Math.log(neighbours[12] + EPS) : neighbours[12];
                }
        p.skyW = skyW;
        p.skyH = skyH;
        p.block = block;
        p.sky = blur(median, skyW, skyH, 1.3);
        p.skySmooth = blur(median, skyW, skyH, 7);
        p.samples = [];
        for (let y = 3; y < skyH - 2; y += 6)
            for (let x = 3; x < skyW - 2; x += 6) {
                const k = (y * skyW + x) * 4,
                    X = (((x + 0.5) * block) / W) * 2 - 1,
                    Y = ((y + 0.5) * block - H / 2) / (W / 2),
                    A = (H / W) ** 2;
                p.samples.push({
                    X,
                    Y,
                    r: (X * X + Y * Y) / (1 + A),
                    v: [p.skySmooth[k], p.skySmooth[k + 1], p.skySmooth[k + 2]],
                });
            }
        p.glowCache = {};
        measureTrails(p, px);
    }
    // Measures star trails: finds bright local peaks, takes the shape of each from its second
    // moments, and averages their elongation and direction. Used by "Detect".
    function measureTrails(p, px) {
        const { W, H } = p,
            luma = (x, y) => {
                const o = (y * W + x) * 4;
                return px[o] * 0.3 + px[o + 1] * 0.6 + px[o + 2] * 0.1;
            },
            reach = Math.round((5 * W) / 2576);
        let sx = 0,
            sy = 0,
            n = 0,
            elongation = [];
        for (let y = reach + 1; y < H - reach - 1; y += 1)
            for (let x = reach + 1; x < W - reach - 1; x += 1) {
                const c = luma(x, y);
                if (
                    c < 150 ||
                    c < luma(x - 1, y) ||
                    c <= luma(x + 1, y) ||
                    c < luma(x, y - 1) ||
                    c <= luma(x, y + 1)
                )
                    continue;
                const bg =
                    (luma(x - reach, y - reach) +
                        luma(x + reach, y + reach) +
                        luma(x - reach, y + reach) +
                        luma(x + reach, y - reach)) /
                    4;
                if (c - bg < 60) continue;
                let m = 0,
                    mx = 0,
                    my = 0,
                    xx = 0,
                    yy = 0,
                    xy = 0;
                for (let v = -reach; v <= reach; v++)
                    for (let u = -reach; u <= reach; u++) {
                        const d = luma(x + u, y + v) - bg - (c - bg) * 0.3;
                        if (d <= 0) continue;
                        m += d;
                        mx += d * u;
                        my += d * v;
                        xx += d * u * u;
                        yy += d * v * v;
                        xy += d * u * v;
                    }
                mx /= m;
                my /= m;
                xx = xx / m - mx * mx;
                yy = yy / m - my * my;
                xy = xy / m - mx * my;
                const D = Math.hypot(xx - yy, 2 * xy),
                    l1 = (xx + yy + D) / 2,
                    l2 = (xx + yy - D) / 2;
                if (l1 > reach * reach * 0.4) continue;
                sx += (xx - yy) / (l1 + l2 + 0.3);
                sy += (2 * xy) / (l1 + l2 + 0.3);
                n++;
                elongation.push(Math.sqrt(12 * l1) - Math.sqrt(12 * Math.max(l2, 0.05)));
            }
        elongation.sort((a, b) => a - b);
        const coherence = n ? Math.hypot(sx, sy) / n : 0,
            angle = (((Math.atan2(sy, sx) / 2) * 180) / Math.PI + 180) % 180;
        p.trail = {
            ang: Math.round(angle),
            coh: coherence,
            n,
            len: n > 15 && coherence > 0.25 ? Math.round((elongation[n >> 1] || 0) * 2) / 2 : 0,
        };
    }
    // solves A x = b by gaussian elimination with partial pivoting
    function solveLinear(A, b) {
        const n = b.length;
        for (let i = 0; i < n; i++) {
            A[i][i] += 1e-7;
            let m = i;
            for (let j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[m][i])) m = j;
            [A[i], A[m]] = [A[m], A[i]];
            [b[i], b[m]] = [b[m], b[i]];
            for (let j = i + 1; j < n; j++) {
                const f = A[j][i] / A[i][i];
                for (let k = i; k < n; k++) A[j][k] -= f * A[i][k];
                b[j] -= f * b[i];
            }
        }
        for (let i = n - 1; i >= 0; i--) {
            for (let k = i + 1; k < n; k++) b[i] -= A[i][k] * b[k];
            b[i] /= A[i][i];
        }
        return b;
    }
    // weighted least squares: the coefficients c that best fit rows · c = y
    function leastSquares(rows, y, w) {
        const n = rows[0].length,
            A = Array.from({ length: n }, () => new Float64Array(n)),
            b = new Float64Array(n);
        rows.forEach((r, i) => {
            const q = w[i];
            if (q)
                for (let j = 0; j < n; j++) {
                    if (!r[j]) continue;
                    b[j] += q * r[j] * y[i];
                    for (let k = 0; k < n; k++) A[j][k] += q * r[j] * r[k];
                }
        });
        return solveLinear(A, b);
    }
    const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
    // Same camera settings give every photo the same lens falloff but a different sky, so fit one falloff across all of them.
    function learnLens() {
        const groups = {};
        photos.forEach((p) => (groups[(Math.max(p.W, p.H) / Math.min(p.W, p.H)).toFixed(2)] ??= []).push(p));
        for (const g of Object.values(groups)) {
            const rows = [],
                y = [];
            g.forEach((p, i) =>
                p.samples.forEach((t) => {
                    const r = new Array(3 + 5 * g.length).fill(0);
                    r[0] = t.r;
                    r[1] = t.r ** 2;
                    r[2] = t.r ** 3;
                    [1, t.X, t.Y, t.X * t.Y, t.X * t.X - t.Y * t.Y].forEach((v, k) => (r[3 + 5 * i + k] = v));
                    rows.push(r);
                    y.push((t.v[0] + t.v[1] + t.v[2]) / 3);
                }),
            );
            let w = y.map(() => 1),
                c;
            for (let k = 0; k < 4; k++) {
                c = leastSquares(rows, y, w);
                w = rows.map((r, i) => 1 / (1 + ((y[i] - dot(r, c)) / 0.12) ** 2));
            }
            g.forEach((p) => {
                p.lens = [c[0], c[1], c[2]];
                p.glowCache = {};
            });
        }
    }
    // 1, x, y, x², xy, y², ... up to degree o
    const monomials = (X, Y, o) => {
        const m = [];
        for (let d = 0; d <= o; d++) for (let i = 0; i <= d; i++) m.push(X ** (d - i) * Y ** i);
        return m;
    };
    // Fits the sky glow as a polynomial in x and y of the given order, after the lens falloff.
    // Points brighter than the fit (the Milky Way) count less, by "keep" percent. Cached per photo.
    function fitGlow(p, order, keep) {
        const key = order + "/" + keep;
        if (p.glowCache[key]) return p.glowCache[key];
        const rows = p.samples.map((t) => monomials(t.X, t.Y, order)),
            coeffs = new Float32Array(45),
            mean = [0, 0, 0],
            lensPart = p.samples.map((t) => p.lens[0] * t.r + p.lens[1] * t.r ** 2 + p.lens[2] * t.r ** 3);
        let weights = rows.map(() => 1);
        const level = p.samples.map((t, i) => (t.v[0] + t.v[1] + t.v[2]) / 3 - lensPart[i]);
        for (let k = 0; k < 5; k++) {
            const c = leastSquares(rows, level, weights),
                e = rows.map((r, i) => level[i] - dot(r, c)),
                s = Math.sqrt(
                    e.reduce((a, b, i) => a + weights[i] * b * b, 0) / weights.reduce((a, b) => a + b, 0),
                );
            weights = e.map((v) => (v > s ? 1 - (0.92 * keep) / 100 : v < -3 * s ? 0.1 : 1));
        } // leave the Milky Way out of the fit
        for (let c = 0; c < 3; c++) {
            const r = leastSquares(
                rows,
                p.samples.map((t, i) => t.v[c] - lensPart[i]),
                weights,
            );
            r.forEach((v, i) => (coeffs[i * 3 + c] = v));
            mean[c] = rows.reduce((s, q) => s + dot(q, r), 0) / rows.length;
        }
        return (p.glowCache[key] = { coeffs, mean });
    }

    /* ---------- WebGL ---------- */
    const canvas = $("gl"),
        gl = canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: false });
    if (!gl) {
        showMessage("This editor needs WebGL 2, which this browser has turned off.", 0);
        throw Error("no webgl2");
    }
    // one triangle that covers the whole target
    const VERTEX_SHADER = `#version 300 es
void main() {
    vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(p * 2. - 1., 0, 1);
}`;

    // Develops the photo. The sky comes from the smooth sky maps, the stars are the photo minus
    // that sky, and the sliders reshape each one before they are added back together. All of it
    // is in linear light until the end.
    const DEVELOP_SHADER = `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D photoTex;      // the photo, decoded from sRGB by the texture
uniform sampler2D skyTex;        // log sky per block in rgb, and the noise level in alpha
uniform sampler2D skySmoothTex;  // the same, blurred further: the broad glow without fine structure
uniform vec2 photoSize, outSize, skySize;
uniform float block;             // photo pixels per sky block
uniform float pxScale;           // photo width / 2576, the width the pixel sizes were tuned on
uniform float lens, glow, sky, temp, tint, mw, fine, sksat;
uniform float star, faint, size, scol, green, noise;
uniform float expo, stretch, con, hi, blk, sat;
uniform vec2 trail;              // trail direction times length, in pixels
uniform vec3 lensFit;            // lens falloff, a polynomial in r
uniform vec3 glowFit[15], glowMean;  // sky glow, a polynomial in x and y for each channel
uniform vec4 streaks[32];        // removed streaks: both end points, as fractions of the photo width
uniform float streakWidths[32];  // and their half widths, in the same units
uniform int streakCount;
out vec4 color;

const vec3 LUMA = vec3(.2126, .7152, .0722);
const float EPS = ${EPS};

// bicubic lookup from four bilinear taps, so the coarse sky maps stay smooth
vec4 bicubic(sampler2D tex, vec2 uv) {
    vec2 c = uv * skySize - .5, f = fract(c);
    c -= f;
    vec2 f2 = f * f, f3 = f2 * f;
    vec2 w0 = (1. - 3. * f + 3. * f2 - f3) / 6., w1 = (4. - 6. * f2 + 3. * f3) / 6.;
    vec2 w3 = f3 / 6., w2 = 1. - w0 - w1 - w3;
    vec2 s0 = w0 + w1, s1 = w2 + w3;
    vec2 p0 = (c - .5 + w1 / s0) / skySize, p1 = (c + 1.5 + w3 / s1) / skySize;
    return s0.y * (s0.x * texture(tex, p0) + s1.x * texture(tex, vec2(p1.x, p0.y)))
         + s1.y * (s0.x * texture(tex, vec2(p0.x, p1.y)) + s1.x * texture(tex, p1));
}

vec3 photo(vec2 p) {
    return textureLod(photoTex, p / photoSize, 0.).rgb;
}

vec3 skyAt(vec2 p) {
    return exp(bicubic(skyTex, p / (skySize * block)).rgb) - EPS;
}

// cheap hash for the dither
float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * .1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}

void main() {
    vec2 p = gl_FragCoord.xy / outSize * photoSize;  // this pixel, in photo pixels
    vec2 g = p / (skySize * block);                  // and in sky map coordinates
    vec4 sky4 = bicubic(skyTex, g);
    vec3 logSky = sky4.rgb, logSkySmooth = bicubic(skySmoothTex, g).rgb;
    float sigma = max(sky4.a, .0012);                // how noisy the sky is here

    // lens falloff at this point
    vec2 X = (p - photoSize * .5) / (photoSize.x * .5);
    float r = dot(X, X) / (1. + photoSize.y * photoSize.y / (photoSize.x * photoSize.x));
    float falloff = ((lensFit.z * r + lensFit.y) * r + lensFit.x) * r;

    // A pixel on a removed streak takes its stars and grain from just beside the streak,
    // so the gap looks like the sky around it.
    vec2 sp = p;
    for (int i = 0; i < streakCount; i++) {
        vec2 a = streaks[i].xy * photoSize.x, ab = streaks[i].zw * photoSize.x - a;
        float w = streakWidths[i] * photoSize.x;
        float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-3), 0., 1.);
        vec2 off = p - a - t * ab;
        if (dot(off, off) < w * w) {
            vec2 across = length(ab) > 1. ? normalize(vec2(-ab.y, ab.x)) : vec2(1, 0);
            sp = p + across * w * 2.6;
            break;
        }
    }
    vec3 skyLin = sp == p ? exp(logSky) - EPS : skyAt(sp);

    // stars: the photo minus the smooth sky
    vec3 d = photo(sp) - skyLin;
    vec3 around = vec3(0);  // light in a ring around the pixel, for star color
    float nearby = 0.;      // average brightness close by, to tell stars from noise
    for (int i = 0; i < 8; i++) {
        float a = float(i) * .7854;
        vec2 e = vec2(cos(a), sin(a));
        vec3 c = photo(sp + e * 1.1 * pxScale) - skyLin;
        nearby += dot(c, LUMA);
        around += max(c, 0.) + max(photo(sp + e * 2.6 * pxScale) - skyLin, 0.);
    }
    nearby = (nearby + dot(d, LUMA) * 2.) / 10.;

    // shrink stars and shorten trails: a minimum filter around the pixel and along the trail
    if (size > 0. || trail != vec2(0)) {
        vec3 m = d;
        float reach = size * 2.6 * pxScale;
        for (int j = -1; j <= 1; j++) {
            vec2 t = trail * .5 * pxScale * float(j);
            m = min(m, photo(sp + t) - skyLin);
            if (size > 0.)
                for (int i = 0; i < 8; i++) {
                    float a = float(i) * .7854;
                    m = min(m, photo(sp + t + vec2(cos(a), sin(a)) * reach) - skyLin);
                }
            if (trail == vec2(0)) break;
        }
        d = mix(d, m, .9);
    }

    // noise cleanup: fade what isn't clearly above the noise, and drop the dark half of the grain
    float T = noise * 5.;
    d *= mix(1., smoothstep(T * .5, T * 1.6 + .01, nearby / sigma), min(noise * 3., 1.));
    d = mix(d, max(d, 0.), min(noise * 2., 1.));

    // star color: push each star toward the hue of the light around it, then the star sliders
    float y = dot(d, LUMA);
    around += max(d, 0.) * 3.;
    vec3 hue = around / max(dot(around, LUMA), 1e-5);
    vec3 stars = y > 0. ? mix(d, y * max(1. + (hue - 1.) * scol, 0.), smoothstep(sigma, sigma * 4., y)) : d;
    stars.g = mix(stars.g, min(stars.g, (stars.r + stars.b) * .5), green);
    stars *= pow(clamp(y, .002, 1.), -faint * .75) * exp2(star * 2.5) * exp(-lens * falloff * .22);

    // the sky, in log space, where lens falloff, glow and structure all add up
    float mono[15];
    int z = 0;
    for (int e = 0; e <= 4; e++)
        for (int i = 0; i <= e; i++) {
            float v = 1.;
            for (int a = 0; a < e - i; a++) v *= X.x;
            for (int a = 0; a < i; a++) v *= X.y;
            mono[z++] = v;
        }
    vec3 glowHere = vec3(0);
    for (int i = 0; i < 15; i++) glowHere += glowFit[i] * mono[i];
    vec3 broad = logSkySmooth - lens * falloff - glow * (glowHere - glowMean) - glowMean;  // the Milky Way and such
    vec3 detail = logSky - logSkySmooth;
    float broadAvg = dot(broad, vec3(1. / 3.)), detailAvg = dot(detail, vec3(1. / 3.));
    vec3 lg = vec3(broadAvg * mw + detailAvg * fine) + (broad - broadAvg) * sksat;
    lg = clamp(lg, -3., 2.2);
    vec3 tone = exp(vec3(temp * .55 + tint * .12, -tint * .25, -temp * .55 + tint * .12));
    tone /= dot(tone, LUMA);
    vec3 c = max(sky * tone * exp(lg) + stars, 0.) * exp2(expo);

    // stretch the shadows, then a soft shoulder that protects highlights
    float yy = dot(c, LUMA);
    if (stretch > 0.) {
        float a = stretch * stretch * 60. + .01;
        c *= asinh(a * yy) / (asinh(a) * max(yy, 1e-5));
    }
    float mx = max(c.r, max(c.g, c.b)), knee = 1. - hi * .7;
    if (mx > knee) {
        float t = mx - knee, w = 1.001 - knee;
        c *= mix(1., (knee + w * t / (t + w)) / mx, step(.001, hi));
    }

    // to sRGB, then contrast around a pivot, the black point and saturation
    c = mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1. / 2.4)) - .055, step(.0031308, c));
    c = clamp(c, 0., 1.);
    float pv = .25;
    c = con >= 0.
        ? mix(pv * pow(c / pv, vec3(1. + con)), 1. - (1. - pv) * pow((1. - c) / (1. - pv), vec3(1. + con)), step(pv, c))
        : mix(c, pv + (c - pv) * .4, -con);
    c = max(c - blk, 0.) / (1. - blk);
    yy = dot(c, LUMA);
    c = max(yy + (c - yy) * sat, 0.);

    // a little dither against banding
    color = vec4(c + (hash(gl_FragCoord.xy) + hash(gl_FragCoord.yx + 71.) - 1.) / 255., 1);
}`;

    // Draws the developed photo into the view, an export or the histogram: pan and zoom,
    // rotation and mirroring, the crop, the added vignette and the before/after split.
    const VIEW_SHADER = `#version 300 es
precision highp float;

uniform sampler2D developedTex, photoTex;
uniform vec2 photoSize, outSize, center, viewAt;
uniform float zoom, angle, flip, split, vig, crop, flipY;
uniform vec4 cropBox;  // center and size, in view space
out vec4 color;

void main() {
    vec2 p = gl_FragCoord.xy;
    if (flipY > .5) p.y = outSize.y - p.y;
    vec2 v = (p - center) / zoom + viewAt;  // view space: photo pixels around the photo's center
    vec2 q = v * vec2(flip, 1);
    float c = cos(angle), s = sin(angle);
    vec2 uv = (vec2(c * q.x - s * q.y, s * q.x + c * q.y) + photoSize * .5) / photoSize;

    vec3 developed = texture(developedTex, uv).rgb, original = texture(photoTex, uv).rgb;
    original = mix(original * 12.92, 1.055 * pow(max(original, 1e-6), vec3(1. / 2.4)) - .055, step(.0031308, original));

    vec2 n = (v - cropBox.xy) / (cropBox.zw * .5);  // -1 to 1 across the crop
    developed *= 1. - vig * smoothstep(.15, 1.1, dot(n, n) * .5) * .85;

    vec3 k = p.x < split ? original : developed;
    bool inCrop = all(lessThanEqual(abs(n), vec2(1)));
    bool inPhoto = all(greaterThanEqual(uv, vec2(0))) && all(lessThanEqual(uv, vec2(1)));
    if (!inPhoto) k = vec3(.043);
    else if (!inCrop) k = crop > .5 ? k * .3 : vec3(.043);
    color = vec4(k, 1);
}`;

    // compiles a fragment shader with the vertex shader, and looks up its uniforms by name
    function compile(fragment) {
        const program = gl.createProgram();
        for (const [type, source] of [
            [gl.VERTEX_SHADER, VERTEX_SHADER],
            [gl.FRAGMENT_SHADER, fragment],
        ]) {
            const shader = gl.createShader(type);
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
            gl.attachShader(program, shader);
        }
        gl.linkProgram(program);
        const uniforms = {};
        for (let i = 0, n = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i < n; i++) {
            const name = gl.getActiveUniform(program, i).name;
            uniforms[name.replace("[0]", "")] = gl.getUniformLocation(program, name);
        }
        return { program, uniforms };
    }
    const developProgram = compile(DEVELOP_SHADER),
        viewProgram = compile(VIEW_SHADER);
    gl.bindVertexArray(gl.createVertexArray());

    const setTextureParams = (min, mag = gl.LINEAR) => {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    };
    const mipLevels = (w, h) => Math.floor(Math.log2(Math.max(w, h))) + 1;

    // a texture to draw into, with mipmaps so it can be shown zoomed out
    function renderTarget(w, h) {
        const t = gl.createTexture(),
            f = gl.createFramebuffer();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texStorage2D(gl.TEXTURE_2D, mipLevels(w, h), gl.RGBA8, w, h);
        setTextureParams(gl.LINEAR_MIPMAP_LINEAR);
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        return { t, f, w, h };
    }
    const freeTarget = (t) => {
        if (t) {
            gl.deleteTexture(t.t);
            gl.deleteFramebuffer(t.f);
        }
    };
    const bindTexture = (uniform, texture, unit) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(uniform, unit);
    };

    // the photo and its two sky maps go to the GPU once, when the photo is opened
    function uploadPhoto(p) {
        gl.activeTexture(gl.TEXTURE0);
        p.texPhoto = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, p.texPhoto);
        gl.texStorage2D(gl.TEXTURE_2D, mipLevels(p.W, p.H), gl.SRGB8_ALPHA8, p.W, p.H);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, p.canvas);
        gl.generateMipmap(gl.TEXTURE_2D);
        setTextureParams(gl.LINEAR_MIPMAP_LINEAR);
        for (const [key, map] of [
            ["texSky", p.sky],
            ["texSkySmooth", p.skySmooth],
        ]) {
            p[key] = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, p[key]);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, p.skyW, p.skyH, 0, gl.RGBA, gl.FLOAT, map);
            setTextureParams(gl.LINEAR);
        }
    }

    // the sliders that reach the develop shader as they are, divided by 100
    const SHADER_SLIDERS = [
        "lens",
        "glow",
        "mw",
        "fine",
        "sksat",
        "star",
        "faint",
        "size",
        "scol",
        "green",
        "noise",
        "stretch",
        "con",
        "hi",
        "blk",
        "sat",
        "temp",
        "tint",
    ];
    let developTargets = {},
        slow = false; // whether a full develop takes long enough that dragging a slider should use half size

    // develops photo p at full or half size, into a texture kept for that size
    function develop(p, half) {
        const s = half ? 0.5 : 1,
            w = Math.round(p.W * s),
            h = Math.round(p.H * s);
        if (!developTargets[s] || developTargets[s].w !== w || developTargets[s].h !== h) {
            freeTarget(developTargets[s]);
            developTargets[s] = renderTarget(w, h);
        }
        const out = developTargets[s],
            { program, uniforms: u } = developProgram,
            adj = p.adj,
            glowFit = fitGlow(p, Math.round(adj.ord), Math.round(adj.keep / 5) * 5),
            setFloat = (k, v) => gl.uniform1f(u[k], v);
        gl.useProgram(program);
        gl.bindFramebuffer(gl.FRAMEBUFFER, out.f);
        gl.viewport(0, 0, w, h);
        bindTexture(u.photoTex, p.texPhoto, 0);
        bindTexture(u.skyTex, p.texSky, 1);
        bindTexture(u.skySmoothTex, p.texSkySmooth, 2);
        gl.uniform2f(u.photoSize, p.W, p.H);
        gl.uniform2f(u.outSize, w, h);
        gl.uniform2f(u.skySize, p.skyW, p.skyH);
        setFloat("block", p.block);
        setFloat("pxScale", p.W / 2576);
        for (const k of SHADER_SLIDERS) setFloat(k, adj[k] / 100);
        setFloat("expo", adj.exp);
        const y = adj.sky / 100; // the slider is in sRGB, the shader works in linear light
        setFloat("sky", y <= 0.04045 ? y / 12.92 : ((y + 0.055) / 1.055) ** 2.4);
        const t = (adj.tang * Math.PI) / 180;
        gl.uniform2f(u.trail, adj.trail * Math.cos(t), adj.trail * Math.sin(t));
        gl.uniform3fv(u.lensFit, p.lens);
        gl.uniform3fv(u.glowFit, glowFit.coeffs);
        gl.uniform3fv(u.glowMean, glowFit.mean);
        const streaks = p.streaks.slice(0, 32);
        gl.uniform1i(u.streakCount, streaks.length);
        if (streaks.length) {
            gl.uniform4fv(
                u.streaks,
                streaks.flatMap((h) => h.slice(0, 4)),
            );
            gl.uniform1fv(
                u.streakWidths,
                streaks.map((h) => h[4]),
            );
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, out.t);
        gl.generateMipmap(gl.TEXTURE_2D);
        return out;
    }

    // the crop's rotation: straighten angle plus quarter turns
    const rotation = (g) => ((g.a + g.q * 90) * Math.PI) / 180;

    // draws a developed texture into framebuffer fbo (null for the screen) at w × h,
    // centered on opts.x, opts.y in view space at zoom opts.z
    function drawView(p, developedTarget, fbo, w, h, opts) {
        const { program, uniforms: u } = viewProgram,
            geo = p.geo;
        gl.useProgram(program);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.viewport(0, 0, w, h);
        bindTexture(u.developedTex, developedTarget.t, 0);
        bindTexture(u.photoTex, p.texPhoto, 1);
        gl.uniform2f(u.photoSize, p.W, p.H);
        gl.uniform2f(u.outSize, w, h);
        gl.uniform2f(u.center, w / 2, h / 2);
        gl.uniform2f(u.viewAt, opts.x, opts.y);
        gl.uniform1f(u.zoom, opts.z);
        gl.uniform1f(u.angle, rotation(geo));
        gl.uniform1f(u.flip, geo.f);
        gl.uniform1f(u.split, opts.split || 0);
        gl.uniform1f(u.vig, p.adj.vig / 100);
        gl.uniform1f(u.crop, opts.crop ? 1 : 0);
        gl.uniform1f(u.flipY, fbo ? 0 : 1);
        gl.uniform4f(u.cropBox, geo.x, geo.y, geo.w, geo.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    let frameRequest = 0,
        needsDevelop = false,
        developed = null,
        dragging = false;
    const histTarget = renderTarget(256, 144),
        histPixels = new Uint8Array(256 * 144 * 4);
    // asks for a redraw; d says the photo must be developed again, not just drawn
    function invalidate(d = true) {
        needsDevelop ||= d;
        if (!frameRequest) frameRequest = requestAnimationFrame(frame);
    }
    // draws the view, developing first if something changed, and updates the histogram
    function frame() {
        frameRequest = 0;
        const p = photos[current];
        if (!p) return;
        const dpr = Math.min(devicePixelRatio || 1, 2),
            w = Math.round(canvas.clientWidth * dpr),
            h = Math.round(canvas.clientHeight * dpr);
        if (!w || !h) return;
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
        const t0 = performance.now(),
            rd = needsDevelop;
        if (needsDevelop || !developed) {
            developed = develop(p, dragging && slow);
            needsDevelop = false;
        }
        if (rd) {
            const g = p.geo;
            drawView(p, developed, histTarget.f, 256, 144, {
                x: g.x,
                y: g.y,
                z: Math.max(256 / g.w, 144 / g.h),
            });
            gl.readPixels(0, 0, 256, 144, gl.RGBA, gl.UNSIGNED_BYTE, histPixels);
            if (!(dragging && slow)) slow = performance.now() - t0 > 45;
            drawHistogram();
        }
        drawView(p, developed, null, w, h, {
            x: view.x,
            y: view.y,
            z: view.z * dpr,
            split: showOriginal ? w : comparing ? splitAt * w : 0,
            crop: tool === "crop",
        });
        overlay();
    }
    function drawHistogram() {
        const c = $("hist"),
            d = devicePixelRatio || 1,
            w = (c.width = c.clientWidth * d),
            h = (c.height = c.clientHeight * d),
            x = c.getContext("2d"),
            b = [0, 1, 2].map(() => new Float32Array(128));
        for (let i = 0; i < histPixels.length; i += 4)
            for (let k = 0; k < 3; k++) b[k][histPixels[i + k] >> 1]++;
        const m = Math.sqrt(Math.max(...b.map((a) => Math.max(...a.slice(1, 127))))) || 1;
        x.globalCompositeOperation = "lighter";
        ["#b33", "#393", "#36c"].forEach((f, k) => {
            x.fillStyle = f;
            x.beginPath();
            x.moveTo(0, h);
            b[k].forEach((v, i) => x.lineTo((i / 127) * w, h - Math.min(1, Math.sqrt(v) / m) * h * 0.94));
            x.lineTo(w, h);
            x.fill();
        });
    }

    /* ---------- geometry ---------- */
    // view space to photo pixels, and back
    const toPhoto = (p, x, y) => {
        const t = rotation(p.geo),
            c = Math.cos(t),
            s = Math.sin(t);
        x *= p.geo.f;
        return [c * x - s * y + p.W / 2, s * x + c * y + p.H / 2];
    };
    const fromPhoto = (p, X, Y) => {
        const t = rotation(p.geo),
            c = Math.cos(t),
            s = Math.sin(t);
        X -= p.W / 2;
        Y -= p.H / 2;
        return [(c * X + s * Y) * p.geo.f, -s * X + c * Y];
    };
    // whether crop g stays inside the photo once rotated
    const cropFits = (p, g) =>
        [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
        ].every(([a, b]) => {
            const q = { ...p, geo: g },
                [x, y] = toPhoto(q, g.x + (a * g.w) / 2, g.y + (b * g.h) / 2);
            return x >= -0.6 && y >= -0.6 && x <= p.W + 0.6 && y <= p.H + 0.6;
        });
    // shrinks crop g about its center until it fits
    function shrinkToFit(p, g) {
        if (cropFits(p, g)) return g;
        let lo = 0,
            hi = 1;
        const f = (t) => ({ ...g, x: g.x * t, y: g.y * t, w: g.w * t, h: g.h * t });
        for (let i = 0; i < 24; i++) {
            const m = (lo + hi) / 2;
            cropFits(p, f(m)) ? (lo = m) : (hi = m);
        }
        return f(lo);
    }
    // view space to screen pixels in the view, and back
    const toScreen = (x, y) => [
            (x - view.x) * view.z + canvas.clientWidth / 2,
            (y - view.y) * view.z + canvas.clientHeight / 2,
        ],
        fromScreen = (x, y) => [
            (x - canvas.clientWidth / 2) / view.z + view.x,
            (y - canvas.clientHeight / 2) / view.z + view.y,
        ];
    function fitView() {
        const p = photos[current];
        if (!p) return;
        const g = p.geo;
        let w = g.w,
            h = g.h,
            x = g.x,
            y = g.y;
        if (tool === "crop") {
            const c = Math.abs(Math.cos(rotation(g))),
                s = Math.abs(Math.sin(rotation(g)));
            w = p.W * c + p.H * s;
            h = p.W * s + p.H * c;
            x = y = 0;
        }
        const m = tool === "crop" ? 28 : 0;
        view = { x, y, z: Math.min((canvas.clientWidth - m * 2) / w, (canvas.clientHeight - m * 2) / h) };
        fitted = true;
        invalidate(false);
    }
    function zoom(z, sx, sy) {
        const [x, y] = fromScreen(sx, sy),
            p = photos[current];
        z = clamp(z, 0.05, 12);
        view.z = z;
        view.x = x - (sx - canvas.clientWidth / 2) / z;
        view.y = y - (sy - canvas.clientHeight / 2) / z;
        fitted = false;
        clampView(p);
        invalidate(false);
    }
    const clampView = (p) => {
        const g = p.geo,
            c = tool === "crop" ? [0, 0, Math.hypot(p.W, p.H), Math.hypot(p.W, p.H)] : [g.x, g.y, g.w, g.h];
        view.x = clamp(view.x, c[0] - c[2] / 2, c[0] + c[2] / 2);
        view.y = clamp(view.y, c[1] - c[3] / 2, c[1] + c[3] / 2);
    };
    // the crop frame or the streak lines, drawn as SVG over the photo
    function overlay() {
        const p = photos[current],
            g = p.geo;
        let s = "";
        if (tool === "crop") {
            const [x, y] = toScreen(g.x - g.w / 2, g.y - g.h / 2),
                w = g.w * view.z,
                h = g.h * view.z;
            s =
                `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#fff" stroke-width="1.5"/>` +
                [1, 2]
                    .map(
                        (i) =>
                            `<path d="M${x + (w * i) / 3} ${y}v${h}M${x} ${y + (h * i) / 3}h${w}" stroke="#fff5"/>`,
                    )
                    .join("") +
                [
                    [0, 0],
                    [1, 0],
                    [1, 1],
                    [0, 1],
                ]
                    .map(([a, b]) => `<circle cx="${x + w * a}" cy="${y + h * b}" r="8" fill="#fff"/>`)
                    .join("");
        }
        if (tool === "line") {
            const L = (h, c, d = "") => {
                const [a, b] = toScreen(...fromPhoto(p, h[0] * p.W, h[1] * p.W)),
                    [e, f] = toScreen(...fromPhoto(p, h[2] * p.W, h[3] * p.W));
                return `<line x1="${a}" y1="${b}" x2="${e}" y2="${f}" stroke="${c}" stroke-width="${Math.max(2, h[4] * 2 * p.W * view.z)}" stroke-linecap="round" opacity=".55" ${d}/>`;
            };
            s = p.streaks.map((h) => L(h, "#f0564a")).join("") + (drawnStreak ? L(drawnStreak, "#fff") : "");
        }
        $("ov").innerHTML = s;
    }

    /* ---------- streaks ---------- */
    // A streak is [x1, y1, x2, y2, half width], in fractions of the photo width. Snapping slides
    // each end across the line, within a few pixels, to where the line covers the most light.
    function snapToStreak(p, h) {
        const ctx = p.canvas.getContext("2d"),
            reach = Math.round(p.W / 215),
            W = p.W,
            x0 = Math.max(0, Math.floor(Math.min(h[0], h[2]) * W) - reach - 1),
            y0 = Math.max(0, Math.floor(Math.min(h[1], h[3]) * W) - reach - 1),
            boxW = Math.min(p.W - x0, Math.ceil(Math.abs(h[0] - h[2]) * W) + 2 * reach + 3),
            boxH = Math.min(p.H - y0, Math.ceil(Math.abs(h[1] - h[3]) * W) + 2 * reach + 3);
        if (boxW < 2 || boxH < 2) return h;
        const pixels = ctx.getImageData(x0, y0, boxW, boxH).data,
            a = [h[0] * W - x0, h[1] * W - y0],
            b = [h[2] * W - x0, h[3] * W - y0],
            l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l < reach) return h;
        const normal = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l],
            steps = Math.min(400, l | 0);
        let best = -1,
            bestShift = [0, 0];
        for (let i = -reach; i <= reach; i++)
            for (let j = -reach; j <= reach; j++) {
                let s = 0;
                for (let k = 0; k <= steps; k++) {
                    const t = k / steps,
                        o = i + (j - i) * t,
                        X = Math.round(a[0] + (b[0] - a[0]) * t + normal[0] * o),
                        Y = Math.round(a[1] + (b[1] - a[1]) * t + normal[1] * o);
                    if (X >= 0 && Y >= 0 && X < boxW && Y < boxH)
                        s += Math.min(pixels[(Y * boxW + X) * 4 + 1], 150);
                }
                s -= (Math.abs(i) + Math.abs(j)) * steps * 0.02;
                if (s > best) {
                    best = s;
                    bestShift = [i, j];
                }
            }
        return [
            h[0] + (normal[0] * bestShift[0]) / W,
            h[1] + (normal[1] * bestShift[0]) / W,
            h[2] + (normal[0] * bestShift[1]) / W,
            h[3] + (normal[1] * bestShift[1]) / W,
            h[4],
        ];
    }
    function listStreaks() {
        const p = photos[current];
        if (!p) return;
        $("lines").innerHTML = p.streaks
            .map(
                (h, i) =>
                    `<div class="it"><span>Removed streak ${i + 1}</span><button data-i="${i}">Bring back</button></div>`,
            )
            .join("");
        $("lines").onclick = (e) => {
            const i = e.target.dataset.i;
            if (i != null) {
                p.streaks.splice(+i, 1);
                commit();
                listStreaks();
                invalidate();
            }
        };
    }

    /* ---------- panel ---------- */
    const sliderHTML = (id, l, a, b, v, st = 1, g) =>
        `<div class="s"><label for="${id}">${l}</label><input type="number" id="${id}-n" aria-label="${l} value" min="${a}" max="${b}" step="${st}" value="${v}"><input type="range" id="${id}" min="${a}" max="${b}" step="${st}" value="${v}" ${g ? `style="--g:${g}"` : ""} title="Double-click to reset"></div>`;
    function wireSlider(id, def, on, done = () => {}) {
        const r = $(id),
            n = $(id + "-n");
        r.oninput = () => {
            n.value = r.value;
            dragging = true;
            on(+r.value);
        };
        r.onchange = () => {
            dragging = false;
            on(+r.value);
            done();
        };
        n.onchange = () => {
            const v = clamp(+n.value || 0, +r.min, +r.max);
            n.value = r.value = v;
            on(v);
            done();
        };
        r.ondblclick = () => {
            n.value = r.value = def;
            on(def);
            done();
        };
    }
    const setSlider = (id, v) => {
        $(id).value = v;
        $(id + "-n").value = v;
    };
    $("panels").innerHTML = CONTROLS.map(
        ([t, cs], i) =>
            `<section><h2>${t}<button data-g="${i}">${i === 2 ? "Detect" : "Reset"}</button></h2>${i === 2 ? "<p>For stars drawn into short lines. Set per photo.</p>" : ""}${cs.map((c) => sliderHTML("c-" + c[0], c[1], c[2], c[3], c[4], c[5], c[6])).join("")}</section>`,
    ).join("");
    const photosFor = (k) => ($("link").checked && !PER_PHOTO.includes(k) ? photos : [photos[current]]);
    const setAdjustment = (k, v) => {
        for (const p of photosFor(k)) if (p) p.adj[k] = v;
        invalidate();
    };
    for (const c of Object.values(CONTROL))
        wireSlider(
            "c-" + c[0],
            c[4],
            (v) => setAdjustment(c[0], v),
            () => {
                commit();
                markLook();
            },
        );
    $("panels").onclick = (e) => {
        const i = e.target.dataset.g;
        if (i == null) return;
        const p = photos[current];
        if (i == 2) {
            p.adj.trail = trailLength(p);
            p.adj.tang = p.trail.ang;
            showMessage(
                p.trail.len
                    ? `Trails run at ${p.trail.ang}°, about ${p.trail.len} px long`
                    : "Stars look round in this photo",
            );
        } else for (const c of CONTROLS[i][1]) setAdjustment(c[0], c[4]);
        commit();
        syncPanel();
        invalidate();
    };
    const trailLength = (p) =>
        p.trail.len ? clamp(Math.round((p.trail.len / (p.W / 2576)) * 2) / 2, 0, 5) : 0;
    $("looks").innerHTML = Object.keys(LOOKS)
        .map((k) => `<button data-k="${k}">${k}</button>`)
        .join("");
    $("looks").onclick = (e) => {
        const l = LOOKS[e.target.dataset.k];
        if (!l) return;
        const b = { ...defaults(), ...l };
        for (const k in b) if (!PER_PHOTO.includes(k)) setAdjustment(k, b[k]);
        commit();
        syncPanel();
    };
    // presses the look button that matches the current sliders, if any
    function markLook() {
        const a = photos[current]?.adj;
        if (a)
            for (const b of $("looks").children) {
                const l = { ...defaults(), ...LOOKS[b.dataset.k] };
                b.setAttribute(
                    "aria-pressed",
                    Object.keys(l).every((k) => PER_PHOTO.includes(k) || l[k] === a[k]),
                );
            }
    }
    // shows the current photo's settings in the panel
    function syncPanel() {
        const p = photos[current];
        if (!p) return;
        for (const k in CONTROL) setSlider("c-" + k, p.adj[k]);
        setSlider("ang", p.geo.a);
        markLook();
        listStreaks();
        [...$("film").children].forEach((b, i) => b.setAttribute("aria-current", i === current));
    }
    function drawFilmstrip() {
        $("film").textContent = "";
        photos.forEach((p, i) => {
            const b = document.createElement("button");
            b.className = "th";
            b.title = p.name;
            b.setAttribute("aria-label", "Photo " + (i + 1) + ", " + p.name);
            const c = document.createElement("canvas");
            c.width = 196;
            c.height = 116;
            const s = Math.max(196 / p.W, 116 / p.H);
            c.getContext("2d").drawImage(p.canvas, 98 - (p.W * s) / 2, 58 - (p.H * s) / 2, p.W * s, p.H * s);
            b.append(c);
            b.onclick = () => selectPhoto(i);
            $("film").append(b);
        });
    }
    function selectPhoto(i) {
        if (!photos[i]) return;
        current = i;
        developed = null;
        syncPanel();
        fitView();
        invalidate();
    }
    function setTool(t) {
        tool = tool === t ? "" : t;
        $("tcrop").setAttribute("aria-pressed", tool === "crop");
        $("tline").setAttribute("aria-pressed", tool === "line");
        $("pcrop").hidden = tool !== "crop";
        $("pline").hidden = tool !== "line";
        $("view").classList.toggle("line", tool === "line");
        if (tool) document.querySelector("aside").scrollTop = 0;
        if (tool === "crop" || t === "crop") fitView();
        listStreaks();
        invalidate(false);
    }
    $("tcrop").onclick = () => setTool("crop");
    $("tline").onclick = () => setTool("line");
    $("swid").innerHTML = sliderHTML("wid", "Width (px)", 3, 40, 8);
    wireSlider(
        "wid",
        8,
        (v) => {
            streakWidth = v;
            const p = photos[current],
                h = p.streaks.at(-1);
            if (h) {
                h[4] = v / 2 / 2576;
                invalidate();
            }
        },
        commit,
    );
    $("sang").innerHTML = sliderHTML("ang", "Straighten", -45, 45, 0, 0.1);
    wireSlider(
        "ang",
        0,
        (v) => {
            const p = photos[current],
                f = p.fullGeo || (p.fullGeo = { ...p.geo });
            p.geo = shrinkToFit(p, { ...f, a: v, q: p.geo.q, f: p.geo.f });
            invalidate();
        },
        () => {
            delete photos[current].fullGeo;
            commit();
        },
    );
    const ASPECTS = { Free: 0, Original: -1, "1:1": 1, "4:5": 0.8, "16:9": 16 / 9, "9:16": 9 / 16 };
    $("asp").innerHTML = Object.keys(ASPECTS)
        .map((k) => `<button data-k="${k}" aria-pressed="${k === "Free"}">${k}</button>`)
        .join("");
    const cropRatio = (p) => (ASPECTS[aspect] < 0 ? (p.geo.q % 2 ? p.H / p.W : p.W / p.H) : ASPECTS[aspect]);
    $("asp").onclick = (e) => {
        const k = e.target.dataset.k;
        if (!k) return;
        aspect = k;
        for (const b of $("asp").children) b.setAttribute("aria-pressed", b.dataset.k === k);
        const p = photos[current],
            r = cropRatio(p);
        if (r) {
            const g = { ...p.geo },
                D = Math.max(p.W, p.H);
            g.h = Math.min(D, D / r);
            g.w = g.h * r;
            let lo = 0,
                hi = 1;
            for (let i = 0; i < 24; i++) {
                const m = (lo + hi) / 2;
                cropFits(p, { ...g, w: g.w * m, h: g.h * m }) ? (lo = m) : (hi = m);
            }
            g.w *= lo;
            g.h *= lo;
            if (g.w > 50) p.geo = g;
            commit();
            invalidate();
        }
    };
    $("r90").onclick = () => {
        const p = photos[current],
            g = p.geo,
            s = g.f;
        p.geo = { ...g, q: (g.q + 3) % 4, x: -g.y, y: g.x, w: g.h, h: g.w };
        if (s < 0) p.geo = { ...p.geo, q: (g.q + 1) % 4 };
        if (!cropFits(p, p.geo)) p.geo = shrinkToFit(p, p.geo);
        commit();
        fitView();
        invalidate();
    };
    $("flip").onclick = () => {
        const g = photos[current].geo;
        g.f *= -1;
        g.x *= -1;
        commit();
        invalidate();
    };
    $("rcrop").onclick = () => {
        const p = photos[current];
        p.geo = fullFrame(p);
        commit();
        syncPanel();
        fitView();
        invalidate();
    };

    /* ---------- pointer, wheel, keys ---------- */
    const viewEl = $("view"),
        pointers = new Map();
    let gesture = null;
    const pointerPos = (e) => {
        const r = viewEl.getBoundingClientRect();
        return [e.clientX - r.left, e.clientY - r.top];
    };
    viewEl.addEventListener("pointerdown", (e) => {
        if (e.target.closest("#split") || !photos[current]) return;
        viewEl.setPointerCapture(e.pointerId);
        const m = pointerPos(e),
            p = photos[current];
        pointers.set(e.pointerId, m);
        if (pointers.size === 2) {
            const [a, b] = [...pointers.values()];
            gesture = { t: "pinch", d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: view.z };
            drawnStreak = null;
            return;
        }
        gesture = { t: "pan", m, v: { ...view } };
        const g = p.geo;
        if (tool === "crop" && !e.altKey) {
            const c = [
                    [-1, -1],
                    [1, -1],
                    [1, 1],
                    [-1, 1],
                ].find(([a, b]) => {
                    const s = toScreen(g.x + (a * g.w) / 2, g.y + (b * g.h) / 2);
                    return Math.hypot(s[0] - m[0], s[1] - m[1]) < 26;
                }),
                q = fromScreen(...m);
            if (c) gesture = { t: "corner", c, g: { ...g } };
            else if (Math.abs(q[0] - g.x) < g.w / 2 && Math.abs(q[1] - g.y) < g.h / 2)
                gesture = { t: "move", q, g: { ...g } };
        }
        if (tool === "line" && e.button === 0) {
            const s = toPhoto(p, ...fromScreen(...m)).map((v) => v / p.W);
            drawnStreak = [...s, ...s, streakWidth / 2 / 2576];
            gesture = { t: "line" };
        }
    });
    viewEl.addEventListener("pointermove", (e) => {
        if (!pointers.has(e.pointerId) || !gesture) return;
        const m = pointerPos(e),
            p = photos[current];
        pointers.set(e.pointerId, m);
        const q = fromScreen(...m);
        if (gesture.t === "pinch" && pointers.size === 2) {
            const [a, b] = [...pointers.values()];
            zoom(
                (gesture.z * Math.hypot(a[0] - b[0], a[1] - b[1])) / gesture.d,
                (a[0] + b[0]) / 2,
                (a[1] + b[1]) / 2,
            );
        } else if (gesture.t === "pan") {
            view.x = gesture.v.x - (m[0] - gesture.m[0]) / view.z;
            view.y = gesture.v.y - (m[1] - gesture.m[1]) / view.z;
            fitted = false;
            clampView(p);
            invalidate(false);
        } else if (gesture.t === "move") {
            for (const k of [
                [1, 1],
                [1, 0],
                [0, 1],
            ]) {
                const g = {
                    ...p.geo,
                    x: k[0] ? gesture.g.x + q[0] - gesture.q[0] : p.geo.x,
                    y: k[1] ? gesture.g.y + q[1] - gesture.q[1] : p.geo.y,
                };
                if (cropFits(p, g)) {
                    p.geo = g;
                    break;
                }
            }
            invalidate(false);
        } else if (gesture.t === "corner") {
            const [a, b] = gesture.c,
                G = gesture.g,
                ox = G.x - (a * G.w) / 2,
                oy = G.y - (b * G.h) / 2,
                r = cropRatio(p),
                mk = (w, h) => ({ ...p.geo, w, h, x: ox + (a * w) / 2, y: oy + (b * h) / 2 });
            let w = Math.max(40, (q[0] - ox) * a),
                h = Math.max(40, (q[1] - oy) * b);
            if (r) {
                w = Math.max(w, h * r);
                h = w / r;
            }
            let g = mk(w, h);
            if (!cropFits(p, g)) {
                let lo = 0,
                    hi = 1;
                for (let i = 0; i < 18; i++) {
                    const t = (lo + hi) / 2;
                    cropFits(p, mk(w * t, h * t)) ? (lo = t) : (hi = t);
                }
                g = mk(w * lo, h * lo);
            }
            if (g.w >= 30 && g.h >= 30) p.geo = g;
            invalidate(false);
        } else if (gesture.t === "line") {
            const s = toPhoto(p, ...q).map((v) => v / p.W);
            drawnStreak[2] = s[0];
            drawnStreak[3] = s[1];
            invalidate(false);
        }
    });
    const endPointer = (e) => {
        if (!pointers.delete(e.pointerId)) return;
        const p = photos[current];
        if (gesture?.t === "line" && drawnStreak) {
            if (e.type === "pointerup") {
                if (p.streaks.length >= 32) showMessage("32 streaks is the limit for one photo");
                else {
                    p.streaks.push(snapToStreak(p, drawnStreak));
                    commit();
                    listStreaks();
                }
            }
            drawnStreak = null;
            invalidate();
        }
        if (gesture && /move|corner/.test(gesture.t)) {
            commit();
            invalidate();
        }
        if (!pointers.size) gesture = null;
        else gesture = { t: "pan", m: [...pointers.values()][0], v: { ...view } };
    };
    viewEl.addEventListener("pointerup", endPointer);
    viewEl.addEventListener("pointercancel", endPointer);
    viewEl.addEventListener(
        "wheel",
        (e) => {
            e.preventDefault();
            if (photos[current])
                zoom(view.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), ...pointerPos(e));
        },
        { passive: false },
    );
    viewEl.addEventListener("dblclick", (e) => {
        if (!tool) fitted ? zoom(1, ...pointerPos(e)) : fitView();
    });
    $("fit").onclick = fitView;
    $("one").onclick = () =>
        zoom(1 / Math.min(devicePixelRatio || 1, 2), canvas.clientWidth / 2, canvas.clientHeight / 2);
    const placeSplit = () => ($("split").style.left = splitAt * 100 + "%");
    $("cmp").onclick = () => {
        comparing = !comparing;
        $("cmp").setAttribute("aria-pressed", comparing);
        $("split").hidden = !comparing;
        placeSplit();
        invalidate(false);
    };
    $("split").onpointerdown = (e) => $("split").setPointerCapture(e.pointerId);
    $("split").onpointermove = (e) => {
        if (e.buttons) {
            splitAt = clamp(pointerPos(e)[0] / viewEl.clientWidth, 0.02, 0.98);
            placeSplit();
            invalidate(false);
        }
    };
    $("split").onkeydown = (e) => {
        const d = { ArrowLeft: -0.02, ArrowRight: 0.02 }[e.key];
        if (d) {
            e.stopPropagation();
            splitAt = clamp(splitAt + d, 0.02, 0.98);
            placeSplit();
            invalidate(false);
        }
    };
    $("undo").onclick = () => undoRedo(-1);
    $("redo").onclick = () => undoRedo(1);
    $("link").onchange = commit;
    addEventListener("keydown", (e) => {
        if ($("dlg").open) return;
        const k = e.key.toLowerCase();
        if ((e.ctrlKey || e.metaKey) && (k === "z" || k === "y")) {
            e.preventDefault();
            undoRedo(k === "y" || e.shiftKey ? 1 : -1);
            return;
        }
        if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches("input,select")) return;
        if (k === " " && !e.target.matches("button")) {
            e.preventDefault();
            if (!showOriginal) {
                showOriginal = true;
                invalidate(false);
            }
        } else if (k === "b") $("cmp").click();
        else if (k === "c") setTool("crop");
        else if (k === "s") setTool("line");
        else if (k === "0") fitView();
        else if (k === "1") $("one").click();
        else if (k === "escape" && tool) setTool(tool);
        else if (k === "arrowright") selectPhoto(current + 1);
        else if (k === "arrowleft") selectPhoto(current - 1);
    });
    addEventListener("keyup", (e) => {
        if (e.key === " " && showOriginal) {
            showOriginal = false;
            invalidate(false);
        }
    });
    addEventListener("blur", () => {
        if (showOriginal) {
            showOriginal = false;
            invalidate(false);
        }
    });
    const resizeObserver = new ResizeObserver(() => {
        fitted ? fitView() : invalidate(false);
    });
    resizeObserver.observe(viewEl);
    canvas.addEventListener("webglcontextlost", (e) => {
        e.preventDefault();
        showMessage("Graphics were reset. Reload the page and open your photos again.", 0);
    });

    /* ---------- opening ---------- */
    const baseName = (n) => n.replace(/\.[^.]+$/, "").toLowerCase();
    // decodes a file (scaled down to fit a texture), analyses it and uploads it
    async function openPhoto(blob, name) {
        const b = await createImageBitmap(blob),
            mx = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 8192),
            s = Math.min(1, mx / Math.max(b.width, b.height)),
            c = document.createElement("canvas");
        c.width = Math.round(b.width * s);
        c.height = Math.round(b.height * s);
        if (c.width < 320 || c.height < 200) throw Error("small");
        const x = c.getContext("2d", { willReadFrequently: true });
        x.drawImage(b, 0, 0, c.width, c.height);
        b.close();
        const p = {
            name,
            canvas: c,
            W: c.width,
            H: c.height,
            adj: defaults(),
            streaks: [],
        };
        p.geo = fullFrame(p);
        await new Promise((r) => setTimeout(r));
        analyse(p, x.getImageData(0, 0, p.W, p.H).data);
        p.adj.trail = trailLength(p);
        p.adj.tang = p.trail.ang;
        uploadPhoto(p);
        return p;
    }
    // opens files; a file named like an open photo replaces it and keeps its edits
    async function addFiles(fs) {
        const first = !photos.length;
        let bad = 0,
            rep = 0;
        for (const f of [...fs]) {
            showMessage("Opening " + f.name, 0);
            try {
                const p = await openPhoto(f, f.name),
                    i = photos.findIndex((q) => baseName(q.name) === baseName(f.name));
                if (i >= 0) {
                    const o = photos[i];
                    p.name = o.name;
                    p.adj = o.adj;
                    p.streaks = o.streaks;
                    p.geo =
                        Math.abs(o.W / o.H - p.W / p.H) < 0.01 ? scaleGeo(o.geo, p.W / o.W) : fullFrame(p);
                    for (const t of ["texPhoto", "texSky", "texSkySmooth"]) gl.deleteTexture(o[t]);
                    photos[i] = p;
                    current = i;
                    rep++;
                } else {
                    if ($("link").checked && photos[0])
                        for (const k in p.adj) if (!PER_PHOTO.includes(k)) p.adj[k] = photos[current].adj[k];
                    photos.push(p);
                    current = photos.length - 1;
                }
            } catch (e) {
                console.error(e);
                bad++;
            }
        }
        learnLens();
        drawFilmstrip();
        selectPhoto(current);
        commit();
        showMessage(
            bad
                ? `${bad} file${bad > 1 ? "s" : ""} could not be opened. Use JPEG, PNG or WebP.`
                : rep
                  ? "Swapped in the larger file and kept your edits"
                  : first && innerWidth >= 760
                    ? "Scroll to zoom, drag to move, hold Space for the original"
                    : "Ready",
        );
    }
    $("add").onclick = () => $("file").click();
    $("file").onchange = (e) => {
        addFiles(e.target.files);
        e.target.value = "";
    };
    addEventListener("dragover", (e) => {
        e.preventDefault();
        viewEl.classList.add("drop");
    });
    addEventListener("dragleave", (e) => {
        if (!e.relatedTarget) viewEl.classList.remove("drop");
    });
    addEventListener("drop", (e) => {
        e.preventDefault();
        viewEl.classList.remove("drop");
        if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
    });

    /* ---------- export ---------- */
    $("sq").innerHTML = sliderHTML("qual", "JPEG quality", 60, 100, 95);
    wireSlider("qual", 95, () => {});
    const exportSize = (p) => {
        const m = +$("size").value,
            g = p.geo,
            s = m ? Math.min(1, m / Math.max(g.w, g.h)) : 1;
        return [Math.max(1, Math.round(g.w * s)), Math.max(1, Math.round(g.h * s)), s];
    };
    const showExportSize = () => {
        const [w, h] = exportSize(photos[current]);
        $("dinfo").textContent = `${w} × ${h} pixels`;
        $("sq").hidden = $("fmt").value !== "image/jpeg";
    };
    $("fmt").onchange = $("size").onchange = showExportSize;
    $("go").onclick = () => {
        if (photos[current]) {
            $("dout").textContent = "";
            $("dall").hidden = photos.length < 2;
            showExportSize();
            $("dlg").showModal();
        }
    };
    $("dx").onclick = () => $("dlg").close();
    async function renderExport(p) {
        const T = develop(p, false),
            [w, h, s] = exportSize(p),
            R = renderTarget(w, h);
        drawView(p, T, R.f, w, h, { x: p.geo.x, y: p.geo.y, z: s });
        const a = new Uint8ClampedArray(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a);
        freeTarget(R);
        developed = null;
        invalidate();
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        c.getContext("2d").putImageData(new ImageData(a, w, h), 0, 0);
        return new Promise((r) => c.toBlob(r, $("fmt").value, $("qual").value / 100));
    }
    async function saveExport(list) {
        for (const b of ["ds", "dall"]) $(b).disabled = true;
        try {
            for (const p of list) {
                $("dinfo").textContent = "Preparing " + p.name;
                await new Promise((r) => setTimeout(r, 20));
                const b = await renderExport(p),
                    name =
                        p.name.replace(/\.[^.]+$/, "").replace(/\.NIGHT$/, "") +
                        "-edited." +
                        ($("fmt").value === "image/png" ? "png" : "jpg");
                const a = document.createElement("a"),
                    u = URL.createObjectURL(b);
                a.href = u;
                a.download = name;
                document.body.append(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(u), 60000);
                await new Promise((r) => setTimeout(r, 300));
            }
            $("dlg").close();
            showMessage("Saved");
        } catch (e) {
            console.error(e);
            $("dinfo").textContent = "The file was not saved. Try again, or pick a smaller size.";
        } finally {
            for (const b of ["ds", "dall"]) $(b).disabled = false;
        }
    }
    $("ds").onclick = () => saveExport([photos[current]]);
    $("dall").onclick = () => saveExport(photos);

    /* ---------- start ---------- */
    updateUndo();
    showMessage("Add a night photo to begin", 0);
}
