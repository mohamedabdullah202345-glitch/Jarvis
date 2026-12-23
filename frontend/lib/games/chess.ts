import { Chess, type Square } from 'chess.js';

export type ChessGameStatus = 'playing' | 'check' | 'checkmate' | 'stalemate' | 'draw';

export interface ChessSnapshot {
  fen: string;
  turn: 'w' | 'b';
  status: ChessGameStatus;
  history: string[];
  winner: 'White' | 'Black' | null;
  statusLabel: string;
}

export function createChessGame(fen?: string): Chess {
  return fen ? new Chess(fen) : new Chess();
}

export function getChessSnapshot(game: Chess): ChessSnapshot {
  const turn = game.turn();
  const turnName = turn === 'w' ? 'White' : 'Black';

  if (game.isCheckmate()) {
    const winner = turn === 'w' ? 'Black' : 'White';
    return {
      fen: game.fen(),
      turn,
      status: 'checkmate',
      history: game.history(),
      winner,
      statusLabel: `Checkmate — ${winner} wins`,
    };
  }
  if (game.isStalemate()) {
    return {
      fen: game.fen(),
      turn,
      status: 'stalemate',
      history: game.history(),
      winner: null,
      statusLabel: 'Stalemate — Draw',
    };
  }
  if (game.isDraw()) {
    return {
      fen: game.fen(),
      turn,
      status: 'draw',
      history: game.history(),
      winner: null,
      statusLabel: 'Draw',
    };
  }
  if (game.isCheck()) {
    return {
      fen: game.fen(),
      turn,
      status: 'check',
      history: game.history(),
      winner: null,
      statusLabel: `${turnName} to move (in check)`,
    };
  }
  return {
    fen: game.fen(),
    turn,
    status: 'playing',
    history: game.history(),
    winner: null,
    statusLabel: `${turnName} to move`,
  };
}

export function getLegalDestinations(game: Chess, square: Square): Square[] {
  return game.moves({ square, verbose: true }).map((m) => m.to);
}

export function tryMakeChessMove(
  game: Chess,
  from: Square,
  to: Square,
  promotion: 'q' | 'r' | 'b' | 'n' = 'q'
): boolean {
  try {
    const move = game.move({ from, to, promotion });
    return move !== null;
  } catch {
    return false;
  }
}

export const PIECE_SYMBOLS: Record<string, string> = {
  wp: '♙',
  wn: '♘',
  wb: '♗',
  wr: '♖',
  wq: '♕',
  wk: '♔',
  bp: '♟',
  bn: '♞',
  bb: '♝',
  br: '♜',
  bq: '♛',
  bk: '♚',
};
