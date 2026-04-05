# Chess Helper

Chrome extension for chess.com that reads the current board position, runs Stockfish in the browser, and draws an overlay arrow for the suggested move.

## Install

1. Download or clone this repository.
2. Open `chrome://extensions`.
3. Enable `Developer mode`.
4. Click `Load unpacked`.
5. Select the `extension` folder from this repository.

## Files

- `extension/manifest.json`: Chrome extension manifest
- `extension/board-logic.js`: shared board/turn helpers used by the content script and local checks
- `extension/content.js`: chess.com board detection, FEN generation, and overlay rendering
- `extension/background.js`: lightweight service worker
- `extension/popup.html`: popup UI
- `extension/popup.js`: popup toggle logic
- `extension/stockfish.js`: bundled Stockfish loader
- `extension/stockfish.wasm`: Stockfish engine binary
- `tests/board-logic-check.js`: JXA-based checks for turn detection and board projection
- `tests/extension-smoke-check.js`: lightweight script-load smoke test with browser stubs

## Notes

- This project is now organized as a Chrome-first extension repo.
- The old Safari/Xcode wrapper files were removed because they are not needed for Chrome.

## Local Checks

Run these from the repository root on macOS:

1. `osascript -l JavaScript tests/board-logic-check.js`
2. `osascript -l JavaScript tests/extension-smoke-check.js`
3. `python3 -m json.tool extension/manifest.json`
