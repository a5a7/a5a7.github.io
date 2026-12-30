var canvasWidth = 400, canvasHeight = 400;
var canvas = new Canvas(canvasWidth, canvasHeight);

// Symbols with no rule stay as they are, so only the symbols that grow need one.
var presets = {
    plant: {name: "Fractal plant", iterations: 6, text: `start: -X
rules:
X -> F+[[X]-X]-F[-FX]+X
F -> FF
translations:
F -> draw 10
X -> nothing
+ -> rotate 25
- -> rotate -25
[ -> push-stack
] -> pop-stack`},
    bush: {name: "Bush", iterations: 4, text: `start: F
rules:
F -> FF+[+F-F-F]-[-F+F+F]
translations:
F -> draw 10
+ -> rotate 22.5
- -> rotate -22.5
[ -> push-stack
] -> pop-stack`},
    twig: {name: "Twig", iterations: 7, text: `start: X
rules:
X -> F[+X]F[-X]+X
F -> FF
translations:
F -> draw 10
X -> nothing
+ -> rotate 20
- -> rotate -20
[ -> push-stack
] -> pop-stack`},
    koch: {name: "Quadratic Koch curve", iterations: 4, text: `start: F
rules:
F -> F+F-F-F+F
translations:
F -> draw 1
+ -> rotate 90
- -> rotate -90`},
    sierpinski: {name: "Sierpinski triangle", iterations: 6, text: `start: F-G-G
rules:
F -> F-G+F+G-F
G -> GG
translations:
F -> draw 1
G -> draw 1
+ -> rotate 120
- -> rotate -120`},
    arrowhead: {name: "Sierpinski arrowhead", iterations: 7, text: `start: A
rules:
A -> B-A-B
B -> A+B+A
translations:
A -> draw 1
B -> draw 1
+ -> rotate 60
- -> rotate -60`},
    dragon: {name: "Dragon curve", iterations: 12, text: `start: F
rules:
F -> F+G
G -> F-G
translations:
F -> draw 1
G -> draw 1
+ -> rotate 90
- -> rotate -90`},
    hilbert: {name: "Hilbert curve", iterations: 5, text: `start: A
rules:
A -> +BF-AFA-FB+
B -> -AF+BFB+FA-
translations:
F -> draw 1
A -> nothing
B -> nothing
+ -> rotate 90
- -> rotate -90`},
    levy: {name: "Lévy C curve", iterations: 12, text: `start: F
rules:
F -> +F--F+
translations:
F -> draw 1
+ -> rotate 45
- -> rotate -45`},
    gosper: {name: "Gosper curve", iterations: 4, text: `start: A
rules:
A -> A-B--B+A++AA+B-
B -> +A-BB--B-A++A+B
translations:
A -> draw 1
B -> draw 1
+ -> rotate 60
- -> rotate -60`},
};

class Turtle{
    constructor(){
        this.Clear();
    }
    Clear(){
        this.tasks = [];
        this.stack = [];
        this.currentX = 0;
        this.currentY = 0;
        this.currentAngle = 0;
        this.problem = ""; // the last bad command, shown under the controls
    }
    Move(length){
        this.currentX += length*Math.sin(this.currentAngle * Math.PI/180);
        this.currentY += -length*Math.cos(this.currentAngle * Math.PI/180);
        return [this.currentX, this.currentY];
    }
    Draw(length){
        var old = [this.currentX, this.currentY];
        this.tasks.push([old, this.Move(length)]);
    }
    Rotate(deg){
        this.currentAngle -= deg;
    }
    PushStack(){
        this.stack.push([this.currentX, this.currentY, this.currentAngle]);
    }
    PopStack(){
        if (!this.stack.length){
            this.problem = "There are more pop-stacks than push-stacks.";
            return;
        }
        [this.currentX, this.currentY, this.currentAngle] = this.stack.pop();
    }
    Execute(command){
        command = command.split(" ");
        if (command[0] == "draw"){
            if (isNaN(parseFloat(command[1]))){
                this.problem = `Expected a number after "draw".`;
                return;
            }
            this.Draw(parseFloat(command[1]));
        }else if (command[0] == "rotate"){
            if (isNaN(parseFloat(command[1]))){
                this.problem = `Expected a number after "rotate".`;
                return;
            }
            this.Rotate(parseFloat(command[1]));
        }else if (command[0] == "push-stack"){
            this.PushStack();
        }else if (command[0] == "pop-stack"){
            this.PopStack();
        }else if (command[0] == "nothing"){
            // do nothing... //
        }else{
            this.problem = `Unknown command "${command.join(" ")}".`;
        }
    }
}

class LSystems{
    constructor(start, rules, translations){
        this.start = start;
        this.rules = rules;
        this.translations = translations;
        this.turtle = null;
        this.ruleMap = {};
        this.translationMap = {};
    }
    Initialize(){
        for (var x of this.rules) this.ruleMap[x[0]] = x[1];
        for (var x of this.translations) this.translationMap[x[0]] = x[1];
    }
    // growth is exponential, so it stops before the string gets big enough to hang the tab
    Iterate(string, number=1){
        for (var i = 1; i <= number; i++){
            var newString = "";
            for (var char of string){
                newString += this.ruleMap[char] ?? char;
            }
            if (newString.length > 1e6){
                throw new Error(`it grows past a million symbols after ${i} iterations, so try fewer.`);
            }
            string = newString;
        }
        return string;
    }
    Execute(string){
        if (!this.turtle) this.turtle = new Turtle();
        this.turtle.Clear();
        for (var char of string){
            if (this.translationMap[char] == undefined){
                this.turtle.problem = `"${char}" has no translation.`;
                continue;
            }
            this.turtle.Execute(this.translationMap[char]);
        }
    }
}

// "variables:" and "constants:" lines are allowed, but symbols with no rule are constants anyway
function parseLSystems(description){
    description = description.split("\n");
    var start, rules = [], translations = [];
    var current;
    for (var x of description){
        if (!x.trim() || x.startsWith("variables:") || x.startsWith("constants:")){
            continue;
        }else if (x.startsWith("start: ")){
            x = x.split(" ")[1];
            start = x;
        }else{
            if (x.startsWith("rules")){
                current = "rules";
            }else if (x.startsWith("translations")){
                current = "translations";
            }else if (!x.includes("->")){
                throw new Error(`expected "->" in "${x}".`);
            }else{
                if (current == "rules"){
                    rules.push(x.split("->").map(v => v.trim()));
                }else{
                    translations.push(x.split("->").map(v => v.trim()));
                }
            }
        }
    }
    if (!start) throw new Error(`it needs a "start:" line.`);
    return new LSystems(start, rules, translations);
}

function depictTurtle(turtle){
    canvas.ClearCanvas();
    if (turtle.tasks.length == 0) return;
    var minX = turtle.tasks[0][1][0], maxX = turtle.tasks[0][1][0], minY = turtle.tasks[0][1][1], maxY = turtle.tasks[0][1][1];
    for (var x of turtle.tasks){
        minX = Math.min(minX, x[0][0]);
        maxX = Math.max(maxX, x[0][0]);
        minX = Math.min(minX, x[1][0]);
        maxX = Math.max(maxX, x[1][0]);
        minY = Math.min(minY, x[0][1]);
        maxY = Math.max(maxY, x[0][1]);
        minY = Math.min(minY, x[1][1]);
        maxY = Math.max(maxY, x[1][1]);
    }
    var centerX = (minX+maxX)/2;
    var centerY = (minY+maxY)/2;
    // a drawing with no size (zero-length lines) would divide by zero
    var scale = (1.1*Math.max((maxX-minX), (maxY-minY))/Math.min(canvasWidth, canvasHeight)) || 1;
    var place = (point) => [(point[0]-centerX)/scale + 0.5*canvasWidth, (point[1]-centerY)/scale + 0.5*canvasHeight];
    canvas.DrawPath(turtle.tasks.map(([point1, point2]) => [place(point1), place(point2)]));
}

function resizeTextarea(textarea){
    textarea.style.height = "auto";
    textarea.style.height = textarea.scrollHeight + "px";
}

var textarea = HTML.ID("lsystem-input");
var preset = HTML.ID("preset");
var angle = HTML.ID("angle");
var turtle = null; // the last drawing, redrawn when the canvas resizes

function drawSystem(){
    var status = HTML.ID("status");
    try {
        var lsys = parseLSystems(textarea.value);
        lsys.Initialize();
        lsys.Execute(lsys.Iterate(lsys.start, +HTML.Value("iterations")));
        turtle = lsys.turtle;
        depictTurtle(turtle);
        status.textContent = turtle.problem;
        var lines = turtle.tasks.length;
        HTML.ID("segments").textContent = `${lines.toLocaleString()} line${lines == 1 ? "" : "s"}`;
    } catch (err) {
        status.textContent = "Couldn't draw this system: " + err.message;
    }
}

// the slider follows the system's first rotate
function readAngle(){
    var found = textarea.value.match(/rotate -?([\d.]+)/);
    if (!found) return;
    angle.value = found[1];
    angle.closest("label").querySelector("output").textContent = angle.value;
}

for (var key in presets) preset.add(new Option(presets[key].name, key));
preset.add(new Option("Custom", ""));

preset.addEventListener("change", () => {
    if (!preset.value) return;
    textarea.value = presets[preset.value].text;
    HTML.ID("iterations").value = presets[preset.value].iterations;
    resizeTextarea(textarea);
    readAngle();
    drawSystem();
});

textarea.addEventListener("input", () => {
    resizeTextarea(textarea);
    preset.value = "";
    readAngle();
});

// every rotate takes the slider's angle, keeping its sign
angle.addEventListener("input", () => {
    textarea.value = textarea.value.replace(/rotate (-?)[\d.]+/g, `rotate $1${angle.value}`);
    preset.value = "";
    drawSystem();
});

HTML.ID("gen-controls").addEventListener("submit", (e) => {
    e.preventDefault();
    drawSystem();
});

canvas.Init("gen-output", "L-system drawing");
canvas.Fit(() => turtle && depictTurtle(turtle));
preset.dispatchEvent(new Event("change"));
