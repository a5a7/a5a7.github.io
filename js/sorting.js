var canvas = new Canvas(500, 500);
canvas.Init("gen-output", "Bars being sorted");

var values = [];     // the array being sorted
var marked = [];     // indexes the last step looked at, drawn red
var sortedUpTo = 0;  // indexes below this are drawn green by the final sweep
var counts;
var sorting = null;  // the running sort, started by Play or Step

// Each sort is a generator that yields once per step through these helpers, so one runner can
// animate, pause and count all of them.
function* compare(i, j){
    counts.comparisons++;
    counts.steps++;
    marked = [i, j];
    yield;
    return values[i] - values[j];
}
function* compareValue(i, v){
    counts.comparisons++;
    counts.steps++;
    marked = [i];
    yield;
    return values[i] - v;
}
function* read(i){
    counts.steps++;
    marked = [i];
    yield;
    return values[i];
}
function* swap(i, j){
    counts.writes += 2;
    counts.steps++;
    [values[i], values[j]] = [values[j], values[i]];
    marked = [i, j];
    yield;
}
function* write(i, v){
    counts.writes++;
    counts.steps++;
    values[i] = v;
    marked = [i];
    yield;
}

var sorts = {
    *bubble(){
        for (var end = values.length - 1; end > 0; end--){
            var swapped = false;
            for (var i = 0; i < end; i++){
                if ((yield* compare(i, i + 1)) > 0){
                    yield* swap(i, i + 1);
                    swapped = true;
                }
            }
            if (!swapped) return;
        }
    },
    *cocktail(){
        var lo = 0, hi = values.length - 1, swapped = true;
        while (swapped){
            swapped = false;
            for (var i = lo; i < hi; i++){
                if ((yield* compare(i, i + 1)) > 0){
                    yield* swap(i, i + 1);
                    swapped = true;
                }
            }
            hi--;
            for (var i = hi; i > lo; i--){
                if ((yield* compare(i - 1, i)) > 0){
                    yield* swap(i - 1, i);
                    swapped = true;
                }
            }
            lo++;
        }
    },
    *gnome(){
        for (var i = 0; i < values.length; ){
            if (i == 0 || (yield* compare(i - 1, i)) <= 0){
                i++;
            }else{
                yield* swap(i, i - 1);
                i--;
            }
        }
    },
    *comb(){
        var gap = values.length, sorted = false;
        while (!sorted){
            gap = Math.floor(gap / 1.3);
            if (gap <= 1){
                gap = 1;
                sorted = true;
            }
            for (var i = 0; i + gap < values.length; i++){
                if ((yield* compare(i, i + gap)) > 0){
                    yield* swap(i, i + gap);
                    sorted = false;
                }
            }
        }
    },
    *exchange(){
        for (var i = 0; i < values.length - 1; i++){
            for (var j = i + 1; j < values.length; j++){
                if ((yield* compare(i, j)) > 0) yield* swap(i, j);
            }
        }
    },
    *oddeven(){
        var sorted = false;
        while (!sorted){
            sorted = true;
            for (var start of [1, 0]){
                for (var i = start; i + 1 < values.length; i += 2){
                    if ((yield* compare(i, i + 1)) > 0){
                        yield* swap(i, i + 1);
                        sorted = false;
                    }
                }
            }
        }
    },
    *insertion(){
        for (var i = 1; i < values.length; i++){
            for (var j = i; j > 0 && (yield* compare(j - 1, j)) > 0; j--){
                yield* swap(j - 1, j);
            }
        }
    },
    // Ciura's gaps, the ones smaller than the array
    *shell(){
        for (var gap of [701, 301, 132, 57, 23, 10, 4, 1].filter((g) => g < values.length)){
            for (var i = gap; i < values.length; i++){
                var temp = values[i], j = i;
                for (; j >= gap && (yield* compareValue(j - gap, temp)) > 0; j -= gap){
                    yield* write(j, values[j - gap]);
                }
                yield* write(j, temp);
            }
        }
    },
    *selection(){
        for (var i = 0; i < values.length - 1; i++){
            var min = i;
            for (var j = i + 1; j < values.length; j++){
                if ((yield* compare(j, min)) < 0) min = j;
            }
            if (min != i) yield* swap(i, min);
        }
    },
    // deals the values onto increasing piles, then repeatedly takes the smallest first card
    *patience(){
        var piles = [];
        for (var i = 0; i < values.length; i++){
            var v = yield* read(i);
            var pile = piles.find((p) => {
                counts.comparisons++;
                return p[p.length - 1] < v;
            });
            if (pile) pile.push(v);
            else piles.push([v]);
        }
        for (var k = 0; k < values.length; k++){
            var min = 0;
            for (var j = 1; j < piles.length; j++){
                counts.comparisons++;
                if (piles[j][0] < piles[min][0]) min = j;
            }
            yield* write(k, piles[min].shift());
            if (!piles[min].length) piles.splice(min, 1);
        }
    },
    *merge(lo = 0, hi = values.length){
        if (hi - lo < 2) return;
        var mid = (lo + hi) >> 1;
        yield* sorts.merge(lo, mid);
        yield* sorts.merge(mid, hi);
        var left = values.slice(lo, mid), right = values.slice(mid, hi), i = 0, j = 0, k = lo;
        while (i < left.length && j < right.length){
            counts.comparisons++;
            yield* write(k++, left[i] <= right[j] ? left[i++] : right[j++]);
        }
        while (i < left.length) yield* write(k++, left[i++]);
        while (j < right.length) yield* write(k++, right[j++]);
    },
    *quick(lo = 0, hi = values.length - 1){
        if (lo >= hi) return;
        // the middle value as the pivot, so sorted input isn't the worst case
        yield* swap((lo + hi) >> 1, hi);
        var p = lo;
        for (var i = lo; i < hi; i++){
            if ((yield* compare(i, hi)) < 0){
                if (i != p) yield* swap(i, p);
                p++;
            }
        }
        yield* swap(p, hi);
        yield* sorts.quick(lo, p - 1);
        yield* sorts.quick(p + 1, hi);
    },
    *heap(){
        function* sift(root, end){
            while (2 * root + 1 < end){
                var child = 2 * root + 1;
                if (child + 1 < end && (yield* compare(child, child + 1)) < 0) child++;
                if ((yield* compare(root, child)) >= 0) return;
                yield* swap(root, child);
                root = child;
            }
        }
        for (var i = (values.length >> 1) - 1; i >= 0; i--) yield* sift(i, values.length);
        for (var end = values.length - 1; end > 0; end--){
            yield* swap(0, end);
            yield* sift(0, end);
        }
    },
    // least significant digit first, in base 10
    *radix(){
        var max = Math.max(...values);
        for (var exp = 1; Math.floor(max / exp) > 0; exp *= 10){
            var buckets = Array.from({length: 10}, () => []);
            for (var i = 0; i < values.length; i++){
                var v = yield* read(i);
                buckets[Math.floor(v / exp) % 10].push(v);
            }
            var k = 0;
            for (var bucket of buckets){
                for (var v of bucket) yield* write(k++, v);
            }
        }
    },
    *counting(){
        var count = new Array(Math.max(...values) + 1).fill(0);
        for (var i = 0; i < values.length; i++) count[yield* read(i)]++;
        var k = 0;
        for (var v = 0; v < count.length; v++){
            for (var c = 0; c < count[v]; c++) yield* write(k++, v);
        }
    },
    // the version for any length, not just powers of two
    *bitonic(lo = 0, n = values.length, up = true){
        if (n < 2) return;
        var m = n >> 1;
        yield* sorts.bitonic(lo, m, !up);
        yield* sorts.bitonic(lo + m, n - m, up);
        yield* bitonicMerge(lo, n, up);
    },
};

function* bitonicMerge(lo, n, up){
    if (n < 2) return;
    var m = 1;
    while (m < n) m <<= 1;
    m >>= 1; // the biggest power of two below n
    for (var i = lo; i < lo + n - m; i++){
        if (((yield* compare(i, i + m)) > 0) == up) yield* swap(i, i + m);
    }
    yield* bitonicMerge(lo, m, up);
    yield* bitonicMerge(lo + m, n - m, up);
}

// the sort, then a green sweep over the finished array
function* run(){
    yield* sorts[HTML.Value("algorithm")]();
    marked = [];
    for (sortedUpTo = 1; sortedUpTo <= values.length; sortedUpTo++) yield;
}

function Step(){
    if (!sorting){
        sorting = run();
        sortedUpTo = 0;
        counts = {comparisons: 0, writes: 0, steps: 0};
    }
    if (sorting.next().done){
        sorting = null;
        loop.Pause();
    }
}

function Draw(){
    var n = values.length, w = canvas.width / n;
    canvas.ClearCanvas();
    values.forEach((v, i) => {
        var color = i < sortedUpTo ? "#2a2" : marked.includes(i) ? "#f00" : "#000";
        var h = v / n * canvas.height;
        // a little wider than the gap, so neighbouring bars don't leave faint seams
        canvas.DrawRect(i * w, canvas.height - h, w + 0.3, HTML.Value("style") == "dots" ? w : h, color);
    });
    var f = (x) => x.toLocaleString();
    HTML.ID("counts").textContent = `${f(counts.comparisons)} comparisons · ${f(counts.writes)} writes · ${f(counts.steps)} steps`;
    if (HTML.ID("sound").checked && loop.running && marked.length) Sound.Tone(values[marked[0]] / n);
}

// a new array to sort, which stops any sort in progress
function NewArray(){
    var n = +HTML.Value("size");
    values = Array.from({length: n}, (_, i) => i + 1);
    var order = HTML.Value("order");
    if (order == "random"){
        for (var i = n - 1; i > 0; i--){
            var j = Math.floor(Math.random() * (i + 1));
            [values[i], values[j]] = [values[j], values[i]];
        }
    }else if (order == "nearly"){
        for (var k = 0; k < n / 10; k++){
            var i = Math.floor(Math.random() * (n - 3));
            var j = i + 1 + Math.floor(Math.random() * 3);
            [values[i], values[j]] = [values[j], values[i]];
        }
    }else if (order == "reversed"){
        values.reverse();
    }else if (order == "few"){
        values = values.map(() => Math.round(n * (1 + Math.floor(Math.random() * 4)) / 4));
    }
    sorting = null;
    marked = [];
    sortedUpTo = 0;
    counts = {comparisons: 0, writes: 0, steps: 0};
    loop.Pause();
    Draw();
}

var loop = new Loop(Step, Draw);

HTML.ID("shuffle").addEventListener("click", NewArray);
HTML.ID("size").addEventListener("input", NewArray);
HTML.ID("order").addEventListener("change", NewArray);
HTML.ID("style").addEventListener("change", Draw);
// a different algorithm starts over on the array as it is now
HTML.ID("algorithm").addEventListener("change", () => {
    sorting = null;
    loop.Pause();
});

canvas.Fit(Draw);
NewArray();
