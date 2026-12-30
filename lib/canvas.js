class Canvas {
    constructor(width, height) {
        this.width = width;
        this.height = height;
        this.canvas = document.createElement('canvas');
        this.ctx = this.canvas.getContext('2d');
        this.Resize(1);
    }

    // Shows the canvas at scale times its drawing size. Drawing coordinates stay the same,
    // and the canvas stores the screen's density so retina stays sharp. Resizing clears it.
    Resize(scale){
        var dpr = window.devicePixelRatio || 1;
        this.wanted = scale;
        this.scale = scale = this.Snap(scale);
        this.canvas.width = Math.round(this.width * scale * dpr);
        this.canvas.height = Math.round(this.height * scale * dpr);
        this.canvas.style.width = `${this.width * scale}px`;
        this.ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
    }

    // the scale the canvas is actually shown at for a wanted scale
    Snap(scale){
        return scale;
    }

    // Scales the canvas to fill its container, down to the bottom of the window, keeping its
    // shape. redraw() runs after each resize, since resizing clears the canvas.
    Fit(redraw){
        var box = this.canvas.parentElement;
        var fit = () => {
            var top = box.getBoundingClientRect().top + scrollY;
            var scale = 0.95 * Math.min(box.clientWidth / this.width, (innerHeight - top) / this.height);
            if (this.Snap(scale) == this.scale) return;
            this.Resize(scale);
            redraw();
        };
        new ResizeObserver(fit).observe(box);
        addEventListener("resize", fit);
        this.Refit = fit; // for when the drawing size changes
    }

    Init(id=undefined, label=undefined){
        if (label != undefined){
            this.canvas.setAttribute('role', 'img');
            this.canvas.setAttribute('aria-label', label);
        }
        if (id == undefined){
            document.body.append(this.canvas);
        }else{
            document.getElementById(id).append(this.canvas);
        }
    }

    Remove(){
        this.canvas.remove();
    }

    DrawRect(x, y, w, h, color="#000000"){
        this.ctx.fillStyle = color;
        this.ctx.fillRect(x, y, w, h);
    }

    DrawPolygon(arr, fillColor="#000", strokeColor="#000"){
        this.ctx.fillStyle = fillColor;
        this.ctx.strokeStyle = strokeColor;
        this.ctx.beginPath();
        this.ctx.moveTo(arr[0][0], arr[0][1]);
        for (var i = 1; i <= arr.length; i++){
            this.ctx.lineTo(arr[i%arr.length][0], arr[i%arr.length][1]);
        }
        this.ctx.closePath();
        this.ctx.fill();
    }
    
    // strokes every [point1, point2] segment as one path, one screen pixel wide
    DrawPath(segments, strokeColor="#000"){
        this.ctx.strokeStyle = strokeColor;
        this.ctx.lineWidth = 1 / this.scale;
        this.ctx.beginPath();
        for (var [point1, point2] of segments){
            this.ctx.moveTo(point1[0], point1[1]);
            this.ctx.lineTo(point2[0], point2[1]);
        }
        this.ctx.stroke();
    }

    ClearCanvas(){
        this.ctx.clearRect(0, 0, this.width, this.height);
    }
}

class GridCanvas extends Canvas{
    constructor (width, height, rows, columns){
        super(width, height);
        this.Reshape(rows, columns);
        this.map = {};
        this.canvas.classList.add('grid');
    }

    // a new, empty grid of rows x columns cells, drawn in the same space
    Reshape(rows, columns){
        this.rows = rows;
        this.columns = columns;
        this.columnWidth = this.width/columns;
        this.rowHeight = this.height/rows;
        this.grid = Array.from({length: rows}, () => new Array(columns).fill(0));
        this.Resize(this.wanted);
    }

    Resize(scale){
        super.Resize(scale);
        this.drawn = []; // what each cell showed at the last DrawGrid, so unchanged cells are skipped
    }

    // cells cover whole screen pixels, so neighbouring cells don't leave faint seams
    Snap(scale){
        if (!this.columnWidth) return scale;
        var dpr = window.devicePixelRatio || 1;
        return Math.max(1, Math.floor(this.columnWidth * scale * dpr)) / (this.columnWidth * dpr);
    }

    DrawGrid(){
        for (var i = 0; i < this.rows; i++){
            for (var j = 0; j < this.columns; j++){
                if (this.drawn[i] && this.drawn[i][j] === this.grid[i][j]) continue;
                this.DrawRect(j*this.columnWidth, i*this.rowHeight,
                                this.columnWidth, this.rowHeight, this.map[this.grid[i][j]]);
            }
        }
        this.drawn = this.grid.map((row) => row.slice());
    }

    ClearCanvas(){
        super.ClearCanvas();
        this.drawn = [];
    }

    // [row, column] of the cell under a pointer event, wherever CSS has scaled the canvas to
    CellAt(e){
        var rect = this.canvas.getBoundingClientRect();
        var x = (e.clientX - rect.left - this.canvas.clientLeft) / this.canvas.clientWidth;
        var y = (e.clientY - rect.top - this.canvas.clientTop) / this.canvas.clientHeight;
        var clamp = (v, n) => Math.min(n - 1, Math.max(0, Math.floor(v * n)));
        return [clamp(y, this.rows), clamp(x, this.columns)];
    }

    // lines between the cells, one screen pixel wide; the CSS border draws the edges
    DrawLines(color="#000"){
        var w = 1 / this.scale;
        for (var i = 1; i < this.rows; i++){
            this.DrawRect(0, i * this.rowHeight - w, this.width, w, color);
        }
        for (var i = 1; i < this.columns; i++){
            this.DrawRect(this.columnWidth * i - w, 0, w, this.height, color);
        }
    }

    MapColor(num, color){
        this.map[num] = color;
        this.drawn = [];
    }

    DeleteColor(num){
        delete this.map[num];
        this.drawn = [];
    }
}
