// Works out a^b for whole numbers, with b at least 0, by binary exponentiation: square a and
// halve b, multiplying the result in whenever b is odd. js/power.js runs this in a Worker, so a
// big power doesn't freeze the page.
function Power(a, b){
    var res = 1n;
    while (b > 0n){
        if (b % 2n == 1n) res *= a;
        a *= a;
        b /= 2n;
    }
    return res;
}

onmessage = (e) => postMessage(Power(BigInt(e.data[0]), BigInt(e.data[1])).toString());
