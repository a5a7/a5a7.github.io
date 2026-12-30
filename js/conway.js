var size = 30;
var paint = null; // the state a drag paints, null when not drawing
var g = new GridCanvas(450, 450, size, size);
g.Init("gen-output", "Game of Life grid");
g.MapColor(0, "#fff");
g.MapColor(1, "#000");

function Next(){
    var dir = [[-1, -1], [-1, 0], [-1, 1], [0, 1], [0, -1], [1, 1], [1, 0], [1, -1]];
    var gr = [];
    for (var x of g.grid){
        gr.push([]);
        for (var y of x){
            gr[gr.length-1].push(y);
        }
    }
    for (var i = 0; i < size; i++){
        for (var j = 0; j < size; j++){
            var neighbors = 0;
            for (var x of dir){
                var nextX = (x[0] + i + size)%size;
                var nextY = (x[1] + j + size)%size;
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
}

function Draw(){
    g.DrawGrid();
    g.DrawLines();
}

// the first cell flips, and the rest of the drag paints what it flipped to
g.canvas.addEventListener("pointerdown", (e) => {
    var [row, col] = g.CellAt(e);
    paint = 1 - g.grid[row][col];
    g.canvas.setPointerCapture(e.pointerId);
    g.grid[row][col] = paint;
    Draw();
});

g.canvas.addEventListener("pointermove", (e) => {
    if (paint == null) return;
    var [row, col] = g.CellAt(e);
    g.grid[row][col] = paint;
    Draw();
});

g.canvas.addEventListener("pointerup", () => {paint = null;});
g.canvas.addEventListener("pointercancel", () => {paint = null;});

HTML.ID("clear").addEventListener("click", () => {
    g.grid = g.grid.map((row) => row.map(() => 0));
    Draw();
});

new Loop(Next, Draw);
Draw();