var input = HTML.ID("exp");
var typesetting = Promise.resolve(); // MathJax typesets one thing at a time

function Show(element, tex){
    element.textContent = tex;
    if (!window.MathJax?.typesetPromise) return;
    typesetting = typesetting.then(() => {
        MathJax.typesetClear([element]);
        return MathJax.typesetPromise([element]);
    });
}

// shows how the function was read, or what's wrong with it
function Preview(){
    try {
        var f = Algebra.Simplify(Algebra.Parse(input.value));
        HTML.ID("error").textContent = "";
        Show(HTML.ID("preview"), `\\[f(x) = ${Algebra.Latex(f)}\\]`);
        return f;
    } catch (err) {
        HTML.ID("error").textContent = err.message;
        return null;
    }
}

input.addEventListener("input", Preview);

HTML.ID("derivative-form").addEventListener("submit", (e) => {
    e.preventDefault();
    var f = Preview();
    if (!f) return;
    try {
        Show(HTML.ID("out"), `\\[f'(x) = ${Algebra.Latex(Algebra.Simplify(Algebra.Derivative(f)))}\\]`);
    } catch (err) {
        HTML.ID("error").textContent = err.message;
    }
});

// the example, once MathJax is ready
addEventListener("load", () => {
    window.MathJax?.startup?.promise.then(() => HTML.ID("derivative-form").requestSubmit());
});
