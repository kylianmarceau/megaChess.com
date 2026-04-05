ObjC.import('Foundation');

function readText(path) {
  const data = $.NSData.dataWithContentsOfFile($(path));
  if (!data) {
    throw new Error('Unable to read file: ' + path);
  }

  const text = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding);
  return ObjC.unwrap(text);
}

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(message + ' (expected ' + expected + ', got ' + actual + ')');
  }
}

function run() {
  const root = ObjC.unwrap($.NSFileManager.defaultManager.currentDirectoryPath);
  const source = readText(root + '/extension/board-logic.js');
  globalThis.ChessHelperLogic = undefined;
  eval(source);

  const logic = globalThis.ChessHelperLogic;
  if (!logic) {
    throw new Error('ChessHelperLogic failed to load');
  }

  const start = logic.resolveTurnContext({
    positionKey: logic.INITIAL_POSITION_KEY,
  });
  assertEqual(start.turn, 'w', 'Initial position should default to white');

  const plyTurn = logic.resolveTurnContext({
    positionKey: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR',
    ply: 1,
  });
  assertEqual(plyTurn.turn, 'b', 'Odd ply count should indicate black to move');

  const historyTurn = logic.resolveTurnContext({
    positionKey: 'new-position',
    lastPositionKey: 'old-position',
    lastDetectedTurn: 'b',
  });
  assertEqual(historyTurn.turn, 'w', 'Position changes should alternate the remembered side to move');

  const samePosition = logic.resolveTurnContext({
    positionKey: 'same-position',
    lastPositionKey: 'same-position',
    lastDetectedTurn: 'b',
  });
  assertEqual(samePosition.turn, 'b', 'Repeated positions should keep the last detected turn');

  assertEqual(logic.getClockTurn('bottom', false), 'w', 'Bottom clock should map to white on a white-side board');
  assertEqual(logic.getClockTurn('bottom', true), 'b', 'Bottom clock should map to black on a flipped board');
  assertEqual(logic.getClockTurn('top', false), 'b', 'Top clock should map to black on a white-side board');
  assertEqual(logic.getClockTurn('top', true), 'w', 'Top clock should map to white on a flipped board');

  const whiteView = logic.squareToPx('a1', { left: 0, top: 0 }, 100, false);
  assertEqual(whiteView.x, 50, 'a1 should render on the left edge for white');
  assertEqual(whiteView.y, 750, 'a1 should render on the bottom edge for white');

  const blackView = logic.squareToPx('a1', { left: 0, top: 0 }, 100, true);
  assertEqual(blackView.x, 750, 'a1 should render on the right edge for black');
  assertEqual(blackView.y, 50, 'a1 should render on the top edge for black');

  return 'board-logic checks passed';
}
