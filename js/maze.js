// The board is (2 * rows + 1) x (2 * columns + 1): 1 is wall, 0 is passage, 2 is the solution.
// Cell [r, c] sits at board[2r + 1][2c + 1], with walls between cells and around the edge.
class Maze{
    constructor(rows, columns){
        this.rows = rows;
        this.columns = columns;
        this.board = Array.from({length: 2 * rows + 1}, () => new Array(2 * columns + 1).fill(1));
        // entrance on the left of the top-left cell, exit on the right of the bottom-right one
        this.board[1][0] = 0;
        this.board[2 * rows - 1][2 * columns] = 0;
    }

    open(r, c){
        this.board[2 * r + 1][2 * c + 1] = 0;
    }

    isOpen(r, c){
        return this.board[2 * r + 1][2 * c + 1] == 0;
    }

    // carves both cells and the wall between them
    join(r1, c1, r2, c2){
        this.open(r1, c1);
        this.open(r2, c2);
        this.board[r1 + r2 + 1][c1 + c2 + 1] = 0;
    }

    neighbors(r, c){
        return [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]
            .filter(([r, c]) => r >= 0 && c >= 0 && r < this.rows && c < this.columns);
    }

    // Each algorithm carves step by step, yielding after each step so it can be animated.

    *backtracker(){
        var stack = [[0, 0]];
        this.open(0, 0);
        while (stack.length){
            var [r, c] = stack[stack.length - 1];
            var next = this.neighbors(r, c).filter(([r, c]) => !this.isOpen(r, c));
            if (!next.length){
                stack.pop();
                continue;
            }
            var [nr, nc] = pick(next);
            this.join(r, c, nr, nc);
            stack.push([nr, nc]);
            yield;
        }
    }

    *prim(){
        this.open(0, 0);
        var frontier = this.neighbors(0, 0);
        while (frontier.length){
            var i = Math.floor(Math.random() * frontier.length);
            var [r, c] = frontier[i];
            frontier[i] = frontier[frontier.length - 1];
            frontier.pop();
            if (this.isOpen(r, c)) continue;
            this.join(r, c, ...pick(this.neighbors(r, c).filter(([r, c]) => this.isOpen(r, c))));
            frontier.push(...this.neighbors(r, c).filter(([r, c]) => !this.isOpen(r, c)));
            yield;
        }
    }

    *kruskal(){
        var parent = Array.from({length: this.rows * this.columns}, (_, i) => i);
        var find = (i) => parent[i] == i ? i : (parent[i] = find(parent[i]));
        var walls = [];
        for (var r = 0; r < this.rows; r++){
            for (var c = 0; c < this.columns; c++){
                if (r + 1 < this.rows) walls.push([r, c, r + 1, c]);
                if (c + 1 < this.columns) walls.push([r, c, r, c + 1]);
            }
        }
        for (var [r1, c1, r2, c2] of shuffle(walls)){
            var a = find(r1 * this.columns + c1), b = find(r2 * this.columns + c2);
            if (a == b) continue;
            parent[a] = b;
            this.join(r1, c1, r2, c2);
            yield;
        }
    }

    // random walks that erase their own loops, until each one reaches the maze
    *wilson(){
        var inMaze = this.board.map((row) => row.map(() => false));
        var key = ([r, c]) => r * this.columns + c;
        var start = [Math.floor(Math.random() * this.rows), Math.floor(Math.random() * this.columns)];
        inMaze[start[0]][start[1]] = true;
        this.open(...start);
        for (var r = 0; r < this.rows; r++){
            for (var c = 0; c < this.columns; c++){
                if (inMaze[r][c]) continue;
                var way = new Map(); // the last way the walk left each cell, so loops are forgotten
                for (var cell = [r, c]; !inMaze[cell[0]][cell[1]]; ){
                    var next = pick(this.neighbors(...cell));
                    way.set(key(cell), next);
                    cell = next;
                }
                for (var cell = [r, c]; !inMaze[cell[0]][cell[1]]; ){
                    var next = way.get(key(cell));
                    inMaze[cell[0]][cell[1]] = true;
                    this.join(...cell, ...next);
                    cell = next;
                    yield;
                }
            }
        }
    }

    // one row at a time, tracking which cells of the row are already connected
    *eller(){
        var set = new Array(this.columns), id = 0;
        for (var r = 0; r < this.rows; r++){
            for (var c = 0; c < this.columns; c++){
                if (set[c] == undefined) set[c] = id++;
                this.open(r, c);
            }
            var last = r == this.rows - 1;
            for (var c = 0; c + 1 < this.columns; c++){
                if (set[c] == set[c + 1] || (!last && Math.random() < 0.5)) continue;
                this.join(r, c, r, c + 1);
                var merged = set[c + 1];
                set = set.map((s) => s == merged ? set[c] : s);
                yield;
            }
            if (last) break;
            // every set goes down at least once, so nothing is cut off
            var below = new Array(this.columns);
            for (var s of new Set(set)){
                var columns = shuffle(set.map((t, c) => t == s ? c : -1).filter((c) => c >= 0));
                var count = 1 + Math.floor(Math.random() * columns.length);
                for (var c of columns.slice(0, count)){
                    this.join(r, c, r + 1, c);
                    below[c] = s;
                    yield;
                }
            }
            set = below;
        }
    }

    // each cell opens north or west, which leaves long corridors along the top and left
    *binaryTree(){
        for (var r = 0; r < this.rows; r++){
            for (var c = 0; c < this.columns; c++){
                var ways = this.neighbors(r, c).filter(([nr, nc]) => nr < r || nc < c);
                if (ways.length) this.join(r, c, ...pick(ways));
                else this.open(r, c);
                yield;
            }
        }
    }

    // the board cells from the entrance to the exit, by breadth-first search
    solve(){
        var end = [2 * this.rows - 1, 2 * this.columns];
        var from = this.board.map((row) => row.map(() => undefined));
        from[1][0] = null;
        var queue = [[1, 0]];
        for (var i = 0; i < queue.length; i++){
            var [r, c] = queue[i];
            for (var [nr, nc] of [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]){
                var v = this.board[nr]?.[nc];
                if (v == undefined || v == 1 || from[nr][nc] !== undefined) continue;
                from[nr][nc] = [r, c];
                queue.push([nr, nc]);
            }
        }
        var path = [];
        for (var cell = end; cell; cell = from[cell[0]][cell[1]]) path.push(cell);
        return path;
    }
}

function pick(list){
    return list[Math.floor(Math.random() * list.length)];
}

// Fisher–Yates, in place
function shuffle(list){
    for (var i = list.length - 1; i > 0; i--){
        var j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
}

var maze, carving, done;
var c = new GridCanvas(2, 2, 1, 1);
c.Init("gen-output", "Maze");
c.MapColor(0, "#fff");
c.MapColor(1, "#000");
c.MapColor(2, "#e00");
c.Fit(() => c.DrawGrid());

function ShowSolution(){
    var show = done && HTML.ID("solution").checked;
    for (var [r, cl] of maze.solve()) maze.board[r][cl] = show ? 2 : 0;
    c.DrawGrid();
}

function Step(){
    if (!carving.next().done) return;
    done = true;
    loop.Pause();
    ShowSolution();
}

var loop = new Loop(Step, () => c.DrawGrid());

function create(){
    var rows = +HTML.Value("rows"), columns = +HTML.Value("cols");
    maze = new Maze(rows, columns);
    carving = maze[HTML.Value("algorithm")]();
    done = false;
    // two drawing units per board cell; Fit scales it to the page
    c.width = 2 * (2 * columns + 1);
    c.height = 2 * (2 * rows + 1);
    c.Reshape(2 * rows + 1, 2 * columns + 1);
    c.grid = maze.board;
    c.Refit();
    if (HTML.ID("animate").checked){
        c.DrawGrid();
        loop.Play();
    }else{
        loop.Pause();
        while (!carving.next().done);
        done = true;
        ShowSolution();
    }
}

HTML.ID("gen-controls").addEventListener("submit", (e) => {
    e.preventDefault();
    create();
});

HTML.ID("solution").addEventListener("change", ShowSolution);

// ten pixels per board cell, so the image is sharp at any size
HTML.ID("download").addEventListener("click", () => {
    var size = 10;
    var image = document.createElement("canvas");
    image.width = maze.board[0].length * size;
    image.height = maze.board.length * size;
    var ctx = image.getContext("2d");
    maze.board.forEach((row, r) => row.forEach((v, cl) => {
        ctx.fillStyle = c.map[v];
        ctx.fillRect(cl * size, r * size, size, size);
    }));
    var a = document.createElement("a");
    a.href = image.toDataURL();
    a.download = "maze.png";
    a.click();
});

create();
