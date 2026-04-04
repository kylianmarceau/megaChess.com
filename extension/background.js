// Background service worker — minimal, just keeps the extension alive.
// The heavy lifting (Stockfish, DOM) all happens in content.js.

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({ enabled: true });
});
