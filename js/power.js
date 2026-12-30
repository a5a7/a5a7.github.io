var limit = 1e6; // digits; past this the answer takes too long to work out and show
var dialog = HTML.ID("output");
var worker = new Worker("../js/power-worker.js");
var result = "";

HTML.ID("power-form").addEventListener("submit", (e) => {
    e.preventDefault();
    var a = HTML.Value("base").trim(), b = HTML.Value("exponent").trim();
    var error = HTML.ID("error");
    if (!/^-?\d+$/.test(a)) return error.textContent = "The base has to be a whole number.";
    if (!/^\d+$/.test(b)) return error.textContent = "The exponent has to be a whole number, 0 or more.";
    // about b log10|a| digits, worked out from the digits of a so it works past 1e308
    var digits = a.replace("-", "").replace(/^0+(?=\d)/, "");
    var estimate = +b * (digits.length - 1 + Math.log10(+`${digits[0]}.${digits.slice(1, 15)}`));
    if (estimate > limit){
        return error.textContent = `That has about ${Math.round(estimate).toLocaleString()} digits, and the limit is ${limit.toLocaleString()}.`;
    }
    error.textContent = "Calculating…";
    HTML.ID("calculate").disabled = true;
    worker.onmessage = (e) => {
        error.textContent = "";
        HTML.ID("calculate").disabled = false;
        Show(a, b, e.data);
    };
    worker.postMessage([a, b]);
});

function Show(a, b, value){
    result = value;
    HTML.ID("power-base").textContent = a;
    HTML.ID("power-exponent").textContent = b;
    var digits = value.replace("-", "");
    HTML.ID("digits").textContent = `${digits.length.toLocaleString()} digit${digits.length == 1 ? "" : "s"}`;
    var scientific = digits.length > 15;
    HTML.ID("scientific").hidden = !scientific;
    if (scientific){
        HTML.ID("mantissa").textContent = `${value.startsWith("-") ? "-" : ""}${digits[0]}.${digits.slice(1, 6)}`;
        HTML.ID("magnitude").textContent = digits.length - 1;
    }
    HTML.ID("result").textContent = value;
    dialog.showModal();
}

HTML.ID("copy").addEventListener("click", () => {
    navigator.clipboard.writeText(result).then(
        () => HTML.ID("copy").textContent = "Copied",
        () => HTML.ID("copy").textContent = "Couldn't copy",
    );
    setTimeout(() => HTML.ID("copy").textContent = "Copy", 1500);
});

HTML.ID("output-close").addEventListener("click", () => dialog.close());

// a click on the dimmed backdrop lands on the dialog itself, outside its contents
dialog.addEventListener("click", (e) => {
    var r = dialog.getBoundingClientRect();
    if (e.target == dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) dialog.close();
});
