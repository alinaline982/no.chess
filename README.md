# [Chess vs Engine](https://alinaline982.github.io/no.chess/)

Play chess against **Stockfish**, one of the strongest chess engines in the world, or against **Nova**, a small engine written for this project. Everything runs in your browser. No install, no account, no server. The engines run on your own device.

## Settings

Play around with the settings. There's fun stuffs.

## Engines

| Engine | What it is |
| --- | --- |
| Stockfish | The full WebAssembly build of Stockfish. Very strong, uses more memory and can use several threads. |
| Nova | A lightweight engine written in plain JavaScript. Starts instantly, plays at a human-friendly level, and is easy to beat at low Strength. |

## Tips

- If the Threads box says multithreading is off, reload the page once.
- If the page feels slow or your device gets hot, lower Threads and Hash, use a shorter think time, or switch to Nova.
- On a phone, use 1 to 2 threads and a smaller hash or use Nova.

## Credits and licenses

This project is released under the **GNU General Public License v3** (see the `LICENSE` file), because it includes Stockfish.

**Nova** (`engine/nova.js`) is licensed separately under **CC BY-SA 4.0** (see `engine/LICENSE-NOVA`): https://creativecommons.org/licenses/by-sa/4.0/

- **Stockfish** (GPL v3): https://github.com/official-stockfish/Stockfish
- **Stockfish for the web (WebAssembly build)** (GPL v3): https://github.com/nmrugg/stockfish.js
- **chess.js** (BSD-2-Clause), for move rules: https://github.com/jhlywa/chess.js
- **coi-serviceworker** (MIT), the idea behind `coi-serviceworker.js`, which enables multithreading on GitHub Pages: https://github.com/gzuidhof/coi-serviceworker

The full source code of Stockfish is available at the first link above.
