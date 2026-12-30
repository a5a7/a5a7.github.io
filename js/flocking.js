var width = 500, height = 400;
var ca = new Canvas(width, height);
ca.Init("gen-output", "Flock of boids");

var boids = [];
var margin = 15;
var mouse = null; // [x, y] in drawing units while the pointer is over the canvas
var settings = {}; // the controls' values by id, read when they change

function ReadSettings(){
    for (var el of document.querySelectorAll("#gen-controls input, #gen-controls select")){
        settings[el.id] = el.type == "range" ? +el.value : el.type == "checkbox" ? el.checked : el.value;
    }
}

class Boid{
    constructor(){
        this.x = Math.random() * width;
        this.y = Math.random() * height;
        this.velX = Math.random() * 5 - 2.5;
        this.velY = Math.random() * 5 - 2.5;
    }

    Distance(b){
        return Math.sqrt((this.x-b.x) * (this.x-b.x) + (this.y-b.y) * (this.y-b.y));
    }

    // works out the next velocity from the flock as it is now; MoveNext applies it afterwards,
    // so every boid reacts to the same flock whatever order they're updated in
    CalculateNext(){
        var s = settings;
        let separationX = 0, separationY = 0;
        let alignmentX = 0, alignmentY = 0, aligned = 0;
        let cohesionX = 0, cohesionY = 0, cohesive = 0;
        for (var x of boids){
            if (x == this) continue;
            var dist = this.Distance(x);
            if (dist < s.separationRange){
                separationX += (this.x - x.x);
                separationY += (this.y - x.y);
            }
            if (dist < s.alignmentRange){
                alignmentX += x.velX;
                alignmentY += x.velY;
                aligned++;
            }
            if (dist < s.cohesionRange){
                cohesionX += x.x;
                cohesionY += x.y;
                cohesive++;
            }
        }
        var velX = this.velX, velY = this.velY;
        if (aligned > 0){
            velX += (alignmentX / aligned - this.velX) * s.alignmentFactor;
            velY += (alignmentY / aligned - this.velY) * s.alignmentFactor;
        }
        if (cohesive > 0){
            velX += (cohesionX / cohesive - this.x) * s.cohesionFactor;
            velY += (cohesionY / cohesive - this.y) * s.cohesionFactor;
        }
        velX += separationX * s.separationFactor;
        velY += separationY * s.separationFactor;
        if (mouse && s.pointer != "none"){
            var dx = mouse[0] - this.x, dy = mouse[1] - this.y, d = Math.hypot(dx, dy);
            if (s.pointer == "attract" && d < 150){
                velX += dx * 0.01;
                velY += dy * 0.01;
            }else if (s.pointer == "repel" && d < 60 && d > 0){
                velX -= dx / d;
                velY -= dy / d;
            }
        }
        // cruising: keep the speed between the min and max
        var mag = Math.hypot(velX, velY);
        var speed = Math.min(Math.max(mag, s.minSpeed), s.maxSpeed);
        if (mag > 0){
            velX *= speed / mag;
            velY *= speed / mag;
        }else{
            velX = speed;
        }
        if (s.edges == "turn"){
            if (this.x < margin) velX += 0.75;
            if (this.x > (width-margin)) velX -= 0.75;
            if (this.y < margin) velY += 0.75;
            if (this.y > (height-margin)) velY -= 0.75;
        }
        this.nextVelX = velX;
        this.nextVelY = velY;
    }

    MoveNext(){
        this.velX = this.nextVelX;
        this.velY = this.nextVelY;
        this.x += this.velX;
        this.y += this.velY;
        if (settings.edges == "wrap"){
            this.x = (this.x + width) % width;
            this.y = (this.y + height) % height;
        }else{
            this.x = Math.min(Math.max(this.x, 0), width);
            this.y = Math.min(Math.max(this.y, 0), height);
        }
    }

    // a small triangle pointing the way the boid flies
    Draw(){
        var mag = Math.hypot(this.velX, this.velY) || 1;
        var nx = this.velX / mag, ny = this.velY / mag;
        ca.DrawPolygon([
            [this.x + nx * 5, this.y + ny * 5],
            [this.x - nx * 3 - ny * 2.5, this.y - ny * 3 + nx * 2.5],
            [this.x - nx * 3 + ny * 2.5, this.y - ny * 3 - nx * 2.5],
        ]);
    }
}

function Step(){
    for (var x of boids){
        x.CalculateNext();
    }
    for (var x of boids){
        x.MoveNext();
    }
}

function Draw(){
    // with trails, each frame only fades the last one
    if (settings.trails) ca.DrawRect(0, 0, width, height, "rgba(255, 255, 255, 0.25)");
    else ca.ClearCanvas();
    for (var x of boids){
        x.Draw();
    }
}

function SetCount(){
    var number = +HTML.Value("boids");
    while (number > boids.length){
        boids.push(new Boid());
    }
    while (boids.length > number){
        boids.pop();
    }
    Draw();
}

HTML.ID("gen-controls").addEventListener("input", ReadSettings);
HTML.ID("boids").addEventListener("input", SetCount);
HTML.ID("reset").addEventListener("click", () => {
    boids = [];
    SetCount();
});

ca.canvas.addEventListener("pointermove", (e) => {
    var rect = ca.canvas.getBoundingClientRect();
    mouse = [
        (e.clientX - rect.left - ca.canvas.clientLeft) / ca.canvas.clientWidth * width,
        (e.clientY - rect.top - ca.canvas.clientTop) / ca.canvas.clientHeight * height,
    ];
});
ca.canvas.addEventListener("pointerleave", () => {mouse = null;});

ReadSettings();
SetCount();
ca.Fit(Draw);
new Loop(Step, Draw).Play();
