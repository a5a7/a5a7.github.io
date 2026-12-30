var paint = null; // the state a drag paints, null when not drawing
var ghost = [];   // cells of the pattern previewed under the pointer
var generation = 0;
var g = new GridCanvas(450, 450, 40, 40);
g.Init("gen-output", "Game of Life grid");
g.MapColor(0, "#fff");
g.MapColor(1, "#000");

// "O" is a live cell; a pattern is placed centered on the clicked cell
var patterns = {
    block: ["OO", "OO"],
    beehive: [".OO.", "O..O", ".OO."],
    blinker: ["OOO"],
    toad: [".OOO", "OOO."],
    pulsar: [
        "..OOO...OOO..",
        ".............",
        "O....O.O....O",
        "O....O.O....O",
        "O....O.O....O",
        "..OOO...OOO..",
        ".............",
        "..OOO...OOO..",
        "O....O.O....O",
        "O....O.O....O",
        "O....O.O....O",
        ".............",
        "..OOO...OOO..",
    ],
    glider: [".O.", "..O", "OOO"],
    lwss: [".O..O", "O....", "O...O", "OOOO."],
    gun: [
        "........................O...........",
        "......................O.O...........",
        "............OO......OO............OO",
        "...........O...O....OO............OO",
        "OO........O.....O...OO..............",
        "OO........O...O.OO....O.O...........",
        "..........O.....O.......O...........",
        "...........O...O....................",
        "............OO......................",
    ],
    rpentomino: [".OO", "OO.", ".O."],
};

function Next(){
    var dir = [[-1, -1], [-1, 0], [-1, 1], [0, 1], [0, -1], [1, 1], [1, 0], [1, -1]];
    var wrap = HTML.ID("wrap").checked;
    var gr = g.grid.map((row) => row.slice());
    for (var i = 0; i < g.rows; i++){
        for (var j = 0; j < g.columns; j++){
            var neighbors = 0;
            for (var x of dir){
                var nextX = x[0] + i;
                var nextY = x[1] + j;
                if (wrap){
                    nextX = (nextX + g.rows) % g.rows;
                    nextY = (nextY + g.columns) % g.columns;
                }else if (nextX < 0 || nextX >= g.rows || nextY < 0 || nextY >= g.columns){
                    continue;
                }
                neighbors += g.grid[nextX][nextY];
            }
            if (neighbors == 3 && g.grid[i][j] == 0){
                gr[i][j] = 1;
            }else if ((neighbors == 2 || neighbors == 3) && g.grid[i][j] == 1){
                gr[i][j] = 1;
            }else{
                gr[i][j] = 0;
            }
        }
    }
    g.grid = gr;
    generation++;
}

function Draw(){
    // the preview is drawn over its cells, so they are redrawn underneath it each time
    for (var [r, c] of ghost) if (g.drawn[r]) g.drawn[r][c] = undefined;
    g.DrawGrid();
    for (var [r, c] of ghost) g.DrawRect(c * g.columnWidth, r * g.rowHeight, g.columnWidth, g.rowHeight, "#1e90ff99");
    if (HTML.ID("lines").checked) g.DrawLines();
    var alive = g.grid.flat().reduce((a, b) => a + b, 0);
    HTML.ID("status").textContent = `Generation ${generation} · ${alive} alive`;
}

function SetGhost(cells){
    for (var [r, c] of ghost) if (g.drawn[r]) g.drawn[r][c] = undefined;
    ghost = cells;
    Draw();
}

// the live cells of the chosen pattern, centered on [row, col]
function PatternCells(row, col){
    var pattern = patterns[HTML.Value("pattern")];
    var wrap = HTML.ID("wrap").checked;
    var cells = [];
    pattern.forEach((line, i) => [...line].forEach((ch, j) => {
        var r = row + i - Math.floor(pattern.length / 2);
        var c = col + j - Math.floor(line.length / 2);
        if (wrap){
            r = (r % g.rows + g.rows) % g.rows;
            c = (c % g.columns + g.columns) % g.columns;
        }
        if (ch == "O" && r >= 0 && r < g.rows && c >= 0 && c < g.columns) cells.push([r, c]);
    }));
    return cells;
}

// a single cell flips, and the rest of the drag paints what it flipped to; a pattern is stamped
g.canvas.addEventListener("pointerdown", (e) => {
    var [row, col] = g.CellAt(e);
    if (HTML.Value("pattern") != "cell"){
        for (var [r, c] of PatternCells(row, col)) g.grid[r][c] = 1;
        Draw();
        return;
    }
    paint = 1 - g.grid[row][col];
    g.canvas.setPointerCapture(e.pointerId);
    g.grid[row][col] = paint;
    Draw();
});

g.canvas.addEventListener("pointermove", (e) => {
    var [row, col] = g.CellAt(e);
    if (paint != null){
        g.grid[row][col] = paint;
        Draw();
    }else if (HTML.Value("pattern") != "cell"){
        SetGhost(PatternCells(row, col));
    }
});

g.canvas.addEventListener("pointerup", () => {paint = null;});
g.canvas.addEventListener("pointercancel", () => {paint = null;});
g.canvas.addEventListener("pointerleave", () => SetGhost([]));

HTML.ID("clear").addEventListener("click", () => {
    g.grid = g.grid.map((row) => row.map(() => 0));
    generation = 0;
    Draw();
});

HTML.ID("randomize").addEventListener("click", () => {
    var density = HTML.Value("density") / 100;
    g.grid = g.grid.map((row) => row.map(() => Math.random() < density ? 1 : 0));
    generation = 0;
    Draw();
});

// keeps the cells that still fit
HTML.ID("size").addEventListener("input", (e) => {
    var old = g.grid;
    ghost = [];
    g.Reshape(+e.target.value, +e.target.value);
    g.grid = g.grid.map((row, i) => row.map((_, j) => old[i]?.[j] ?? 0));
    Draw();
});

HTML.ID("lines").addEventListener("change", () => {
    g.drawn = [];
    Draw();
});

new Loop(Next, Draw);
g.Fit(Draw);
Draw();
