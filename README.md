# [Chess vs Stockfish](https://alinaline982.github.io/no.chess/)

Play chess against Stockfish, one of the strongest chess engines in the world, right in your browser. No install, no account, no server. The engine runs on your own device.


## Settings

| Setting | What it does |
| --- | --- |
| Play as | Choose White or Black. Applies on the next new game. |
| Think time | How long the bot thinks per move. Longer means stronger. |
| Threads | How many CPU threads the engine uses. More means stronger, and warmer fans. |
| Hash (MB) | Memory the engine uses to remember positions. 256 is a good default. |
| Strength | 20 is full power. Lower it if the bot is too strong for you. |

## Tips

- If the Threads box says multithreading is off, reload the page once.
- If the page feels slow or your device gets hot, lower Threads and Hash, or use a shorter think time.
- On a phone, use 1 to 2 threads and a smaller hash.

## Credits and licenses

This project is released under the **GNU General Public License v3** (see the `LICENSE` file), because it includes Stockfish.

- **Stockfish** (GPL v3): https://github.com/official-stockfish/Stockfish
- **Stockfish for the web (WebAssembly build)** (GPL v3): https://github.com/nmrugg/stockfish.js
- **chess.js** (BSD-2-Clause), for move rules: https://github.com/jhlywa/chess.js
- **coi-serviceworker** (MIT), the idea behind `coi-serviceworker.js`, which enables multithreading on GitHub Pages: https://github.com/gzuidhof/coi-serviceworker

The full source code of Stockfish is available at the first link above.
