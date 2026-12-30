// A small computer algebra system for functions of x: parse, differentiate, simplify and print
// as LaTeX. Expressions are plain objects:
//   {op: "num", value}, {op: "x"}, {op: "e"}, {op: "pi"},
//   {op: "+", args}, {op: "*", args}, {op: "^", base, exp}, {op: "fn", name, arg} (sin, cos, tan, ln)
// Subtraction, division, sqrt, exp and log(b, x) are written with those: a - b is a + (-1)b,
// a / b is a b^-1, sqrt(u) is u^0.5, exp(u) is e^u and log(b, x) is ln(x) / ln(b).
var Algebra = (() => {
    var Num = (value) => ({op: "num", value});
    var X = {op: "x"}, E = {op: "e"}, PI = {op: "pi"};
    var Add = (...args) => ({op: "+", args});
    var Mul = (...args) => ({op: "*", args});
    var Pow = (base, exp) => ({op: "^", base, exp});
    var Fn = (name, arg) => ({op: "fn", name, arg});
    var Zero = (v) => Math.abs(v) < 1e-12;

    // longest first, so "exp" isn't read as "e" then "xp"
    var names = ["sqrt", "sin", "cos", "tan", "exp", "log", "ln", "pi", "x", "e"];

    function Tokenize(s){
        var tokens = [];
        for (var i = 0; i < s.length; ){
            if (/\s/.test(s[i])){
                i++;
                continue;
            }
            var number = s.slice(i).match(/^(\d+\.?\d*|\.\d+)/);
            if (number){
                tokens.push({type: "num", value: parseFloat(number[0]), text: number[0]});
                i += number[0].length;
                continue;
            }
            if ("+-*/^(),".includes(s[i])){
                tokens.push({type: s[i], text: s[i]});
                i++;
                continue;
            }
            var name = names.find((n) => s.startsWith(n, i));
            if (!name) throw new Error(`I don't know what "${s.slice(i).match(/^[a-z]+|^./)[0]}" means.`);
            tokens.push({type: "name", name, text: name});
            i += name.length;
        }
        return tokens;
    }

    // precedence climbing: sums of products of powers, all left to right except ^
    function Parse(text){
        var tokens = Tokenize(text.toLowerCase()), pos = 0;
        var peek = () => tokens[pos];
        var where = () => peek() ? ` before "${peek().text}"` : " at the end";
        var expect = (type, what) => {
            if (peek()?.type != type) throw new Error(`Expected ${what}${where()}.`);
            pos++;
        };
        var sum = () => {
            var left = product();
            while (peek()?.type == "+" || peek()?.type == "-"){
                var minus = tokens[pos++].type == "-", right = product();
                left = Add(left, minus ? Mul(Num(-1), right) : right);
            }
            return left;
        };
        var product = () => {
            var left = unary();
            for (var t = peek(); t; t = peek()){
                if (t.type == "*"){
                    pos++;
                    left = Mul(left, unary());
                }else if (t.type == "/"){
                    pos++;
                    left = Mul(left, Pow(unary(), Num(-1)));
                }else if (t.type == "num" || t.type == "name" || t.type == "("){
                    left = Mul(left, power()); // implied, as in 4x or 2(x + 1)
                }else{
                    break;
                }
            }
            return left;
        };
        var unary = () => {
            if (peek()?.type == "-"){
                pos++;
                return Mul(Num(-1), unary());
            }
            if (peek()?.type == "+"){
                pos++;
                return unary();
            }
            return power();
        };
        // 2^3^2 is 2^(3^2), and the exponent can be negative, as in x^-1
        var power = () => {
            var base = primary();
            if (peek()?.type != "^") return base;
            pos++;
            return Pow(base, unary());
        };
        var primary = () => {
            var t = tokens[pos++];
            if (!t) throw new Error("The function ends too early.");
            if (t.type == "num") return Num(t.value);
            if (t.type == "("){
                var inside = sum();
                expect(")", "a closing )");
                return inside;
            }
            if (t.type != "name") throw new Error(`Unexpected "${t.text}".`);
            if (t.name == "x") return X;
            if (t.name == "e") return E;
            if (t.name == "pi") return PI;
            expect("(", `( after ${t.name}`);
            var arg = sum();
            if (t.name == "log"){
                expect(",", "a comma, as log(b, x) is the log of x in base b,");
                var of = sum();
                expect(")", "a closing )");
                return Mul(Fn("ln", of), Pow(Fn("ln", arg), Num(-1)));
            }
            expect(")", "a closing )");
            if (t.name == "sqrt") return Pow(arg, Num(0.5));
            if (t.name == "exp") return Pow(E, arg);
            return Fn(t.name, arg);
        };
        if (!tokens.length) throw new Error("Write a function of x first.");
        var tree = sum();
        if (pos < tokens.length) throw new Error(`Unexpected "${peek().text}".`);
        return tree;
    }

    function ContainsX(n){
        switch (n.op){
            case "x": return true;
            case "+": case "*": return n.args.some(ContainsX);
            case "^": return ContainsX(n.base) || ContainsX(n.exp);
            case "fn": return ContainsX(n.arg);
            default: return false;
        }
    }

    function Derivative(n){
        switch (n.op){
            case "num": case "e": case "pi": return Num(0);
            case "x": return Num(1);
            case "+": return Add(...n.args.map(Derivative));
            case "*": return Add(...n.args.map((a, i) => Mul(Derivative(a), ...n.args.filter((_, j) => j != i))));
            case "^":
                if (!ContainsX(n.exp)) return Mul(n.exp, Pow(n.base, Add(n.exp, Num(-1))), Derivative(n.base));
                if (!ContainsX(n.base)) return Mul(n, Fn("ln", n.base), Derivative(n.exp));
                return Mul(n, Add(Mul(Derivative(n.exp), Fn("ln", n.base)), Mul(n.exp, Derivative(n.base), Pow(n.base, Num(-1)))));
            case "fn":
                var inner = Derivative(n.arg);
                if (n.name == "sin") return Mul(Fn("cos", n.arg), inner);
                if (n.name == "cos") return Mul(Num(-1), Fn("sin", n.arg), inner);
                if (n.name == "tan") return Mul(Pow(Fn("cos", n.arg), Num(-2)), inner);
                return Mul(Pow(n.arg, Num(-1)), inner); // ln
        }
    }

    // a string that is the same for equal expressions, once they're simplified
    function Key(n){
        switch (n.op){
            case "num": return String(n.value);
            case "+": case "*": return `${n.op}(${n.args.map(Key).join(",")})`;
            case "^": return `^(${Key(n.base)},${Key(n.exp)})`;
            case "fn": return `${n.name}(${Key(n.arg)})`;
            default: return n.op;
        }
    }

    // the number in front of a term, and its other factors: 3x sin(x) is [3, [x, sin(x)]]
    function Split(t){
        if (t.op != "*") return [1, [t]];
        return t.args[0].op == "num" ? [t.args[0].value, t.args.slice(1)] : [1, t.args];
    }

    function Product(c, factors){
        if (!factors.length) return Num(c);
        if (c == 1) return factors.length == 1 ? factors[0] : Mul(...factors);
        return Mul(Num(c), ...factors);
    }

    // for sorting terms, so polynomials read from the highest power down
    function Degree(t){
        var d = 0;
        for (var f of Split(t)[1]){
            if (f.op == "x") d += 1;
            else if (f.op == "^" && f.base.op == "x" && f.exp.op == "num") d += f.exp.value;
            else if (ContainsX(f)) d += 0.5;
        }
        return d;
    }

    // constants like pi first, then powers of x, then functions, then sums in parentheses,
    // then constant functions like ln(2): pi x^2, x e^x, 2^x ln(2)
    function Rank(f){
        var base = f.op == "^" ? f.base : f;
        if (!ContainsX(f)) return base.op == "fn" ? 4 : 0;
        if (base.op == "x") return 1;
        return base.op == "+" ? 3 : 2;
    }

    var ByKey = (a, b) => Key(a) < Key(b) ? -1 : Key(a) > Key(b) ? 1 : 0;

    // Returns a new, simplified expression: numbers are worked out, like terms are collected
    // (2x + 3x is 5x) and powers of the same base are combined (x x^2 is x^3). Sums are never
    // multiplied out, so the result can't blow up in size.
    function Simplify(n){
        switch (n.op){
            case "+": return SimplifySum(n.args.map(Simplify));
            case "*": return SimplifyProduct(n.args.map(Simplify));
            case "^": return SimplifyPower(Simplify(n.base), Simplify(n.exp));
            case "fn": return SimplifyFn(n.name, Simplify(n.arg));
            default: return n;
        }
    }

    function SimplifySum(args){
        var constant = 0, terms = new Map(); // key of the other factors -> [number in front, factors]
        var add = (t) => {
            if (t.op == "+") return t.args.forEach(add);
            if (t.op == "num"){
                constant += t.value;
                return;
            }
            var [c, factors] = Split(t), key = Key(Product(1, factors));
            if (terms.has(key)) terms.get(key)[0] += c;
            else terms.set(key, [c, factors]);
        };
        args.forEach(add);
        var out = [];
        for (var [c, factors] of terms.values()){
            if (!Zero(c)) out.push(Product(c, factors));
        }
        out.sort((a, b) => Degree(b) - Degree(a) || ByKey(a, b));
        if (!Zero(constant)) out.push(Num(constant));
        return out.length == 0 ? Num(0) : out.length == 1 ? out[0] : Add(...out);
    }

    function SimplifyProduct(args){
        var c = 1, powers = new Map(); // key of the base -> [base, exponents]
        var multiply = (f) => {
            if (f.op == "*") return f.args.forEach(multiply);
            if (f.op == "num"){
                c *= f.value;
                return;
            }
            var base = f.op == "^" ? f.base : f, exp = f.op == "^" ? f.exp : Num(1), key = Key(base);
            if (powers.has(key)) powers.get(key)[1].push(exp);
            else powers.set(key, [base, [exp]]);
        };
        args.forEach(multiply);
        if (Zero(c)) return Num(0);
        var factors = [];
        for (var [base, exps] of powers.values()){
            factors.push(SimplifyPower(base, exps.length == 1 ? exps[0] : SimplifySum(exps)));
        }
        // a power can come out as a number or a product, e.g. x^0 or (2x)^2, so go once more
        if (factors.some((f) => f.op == "num" || f.op == "*")) return SimplifyProduct([Num(c), ...factors]);
        factors.sort((a, b) => Rank(a) - Rank(b) || ByKey(a, b));
        return Product(c, factors);
    }

    function SimplifyPower(base, exp){
        if (exp.op == "num"){
            if (Zero(exp.value)) return Num(1);
            if (exp.value == 1) return base;
            if (base.op == "num"){
                if (Zero(base.value) && exp.value < 0) throw new Error("This divides by zero.");
                var v = Math.pow(base.value, exp.value);
                // 2^3 and 4^0.5 are worked out, 2^0.5 stays as the square root of 2
                if (Math.abs(v) < 1e12 && (Number.isInteger(v) || Number.isInteger(exp.value))) return Num(v);
            }
            if (Number.isInteger(exp.value)){
                if (base.op == "^") return SimplifyPower(base.base, SimplifyProduct([base.exp, exp]));
                if (base.op == "*") return SimplifyProduct(base.args.map((a) => SimplifyPower(a, exp)));
            }
        }
        if (base.op == "num" && (base.value == 1 || Zero(base.value))) return base;
        if (base.op == "e" && exp.op == "fn" && exp.name == "ln") return exp.arg;
        return Pow(base, exp);
    }

    function SimplifyFn(name, arg){
        if (arg.op == "num" && Zero(arg.value) && name != "ln") return Num(name == "cos" ? 1 : 0);
        if (name == "ln"){
            if (arg.op == "num" && arg.value == 1) return Num(0);
            if (arg.op == "num" && arg.value <= 0) throw new Error("The log of zero or a negative number isn't defined.");
            if (arg.op == "e") return Num(1);
            if (arg.op == "^" && arg.base.op == "e") return arg.exp;
        }
        return Fn(name, arg);
    }

    // [p, q] when v is p / q with a small q, so 0.5 prints as a half
    function Fraction(v){
        if (Number.isInteger(v)) return [v, 1];
        for (var q = 2; q <= 1000; q++){
            var p = Math.round(v * q);
            if (Math.abs(p / q - v) < 1e-9) return [p, q];
        }
        return null;
    }

    var Decimal = (v) => String(parseFloat(v.toPrecision(10)));

    var Negative = (t) => Split(t)[0] < 0 || (t.op == "num" && t.value < 0);

    function Negate(t){
        if (t.op == "num") return Num(-t.value);
        var [c, factors] = Split(t);
        return Product(-c, factors);
    }

    // Parentheses only where they're needed. For a simplified expression.
    function Latex(n){
        switch (n.op){
            case "num":
                var f = Fraction(Math.abs(n.value)), sign = n.value < 0 ? "-" : "";
                if (!f) return Decimal(n.value);
                return sign + (f[1] == 1 ? f[0] : `\\frac{${f[0]}}{${f[1]}}`);
            case "x": return "x";
            case "e": return "e";
            case "pi": return "\\pi";
            case "+":
                return n.args.map((t, i) => {
                    if (i == 0) return Latex(t);
                    return Negative(t) ? ` - ${Latex(Negate(t))}` : ` + ${Latex(t)}`;
                }).join("");
            case "*": return ProductLatex(n.args);
            case "^": return ProductLatex([n]);
            case "fn": return `\\${n.name}\\left(${Latex(n.arg)}\\right)`;
        }
    }

    // a fraction when there are negative powers or a number like 1/2 in front
    function ProductLatex(factors){
        var c = 1, top = [], bottom = [];
        for (var f of factors){
            if (f.op == "num") c *= f.value;
            else if (f.op == "^" && f.exp.op == "num" && f.exp.value < 0) bottom.push(SimplifyPower(f.base, Num(-f.exp.value)));
            else top.push(f);
        }
        var f = Fraction(Math.abs(c));
        var topNumber = !f ? Decimal(Math.abs(c)) : f[0] != 1 || !top.length ? String(f[0]) : null;
        var bottomNumber = f && f[1] != 1 ? String(f[1]) : null;
        var fraction = bottom.length || bottomNumber;
        // a sum alone above or below the line needs no parentheses
        var parts = (list, number) => {
            var lone = fraction && !number && list.length == 1 && list[0].op == "+";
            var out = lone ? [Latex(list[0])] : list.map(FactorLatex);
            if (number) out.unshift(number);
            return out;
        };
        var topParts = parts(top, topNumber), bottomParts = parts(bottom, bottomNumber);
        // a number next to a number needs a dot: 3 \cdot 2^{x}, not 32^{x}
        var join = (parts) => parts.reduce((s, part) => s + (!s ? "" : /^\d/.test(part) ? " \\cdot " : " ") + part, "");
        var out = bottomParts.length ? `\\frac{${join(topParts)}}{${join(bottomParts)}}` : join(topParts);
        return (c < 0 ? "-" : "") + out;
    }

    function FactorLatex(f){
        if (f.op == "+") return `\\left(${Latex(f)}\\right)`;
        if (f.op != "^") return Latex(f);
        if (f.exp.op == "num" && f.exp.value == 0.5) return `\\sqrt{${Latex(f.base)}}`;
        var exp = Latex(f.exp);
        // sin^2(x) rather than (sin(x))^2
        if (f.base.op == "fn" && f.exp.op == "num" && Number.isInteger(f.exp.value)){
            return `\\${f.base.name}^{${exp}}\\left(${Latex(f.base.arg)}\\right)`;
        }
        var plain = ["x", "e", "pi"].includes(f.base.op) || (f.base.op == "num" && Number.isInteger(f.base.value) && f.base.value >= 0);
        return plain ? `${Latex(f.base)}^{${exp}}` : `\\left(${Latex(f.base)}\\right)^{${exp}}`;
    }

    return {Parse, Derivative, Simplify, Latex};
})();
