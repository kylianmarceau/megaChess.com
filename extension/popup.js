//
//  popup.js
//  mega_chess_assist
//
//  Created by Kylian Dabancourt on 2026/04/04.
//

const toggle = document.getElementById('toggle');
const status = document.getElementById('status');

chrome.storage.local.get('enabled', (data) => {
  const on = data.enabled !== false;
  toggle.checked = on;
  updateStatus(on);
});

toggle.addEventListener('change', () => {
  const on = toggle.checked;
  chrome.storage.local.set({ enabled: on });
  updateStatus(on);

  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]) {
      chrome.tabs.sendMessage(tabs[0].id, { type: 'SET_ENABLED', value: on });
    }
  });
});

function updateStatus(on) {
  status.textContent = on ? 'Active — Stockfish running' : 'Paused';
  status.className = 'status' + (on ? ' on' : '');
}
