var dimensions = 150;
var grid = new GridCanvas(dimensions * 3, dimensions * 3, dimensions, dimensions);
var rules;
grid.Init("gen-output", "Langton's ant grid");

var ant, direction, sqColor;

function initializeProperties() {
    ant = [(dimensions >> 1), (dimensions >> 1)];
    direction  = [0, -1];
    sqColor = 0;
    grid.grid = new Array(dimensions);
    for (var i = 0; i < dimensions; i++) grid.grid[i] = new Array(dimensions).fill(0);
    grid.grid[ant[0]][ant[1]] = -1;
    grid.map = {};
    grid.MapColor(-1, "#f00");
    for (var i = 0; i < rules.length; i++) grid.MapColor(i, Color.Mix(new Color(0, 0, 0), new Color(255, 255, 255), 100 * i / (rules.length - 1)));
}

function offGrid() {
    return ant[0] >= dimensions || ant[0] < 0 || ant[1] >= dimensions || ant[1] < 0;
}

function moveStep() {
    if (offGrid()) {
        loop.Pause();
        HTML.ID("status").textContent = "The ant walked off the grid. Restart to run it again.";
        return;
    }
    grid.grid[ant[0]][ant[1]] = sqColor;
    if (rules[sqColor] == 'R') {
        direction = [direction[1], -direction[0]];
    } else {
        direction = [-direction[1], direction[0]];
    }
    grid.grid[ant[0]][ant[1]] = (sqColor + 1) % (rules.length);
    ant[0] += direction[0];
    ant[1] += direction[1];
    if (offGrid()) return;
    sqColor = grid.grid[ant[0]][ant[1]];
    grid.grid[ant[0]][ant[1]] = -1;
}

function restart() {
    rules = HTML.Value("rule").toUpperCase();
    initializeProperties();
    HTML.ID("status").textContent = "";
    grid.DrawGrid();
}

var loop = new Loop(moveStep, () => grid.DrawGrid());

HTML.ID("gen-controls").addEventListener("submit", (e) => {
    e.preventDefault();
    restart();
    loop.Play();
});

restart();