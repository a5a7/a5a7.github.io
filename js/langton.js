var grid = new GridCanvas(450, 450, 150, 150);
var rules;
grid.Init("gen-output", "Langton's ant grid");

var ant, direction, sqColor, steps;

// white, black, then colors that are easy to tell apart; long rules continue around the color wheel
var palette = ["#fff", "#000", "#1f77b4", "#ff7f0e", "#2ca02c", "#9467bd", "#8c564b", "#e377c2", "#7f7f7f", "#bcbd22", "#17becf"];

function initializeProperties() {
    var size = +HTML.Value("size");
    grid.Reshape(size, size);
    ant = [(size >> 1), (size >> 1)];
    direction  = [0, -1];
    sqColor = 0;
    steps = 0;
    grid.grid[ant[0]][ant[1]] = -1;
    grid.map = {};
    grid.MapColor(-1, "#f00");
    for (var i = 0; i < rules.length; i++) grid.MapColor(i, palette[i] || `hsl(${i * 137.5 % 360}, 70%, 50%)`);
}

function offGrid() {
    return ant[0] >= grid.rows || ant[0] < 0 || ant[1] >= grid.columns || ant[1] < 0;
}

function moveStep() {
    if (offGrid()) {
        loop.Pause();
        HTML.ID("status").textContent = "The ant walked off the grid. Wrap the edges or make the grid bigger, then restart.";
        return;
    }
    if (rules[sqColor] == 'R') {
        direction = [direction[1], -direction[0]];
    } else {
        direction = [-direction[1], direction[0]];
    }
    grid.grid[ant[0]][ant[1]] = (sqColor + 1) % (rules.length);
    ant[0] += direction[0];
    ant[1] += direction[1];
    steps++;
    if (HTML.ID("wrap").checked) {
        ant[0] = (ant[0] + grid.rows) % grid.rows;
        ant[1] = (ant[1] + grid.columns) % grid.columns;
    }
    if (offGrid()) return;
    sqColor = grid.grid[ant[0]][ant[1]];
    grid.grid[ant[0]][ant[1]] = -1;
}

function draw() {
    grid.DrawGrid();
    HTML.ID("steps").textContent = `Step ${steps.toLocaleString()}`;
}

function restart() {
    rules = HTML.Value("rule").toUpperCase();
    initializeProperties();
    HTML.ID("status").textContent = "";
    draw();
}

var loop = new Loop(moveStep, draw);
grid.Fit(draw);

HTML.ID("gen-controls").addEventListener("submit", (e) => {
    e.preventDefault();
    restart();
    loop.Play();
});

HTML.ID("preset").addEventListener("change", (e) => {
    if (!e.target.value) return;
    HTML.ID("rule").value = e.target.value;
    HTML.ID("gen-controls").requestSubmit();
});

// a typed rule shows as Custom unless it is one of the presets
HTML.ID("rule").addEventListener("input", (e) => {
    var preset = HTML.ID("preset");
    preset.value = e.target.value.toUpperCase();
    if (preset.selectedIndex == -1) preset.value = "";
});

restart();
