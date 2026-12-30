var examples = {
    easy: "84_6___727__1__56__1_28___3_6__1__4752___3__69____632___64_173_4_7__9____39_2_6_4",
    medium: "__2785__________68____3_______4__12716____8___74______5_96_________4__9_31__7____",
    hard: "_4_56___3__9___7_5_____1____948__5__83__7_____________7_____2____6_9__8____4_3___",
};
var reasons = {
    conflict: "Some digits repeat in a row, column or box. They're highlighted.",
    none: "This puzzle has no solution.",
    timeout: "Gave up after 10 seconds without finding a solution.",
};
var worker = new Worker("../js/sudoku-solver.js");
var cells = []; // the 81 inputs, row by row

var table = document.createElement("table");
table.id = "sudoku";
for (var i = 0; i < 9; i++){
    var tr = table.insertRow();
    for (var j = 0; j < 9; j++){
        var td = tr.insertCell();
        td.className = `row-${i} col-${j}`;
        var input = document.createElement("input");
        input.type = "text";
        input.inputMode = "numeric";
        input.maxLength = 1;
        input.autocomplete = "off";
        input.dataset.index = cells.length;
        input.setAttribute("aria-label", `Row ${i + 1}, column ${j + 1}`);
        td.append(input);
        cells.push(input);
    }
}
HTML.ID("gen-output").append(table);

function Read(){
    return cells.map((c) => +c.value || 0);
}

function SetStatus(text){
    HTML.ID("status").textContent = text;
}

// highlights the digits that repeat in a row, column or box, and says whether there are any
function MarkConflicts(){
    var board = Read(), bad = new Set();
    for (var a = 0; a < 81; a++){
        for (var b = a + 1; b < 81; b++){
            if (!board[a] || board[a] != board[b]) continue;
            var ra = Math.floor(a / 9), ca = a % 9, rb = Math.floor(b / 9), cb = b % 9;
            var sameBox = Math.floor(ra / 3) == Math.floor(rb / 3) && Math.floor(ca / 3) == Math.floor(cb / 3);
            if (ra == rb || ca == cb || sameBox){
                bad.add(a);
                bad.add(b);
            }
        }
    }
    cells.forEach((c, i) => c.classList.toggle("conflict", bad.has(i)));
    return bad.size > 0;
}

// fills the grid from 81 characters: digits, and anything else for an empty cell
function Fill(text){
    cells.forEach((c, i) => {
        c.value = /[1-9]/.test(text[i] || "") ? text[i] : "";
        c.classList.remove("solved");
    });
    MarkConflicts();
    SetStatus("");
}

// asks the worker, with the buttons off until it answers
function Solve(board){
    var buttons = document.querySelectorAll("#gen-controls button");
    for (var b of buttons) b.disabled = true;
    SetStatus("Solving…");
    return new Promise((resolve) => {
        worker.onmessage = (e) => {
            for (var b of buttons) b.disabled = false;
            SetStatus("");
            resolve(e.data);
        };
        worker.postMessage(board);
    });
}

function Focus(i){
    cells[(i + 81) % 81].focus();
}

// arrows move, a digit replaces the cell's and moves on, Backspace and Delete clear
table.addEventListener("keydown", (e) => {
    var i = +e.target.dataset.index;
    var move = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -9, ArrowDown: 9}[e.key];
    if (move){
        e.preventDefault();
        Focus(i + move);
    }else if (/^[1-9]$/.test(e.key)){
        e.preventDefault();
        e.target.value = e.key;
        e.target.dispatchEvent(new Event("input", {bubbles: true}));
    }else if (e.key == "Backspace" || e.key == "Delete"){
        e.preventDefault();
        if (!e.target.value && e.key == "Backspace") return Focus(i - 1);
        e.target.value = "";
        e.target.dispatchEvent(new Event("input", {bubbles: true}));
    }
});

// also catches phone keyboards, which don't always send key names
table.addEventListener("input", (e) => {
    var digit = e.target.value.replace(/[^1-9]/g, "").slice(-1);
    e.target.value = digit;
    e.target.classList.remove("solved");
    MarkConflicts();
    if (digit && +e.target.dataset.index < 80) Focus(+e.target.dataset.index + 1);
});

table.addEventListener("focusin", (e) => e.target.select());

HTML.ID("solve").addEventListener("click", async () => {
    if (MarkConflicts()) return SetStatus(reasons.conflict);
    var board = Read();
    var result = await Solve(board);
    if (result.status != "solved") return SetStatus(reasons[result.status]);
    result.board.forEach((v, i) => {
        if (board[i]) return;
        cells[i].value = v;
        cells[i].classList.add("solved");
    });
    SetStatus("Solved.");
});

HTML.ID("hint").addEventListener("click", async () => {
    if (MarkConflicts()) return SetStatus(reasons.conflict);
    var board = Read();
    var empty = board.flatMap((v, i) => v ? [] : [i]);
    if (!empty.length) return SetStatus("The grid is already full.");
    var result = await Solve(board);
    if (result.status != "solved") return SetStatus(reasons[result.status]);
    var i = empty[Math.floor(Math.random() * empty.length)];
    cells[i].value = result.board[i];
    cells[i].classList.add("solved");
    SetStatus(`Row ${Math.floor(i / 9) + 1}, column ${i % 9 + 1} is ${result.board[i]}.`);
});

HTML.ID("check").addEventListener("click", async () => {
    if (MarkConflicts()) return SetStatus(reasons.conflict);
    var board = Read();
    var result = await Solve(board);
    if (result.status == "solved"){
        SetStatus(board.every((v) => v) ? "Solved correctly!" : "No mistakes so far: it can still be solved.");
    }else{
        SetStatus(result.status == "none" ? "No digits repeat, but it can't be finished from here." : reasons.timeout);
    }
});

HTML.ID("clear").addEventListener("click", () => Fill(""));

for (var name in examples){
    let text = examples[name];
    HTML.ID(name).addEventListener("click", () => Fill(text));
}

HTML.ID("load").addEventListener("click", () => {
    var text = HTML.Value("text").replace(/\s/g, "");
    if (text.length != 81) return SetStatus(`A puzzle is 81 characters, and this is ${text.length}.`);
    Fill(text);
});

HTML.ID("copy").addEventListener("click", () => {
    var text = Read().map((v) => v || ".").join("");
    HTML.ID("text").value = text;
    navigator.clipboard.writeText(text).then(
        () => SetStatus("Copied the puzzle as text."),
        () => SetStatus("Couldn't reach the clipboard, but the text is in the box."),
    );
});
