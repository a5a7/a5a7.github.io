// Solves a Sudoku given as 81 numbers, row by row, with 0 for an empty cell. It backtracks,
// always filling the empty cell with the fewest options next. js/sudoku.js runs it in a Worker,
// so a slow puzzle can't freeze the page. Answers {status: "solved", board}, or a status of
// "conflict" (a given repeats), "none" (no solution) or "timeout".
function Solve(cells, limit = 10000){
    var board = cells.slice();
    var rows = new Array(9).fill(0), cols = new Array(9).fill(0), boxes = new Array(9).fill(0);
    var box = (i) => Math.floor(i / 27) * 3 + Math.floor(i % 9 / 3);
    // bit k of a row, column or box is set when it already holds the digit k + 1
    for (var i = 0; i < 81; i++){
        if (!board[i]) continue;
        var bit = 1 << (board[i] - 1);
        if ((rows[Math.floor(i / 9)] | cols[i % 9] | boxes[box(i)]) & bit) return {status: "conflict"};
        rows[Math.floor(i / 9)] |= bit;
        cols[i % 9] |= bit;
        boxes[box(i)] |= bit;
    }
    var start = performance.now();
    var recurse = () => {
        if (performance.now() - start > limit) throw "timeout";
        var best = -1, bestOptions = 0, bestCount = 10;
        for (var i = 0; i < 81 && bestCount > 1; i++){
            if (board[i]) continue;
            var options = ~(rows[Math.floor(i / 9)] | cols[i % 9] | boxes[box(i)]) & 511;
            var count = 0;
            for (var o = options; o; o &= o - 1) count++;
            if (count == 0) return false;
            if (count < bestCount){
                best = i;
                bestOptions = options;
                bestCount = count;
            }
        }
        if (best == -1) return true;
        var r = Math.floor(best / 9), c = best % 9, b = box(best);
        for (var k = 0; k < 9; k++){
            var bit = 1 << k;
            if (!(bestOptions & bit)) continue;
            rows[r] |= bit;
            cols[c] |= bit;
            boxes[b] |= bit;
            board[best] = k + 1;
            if (recurse()) return true;
            rows[r] &= ~bit;
            cols[c] &= ~bit;
            boxes[b] &= ~bit;
        }
        board[best] = 0;
        return false;
    };
    try {
        return recurse() ? {status: "solved", board} : {status: "none"};
    } catch (err) {
        if (err == "timeout") return {status: "timeout"};
        throw err;
    }
}

onmessage = (e) => postMessage(Solve(e.data));
