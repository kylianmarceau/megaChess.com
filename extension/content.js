/**
 * Chess Helper - Content Script
 * Reads the chess.com board, feeds the position to Stockfish,
 * and draws an arrow overlay showing the best move.
 */

(function () {
  'use strict';

  // ─── State ───────────────────────────────────────────────────────────────

  let worker = null;
  let overlay = null;
  let debugPanel = null;
  let enabled = true;
  let isAnalyzing = false;
  let hasInitialized = false;
  let lastFen = null;
  let debounceTimer = null;
  let workerBootstrapUrl = null;
  let lastBestMove = null;
  let workerReady = false;
  let workerMode = 'extension';
  let searchTimeout = null;

  const PIECE_MAP = {
    wp: 'P', wr: 'R', wn: 'N', wb: 'B', wq: 'Q', wk: 'K',
    bp: 'p', br: 'r', bn: 'n', bb: 'b', bq: 'q', bk: 'k',
  };

  // ─── Storage: read enabled state ─────────────────────────────────────────

  chrome.storage.local.get('enabled', (data) => {
    enabled = data.enabled !== false; // default true
    if (enabled) init();
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'SET_ENABLED') {
      enabled = msg.value;
      if (!enabled) {
        clearArrow();
        lastFen = null;
      } else {
        init();
        analyzePosition();
      }
    }
  });

  // ─── Stockfish Worker ─────────────────────────────────────────────────────

  function createExtensionWorker() {
    const stockfishUrl = chrome.runtime.getURL('stockfish.js');
    const stockfishWasmUrl = chrome.runtime.getURL('stockfish.wasm');

    // Chrome blocks content scripts from constructing a Worker directly from a
    // chrome-extension:// URL, so we bootstrap through a blob worker instead.
    const bootstrap = `
      self.chrome = self.chrome || {};
      self.importScripts(${JSON.stringify(stockfishUrl)});
    `;

    workerBootstrapUrl = URL.createObjectURL(
      new Blob([bootstrap], { type: 'text/javascript' })
    );

    const workerUrl =
      `${workerBootstrapUrl}#${encodeURIComponent(stockfishWasmUrl)},worker`;

    return new Worker(workerUrl);
  }

  function initWorker() {
    if (worker) return;

    try {
      worker = new Worker('/bundles/app/js/vendor/jschessengine/stockfish.asm.1abfa10c.js');
      workerMode = 'page';
      updateDebug('worker', 'created page engine');
    } catch (error) {
      console.warn('[ChessHelper] Page engine worker failed, using bundled engine:', error);
      worker = createExtensionWorker();
      workerMode = 'extension';
      updateDebug('worker', 'created extension engine');
    }

    workerReady = false;

    worker.onmessage = (e) => {
      const line = typeof e.data === 'string' ? e.data : '';
      if (line === 'uciok' || line === 'readyok' || line.startsWith('info depth')) {
        console.debug('[ChessHelper] Engine:', line);
        updateDebug('engine', line);
        workerReady = true;
      }
      if (line.startsWith('bestmove')) {
        const parts = line.split(' ');
        const move = parts[1];
        isAnalyzing = false;
        clearTimeout(searchTimeout);
        searchTimeout = null;
        lastBestMove = move || null;
        console.debug('[ChessHelper] Best move:', move, 'for', lastFen);
        updateDebug('bestmove', move || 'none');
        if (move && move !== '(none)') {
          drawArrow(move);
        }
      }
    };

    worker.onerror = (e) => {
      console.warn('[ChessHelper] Stockfish worker error:', e);
      isAnalyzing = false;
      clearTimeout(searchTimeout);
      searchTimeout = null;
      updateDebug('workerError', e.message || 'worker error');
    };

    if (workerMode === 'extension') {
      worker.postMessage('uci');
      worker.postMessage('setoption name Threads value 1');
      worker.postMessage('isready');
    } else {
      workerReady = true;
      updateDebug('engine', 'page worker ready');
    }
  }

  // ─── Board Parsing ────────────────────────────────────────────────────────

  function getBoard() {
    const directBoard =
      document.querySelector('chess-board') ||
      document.querySelector('wc-chess-board');

    if (directBoard) {
      updateDebug('board', directBoard.tagName.toLowerCase());
      return directBoard;
    }

    const candidates = Array.from(document.querySelectorAll(
      '.board, [class*="board"], [data-cy*="board"], [data-testid*="board"]'
    ));

    const pieceRects = Array.from(document.querySelectorAll('.piece'))
      .map((el) => el.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0);

    let bestBoard = null;
    let bestScore = -Infinity;

    candidates.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 200 || rect.height < 200) return;

      const aspectPenalty = Math.abs(rect.width - rect.height);
      let overlapCount = 0;

      pieceRects.forEach((pieceRect) => {
        const intersects =
          pieceRect.left < rect.right &&
          pieceRect.right > rect.left &&
          pieceRect.top < rect.bottom &&
          pieceRect.bottom > rect.top;

        if (intersects) overlapCount++;
      });

      const score = (overlapCount * 1000) + Math.min(rect.width, rect.height) - aspectPenalty;
      if (score > bestScore) {
        bestScore = score;
        bestBoard = el;
      }
    });

    updateDebug(
      'board',
      bestBoard
        ? `${bestBoard.tagName.toLowerCase()} ${Math.round(bestBoard.getBoundingClientRect().width)}x${Math.round(bestBoard.getBoundingClientRect().height)}`
        : 'not found'
    );

    const board = bestBoard;
    return board;
  }

  function getBoardRoot(board) {
    return board?.shadowRoot || board;
  }

  function getPieceElements(board) {
    const root = getBoardRoot(board);
    const localPieces = root ? Array.from(root.querySelectorAll('.piece')) : [];
    if (localPieces.length) return localPieces;

    return Array.from(document.querySelectorAll('.piece')).filter((el) => {
      const rect = el.getBoundingClientRect();
      const boardRect = board.getBoundingClientRect();
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        rect.left < boardRect.right &&
        rect.right > boardRect.left &&
        rect.top < boardRect.bottom &&
        rect.bottom > boardRect.top
      );
    });
  }

  function getBoardFlipped(board) {
    if (!board) return false;

    if (
      board.classList.contains('flipped') ||
      board.getAttribute('flipped') === 'true' ||
      board.getAttribute('data-flipped') === 'true' ||
      board.getAttribute('orientation') === 'black' ||
      board.getAttribute('data-orientation') === 'black'
    ) {
      return true;
    }

    const boardRect = board.getBoundingClientRect();
    const coordinateNodes = Array.from(document.querySelectorAll('[class*="coordinate"], [class*="Coordinates"]'))
      .filter((el) => {
        const text = (el.textContent || '').trim().toLowerCase();
        if (!/^[a-h1-8]$/.test(text)) return false;

        const rect = el.getBoundingClientRect();
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          rect.left < boardRect.right + 40 &&
          rect.right > boardRect.left - 40 &&
          rect.top < boardRect.bottom + 40 &&
          rect.bottom > boardRect.top - 40
        );
      });

    if (coordinateNodes.length) {
      const bottomLeft = coordinateNodes
        .map((el) => ({
          text: (el.textContent || '').trim().toLowerCase(),
          rect: el.getBoundingClientRect(),
        }))
        .sort((a, b) => {
          const ay = -a.rect.top + a.rect.left;
          const by = -b.rect.top + b.rect.left;
          return ay - by;
        })[0];

      if (bottomLeft?.text === 'h' || bottomLeft?.text === '8') return true;
      if (bottomLeft?.text === 'a' || bottomLeft?.text === '1') return false;
    }

    const pieces = getPieceElements(board);
    let whiteY = 0;
    let blackY = 0;
    let whiteCount = 0;
    let blackCount = 0;

    pieces.forEach((pieceEl) => {
      const rect = pieceEl.getBoundingClientRect();
      const y = rect.top + rect.height / 2;
      const isWhite = Array.from(pieceEl.classList).some((cls) => cls.startsWith('w'));
      const isBlack = Array.from(pieceEl.classList).some((cls) => cls.startsWith('b'));

      if (isWhite) {
        whiteY += y;
        whiteCount++;
      }
      if (isBlack) {
        blackY += y;
        blackCount++;
      }
    });

    if (whiteCount && blackCount) {
      return (blackY / blackCount) > (whiteY / whiteCount);
    }

    return false;
  }

  /**
   * Build a FEN string from the current board DOM.
   * Chess.com encodes pieces as class names like "wp" (white pawn)
   * and positions as "square-XY" where X=file(1-8), Y=rank(1-8).
   */
  function buildFen() {
    const board = getBoard();
    if (!board) return null;

    const pieces = getPieceElements(board);
    if (!pieces.length) return null;

    const boardRect = board.getBoundingClientRect();
    const squareSize = boardRect.width / 8;
    const flipped = getBoardFlipped(board);
    const boardArr = Array.from({ length: 8 }, () => Array(8).fill(''));
    let pieceCount = 0;

    pieces.forEach((pieceEl) => {
      let piece = '';

      for (const cls of pieceEl.classList) {
        if (PIECE_MAP[cls]) {
          piece = PIECE_MAP[cls];
          break;
        }
      }

      if (!piece) return;

      const rect = pieceEl.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const screenFile = Math.max(0, Math.min(7, Math.floor((centerX - boardRect.left) / squareSize)));
      const screenRow = Math.max(0, Math.min(7, Math.floor((centerY - boardRect.top) / squareSize)));
      const file = flipped ? 7 - screenFile : screenFile;
      const row = flipped ? 7 - screenRow : screenRow;

      boardArr[row][file] = piece;
      pieceCount++;
    });

    let fenPos = '';
    for (let row = 0; row < 8; row++) {
      let empty = 0;
      for (let file = 0; file < 8; file++) {
        const piece = boardArr[row][file];
        if (!piece) {
          empty++;
          continue;
        }

        if (empty) {
          fenPos += empty;
          empty = 0;
        }

        fenPos += piece;
      }
      if (empty) fenPos += empty;
      if (row < 7) fenPos += '/';
    }

    const turn = detectTurn(board);
    updateDebug('pieces', String(pieceCount));
    updateDebug('turn', turn);
    updateDebug('board', `${board.tagName.toLowerCase()}${flipped ? ' flipped' : ''}`);

    // We omit castling / en-passant for simplicity – move quality is still high
    return `${fenPos} ${turn} - - 0 1`;
  }

  /**
   * Detect whose turn it is.
   * Tries the move-list length first, then falls back to clock activity.
   */
  function detectTurn(board) {
    const ply = getPlyCount();
    if (ply !== null) {
      return ply % 2 === 0 ? 'w' : 'b';
    }

    const clockTurn = getTurnFromActiveClock(board);
    if (clockTurn) {
      return clockTurn;
    }

    return 'w'; // safe default
  }

  function getPlyCount() {
    const plyNodes = Array.from(document.querySelectorAll('[data-ply]'))
      .map((el) => Number(el.getAttribute('data-ply')))
      .filter((value) => Number.isFinite(value) && value >= 0);

    if (plyNodes.length) {
      return Math.max(...plyNodes);
    }

    const sanSelectors = [
      '.move-list-wrapper .node',
      '.main-line-row .node',
      '.move-text-component',
      '.play-controller-scrollable [class*="move"]',
      '.vertical-move-list-component [class*="move"]',
    ];

    const sanRegex = /^(O-O(-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?[+#]?|[a-h]x?[a-h][1-8](=[QRBN])?[+#]?|[a-h][1-8])$/;
    const uniqueMoves = new Set();

    sanSelectors.forEach((selector) => {
      document.querySelectorAll(selector).forEach((el) => {
        const text = (el.textContent || '').trim();
        if (sanRegex.test(text)) {
          uniqueMoves.add(text + ':' + uniqueMoves.size);
        }
      });
    });

    return uniqueMoves.size ? uniqueMoves.size : null;
  }

  function getTurnFromActiveClock(board) {
    const activeBottom = document.querySelector(
      '[class*="clock"][class*="bottom"][class*="active"], .clock-bottom.active, [data-testid*="bottom"] [class*="active"][class*="clock"]'
    );
    const activeTop = document.querySelector(
      '[class*="clock"][class*="top"][class*="active"], .clock-top.active, [data-testid*="top"] [class*="active"][class*="clock"]'
    );

    const isFlipped = getBoardFlipped(board);

    if (activeBottom) {
      return isFlipped ? 'b' : 'w';
    }

    if (activeTop) {
      return isFlipped ? 'w' : 'b';
    }

    return null;
  }

  // ─── Analysis ─────────────────────────────────────────────────────────────

  function analyzePosition() {
    if (!enabled || !worker || isAnalyzing) return;

    const fen = buildFen();
    if (!fen || fen === lastFen) return;

    console.debug('[ChessHelper] Analyzing FEN:', fen);
    updateDebug('fen', fen);
    lastFen = fen;
    isAnalyzing = true;
    clearArrow();

    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
      if (!isAnalyzing) return;
      isAnalyzing = false;
      updateDebug('engine', 'search timeout');
      console.warn('[ChessHelper] Search timed out for FEN:', fen);
    }, 2500);

    worker.postMessage(`position fen ${fen}`);
    worker.postMessage(workerMode === 'page' ? 'go depth 12' : 'go movetime 600');
    updateDebug('engine', workerReady ? `searching (${workerMode})` : 'waiting for init');
  }

  function debouncedAnalyze() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(analyzePosition, 120);
  }

  // ─── SVG Arrow Overlay ────────────────────────────────────────────────────

  function ensureOverlay() {
    if (overlay && document.body.contains(overlay)) return overlay;

    overlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    overlay.setAttribute('id', 'chess-helper-overlay');
    overlay.style.cssText = [
      'position:fixed',
      'top:0',
      'left:0',
      'width:100%',
      'height:100%',
      'pointer-events:none',
      'z-index:99999',
      'overflow:visible',
    ].join(';');

    // Arrow-head marker
    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
    marker.setAttribute('id', 'ch-head');
    marker.setAttribute('markerWidth', '18');
    marker.setAttribute('markerHeight', '14');
    marker.setAttribute('refX', '14');
    marker.setAttribute('refY', '7');
    marker.setAttribute('orient', 'auto');
    marker.setAttribute('markerUnits', 'userSpaceOnUse');

    const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    poly.setAttribute('points', '0 0, 18 7, 0 14');
    poly.setAttribute('fill', '#e2a11d');
    poly.setAttribute('fill-opacity', '0.72');
    marker.appendChild(poly);
    defs.appendChild(marker);
    overlay.appendChild(defs);
    document.body.appendChild(overlay);
    updateDebug('overlay', 'created');
    return overlay;
  }

  function ensureDebugPanel() {
    if (debugPanel && document.body.contains(debugPanel)) return debugPanel;

    debugPanel = document.createElement('div');
    debugPanel.id = 'chess-helper-debug';
    debugPanel.style.cssText = [
      'position:fixed',
      'right:12px',
      'bottom:12px',
      'max-width:320px',
      'background:rgba(10,10,14,0.9)',
      'color:#d8ffe1',
      'font:12px/1.4 monospace',
      'padding:8px 10px',
      'border:1px solid rgba(0,230,118,0.45)',
      'border-radius:8px',
      'z-index:100000',
      'pointer-events:none',
      'white-space:pre-wrap',
    ].join(';');
    document.body.appendChild(debugPanel);
    return debugPanel;
  }

  function updateDebug(key, value) {
    const panel = ensureDebugPanel();
    panel.dataset[key] = String(value);

    const lines = [
      `board: ${panel.dataset.board || '-'}`,
      `pieces: ${panel.dataset.pieces || '-'}`,
      `turn: ${panel.dataset.turn || '-'}`,
      `worker: ${panel.dataset.worker || '-'}`,
      `engine: ${panel.dataset.engine || '-'}`,
      `fen: ${panel.dataset.fen || '-'}`,
      `bestmove: ${panel.dataset.bestmove || '-'}`,
      `overlay: ${panel.dataset.overlay || '-'}`,
      `error: ${panel.dataset.workerError || '-'}`,
    ];

    panel.textContent = lines.join('\n');
  }

  /**
   * Convert a square name ("e2") to pixel centre coordinates,
   * taking board position, size, and flip state into account.
   */
  function squareToPx(square, rect, squareSize, flipped) {
    const fileIdx = square.charCodeAt(0) - 97; // 'a'=0 … 'h'=7
    const rankIdx = parseInt(square[1]) - 1;     // '1'=0 … '8'=7

    const col = flipped ? 7 - fileIdx : fileIdx;
    const row = flipped ? rankIdx : 7 - rankIdx;

    return {
      x: rect.left + col * squareSize + squareSize / 2,
      y: rect.top + row * squareSize + squareSize / 2,
    };
  }

  function drawArrow(move) {
    const from = move.slice(0, 2);
    const to   = move.slice(2, 4);

    const board = getBoard();
    if (!board) return;

    const rect = board.getBoundingClientRect();
    const squareSize = rect.width / 8;
    const flipped = getBoardFlipped(board);

    const svg = ensureOverlay();
    updateDebug('overlay', `drawing ${move}`);

    // Remove old arrow
    svg.querySelectorAll('.ch-arrow').forEach((el) => el.remove());

    const p1 = squareToPx(from, rect, squareSize, flipped);
    const p2 = squareToPx(to,   rect, squareSize, flipped);

    // Keep the shaft slightly short so the head ends near the destination centre.
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy);
    const shorten = squareSize * 0.22;
    const r = Math.max(0, (len - shorten) / len);

    const shaftWidth = squareSize * 0.14;
    const headLength = squareSize * 0.32;
    const headWidth = squareSize * 0.24;
    const arrowColor = '#e2a11d';

    const marker = svg.querySelector('#ch-head');
    const markerPoly = marker?.querySelector('polygon');
    if (marker && markerPoly) {
      marker.setAttribute('markerWidth', String(headLength));
      marker.setAttribute('markerHeight', String(headWidth));
      marker.setAttribute('refX', String(headLength - 1));
      marker.setAttribute('refY', String(headWidth / 2));
      markerPoly.setAttribute(
        'points',
        `0 0, ${headLength} ${headWidth / 2}, 0 ${headWidth}`
      );
    }

    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('class', 'ch-arrow');
    line.setAttribute('x1', p1.x); line.setAttribute('y1', p1.y);
    line.setAttribute('x2', p1.x + dx * r); line.setAttribute('y2', p1.y + dy * r);
    line.setAttribute('stroke', arrowColor);
    line.setAttribute('stroke-width', shaftWidth);
    line.setAttribute('stroke-opacity', '0.54');
    line.setAttribute('stroke-linecap', 'round');
    line.setAttribute('marker-end', 'url(#ch-head)');
    svg.appendChild(line);

    const stem = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    stem.setAttribute('class', 'ch-arrow');
    stem.setAttribute('cx', p1.x);
    stem.setAttribute('cy', p1.y);
    stem.setAttribute('r', shaftWidth * 0.28);
    stem.setAttribute('fill', arrowColor);
    stem.setAttribute('fill-opacity', '0.54');
    svg.appendChild(stem);
  }

  function clearArrow() {
    if (overlay) overlay.querySelectorAll('.ch-arrow').forEach((el) => el.remove());
    if (lastBestMove) updateDebug('overlay', `cleared ${lastBestMove}`);
  }

  // ─── Board Observation ────────────────────────────────────────────────────

  let boardObserver = null;

  function startObserving() {
    const board = getBoard();
    if (!board) {
      setTimeout(startObserving, 800);
      return;
    }

    boardObserver?.disconnect();
    boardObserver = new MutationObserver(debouncedAnalyze);
    boardObserver.observe(getBoardRoot(board), {
      childList: true,
      subtree: true,
      attributes: true,
    });

    // Also watch viewport resize (board may move)
    window.addEventListener('resize', () => { clearArrow(); debouncedAnalyze(); });

    analyzePosition();
  }

  // SPA navigation detection
  let lastUrl = location.href;
  new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      lastFen = null;
      clearArrow();
      setTimeout(startObserving, 1200);
    }
  }).observe(document.documentElement, { subtree: true, childList: true });

  // ─── Init ─────────────────────────────────────────────────────────────────

  function init() {
    if (hasInitialized) return;
    hasInitialized = true;
    initWorker();
    startObserving();
  }

})();
