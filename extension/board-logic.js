(function (root, factory) {
  const api = factory();

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.ChessHelperLogic = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const INITIAL_POSITION_KEY = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

  function resolveTurnContext({
    positionKey,
    lastPositionKey,
    lastDetectedTurn,
    clockTurn,
    ply,
  }) {
    if (clockTurn) {
      return {
        turn: clockTurn,
        lastPositionKey: positionKey,
        lastDetectedTurn: clockTurn,
      };
    }

    if (Number.isInteger(ply) && ply >= 0) {
      const turn = ply % 2 === 0 ? 'w' : 'b';
      return {
        turn,
        lastPositionKey: positionKey,
        lastDetectedTurn: turn,
      };
    }

    if (lastPositionKey && lastDetectedTurn) {
      const turn =
        positionKey === lastPositionKey
          ? lastDetectedTurn
          : lastDetectedTurn === 'w'
            ? 'b'
            : 'w';

      return {
        turn,
        lastPositionKey: positionKey,
        lastDetectedTurn: turn,
      };
    }

    const turn = positionKey === INITIAL_POSITION_KEY ? 'w' : (lastDetectedTurn || 'w');
    return {
      turn,
      lastPositionKey: positionKey,
      lastDetectedTurn: turn,
    };
  }

  function squareToPx(square, rect, squareSize, flipped) {
    const fileIdx = square.charCodeAt(0) - 97;
    const rankIdx = parseInt(square[1], 10) - 1;
    const col = flipped ? 7 - fileIdx : fileIdx;
    const row = flipped ? rankIdx : 7 - rankIdx;

    return {
      x: rect.left + col * squareSize + squareSize / 2,
      y: rect.top + row * squareSize + squareSize / 2,
    };
  }

  function getClockTurn(activeClockPosition, flipped) {
    if (activeClockPosition === 'bottom') {
      return flipped ? 'b' : 'w';
    }

    if (activeClockPosition === 'top') {
      return flipped ? 'w' : 'b';
    }

    return null;
  }

  return {
    INITIAL_POSITION_KEY,
    getClockTurn,
    resolveTurnContext,
    squareToPx,
  };
});
