// Sets the theme before the page paints: the visitor's saved choice, else the system's.
// Once the page has loaded, a toggle button is added to the nav.
(function () {
    var root = document.documentElement;
    var system = matchMedia("(prefers-color-scheme: dark)");
    // drawn in the same 24px box, so the button keeps its width when the icon changes
    var svg = (shape) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shape}</svg>`;
    var sun = svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>');
    var moon = svg('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>');

    function apply(theme) {
        root.dataset.theme = theme;
        var button = document.getElementById("theme-toggle");
        if (button) {
            var next = theme == "dark" ? "light" : "dark";
            button.innerHTML = theme == "dark" ? sun : moon;
            button.title = "Switch to " + next + " mode";
            button.setAttribute("aria-label", button.title);
        }
    }

    apply(localStorage.getItem("theme") || (system.matches ? "dark" : "light"));

    // follow the system until the visitor picks a theme
    system.addEventListener("change", (e) => {
        if (!localStorage.getItem("theme")) apply(e.matches ? "dark" : "light");
    });

    document.addEventListener("DOMContentLoaded", () => {
        var button = document.createElement("button");
        button.id = "theme-toggle";
        button.addEventListener("click", () => {
            var next = root.dataset.theme == "dark" ? "light" : "dark";
            localStorage.setItem("theme", next);
            apply(next);
        });
        document.getElementById("nav").append(button);
        apply(root.dataset.theme);
    });
})();
