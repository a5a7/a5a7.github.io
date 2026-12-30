class HTML{
    constructor(){
    }
    static Value(id){
        return this.ID(id).value;
    }
    static SELECT(sel){
        return document.querySelector(sel);
    }
    static ID(id){
        return document.getElementById(id);
    }
}

// a range slider shows its value in the <output> inside its label
document.addEventListener("input", (e) => {
    var output = e.target.type == "range" && e.target.closest("label")?.querySelector("output");
    if (output) output.textContent = e.target.value;
});