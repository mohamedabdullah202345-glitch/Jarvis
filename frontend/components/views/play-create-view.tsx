'use client';

import React, { useMemo, useState } from 'react';
import type { Square } from 'chess.js';
import { RotateCcw, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  PIECE_SYMBOLS,
  createChessGame,
  getChessSnapshot,
  getLegalDestinations,
  tryMakeChessMove,
} from '@/lib/games/chess';
import { cn } from '@/lib/shadcn/utils';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

export function PlayCreateView() {
  const [fen, setFen] = useState(() => createChessGame().fen());
  const [history, setHistory] = useState<string[]>([]);
  const [selected, setSelected] = useState<Square | null>(null);
  const [lastMove, setLastMove] = useState<{ from: Square; to: Square } | null>(null);

  const game = useMemo(() => createChessGame(fen), [fen]);
  const snapshot = useMemo(() => getChessSnapshot(game), [game]);
  const board = useMemo(() => game.board(), [game]);
  const legalTargets = useMemo(
    () => (selected ? new Set(getLegalDestinations(game, selected)) : new Set<Square>()),
    [game, selected]
  );

  const handleSquareClick = (square: Square) => {
    if (
      snapshot.status === 'checkmate' ||
      snapshot.status === 'stalemate' ||
      snapshot.status === 'draw'
    ) {
      return;
    }

    if (selected && legalTargets.has(square)) {
      const next = createChessGame(fen);
      if (tryMakeChessMove(next, selected, square, 'q')) {
        const lastVerbose = next.history({ verbose: true }).at(-1);
        setHistory((prev) => [...prev, ...(lastVerbose ? [lastVerbose.san] : [])]);
        setLastMove({ from: selected, to: square });
        setFen(next.fen());
        setSelected(null);
        return;
      }
    }

    const piece = game.get(square);
    if (piece && piece.color === game.turn()) {
      setSelected(selected === square ? null : square);
    } else {
      setSelected(null);
    }
  };

  const handleReset = () => {
    setFen(createChessGame().fen());
    setHistory([]);
    setSelected(null);
    setLastMove(null);
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const replay = createChessGame();
    const trimmed = history.slice(0, -1);
    for (const san of trimmed) {
      replay.move(san);
    }
    setHistory(trimmed);
    setFen(replay.fen());
    setSelected(null);
    setLastMove(null);
  };

  return (
    <div className="min-h-svh px-4 pt-16 pb-24 md:pr-8 md:pb-10 md:pl-[104px]">
      <header className="mb-6 max-w-2xl">
        <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
          Play &amp; Create
        </h1>
        <p className="text-muted-foreground mt-1 text-sm leading-6">
          Full legal-move chess powered by{' '}
          <code className="bg-muted rounded px-1 font-mono text-[11px]">chess.js</code> with turn
          tracking, check, checkmate, stalemate, draw detection, undo, and pawn promotion to queen.
        </p>
      </header>

      <div className="grid max-w-4xl grid-cols-1 gap-6 lg:grid-cols-[auto_280px]">
        {/* Chessboard */}
        <section aria-label="Chess game" className="vex-glass rounded-2xl p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span
              role="status"
              aria-live="polite"
              className={cn(
                'rounded-full border px-3 py-1 font-mono text-xs font-medium',
                snapshot.status === 'check' || snapshot.status === 'checkmate'
                  ? 'border-destructive/50 bg-destructive/15 text-foreground'
                  : 'border-vex-cyan/35 bg-vex-cyan/10 text-foreground'
              )}
            >
              {snapshot.statusLabel}
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={history.length === 0}
                onClick={handleUndo}
              >
                <Undo2 className="mr-1.5 size-3.5" strokeWidth={1.75} aria-hidden="true" />
                Undo
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={handleReset}>
                <RotateCcw className="mr-1.5 size-3.5" strokeWidth={1.75} aria-hidden="true" />
                New game
              </Button>
            </div>
          </div>

          <div
            role="grid"
            aria-label="Chessboard"
            className="border-border mx-auto grid aspect-square w-full max-w-[448px] grid-cols-8 overflow-hidden rounded-xl border"
          >
            {RANKS.map((rank, rIdx) =>
              FILES.map((file, fIdx) => {
                const square = `${file}${rank}` as Square;
                const cell = board[rIdx]?.[fIdx];
                const isDark = (rIdx + fIdx) % 2 === 1;
                const isSelected = selected === square;
                const isLegal = legalTargets.has(square);
                const isLast = lastMove?.from === square || lastMove?.to === square;
                const symbol = cell ? PIECE_SYMBOLS[`${cell.color}${cell.type}`] : '';

                return (
                  <button
                    key={square}
                    type="button"
                    role="gridcell"
                    aria-label={`${square}${cell ? ` ${cell.color === 'w' ? 'white' : 'black'} ${cell.type}` : ''}${isLegal ? ' legal move' : ''}`}
                    onClick={() => handleSquareClick(square)}
                    className={cn(
                      'relative flex aspect-square items-center justify-center text-2xl transition-colors select-none sm:text-3xl',
                      isDark ? 'bg-[#1a2232]' : 'bg-[#2a3448]',
                      isLast && 'bg-vex-cobalt/35',
                      isSelected && 'ring-vex-cyan bg-vex-cyan/25 ring-2 ring-inset'
                    )}
                  >
                    {isLegal && !cell && (
                      <span aria-hidden="true" className="bg-vex-cyan/70 size-3 rounded-full" />
                    )}
                    {isLegal && cell && (
                      <span
                        aria-hidden="true"
                        className="border-vex-cyan/80 pointer-events-none absolute inset-0.5 rounded-full border-2"
                      />
                    )}
                    <span
                      aria-hidden="true"
                      className={cn(
                        cell?.color === 'w'
                          ? 'text-[#f8fafc] drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]'
                          : 'text-[#0b0e14] drop-shadow-[0_1px_1px_rgba(255,255,255,0.35)]'
                      )}
                    >
                      {symbol}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Move History */}
        <aside className="vex-glass flex flex-col rounded-2xl p-4">
          <h2 className="text-foreground text-xs font-semibold tracking-wider uppercase">
            Move history ({history.length})
          </h2>
          {history.length === 0 ? (
            <p className="text-muted-foreground mt-4 text-xs leading-5">
              Select a white piece to view legal destinations and begin playing.
            </p>
          ) : (
            <ol className="mt-3 max-h-[380px] space-y-1 overflow-auto font-mono text-xs">
              {Array.from({ length: Math.ceil(history.length / 2) }).map((_, pairIdx) => {
                const white = history[pairIdx * 2];
                const black = history[pairIdx * 2 + 1];
                return (
                  <li key={pairIdx} className="grid grid-cols-[28px_1fr_1fr] gap-1">
                    <span className="text-muted-foreground">{pairIdx + 1}.</span>
                    <span className="text-foreground">{white}</span>
                    <span className="text-muted-foreground">{black ?? ''}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </aside>
      </div>
    </div>
  );
}
