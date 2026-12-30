# a5a7.github.io

My personal site: a few simulations, puzzles and math tools, plus articles. It is plain HTML, CSS and JavaScript with no build step, served by GitHub Pages.

## Folders

- `simulations/`: Conway's Game of Life, Langton's Ant, Flocking, L-systems, Sorting
- `games/`: Maze Generator, Sudoku Solver
- `tools/`: Derivatives, Powers, ASCII Art, Night Sky Editor
- `articles/`: one `.html` page and one `.txt` source per article, plus the index
- `js/`: the script for each page, with the same name as the page
- `lib/`: shared code: canvas and grid drawing (`canvas.js`), play/step controls (`loop.js`), DOM helpers (`html.js`), the dark/light toggle (`theme.js`), the article renderer (`article.js`), the algebra for Derivatives (`math.js`), the MathJax config and sound
- `css/`: `root.css` for every page, `article.css` for articles
- `img/`: icons and images

## Preview locally

Articles are loaded with `fetch`, and Sudoku and Powers run in web workers. Neither works from `file://`, so serve the folder:

```bash
python3 -m http.server
```

Then open http://localhost:8000.

## Adding an article

1. Write `articles/<name>.txt`. It starts with `Title:`, `Date:` and `Description:` lines, and the rest is markdown with math in `$…$` or `$$…$$`. The comment at the top of `lib/article.js` lists the syntax.
2. Copy `articles/lagrange_multipliers.html` to `articles/<name>.html`, then change its `<title>`, description, `#title` and `#date` to match the `.txt`.
3. Add `{file: "<name>", tags: [...]}` to the list in `articles/index.html`, newest first.
