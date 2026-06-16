'use client';

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import { useAuthStore } from '@/store/authStore';
import api from '@/lib/api';
import { useLang, t } from '@/lib/i18n';
import type { Card, PublicGameState, PublicPlayer, ShowdownData, WinnerInfo } from '@/types/game';
import type { Room } from '@/types/room';
import { sounds } from '@/lib/sounds';
import { TABLE_THEMES, RAIL_STYLES, TABLE_BACKGROUNDS, getStoredThemeId, storeThemeId, getStoredRailId, storeRailId, getStoredBgId, storeBgId, type TableThemeId, type RailStyleId, type TableBgId } from '@/lib/tableTheme';
import { CARD_FACE_STYLES, CARD_BACK_STYLES, getStoredFaceStyleId, storeFaceStyleId, getStoredBackStyleId, storeBackStyleId, type CardFaceStyle, type CardBackStyle } from '@/lib/cardStyle';
import { ErrorBoundary } from '@/components/ErrorBoundary';

// ─── types ────────────────────────────────────────────────────────────────────

interface HandHistoryEntry {
  id: string;
  handNumber: number;
  pot: number;
  smallBlind?: number;
  bigBlind?: number;
  winnerIds: string[];
  winnerNames: string[];
  communityCards: string[];
  createdAt: string;
  players: { userId: string; username: string; holeCards: string[]; chipDelta: number; position?: number }[];
  actions?: { street: string; username: string; action: string; amount: number }[];
}

interface PlayerHudStats {
  userId: string;
  handsPlayed: number;
  vpip: number;
}

interface RunItTwiceOffer {
  playerIds: string[];
  board1: Card[];
  board2: Card[];
  timeoutMs: number;
  responded: boolean;
}

// ─── constants ────────────────────────────────────────────────────────────────

// GGPoker-style fixed seat positions [left%, top%] for 9-max table
// Seat index 0 = Hero (bottom center)
const GG_POSITIONS_9: [number, number][] = [
  [50, 90],  // 0: Hero — bottom center
  [22, 76],  // 1: bottom-left
  [5,  52],  // 2: left
  [18, 20],  // 3: top-left
  [38,  6],  // 4: top-center-left
  [62,  6],  // 5: top-center-right
  [82, 20],  // 6: top-right
  [95, 52],  // 7: right
  [78, 76],  // 8: bottom-right
];

// For 6-max: use hero + 5 others arranged around GGPoker 6-max positions
const GG_POSITIONS_6: [number, number][] = [
  [50, 90],  // 0: Hero — bottom center
  [14, 68],  // 1: bottom-left
  [8,  28],  // 2: top-left
  [50,  6],  // 3: top-center
  [92, 28],  // 4: top-right
  [86, 68],  // 5: bottom-right
];

function getGGPokerPositions(n: number): [number, number][] {
  if (n <= 2) {
    return [[50, 88], [50, 10]];
  }
  if (n <= 3) {
    return [[50, 88], [14, 26], [86, 26]];
  }
  if (n <= 4) {
    return [[50, 88], [8, 52], [50, 8], [92, 52]];
  }
  if (n <= 6) {
    return GG_POSITIONS_6.slice(0, n);
  }
  return GG_POSITIONS_9.slice(0, n);
}

const CHAT_COLORS = [
  'text-blue-400', 'text-yellow-400', 'text-purple-400',
  'text-pink-400', 'text-cyan-400', 'text-orange-400', 'text-amber-400',
];
function chatColorFor(username: string, myUsername?: string): string {
  if (username === myUsername) return 'text-green-400';
  let h = 0;
  for (let i = 0; i < username.length; i++) h = (h * 31 + username.charCodeAt(i)) & 0xffff;
  return CHAT_COLORS[h % CHAT_COLORS.length];
}

const SUIT_CHAR: Record<string, string>  = { S: '♠', H: '♥', D: '♦', C: '♣' };
// GGPoker-style suit colors: spades=black, hearts=red, diamonds=blue, clubs=green
const SUIT_COLOR: Record<string, string> = { S: '#1f2937', H: '#dc2626', D: '#1d4ed8', C: '#15803d' };

function getPositionName(heroIdx: number, dealerIdx: number, numP: number): string {
  if (numP < 2) return '';
  const rel = (heroIdx - dealerIdx + numP) % numP;
  if (numP === 2) return rel === 0 ? 'SB' : 'BB';
  if (rel === 0) return 'BTN';
  if (rel === 1) return 'SB';
  if (rel === 2) return 'BB';
  if (rel === numP - 1) return 'CO';
  if (rel === numP - 2) return 'HJ';
  if (rel === numP - 3 && numP >= 7) return 'MP';
  return 'UTG';
}

function formatBB(chips: number, bigBlind: number): string {
  const bb = chips / bigBlind;
  const str = bb.toFixed(1);
  return str.endsWith('.0') ? str.slice(0, -2) : str;
}
// Must stay in sync with backend BLIND_LEVELS in tournament.service.ts
const TOURNAMENT_BLIND_LEVELS = [
  { small:   10, big:    20 }, // L1
  { small:   20, big:    40 }, // L2
  { small:   30, big:    60 }, // L3
  { small:   50, big:   100 }, // L4
  { small:   75, big:   150 }, // L5
  { small:  100, big:   200 }, // L6
  { small:  150, big:   300 }, // L7
  { small:  200, big:   400 }, // L8
  { small:  300, big:   600 }, // L9
  { small:  400, big:   800 }, // L10
  { small:  500, big:  1000 }, // L11
  { small:  750, big:  1500 }, // L12
  { small: 1000, big:  2000 }, // L13
  { small: 1500, big:  3000 }, // L14
  { small: 2000, big:  4000 }, // L15
];
const BLIND_LEVEL_DURATION_MS = 15 * 60 * 1000;

const ACHIEVEMENT_META: Record<string, { label: string; icon: string }> = {
  FIRST_WIN:    { label: 'İlk Galibiyet',  icon: '🏆' },
  BIG_POT:      { label: 'Büyük Pot',      icon: '💰' },
  BLUFF_WIN:    { label: 'Blöfçü',         icon: '🎭' },
  ALL_IN_HERO:  { label: 'All-In Kahraman',icon: '⚡' },
  FISH:         { label: 'Balık',          icon: '🐟' },
  SHARK:        { label: 'Köpekbalığı',    icon: '🦈' },
};

const RANK_DISPLAY: Record<string, string> = { T: '10', J: 'J', Q: 'Q', K: 'K', A: 'A' };
const PHASE_LABEL: Record<string, string> = {
  PREFLOP: 'Pre-Flop', FLOP: 'Flop', TURN: 'Turn', RIVER: 'River', SHOWDOWN: 'Showdown',
};

// ─── types ────────────────────────────────────────────────────────────────────

interface ChipFlight {
  id: string;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

interface ShowdownDisplay {
  winners: WinnerInfo[];
  revealedCards: Record<string, Card[]>;
  countdown: number;         // 3 → 2 → 1 → 0 then next hand fires
  chipsFlashing: boolean;    // true after chips arrive at winner seat
  runItTwice?: boolean;
  board1?: Card[];
  board2?: Card[];
}

interface DisplayCard {
  card: Card;
  flipped: boolean;
}

interface ChatMessage {
  id: string;
  username: string;
  message: string;
  timestamp: string;
  isSystem: boolean;
  isDM?: boolean;
  dmFrom?: string;
  dmTo?: string;
  reactions?: Record<string, string[]>; // emoji -> userIds
}

// ─── sub-components ───────────────────────────────────────────────────────────

const CardFace = memo(function CardFace({ card, size = 'md', glowWinner, faceStyle }: { card: Card; size?: 'sm' | 'md' | 'lg'; glowWinner?: boolean; faceStyle?: CardFaceStyle }) {
  const rank = RANK_DISPLAY[card.rank] ?? card.rank;
  const suit = SUIT_CHAR[card.suit];

  // GGPoker mode: colored background with white text
  const isGGStyle = !faceStyle || faceStyle.id === 'classic' || faceStyle.id === 'fourcolor';
  const GG_BG: Record<string, string> = { S: '#1a1a2e', H: '#7f1d1d', D: '#1e3a5f', C: '#14532d' };
  const GG_ACCENT: Record<string, string> = { S: '#4a4a6e', H: '#ef4444', D: '#3b82f6', C: '#22c55e' };

  const suitColors = faceStyle?.suitColors ?? SUIT_COLOR;
  const isMinimal = faceStyle?.minimal ?? false;
  const isLarge = faceStyle?.largePip ?? false;

  const cfg = {
    sm: { w: 44, h: 62,  fontSize: isLarge ? 15 : 13, suitSize: isLarge ? 16 : 20, pad: 3, r: 5 },
    md: { w: 68, h: 96,  fontSize: isLarge ? 24 : 18, suitSize: isLarge ? 20 : 32, pad: 5, r: 7 },
    lg: { w: 80, h: 112, fontSize: isLarge ? 28 : 22, suitSize: isLarge ? 24 : 40, pad: 5, r: 8 },
  }[size];

  if (isGGStyle && !isMinimal) {
    const bg = GG_BG[card.suit] ?? '#1a1a2e';
    const accent = GG_ACCENT[card.suit] ?? '#4a4a6e';
    return (
      <div
        style={{
          width: cfg.w, height: cfg.h, flexShrink: 0,
          borderRadius: cfg.r,
          background: `linear-gradient(145deg, ${bg} 0%, color-mix(in srgb, ${bg} 80%, black) 100%)`,
          border: `1px solid ${accent}`,
          boxShadow: glowWinner
            ? `0 0 16px 5px rgba(251,191,36,0.8), 0 3px 12px rgba(0,0,0,0.7)`
            : `0 2px 8px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,255,255,0.08)`,
          overflow: 'hidden', position: 'relative',
        }}
        className="select-none"
      >
        {/* Top-left: rank */}
        <div style={{ position: 'absolute', top: cfg.pad, left: cfg.pad + 1, display: 'flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1 }}>
          <span style={{ fontSize: cfg.fontSize, fontWeight: 900, lineHeight: 1, color: '#ffffff' }}>{rank}</span>
          <span style={{ fontSize: cfg.fontSize * 0.7, lineHeight: 1, color: accent }}>{suit}</span>
        </div>
        {/* Center suit */}
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
          <span style={{ fontSize: cfg.suitSize, lineHeight: 1, color: accent, opacity: 0.9 }}>{suit}</span>
        </div>
        {/* Bottom-right: rotated */}
        <div style={{ position: 'absolute', bottom: cfg.pad, right: cfg.pad + 1, display: 'flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1, transform: 'rotate(180deg)' }}>
          <span style={{ fontSize: cfg.fontSize, fontWeight: 900, lineHeight: 1, color: '#ffffff' }}>{rank}</span>
          <span style={{ fontSize: cfg.fontSize * 0.7, lineHeight: 1, color: accent }}>{suit}</span>
        </div>
      </div>
    );
  }

  // Non-GG styles (4-color explicit, minimal, large pip) — original white-bg rendering
  const color = suitColors[card.suit] ?? '#1f2937';
  return (
    <div
      style={{
        width: cfg.w, height: cfg.h, color, flexShrink: 0,
        borderRadius: cfg.r,
        background: isMinimal
          ? 'linear-gradient(160deg, #fafafa 0%, #f0f0f0 100%)'
          : 'linear-gradient(160deg, #ffffff 0%, #f8f8f8 60%, #f0f0f0 100%)',
        border: isMinimal ? `1.5px solid ${color}40` : '1px solid rgba(160,160,160,0.6)',
        boxShadow: glowWinner
          ? `0 0 16px 5px rgba(251,191,36,0.8), 0 3px 12px rgba(0,0,0,0.5)`
          : '0 2px 8px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.9)',
        overflow: 'hidden', position: 'relative',
      }}
      className="select-none"
    >
      {isMinimal ? (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1, color }}>
          <span style={{ fontSize: cfg.fontSize, fontWeight: 900, lineHeight: 1 }}>{rank}</span>
          <span style={{ fontSize: cfg.fontSize - 2, lineHeight: 1 }}>{suit}</span>
        </div>
      ) : (
        <>
          <div style={{ position: 'absolute', top: cfg.pad, left: cfg.pad + 1, display: 'flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1, color }}>
            <span style={{ fontSize: cfg.fontSize, fontWeight: 900, lineHeight: 1 }}>{rank}</span>
            {!isLarge && <span style={{ fontSize: cfg.fontSize - 2, lineHeight: 1 }}>{suit}</span>}
          </div>
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
            <span style={{ fontSize: cfg.suitSize, lineHeight: 1, color, opacity: isLarge ? 0.6 : 0.85 }}>{suit}</span>
          </div>
          <div style={{ position: 'absolute', bottom: cfg.pad, right: cfg.pad + 1, display: 'flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1, color, transform: 'rotate(180deg)' }}>
            <span style={{ fontSize: cfg.fontSize, fontWeight: 900, lineHeight: 1 }}>{rank}</span>
            {!isLarge && <span style={{ fontSize: cfg.fontSize - 2, lineHeight: 1 }}>{suit}</span>}
          </div>
        </>
      )}
    </div>
  );
});

const CardBack = memo(function CardBack({ size = 'md', backStyle }: { size?: 'sm' | 'md' | 'lg'; backStyle?: CardBackStyle }) {
  const cfg = {
    sm: { w: 44, h: 62, r: 5, inset: 3 },
    md: { w: 68, h: 96, r: 7, inset: 4 },
    lg: { w: 80, h: 112, r: 8, inset: 5 },
  }[size];
  const bs = backStyle ?? CARD_BACK_STYLES[0];
  return (
    <div
      style={{
        width: cfg.w, height: cfg.h, flexShrink: 0,
        borderRadius: cfg.r,
        background: bs.bg,
        border: `1px solid ${bs.border}`,
        boxShadow: `0 2px 8px rgba(0,0,0,0.6), inset 0 1px 0 ${bs.patternColor}`,
        overflow: 'hidden', position: 'relative',
      }}
      className="select-none"
    >
      {/* Diamond grid pattern */}
      <div style={{
        position: 'absolute', inset: 0,
        backgroundImage: [
          `repeating-linear-gradient(45deg, transparent, transparent 5px, ${bs.patternColor} 5px, ${bs.patternColor} 6px)`,
          `repeating-linear-gradient(-45deg, transparent, transparent 5px, ${bs.patternColor} 5px, ${bs.patternColor} 6px)`,
        ].join(', '),
      }} />
      {/* Inset border ring */}
      <div style={{ position: 'absolute', inset: cfg.inset, borderRadius: cfg.r - 2, border: `1px solid ${bs.accentColor}` }} />
      {/* Center text */}
      {size !== 'sm' && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: size === 'lg' ? 14 : 11, fontWeight: 900, color: bs.textColor, letterSpacing: '0.04em', fontFamily: 'sans-serif' }}>
          91
        </div>
      )}
    </div>
  );
});

// Community card slot — 3-D flip animation reusing CardFace / CardBack
const FlipCard = memo(function FlipCard({ dc, size, glowWinner, isLoser, dealAnim, faceStyle, backStyle }: { dc: DisplayCard; size: 'sm' | 'md' | 'lg'; glowWinner?: boolean; isLoser?: boolean; dealAnim?: boolean; faceStyle?: CardFaceStyle; backStyle?: CardBackStyle }) {
  const cfg = size === 'sm' ? { w: 44, h: 62 } : size === 'md' ? { w: 68, h: 96 } : { w: 80, h: 112 };
  return (
    <div style={{ width: cfg.w, height: cfg.h, perspective: 800, flexShrink: 0 }} className={`relative select-none ${dealAnim ? 'deal-card-in' : ''} ${isLoser ? 'loser-card-dim' : ''} ${glowWinner && dc.flipped ? 'winner-card-pulse' : ''}`}>
      <div
        style={{
          position: 'absolute', inset: 0,
          transformStyle: 'preserve-3d',
          transition: 'transform 360ms cubic-bezier(0.34,1.56,0.64,1)',
          transform: dc.flipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
        }}
      >
        {/* Back face — visible at 0° */}
        <div style={{ position: 'absolute', inset: 0, backfaceVisibility: 'hidden' }}>
          <CardBack size={size} backStyle={backStyle} />
        </div>
        {/* Front face — visible at 180° */}
        <div style={{ position: 'absolute', inset: 0, backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}>
          <CardFace card={dc.card} size={size} glowWinner={glowWinner} faceStyle={faceStyle} />
        </div>
      </div>
    </div>
  );
});

const PlayerSeat = memo(function PlayerSeat({
  player, isMe, isActive, isDealer, isWinner, showCrown, holeCards, holeCardFlipCount, revealedCards, flashChips, isThinking, actionBadge, isSittingOut, heroCards, isBot, onKickBot, numCards, hudStats, isStraddle, hasNote, onNoteClick, onAvatarClick, bigBlind, isSB, isBB, timerPct, timebankCountdown, timebankTotalSecs, bountyValue, positionName, mRatio, cardFaceStyle, cardBackStyle, showChips, onToggleChipDisplay,
}: {
  player: PublicPlayer;
  isMe: boolean;
  isActive: boolean;
  isDealer: boolean;
  isWinner?: boolean;
  showCrown?: boolean;
  holeCards?: Card[];
  holeCardFlipCount?: number;
  revealedCards?: Card[];
  flashChips?: boolean;
  isThinking?: boolean;
  actionBadge?: { action: string; amount?: number; id: number };
  isSittingOut?: boolean;
  heroCards?: boolean;
  isBot?: boolean;
  onKickBot?: () => void;
  showChips?: boolean;
  onToggleChipDisplay?: () => void;
  numCards?: number;
  hudStats?: PlayerHudStats;
  isStraddle?: boolean;
  hasNote?: boolean;
  onNoteClick?: (e: React.MouseEvent) => void;
  onAvatarClick?: (e: React.MouseEvent) => void;
  bigBlind?: number;
  isSB?: boolean;
  isBB?: boolean;
  timerPct?: number;
  timebankCountdown?: number;
  timebankTotalSecs?: number;
  bountyValue?: number;
  positionName?: string;
  mRatio?: number;
  cardFaceStyle?: CardFaceStyle;
  cardBackStyle?: CardBackStyle;
}) {
  const avatar = player.avatar ?? '🦁';
  const isFolded = player.isFolded;
  const justFolded = actionBadge?.action === 'fold';
  const bb = bigBlind ?? 10;

  // Ring colors
  let ringColor = 'rgba(100,116,139,0.5)';
  let ringGlow = 'none';
  let ringWidth = 2;
  if (isWinner) {
    ringColor = '#fbbf24';
    ringGlow = '0 0 20px 6px rgba(251,191,36,0.7), 0 0 40px 12px rgba(251,191,36,0.3)';
    ringWidth = 3;
  } else if (isActive) {
    ringColor = '#f97316';
    ringWidth = 3;
  } else if (isMe) {
    ringColor = '#3b82f6';
    ringWidth = 2;
  } else if (isDealer) {
    ringColor = '#d4a843';
    ringWidth = 2;
  }

  const foldedOpacity = isFolded && !justFolded ? 0.32 : (isSittingOut && !isActive) ? 0.55 : 1;
  const cardSize = heroCards ? 'md' : 'sm';
  const nCards = numCards ?? 2;

  return (
    <div
      className={`relative flex flex-col items-center select-none ${justFolded ? 'seat-fold-out' : ''} ${isWinner && !justFolded ? 'winner-lift' : ''}`}
      style={{ opacity: foldedOpacity, transition: 'opacity 0.4s ease', width: isMe ? 140 : 120 }}
      onContextMenu={!isMe && onNoteClick ? onNoteClick : undefined}
    >
      {/* Kick bot */}
      {isBot && onKickBot && (
        <button
          onClick={e => { e.stopPropagation(); onKickBot(); }}
          className="absolute z-30 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-red-800/90 border border-red-600/60 text-white hover:bg-red-700 transition-colors shadow-lg leading-none"
          style={{ top: -18, left: '50%', transform: 'translateX(-50%)', whiteSpace: 'nowrap' }}
        >
          ✕ Kick
        </button>
      )}

      {/* Crown */}
      {showCrown && (
        <div className="crown-drop absolute pointer-events-none text-xl" style={{ top: -28, left: '50%' }}>
          👑
        </div>
      )}

      {/* Gold particle burst on win */}
      {showCrown && (() => {
        const PARTICLES = [
          { px: '-12px', py: '-14px', bg: '#fbbf24' },
          { px: '12px',  py: '-14px', bg: '#f59e0b' },
          { px: '-18px', py: '-4px',  bg: '#fcd34d' },
          { px: '18px',  py: '-4px',  bg: '#d97706' },
          { px: '-8px',  py: '14px',  bg: '#fbbf24' },
          { px: '8px',   py: '14px',  bg: '#f59e0b' },
          { px: '0px',   py: '-18px', bg: '#fcd34d' },
          { px: '-14px', py: '8px',   bg: '#d97706' },
          { px: '14px',  py: '8px',   bg: '#fbbf24' },
          { px: '0px',   py: '18px',  bg: '#f59e0b' },
        ];
        return (
          <div className="absolute inset-0 pointer-events-none overflow-visible" style={{ zIndex: 40 }}>
            {PARTICLES.map((p, i) => (
              <div
                key={i}
                className="particle"
                style={{
                  '--px': p.px,
                  '--py': p.py,
                  background: p.bg,
                  left: '50%',
                  top: '40%',
                  animationDelay: `${i * 40}ms`,
                  animationDuration: `${700 + i * 30}ms`,
                } as React.CSSProperties}
              />
            ))}
          </div>
        );
      })()}

      {/* Action badge */}
      {actionBadge && <ActionBadge key={actionBadge.id} badge={actionBadge} />}

      {/* Avatar container */}
      <div className="relative flex-none" style={{ width: isMe ? 60 : 52, height: isMe ? 60 : 52 }}>
        {/* SVG arc timer */}
        {isActive && timerPct !== undefined && (() => {
          const size = isMe ? 80 : 72;
          const R = size / 2 - 5;
          const circ = 2 * Math.PI * R;
          const color = timerPct > 50 ? '#22c55e' : timerPct > 25 ? '#eab308' : '#ef4444';
          return (
            <svg
              className="absolute pointer-events-none"
              style={{ inset: -(size/2 - (isMe ? 30 : 26)), width: size, height: size, overflow: 'visible' }}
              viewBox={`0 0 ${size} ${size}`}
            >
              <circle cx={size/2} cy={size/2} r={R} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="2.5" />
              <circle
                cx={size/2} cy={size/2} r={R}
                fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round"
                strokeDasharray={circ}
                strokeDashoffset={circ * (1 - timerPct / 100)}
                transform={`rotate(-90 ${size/2} ${size/2})`}
                style={{ transition: 'stroke-dashoffset 0.25s linear, stroke 0.4s ease' }}
              />
            </svg>
          );
        })()}

        {/* Pulsing ring when active but no timer */}
        {isActive && timerPct === undefined && (
          <div
            className="absolute rounded-full seat-active-pulse pointer-events-none"
            style={{ inset: -4, borderRadius: '50%', border: `${ringWidth}px solid ${ringColor}` }}
          />
        )}

        {/* Avatar circle */}
        <div
          className={`w-full h-full rounded-full flex items-center justify-center overflow-hidden ${isMe ? 'text-3xl' : 'text-2xl'} leading-none ${player.isAllIn ? 'allin-pulse' : ''} ${onAvatarClick ? 'cursor-pointer hover:brightness-110 active:brightness-90' : ''}`}
          style={{
            background: 'radial-gradient(circle at 38% 32%, #1e293b 0%, #0d1520 100%)',
            border: `${ringWidth}px solid ${ringColor}`,
            boxShadow: ringGlow !== 'none' ? ringGlow : `inset 0 2px 6px rgba(0,0,0,0.5)`,
            transition: 'border-color 0.3s ease, box-shadow 0.3s ease',
          }}
          onClick={onAvatarClick ? (e) => { e.stopPropagation(); onAvatarClick(e); } : undefined}
        >
          {avatar.startsWith('data:image')
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={avatar} alt="" className="w-full h-full object-cover" />
            : avatar}
          {/* Action flash overlay */}
          {actionBadge && (
            <div
              key={actionBadge.id}
              className={`absolute inset-0 rounded-full pointer-events-none ${
                actionBadge.action === 'check' ? 'check-seat-flash'
                : (actionBadge.action === 'raise' || actionBadge.action === 'allin' || actionBadge.action === 'bet') ? 'raise-seat-flash'
                : ''
              }`}
            />
          )}
        </div>

        {/* Dealer D badge */}
        {isDealer && (
          <div
            className="absolute -top-1 -right-1 w-5 h-5 rounded-full z-10 flex items-center justify-center text-[8px] font-black leading-none shadow-lg"
            style={{ background: 'radial-gradient(circle at 38% 32%, #fff 0%, #d4d4d4 100%)', border: '1.5px solid #333', color: '#000' }}
          >
            D
          </div>
        )}

        {/* SB badge */}
        {!isDealer && isSB && (
          <div
            className="absolute -top-1 -right-1 w-6 h-4 rounded z-10 flex items-center justify-center text-[7px] font-black leading-none shadow-md"
            style={{ background: '#1d4ed8', border: '1px solid #1e40af', color: '#bfdbfe', borderRadius: 3 }}
          >
            SB
          </div>
        )}

        {/* BB badge */}
        {!isDealer && isBB && (
          <div
            className="absolute -top-1 -right-1 w-6 h-4 rounded z-10 flex items-center justify-center text-[7px] font-black leading-none shadow-md"
            style={{ background: '#991b1b', border: '1px solid #7f1d1d', color: '#fecaca', borderRadius: 3 }}
          >
            BB
          </div>
        )}

        {/* Sitting out indicator */}
        {isSittingOut && !isFolded && (
          <span className="absolute bottom-0 right-0 bg-amber-700/90 rounded-full w-4 h-4 flex items-center justify-center text-[7px] leading-none z-10 border border-amber-900/80">⏸</span>
        )}

        {/* Note indicator */}
        {hasNote && !isMe && (
          <span className="absolute bottom-0 left-0 bg-blue-800/90 rounded-full w-4 h-4 flex items-center justify-center text-[6px] leading-none z-10 border border-blue-600/50">📝</span>
        )}
      </div>

      {/* Hole cards — shown directly below avatar, fanned */}
      {/* Sitting-out players not in the hand skip cards entirely */}
      {!isFolded && !isSittingOut && (
        <div className="flex mt-1" style={{ gap: heroCards ? -8 : -6 }}>
          {holeCardFlipCount !== undefined
            ? Array.from({ length: nCards }, (_, i) => {
                const card = holeCards?.[i];
                const isLoserCard = !isMe && !isWinner && (holeCardFlipCount ?? 0) > 0;
                return card != null
                  ? <FlipCard key={i} dc={{ card, flipped: i < holeCardFlipCount }} size={cardSize} glowWinner={isWinner} isLoser={isLoserCard} faceStyle={cardFaceStyle} backStyle={cardBackStyle} />
                  : <CardBack key={i} size={cardSize} backStyle={cardBackStyle} />;
              })
            : holeCards?.length
            ? holeCards.map((c, i) => {
                const nCards2 = holeCards.length;
                const fanAngle = heroCards ? (i - (nCards2 - 1) / 2) * 5 : 0;
                const fanY = heroCards ? Math.abs(fanAngle) * 0.5 : 0;
                return (
                  <div key={`${c.rank}${c.suit}`} className="deal-card-in" style={{
                    animationDelay: `${i * 0.1}s`, flexShrink: 0,
                    transform: `rotate(${fanAngle}deg) translateY(${fanY}px)`,
                    transformOrigin: 'bottom center',
                    zIndex: i,
                  }}>
                    <CardFace card={c} size={cardSize} glowWinner={isWinner} faceStyle={cardFaceStyle} />
                  </div>
                );
              })
            : revealedCards
            ? revealedCards.map((c, i) => (
                <div key={`${c.rank}${c.suit}`} className={`deal-card-in${!isWinner ? ' loser-card-dim' : ''}`} style={{ animationDelay: `${i * 0.06}s`, flexShrink: 0 }}>
                  <CardFace card={c} size="sm" glowWinner={isWinner} faceStyle={cardFaceStyle} />
                </div>
              ))
            : Array.from({ length: nCards }, (_, i) => {
                const fanAngle = (i - (nCards - 1) / 2) * 4;
                const fanY = Math.abs(fanAngle) * 0.3;
                return (
                  <div key={i} style={{ flexShrink: 0, transform: `rotate(${fanAngle}deg) translateY(${fanY}px)`, transformOrigin: 'bottom center', zIndex: i }}>
                    <CardBack size={cardSize} backStyle={cardBackStyle} />
                  </div>
                );
              })
          }
        </div>
      )}
      {/* Sitting-out / waiting-for-BB label shown below avatar instead of cards */}
      {isSittingOut && !isFolded && (
        <p className="text-amber-500/75 text-[9px] font-medium mt-1">Bekliyor…</p>
      )}

      {/* Thinking dots */}
      {isThinking && (
        <div className="flex items-center gap-0.5 h-3 mt-0.5">
          {[0, 1, 2].map(i => (
            <div key={i} className="w-1 h-1 rounded-full bg-slate-400"
              style={{ animation: `thinkingDot 1.1s ease-in-out ${i * 0.18}s infinite` }} />
          ))}
        </div>
      )}

      {/* Name chip — GGPoker style dark pill */}
      <div
        className={`mt-1 flex items-center justify-center gap-0.5 rounded-full px-2.5 py-0.5 max-w-[130px] w-full
          ${isMe
            ? 'bg-blue-950/80 border border-blue-700/50 text-blue-100'
            : 'bg-black/70 border border-white/10 text-slate-200'
          } ${isWinner ? 'border-yellow-500/60 bg-yellow-900/30' : ''}`}
      >
        {player.personalityEmoji && <span className="text-[8px] shrink-0">{player.personalityEmoji}</span>}
        {player.level && !player.username.startsWith('Bot_') && (
          <span className="text-[8px] shrink-0">{player.level >= 10 ? '💎' : player.level >= 7 ? '🥇' : player.level >= 4 ? '🥈' : '🥉'}</span>
        )}
        <span className={`truncate ${isMe ? 'text-[11px]' : 'text-[10px]'} font-semibold`}>{player.username}</span>
        {isStraddle && <span className="text-cyan-300 text-[7px] font-black ml-0.5">STR</span>}
      </div>

      {/* Position name + M-ratio badge for hero */}
      {isMe && positionName && (
        <div className="flex items-center gap-1 mt-0.5">
          <span className="text-[9px] font-black px-1.5 py-0 rounded" style={{ background: '#1e3a5f', border: '1px solid #3b82f6', color: '#93c5fd', letterSpacing: 1 }}>
            {positionName}
          </span>
          {mRatio !== undefined && (
            <span className={`text-[9px] font-bold px-1 py-0 rounded ${mRatio < 5 ? 'bg-red-900/80 border-red-700 text-red-200' : mRatio < 10 ? 'bg-amber-900/80 border-amber-700 text-amber-200' : 'bg-slate-800/80 border-slate-600 text-slate-300'}`} style={{ border: '1px solid' }}>
              M:{mRatio.toFixed(1)}
            </span>
          )}
        </div>
      )}

      {/* Chip count — GGPoker style: chips + BB, click to toggle */}
      <div
        key={flashChips ? `f-${player.chips}` : 'n'}
        className={`flex items-center justify-center gap-1 mt-0.5 ${isMe ? 'cursor-pointer select-none' : ''} ${flashChips ? 'chip-count-up' : ''}`}
        onClick={isMe ? onToggleChipDisplay : undefined}
        title={isMe ? 'Tıkla: BB/Chip görünümü' : undefined}
      >
        {/* Chip stack visual */}
        {(() => {
          const bbs = player.chips / bb;
          const count = bbs <= 5 ? 1 : bbs <= 15 ? 2 : bbs <= 40 ? 3 : bbs <= 100 ? 4 : 5;
          const chipColors = ['#e53e3e', '#e53e3e', '#805ad5', '#3182ce', '#d69e2e'];
          return (
            <div className="flex items-end gap-px" style={{ height: 12 }}>
              {Array.from({ length: count }, (_, i) => (
                <div key={i} className="chip-coin" style={{ background: chipColors[i] ?? '#e53e3e', transform: `translateY(${(count - 1 - i) * -1}px)` }} />
              ))}
            </div>
          );
        })()}
        <span
          className={`font-bold tabular-nums ${isMe ? 'text-[11px]' : 'text-[10px]'}`}
          style={{ color: showChips ? '#FFD700' : (isWinner ? '#fef08a' : '#facc15') }}
        >
          {showChips ? `${player.chips}` : `${formatBB(player.chips, bb)} BB`}
        </span>
      </div>

      {/* Timebank gold bar */}
      {timebankCountdown !== undefined && timebankTotalSecs !== undefined && (
        <div className="w-full mt-1 px-1">
          <div className="relative w-full rounded-full overflow-hidden" style={{ height: 4, background: 'rgba(120,70,0,0.4)' }}>
            <div
              className="absolute inset-y-0 left-0 rounded-full"
              style={{
                width: `${(timebankCountdown / timebankTotalSecs) * 100}%`,
                background: 'linear-gradient(90deg, #eab308, #fde047)',
                boxShadow: '0 0 6px rgba(234,179,8,0.9)',
                transition: 'width 1s linear',
              }}
            />
          </div>
          <div className="text-center text-yellow-400 font-bold mt-0.5" style={{ fontSize: 8 }}>⏱ {timebankCountdown}s</div>
        </div>
      )}

      {/* Current bet */}
      {player.currentBet > 0 && (
        <div className="mt-0.5 bg-black/75 border border-yellow-700/40 text-yellow-300 text-[9px] font-bold px-2 py-px rounded-full whitespace-nowrap">
          {player.currentBet.toLocaleString()}
        </div>
      )}

      {/* Status badges row */}
      <div className="flex items-center gap-1 mt-0.5 flex-wrap justify-center">
        {player.isAllIn && (
          <span className="text-[8px] font-black text-white bg-red-600/90 border border-red-400/40 px-1.5 py-px rounded-full">ALL IN</span>
        )}
        {bountyValue !== undefined && bountyValue > 0 && (
          <span className="text-[8px] font-bold text-red-300 bg-red-950/80 border border-red-700/50 rounded-full px-1.5 py-px">💰{bountyValue}</span>
        )}
      </div>

      {/* HUD stats */}
      {!isMe && hudStats && hudStats.handsPlayed > 0 && (
        <div className="flex items-center gap-1 mt-0.5 text-[8px] font-mono">
          <span className="bg-black/60 border border-slate-800 rounded px-1 text-slate-500">{hudStats.handsPlayed}h</span>
          <span className="bg-black/60 border border-slate-800 rounded px-1 text-slate-500">{hudStats.vpip}%</span>
        </div>
      )}
    </div>
  );
});

const ActionBadge = memo(function ActionBadge({ badge }: { badge: { action: string; amount?: number; id: number } }) {
  const { action, amount } = badge;
  let label: string;
  let cls: string;
  switch (action) {
    case 'fold':  label = 'Çekil';                                                         cls = 'bg-red-900    border-red-700    text-red-300';    break;
    case 'check': label = 'Pas';                                                           cls = 'bg-slate-700  border-slate-500  text-slate-300';  break;
    case 'call':  label = amount ? `Gör ${amount.toLocaleString()}`   : 'Gör';           cls = 'bg-green-900  border-green-700  text-green-300';  break;
    case 'raise': label = amount ? `Artır ${amount.toLocaleString()}` : 'Artır';         cls = 'bg-orange-900 border-orange-700 text-orange-300'; break;
    case 'allin': label = amount ? `All In ${amount.toLocaleString()}` : 'ALL IN';        cls = 'bg-purple-900 border-purple-700 text-purple-300'; break;
    default:      label = amount ? `Bet ${amount.toLocaleString()}`   : action;           cls = 'bg-yellow-900 border-yellow-700 text-yellow-300'; break;
  }
  return (
    <div
      className={`action-badge absolute left-1/2 z-10 whitespace-nowrap text-[10px] font-bold px-2 py-0.5 rounded-full border pointer-events-none ${cls}`}
      style={{ top: '-24px' }}
    >
      {label}
    </div>
  );
});

const GhostSeat = memo(function GhostSeat({ onClick }: { onClick?: () => void } = {}) {
  if (onClick) {
    return (
      <button
        onClick={onClick}
        className="group flex flex-col items-center gap-1 cursor-pointer transition-all duration-200"
      >
        <div
          className="w-14 h-14 rounded-full border border-dashed border-green-700/30 group-hover:border-green-500/60 flex items-center justify-center transition-all duration-200 group-hover:bg-green-900/10"
        >
          <span className="text-green-700/40 group-hover:text-green-400/70 text-2xl font-light leading-none transition-colors">+</span>
        </div>
      </button>
    );
  }
  return (
    <div className="pointer-events-none w-14 h-14">
      <div
        className="empty-seat-glow w-full h-full rounded-full border border-slate-600/15"
        style={{ background: 'radial-gradient(circle, rgba(255,255,255,0.015) 0%, transparent 70%)' }}
      />
    </div>
  );
});

// Flying chip coin rendered inside the table container
const ChipFlightEl = memo(function ChipFlightEl({ flight }: { flight: ChipFlight }) {
  const dx = flight.endX - flight.startX;
  const dy = flight.endY - flight.startY;
  return (
    <div
      className="chip-fly"
      style={{
        position: 'absolute',
        left: flight.startX,
        top: flight.startY,
        '--chip-dx': `${dx}px`,
        '--chip-dy': `${dy}px`,
        zIndex: 25,
        pointerEvents: 'none',
        fontSize: '18px',
        lineHeight: 1,
      } as React.CSSProperties}
    >
      🪙
    </div>
  );
});

// ─── main page ────────────────────────────────────────────────────────────────

function GamePageInner() {
  const params = useParams();
  const code = (typeof params.code === 'string' ? params.code : '').toUpperCase();
  const router = useRouter();
  const { user, token, logout, setAuth } = useAuthStore();
  const [lang, setLang] = useLang();

  const socketRef           = useRef<Socket | null>(null);
  const tableRef            = useRef<HTMLDivElement>(null);
  const chatEndRef          = useRef<HTMLDivElement>(null);
  const chatInputRef        = useRef<HTMLInputElement>(null);
  const seatPosMapRef       = useRef<Map<string, [number, number]>>(new Map());
  const lastActionKeyRef    = useRef('');
  const showdownTimers      = useRef<ReturnType<typeof setTimeout>[]>([]);
  const lastHandNumberRef   = useRef<number>(-1);
  const cardFlipTimers      = useRef<ReturnType<typeof setTimeout>[]>([]);
  const prevCardCountRef    = useRef(0);
  const holeFlipTimers      = useRef<ReturnType<typeof setTimeout>[]>([]);
  const animationTimers     = useRef<ReturnType<typeof setTimeout>[]>([]);
  const prevPhaseRef        = useRef('');
  const lastBadgeKeyRef     = useRef('');
  const badgeTimers         = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const [gameState,       setGameState]       = useState<PublicGameState | null>(null);
  const [myCards,         setMyCards]         = useState<Card[]>([]);
  const [showdown,        setShowdown]        = useState<ShowdownDisplay | null>(null);
  const [chipFlights,     setChipFlights]     = useState<ChipFlight[]>([]);
  const [potPulseKey,     setPotPulseKey]     = useState(0);
  const [displayCards,    setDisplayCards]    = useState<DisplayCard[]>([]);
  const [thinkingBotId,   setThinkingBotId]   = useState<string | null>(null);
  const [raiseAmount,     setRaiseAmount]     = useState(0);
  const [selectedPreset,  setSelectedPreset]  = useState<string | null>(null);
  const [error,           setError]           = useState('');
  const [socketStatus,    setSocketStatus]    = useState<'connecting' | 'connected' | 'error'>('connecting');
  const [roomMaxPlayers,  setRoomMaxPlayers]  = useState(0);
  const [holeFlipCount,   setHoleFlipCount]   = useState(2); // 2 = fully revealed; 0/1 = mid-animation
  const [isDealing,       setIsDealing]       = useState(false);
  const [isAnimating,     setIsAnimating]     = useState(false); // blocks actions during community card flips
  const [actionBadges,    setActionBadges]    = useState<Record<string, { action: string; amount?: number; id: number } | undefined>>({});
  const [chatMessages,    setChatMessages]    = useState<ChatMessage[]>([]);
  const [chatInput,       setChatInput]       = useState('');
  const [cmdIdx,          setCmdIdx]          = useState(-1);
  const [chatOpen,        setChatOpen]        = useState(false);
  const [muted,           setMuted]           = useState(false);
  const [soundVolume,     setSoundVolume]     = useState(0.7);
  const [effectsVolume,   setEffectsVolume]   = useState(0.8);
  const [uiVolume,        setUiVolume]        = useState(0.7);
  const [gameSoundsOn,    setGameSoundsOn]    = useState(true);
  const [voiceCuesOn,     setVoiceCuesOn]     = useState(true);
  const [musicOn,         setMusicOn]         = useState(false);
  const [showSoundPanel,  setShowSoundPanel]  = useState(false);
  const [blindCountdown,  setBlindCountdown]  = useState('');
  const [blindUpNotif,    setBlindUpNotif]    = useState<{ level: number; smallBlind: number; bigBlind: number } | null>(null);
  const [elimData,        setElimData]        = useState<{ position: number; totalPlayers: number } | null>(null);
  const [addonAvail,      setAddonAvail]      = useState<{ tournamentId: string; addonChips: number } | null>(null);
  const [addonTaking,     setAddonTaking]     = useState(false);
  const [handShared,      setHandShared]      = useState(false);
  const [tournamentOver,  setTournamentOver]  = useState<{ winner: { username: string }; payouts: { userId: string; amount: number; place: number; username?: string }[] } | null>(null);
  // Prevents server/client HTML mismatch: localStorage is unavailable on the server,
  // so the Zustand store starts with token=null. We show a neutral loading screen
  // until the component mounts and the real auth state is readable.
  const [mounted,         setMounted]         = useState(false);
  const [waitingRoom,     setWaitingRoom]     = useState<Room | null>(null);
  const [buyInModal,      setBuyInModal]      = useState(false);
  const [seatSelectModal, setSeatSelectModal] = useState(false);
  const [selectedSeat,    setSelectedSeat]    = useState<number | null>(null);
  const [buyIn,           setBuyIn]           = useState(0);
  const [sitting,         setSitting]         = useState(false);
  const [sitError,        setSitError]        = useState('');
  const [wLeaving,        setWLeaving]        = useState(false);
  const [addingBot,       setAddingBot]       = useState(false);
  const [bbChoiceModal,   setBBChoiceModal]   = useState(false);
  const [bbChoiceLoading, setBBChoiceLoading] = useState(false);
  const [isSittingOut,    setIsSittingOut]    = useState(false);
  const [sittingOutIds,   setSittingOutIds]   = useState<Set<string>>(new Set());
  const [sitOutLoading,   setSitOutLoading]   = useState(false);
  const [roomId,          setRoomId]          = useState<string | null>(null);
  const [kickingBotId,    setKickingBotId]    = useState<string | null>(null);
  const [raiseInputStr,   setRaiseInputStr]   = useState('');
  const [activePctLabel,  setActivePctLabel]  = useState<string | null>(null);
  const [pendingAction,   setPendingAction]   = useState<'fold' | 'call' | null>(null);
  const [preCheck,        setPreCheck]        = useState(false);
  const [sitOutNextHand,  setSitOutNextHand]  = useState(false);
  const [sitOutAtBB,      setSitOutAtBB]      = useState(false);
  const prevHandNumberRef = useRef<number>(-1);
  const [cardSweeping, setCardSweeping] = useState(false);
  const [showShuffleDeck, setShowShuffleDeck] = useState(false);
  const [dealerBtnPos, setDealerBtnPos] = useState<{ left: string; top: string } | null>(null);
  const [blindFlashIds, setBlindFlashIds] = useState<Set<string>>(new Set());
  const [showChips, setShowChips] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('poker:show-chips') === 'true';
  });
  const prevDealerIndexRef = useRef<number>(-1);

  // Premium animation state
  interface DealFlyItem { id: string; startLeft: number; startTop: number; dx: number; dy: number; rotation: number; delay: number; }
  interface WinParticleItem { id: string; left: number; top: number; wx: number; wy: number; color: string; size: number; delay: number; }
  const [dealFlies, setDealFlies] = useState<DealFlyItem[]>([]);
  const [winParticles, setWinParticles] = useState<WinParticleItem[]>([]);
  const [checkRipples, setCheckRipples] = useState<Array<{ id: number; left: number; top: number }>>([]);
  const [ambientOn, setAmbientOn] = useState(false);
  const [handHistoryOpen, setHandHistoryOpen] = useState(false);
  const [handHistory,     setHandHistory]     = useState<HandHistoryEntry[]>([]);
  const [playerHud,       setPlayerHud]       = useState<Record<string, PlayerHudStats>>({});
  const [ritOffer,        setRitOffer]        = useState<RunItTwiceOffer | null>(null);
  const [ritCountdown,    setRitCountdown]    = useState(10);
  const ritTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [rabbitCards,     setRabbitCards]     = useState<Card[] | null>(null);
  const [rabbitUsed,      setRabbitUsed]      = useState(false);
  const [straddleOn,      setStraddleOn]      = useState(false);
  const [achievementToasts, setAchievementToasts] = useState<{ id: string; type: string }[]>([]);
  const [bountyToasts, setBountyToasts] = useState<{ id: string; eliminatedUsername: string; amount: number }[]>([]);
  const [levelUpToast, setLevelUpToast] = useState<{ level: number; xp: number } | null>(null);
  const [insuranceOffer, setInsuranceOffer] = useState<{ equity: number; premium: number; payout: number; pot: number; timeoutMs: number } | null>(null);
  const [insuranceCountdown, setInsuranceCountdown] = useState(0);
  const insuranceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [mutedUsers, setMutedUsers] = useState<Set<string>>(new Set());
  const [reactionPickerMsgId, setReactionPickerMsgId] = useState<string | null>(null);
  const [playerNotes, setPlayerNotes] = useState<Record<string, string>>({});
  const [notePopup, setNotePopup] = useState<{ username: string; x: number; y: number } | null>(null);
  const [statsPopup, setStatsPopup] = useState<{ userId: string; username: string; avatar: string; isBot: boolean; isMe: boolean; x: number; y: number } | null>(null);
  const noteTextRef = useRef<HTMLTextAreaElement | null>(null);
  const [myTables, setMyTables] = useState<{ code: string; name: string; smallBlind: number; bigBlind: number }[]>([]);
  const [timerPct, setTimerPct] = useState(100);
  const timerRafRef = useRef<number | null>(null);
  const timerStartRef = useRef<number>(0);
  const [themeId, setThemeId] = useState<TableThemeId>('green');
  const [railId, setRailId] = useState<RailStyleId>('gold');
  const [bgId, setBgId] = useState<TableBgId>('dark');
  const [cardFaceStyleId, setCardFaceStyleId] = useState<import('@/lib/cardStyle').CardFaceStyleId>('fourcolor');
  const [cardBackStyleId, setCardBackStyleId] = useState<import('@/lib/cardStyle').CardBackStyleId>('blue');
  const [themeOpen, setThemeOpen] = useState(false);
  const themeRef = useRef<HTMLDivElement | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const [evOpen, setEvOpen] = useState(false);
  const [showStrengthMeter, setShowStrengthMeter] = useState(() => {
    try { return localStorage.getItem('poker-strength-meter') !== 'off'; } catch { return true; }
  });
  const sessionStartRef = useRef<number>(0);
  const sessionStartChipsRef = useRef<number>(0);
  const sessionHandsRef = useRef<number>(0);
  const sessionVpipRef = useRef<number>(0);
  const sessionBiggestPotRef = useRef<number>(0);
  const sessionInitRef = useRef(false);
  const [sessionTick, setSessionTick] = useState(0);
  const chipHistoryRef = useRef<{ t: number; chips: number }[]>([]);
  const [sessionSummary, setSessionSummary] = useState<{ chips: number; startChips: number; hands: number; elapsed: number; biggestPot: number } | null>(null);
  const [sessionGoal, setSessionGoal] = useState<{ type: 'win' | 'stop_loss'; amount: number } | null>(null);
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [goalInput, setGoalInput] = useState('');
  const [floatingReactions, setFloatingReactions] = useState<{ id: string; userId: string; emoji: string }[]>([]);
  const reactionCooldownRef = useRef(0);
  const [waitingListPos, setWaitingListPos] = useState<number | null>(null);
  const [seatAvailablePopup, setSeatAvailablePopup] = useState<{ roomCode: string; expiresAt: number } | null>(null);
  const seatAvailableTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [seatAvailableSecsLeft, setSeatAvailableSecsLeft] = useState(30);
  const [joiningFromWaitList, setJoiningFromWaitList] = useState(false);
  const [timebankActive, setTimebankActive] = useState<{ userId: string; msRemaining: number; countdown: number } | null>(null);
  const timebankIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [showMuckOption, setShowMuckOption] = useState<{
    roomCode: string;
    holeCards: Card[];
    type: 'uncontested' | 'contested';
    timeoutMs: number;
    countdown: number;
  } | null>(null);
  const showMuckTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const prevIsMyTurnRef = useRef(false);

  // Fetches the authoritative chipBalance from DB and updates the auth store.
  // Called after any operation that changes chipBalance (sit, leave, game over).
  const refreshBalance = useCallback(async () => {
    if (!user || !token) return;
    try {
      const { data } = await api.get<{ chipBalance: number }>('/user/stats');
      setAuth({ ...user, chipBalance: data.chipBalance }, token);
    } catch { /* non-fatal */ }
  }, [user, token, setAuth]);

  // ── redirect if no auth ────────────────────────────────────────────────────
  useEffect(() => {
    setMounted(true);
    setMuted(sounds.isMuted);
    setSoundVolume(sounds.volume);
    setEffectsVolume(sounds.effectsVolume);
    setUiVolume(sounds.uiVolume);
    setGameSoundsOn(sounds.gameSoundsOn);
    setVoiceCuesOn(sounds.voiceCuesOn);
    setMusicOn(sounds.musicOn);
    setThemeId(getStoredThemeId());
    setRailId(getStoredRailId());
    setBgId(getStoredBgId());
    setCardFaceStyleId(getStoredFaceStyleId());
    setCardBackStyleId(getStoredBackStyleId());
    document.title = `Masa ${code} | 91 Poker`;
    // Load player notes from localStorage
    try {
      const raw = localStorage.getItem('poker:player-notes');
      if (raw) setPlayerNotes(JSON.parse(raw) as Record<string, string>);
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    if (mounted && !token) router.replace('/login');
  }, [mounted, token, router]);

  useEffect(() => {
    if (!themeOpen) return;
    function handleOutside(e: MouseEvent) {
      if (themeRef.current && !themeRef.current.contains(e.target as Node)) setThemeOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [themeOpen]);

  useEffect(() => {
    if (!statsOpen) return;
    const id = setInterval(() => setSessionTick(n => n + 1), 1000);
    return () => clearInterval(id);
  }, [statsOpen]);

  // ── fetch my other tables for multi-table switcher ────────────────────────
  useEffect(() => {
    if (!token) return;
    const fetchMyTables = () => {
      api.get<{ code: string; name: string; smallBlind: number; bigBlind: number }[]>('/rooms/my-tables')
        .then(({ data }) => setMyTables(data.filter(t => t.code !== code?.toUpperCase())))
        .catch(() => {});
    };
    fetchMyTables();
    const interval = setInterval(fetchMyTables, 10_000);
    return () => clearInterval(interval);
  }, [token, code]);

  // ── fetch room data (maxPlayers for ghost seats; full data when waiting) ────
  useEffect(() => {
    if (!token || !code) return;
    api.get<Room>(`/rooms/${code}`)
      .then(({ data }) => {
        setRoomMaxPlayers(data.maxPlayers);
        setRoomId(data.id);
        if (data.roomPlayers.length >= data.maxPlayers && user) {
          api.get<{ myPosition: number | null }>(`/rooms/${code}/waiting-list`)
            .then(r => { if (r.data.myPosition !== null) setWaitingListPos(r.data.myPosition); })
            .catch(() => {});
        }
      })
      .catch(() => {});
  }, [token, code]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── poll room state while in waiting mode ──────────────────────────────────
  useEffect(() => {
    if (!waitingRoom || gameState) return;
    const id = setInterval(() => {
      api.get<Room>(`/rooms/${code}`)
        .then(({ data }) => {
          setWaitingRoom(data);
          // Game already started but socket event was missed — re-request state
          if (data.status === 'PLAYING' && socketRef.current?.connected) {
            console.log('[poll] room is PLAYING but no gameState — re-joining socket room');
            socketRef.current.emit('game:join', { roomCode: code });
          }
        })
        .catch(() => {});
    }, 3000);
    return () => clearInterval(id);
  }, [!!waitingRoom, !!gameState, code]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── chip flight helper ─────────────────────────────────────────────────────
  const addChipFlights = useCallback((
    fromPct: [number, number],
    toPct: [number, number],
    count: number,
  ) => {
    const rect = tableRef.current?.getBoundingClientRect();
    if (!rect) return;
    const jitter = () => (Math.random() - 0.5) * 14;
    const flights: ChipFlight[] = Array.from({ length: count }, (_, i) => ({
      id: `${Date.now()}-${i}-${Math.random()}`,
      startX: (fromPct[0] / 100) * rect.width  + jitter(),
      startY: (fromPct[1] / 100) * rect.height + jitter(),
      endX:   (toPct[0]  / 100) * rect.width  + jitter(),
      endY:   (toPct[1]  / 100) * rect.height + jitter(),
    }));
    setChipFlights(prev => [...prev, ...flights]);
    setTimeout(() => {
      setChipFlights(prev => prev.filter(f => !flights.some(n => n.id === f.id)));
    }, 950);
  }, []);

  // ── preload sound files on mount ──────────────────────────────────────────
  useEffect(() => { sounds.preload(); }, []);

  // ── socket setup ───────────────────────────────────────────────────────────
  useEffect(() => {
    if (!token || !code) return;

    const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL ?? 'http://localhost:3001';
    const socket = io(backendUrl, {
      auth: { token },
      transports: ['websocket', 'polling'],
      upgrade: true,
      reconnection: true,
      reconnectionAttempts: 5,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setSocketStatus('connected');
      socket.emit('game:join', { roomCode: code });
    });

    socket.on('connect_error', (err) => {
      setSocketStatus('error');
      setError(`Oyun sunucusuna bağlanılamıyor: ${err.message}`);
    });

    socket.on('disconnect', (reason) => {
      if (reason !== 'io client disconnect') setSocketStatus('connecting');
    });

    socket.on('game:state', (state: PublicGameState) => {
      setWaitingRoom(null);
      setThinkingBotId(null);
      if (state.phase === 'PREFLOP' && state.handNumber === 1) void fetchPlayerStats();

      // Bet chip animation: fire when someone calls/bets/raises
      if (state.lastAction) {
        const { userId, action } = state.lastAction;
        const actionKey = `${userId}-${action}-${state.handNumber}-${state.pot}`;
        if (actionKey !== lastActionKeyRef.current) {
          lastActionKeyRef.current = actionKey;
          if (['call', 'bet', 'raise', 'allin'].includes(action)) {
            const pos = seatPosMapRef.current.get(userId);
            if (pos) {
              const { amount } = state.lastAction!;
              const bb = state.bigBlind;
              const bbs = (amount ?? 0) / (bb || 1);
              const chipCount = bbs < 5 ? 1 : bbs < 15 ? 2 : bbs < 40 ? 3 : bbs < 80 ? 4 : 5;
              const flightCount = Math.max(1, Math.min(5, chipCount));
              // slight delay so the seat map is updated from this render first
              const spatPan = pos[0] < 35 ? -0.6 : pos[0] > 65 ? 0.6 : 0;
              setTimeout(() => {
                addChipFlights(pos, [50, 50], flightCount);
                setPotPulseKey(k => k + 1);
                if (action === 'allin') {
                  sounds.allIn();
                  // If this allin results in all active players being allin, play buildup
                  const activePlayers = state.players.filter(p => !p.isFolded);
                  if (activePlayers.length > 1 && activePlayers.every(p => p.isAllIn || p.userId === userId)) {
                    setTimeout(() => sounds.allInBuildup(), 300);
                  }
                } else if (action === 'raise') sounds.raisePan(spatPan);
                else if (action === 'call') sounds.callPan(spatPan);
                else sounds.chipBetPan(chipCount, spatPan);
              }, 60);
            }
          } else if (action === 'check') {
            const checkPos = seatPosMapRef.current.get(state.lastAction!.userId);
            const checkPan = checkPos ? (checkPos[0] < 35 ? -0.6 : checkPos[0] > 65 ? 0.6 : 0) : 0;
            sounds.checkPan(checkPan);
            // Check ripple at player seat
            if (checkPos) {
              const rect = tableRef.current?.getBoundingClientRect();
              if (rect) {
                const ripple = { id: Date.now(), left: (checkPos[0]/100)*rect.width, top: (checkPos[1]/100)*rect.height };
                setCheckRipples(prev => [...prev, ripple]);
                setTimeout(() => setCheckRipples(prev => prev.filter(r => r.id !== ripple.id)), 750);
              }
            }
          } else if (action === 'fold') {
            const foldPos = seatPosMapRef.current.get(state.lastAction!.userId);
            const foldPan = foldPos ? (foldPos[0] < 35 ? -0.6 : foldPos[0] > 65 ? 0.6 : 0) : 0;
            sounds.foldPan(foldPan);
          }
        }
      }
      setGameState(state);

      // Clear timebank display when the player who was using it has acted
      setTimebankActive(prev => {
        if (!prev) return null;
        const stillTheirTurn = state.players[state.currentPlayerIndex]?.userId === prev.userId;
        if (!stillTheirTurn) { clearInterval(timebankIntervalRef.current!); return null; }
        return prev;
      });

      // ── Session tracking ─────────────────────────────────────────────────
      {
        const me = state.players.find(p => p.userId === user?.id);
        if (me && !sessionInitRef.current) {
          sessionInitRef.current = true;
          sessionStartRef.current = Date.now();
          sessionStartChipsRef.current = me.chips;
          chipHistoryRef.current = [{ t: Date.now(), chips: me.chips }];
          // Load goal from localStorage
          try {
            const saved = localStorage.getItem('poker-session-goal');
            if (saved) setSessionGoal(JSON.parse(saved) as { type: 'win' | 'stop_loss'; amount: number });
          } catch { /* ignore */ }
        }
        if (me && state.pot > sessionBiggestPotRef.current) {
          sessionBiggestPotRef.current = state.pot;
        }
        // Track chip history (at most 1 snapshot per 10s)
        if (me && chipHistoryRef.current.length > 0) {
          const last = chipHistoryRef.current[chipHistoryRef.current.length - 1];
          if (Date.now() - last.t > 10000 || last.chips !== me.chips) {
            chipHistoryRef.current = [...chipHistoryRef.current, { t: Date.now(), chips: me.chips }].slice(-100);
          }
        }
      }

      // ── New hand ─────────────────────────────────────────────────────────
      if (state.phase === 'PREFLOP' && state.handNumber !== lastHandNumberRef.current) {
        lastHandNumberRef.current = state.handNumber;
        if (sessionInitRef.current) {
          sessionHandsRef.current += 1;
          setSessionTick(n => n + 1);
        }
        setShowdown(null);
        setMyCards([]);
        setRabbitCards(null);
        setRabbitUsed(false);
        if (timebankIntervalRef.current) clearInterval(timebankIntervalRef.current);
        setTimebankActive(null);
        // Clear any lingering community-card animation block from the previous hand
        animationTimers.current.forEach(clearTimeout);
        animationTimers.current = [];
        setIsAnimating(false);
        // Clear all action badges
        lastBadgeKeyRef.current = '';
        setActionBadges({});
        badgeTimers.current.forEach(t => clearTimeout(t));
        badgeTimers.current = new Map();
        // Shuffle sound + visual deck animation
        sounds.newHandShuffle();
        setShowShuffleDeck(true);
        setTimeout(() => setShowShuffleDeck(false), 700);

        // Deal fly animation — cards fly from deck (top-center) to each seat
        setTimeout(() => {
          const rect = tableRef.current?.getBoundingClientRect();
          if (!rect) return;
          const deckLeft = rect.width * 0.50;
          const deckTop  = rect.height * 0.08;
          const numC = isOmaha ? 4 : 2;
          const flies: DealFlyItem[] = [];
          let delay = 0;
          for (let round = 0; round < numC; round++) {
            seatPosMapRef.current.forEach((pos, _uid) => {
              const endLeft = (pos[0] / 100) * rect.width;
              const endTop  = (pos[1] / 100) * rect.height;
              const rot = pos[0] < 35 ? -8 : pos[0] > 65 ? 8 : 0;
              flies.push({ id: `df-${Date.now()}-${round}-${delay}`, startLeft: deckLeft, startTop: deckTop, dx: endLeft - deckLeft, dy: endTop - deckTop, rotation: rot, delay });
              delay += 70;
            });
            delay += 80;
          }
          setDealFlies(flies);
          setTimeout(() => setDealFlies([]), delay + 550);
        }, 0);

        // Hole-card flip sequence — 2 cards for Hold'em, 4 for Omaha
        const isOmaha = state.gameType === 'omaha';
        setHoleFlipCount(0);
        setIsDealing(true);
        holeFlipTimers.current.forEach(clearTimeout);
        holeFlipTimers.current = isOmaha ? [
          setTimeout(() => { setHoleFlipCount(1); sounds.dealCard(); }, 700),
          setTimeout(() => { setHoleFlipCount(2); sounds.dealCard(); }, 1100),
          setTimeout(() => { setHoleFlipCount(3); sounds.dealCard(); }, 1500),
          setTimeout(() => { setHoleFlipCount(4); sounds.dealCard(); }, 1900),
          setTimeout(() => setIsDealing(false), 2300),
        ] : [
          setTimeout(() => { setHoleFlipCount(1); sounds.dealCard(); }, 800),
          setTimeout(() => { setHoleFlipCount(2); sounds.dealCard(); }, 1300),
          setTimeout(() => setIsDealing(false), 1700),
        ];
        prevPhaseRef.current = state.phase;
        return; // skip phase-transition check below for new hands
      }

      // ── Community-card phase transition blocking ──────────────────────────
      if (state.phase !== prevPhaseRef.current && prevPhaseRef.current !== '') {
        const delay =
          state.phase === 'FLOP'                          ? 3000 :
          state.phase === 'TURN' || state.phase === 'RIVER' ? 2200 : 0;
        if (delay > 0) {
          setIsAnimating(true);
          animationTimers.current.forEach(clearTimeout);
          animationTimers.current = [setTimeout(() => setIsAnimating(false), delay)];
        }
      }
      prevPhaseRef.current = state.phase;

      // ── Action badge ──────────────────────────────────────────────────────
      if (state.lastAction) {
        const { userId, action, amount } = state.lastAction;
        const badgeKey = `${state.handNumber}-${userId}-${action}-${state.pot}`;
        if (badgeKey !== lastBadgeKeyRef.current) {
          lastBadgeKeyRef.current = badgeKey;
          const id = Date.now();
          setActionBadges(prev => ({ ...prev, [userId]: { action, amount, id } }));
          const existing = badgeTimers.current.get(userId);
          if (existing) clearTimeout(existing);
          badgeTimers.current.set(userId, setTimeout(() => {
            setActionBadges(prev => { const next = { ...prev }; delete next[userId]; return next; });
          }, 2400));
        }
      }
    });

    socket.on('game:bot-thinking', ({ userId }: { userId: string }) => {
      setThinkingBotId(userId);
    });

    socket.on('game:private-cards', ({ holeCards }: { holeCards: Card[] }) => {
      setMyCards(holeCards);
    });

    socket.on('game:showdown', (data: ShowdownData) => {
      // Clear any existing showdown timers from a previous hand
      showdownTimers.current.forEach(clearTimeout);
      showdownTimers.current = [];

      const revealedCards: Record<string, Card[]> = {};
      data.players.forEach(p => { revealedCards[p.userId] = p.holeCards; });

      setShowdown({ winners: data.winners, revealedCards, countdown: 3, chipsFlashing: false, runItTwice: data.runItTwice, board1: data.board1, board2: data.board2 });
      setRitOffer(null);
      if (ritTimerRef.current) clearInterval(ritTimerRef.current);

      // Big pot tension sound (>50BB)
      const totalBB = data.winners.reduce((s, w) => s + w.amount, 0) / (gameState?.bigBlind ?? 10);
      if (totalBB > 50) setTimeout(() => sounds.bigPotTension(), 50);

      // Fire chips from center pot → winner seat(s) after a short pause
      showdownTimers.current.push(
        setTimeout(() => {
          data.winners.forEach(winner => {
            const pos = seatPosMapRef.current.get(winner.userId);
            if (pos) addChipFlights([50, 50], pos, 4);
          });
          // Winner sound selection: local winner gets fanfare, others get chip sound
          const isLocalWinner = data.winners.some(w => w.userId === (user?.id ?? ''));
          const allInAtShowdown = data.players.some(p => p.isAllIn);
          if (isLocalWinner && allInAtShowdown) sounds.suckOutWin();
          else if (isLocalWinner) sounds.winner();
          else if (!isLocalWinner && allInAtShowdown && data.players.find(p => p.userId === user?.id)?.isAllIn) sounds.badBeat();
          else sounds.chipWin();
        }, 350),
      );

      // Gold winner particles from winner seat(s)
      showdownTimers.current.push(
        setTimeout(() => {
          const rect = tableRef.current?.getBoundingClientRect();
          if (!rect) return;
          data.winners.forEach(winner => {
            const pos = seatPosMapRef.current.get(winner.userId);
            if (!pos) return;
            const cx = (pos[0] / 100) * rect.width;
            const cy = (pos[1] / 100) * rect.height;
            const particles: WinParticleItem[] = Array.from({ length: 22 }, (_, i) => {
              const angle = (i / 22) * Math.PI * 2;
              const r = 55 + Math.random() * 75;
              return {
                id: `wp-${Date.now()}-${winner.userId}-${i}`,
                left: cx, top: cy,
                wx: Math.cos(angle) * r, wy: Math.sin(angle) * r,
                color: i % 3 === 0 ? '#fbbf24' : i % 3 === 1 ? '#fde68a' : '#f59e0b',
                size: 6 + Math.random() * 8,
                delay: i * 28,
              };
            });
            setWinParticles(prev => [...prev, ...particles]);
            setTimeout(() => setWinParticles(prev => prev.filter(p => !particles.some(n => n.id === p.id))), 1200);
          });
        }, 800),
      );

      // Flash chip counts when chips arrive (~800ms)
      showdownTimers.current.push(
        setTimeout(() => {
          setShowdown(s => s ? { ...s, chipsFlashing: true } : s);
        }, 850),
      );

      // Countdown: 3 → 2 → 1 (play tick on each number)
      sounds.countdown();
      showdownTimers.current.push(setTimeout(() => { setShowdown(s => s ? { ...s, countdown: 2 } : s); sounds.countdown(); }, 1100));
      showdownTimers.current.push(setTimeout(() => { setShowdown(s => s ? { ...s, countdown: 1 } : s); sounds.countdown(); }, 2100));

      // Refresh HUD stats after hand ends
      void fetchPlayerStats();

      // Auto-advance to next hand
      showdownTimers.current.push(
        setTimeout(() => {
          socketRef.current?.emit('game:next-hand', { roomCode: code });
        }, 3300),
      );
    });

    socket.on('straddle:toggled', ({ enabled }: { enabled: boolean }) => {
      setStraddleOn(enabled);
    });

    socket.on('achievement:unlocked', ({ types }: { types: string[] }) => {
      const newToasts = types.map(type => ({ id: `${type}-${Date.now()}`, type }));
      setAchievementToasts(prev => [...prev, ...newToasts]);
      sounds.achievementUnlock();
      newToasts.forEach(t => {
        setTimeout(() => {
          setAchievementToasts(prev => prev.filter(x => x.id !== t.id));
        }, 4000);
      });
    });

    socket.on('bounty:won', (data: { eliminatedUsername: string; amount: number }) => {
      const id = `bounty-${Date.now()}`;
      setBountyToasts(prev => [...prev, { id, ...data }]);
      setTimeout(() => setBountyToasts(prev => prev.filter(x => x.id !== id)), 5000);
    });

    socket.on('level:up', (data: { level: number; xp: number }) => {
      setLevelUpToast(data);
      setTimeout(() => setLevelUpToast(null), 5000);
    });

    socket.on('insurance:offer', (data: { equity: number; premium: number; payout: number; pot: number; timeoutMs: number }) => {
      setInsuranceOffer(data);
      setInsuranceCountdown(Math.ceil(data.timeoutMs / 1000));
      if (insuranceTimerRef.current) clearInterval(insuranceTimerRef.current);
      insuranceTimerRef.current = setInterval(() => {
        setInsuranceCountdown(c => {
          if (c <= 1) {
            if (insuranceTimerRef.current) clearInterval(insuranceTimerRef.current);
            setInsuranceOffer(null);
            return 0;
          }
          return c - 1;
        });
      }, 1000);
    });

    socket.on('insurance:accepted', () => { /* premium already deducted server-side */ });
    socket.on('insurance:payout', (data: { amount: number }) => {
      const id = `ins-${Date.now()}`;
      setBountyToasts(prev => [...prev, { id, eliminatedUsername: '', amount: data.amount }]);
      setTimeout(() => setBountyToasts(prev => prev.filter(x => x.id !== id)), 5000);
    });

    socket.on('rabbit:result', (data: { communityCards?: Card[]; revealedCards?: Card[]; error?: string }) => {
      if (data.error || !data.revealedCards) return;
      setRabbitCards(data.revealedCards);
    });

    socket.on('run-it-twice:offer', (data: RunItTwiceOffer) => {
      setRitOffer({ ...data, responded: false });
      setRitCountdown(Math.ceil((data.timeoutMs ?? 10000) / 1000));
      if (ritTimerRef.current) clearInterval(ritTimerRef.current);
      ritTimerRef.current = setInterval(() => {
        setRitCountdown(c => {
          if (c <= 1) {
            if (ritTimerRef.current) clearInterval(ritTimerRef.current);
            setRitOffer(null);
            return 0;
          }
          return c - 1;
        });
      }, 1000);
    });

    socket.on('game:not-found', () => {
      api.get<Room>(`/rooms/${code}`)
        .then(({ data }) => setWaitingRoom(data))
        .catch(() => {});
    });

    socket.on('game:over', () => {
      void refreshBalance(); // syncChipBalances ran server-side — pull updated chipBalance
      // Show session summary before redirecting
      const currentState = chipHistoryRef.current;
      const lastChips = currentState.length > 0 ? currentState[currentState.length - 1].chips : sessionStartChipsRef.current;
      setSessionSummary({
        chips: lastChips,
        startChips: sessionStartChipsRef.current,
        hands: sessionHandsRef.current,
        elapsed: sessionStartRef.current > 0 ? Math.floor((Date.now() - sessionStartRef.current) / 1000) : 0,
        biggestPot: sessionBiggestPotRef.current,
      });
      setTimeout(() => router.push('/lobby'), 8000);
    });

    socket.on('tournament:eliminated', (data: { position: number; totalPlayers: number }) => {
      setElimData(data);
      sounds.tournamentElimination();
    });

    socket.on('tournament:over', (data: { winner: { userId: string; username: string }; payouts: { userId: string; amount: number; place: number }[] }) => {
      // Enrich payouts with usernames from current game state
      setGameState(gs => {
        if (gs) {
          const enriched = data.payouts.map(p => ({
            ...p,
            username: gs.players.find(pl => pl.userId === p.userId)?.username ?? p.userId,
          }));
          setTournamentOver({ winner: data.winner, payouts: enriched });
        } else {
          setTournamentOver({ winner: data.winner, payouts: data.payouts });
        }
        return gs;
      });
      void refreshBalance();
      setTimeout(() => router.push('/lobby'), 10000);
    });

    socket.on('tournament:blind-up', (data: { level: number; smallBlind: number; bigBlind: number }) => {
      setBlindUpNotif(data);
      setTimeout(() => setBlindUpNotif(null), 5000);
    });

    socket.on('tournament:addon-available', (data: { tournamentId: string; addonChips: number }) => {
      setAddonAvail(data);
    });

    socket.on('game:error', ({ message }: { message: string }) => {
      setError(message);
      setTimeout(() => setError(''), 3000);
    });

    socket.on('chat:history', (history: Omit<ChatMessage, 'id'>[]) => {
      setChatMessages(history.map((msg, i) => ({ ...msg, id: `hist-${i}` })));
    });

    socket.on('chat:message', (msg: Omit<ChatMessage, 'id'>) => {
      setChatMessages(prev => [
        ...prev,
        { ...msg, id: `${Date.now()}-${Math.random()}` },
      ].slice(-50));
    });

    socket.on('chat:private', (msg: Omit<ChatMessage, 'id'>) => {
      setChatMessages(prev => [
        ...prev,
        { ...msg, id: `dm-${Date.now()}-${Math.random()}`, isDM: true },
      ].slice(-50));
      setChatOpen(true);
    });

    socket.on('sit-out:init', ({ sittingOutIds: ids }: { sittingOutIds: string[] }) => {
      const idSet = new Set(ids);
      setSittingOutIds(idSet);
      if (user && idSet.has(user.id)) setIsSittingOut(true);
    });

    socket.on('sit-out:changed', ({ userId, isSittingOut: so }: { userId: string; isSittingOut: boolean }) => {
      setSittingOutIds(prev => {
        const next = new Set(prev);
        if (so) next.add(userId); else next.delete(userId);
        return next;
      });
      if (user && userId === user.id) setIsSittingOut(so);
    });

    socket.on('game:reaction', ({ userId, emoji }: { userId: string; emoji: string }) => {
      const id = `${Date.now()}-${Math.random()}`;
      setFloatingReactions(prev => [...prev, { id, userId, emoji }]);
      setTimeout(() => setFloatingReactions(prev => prev.filter(r => r.id !== id)), 2000);
    });

    socket.on('waiting-list:seat-available', (data: { roomCode: string; expiresAt: number }) => {
      setSeatAvailablePopup(data);
      setSeatAvailableSecsLeft(Math.ceil((data.expiresAt - Date.now()) / 1000));
    });

    socket.on('timebank:activated', (data: { userId: string; msRemaining: number }) => {
      if (timebankIntervalRef.current) clearInterval(timebankIntervalRef.current);
      const secs = Math.ceil(data.msRemaining / 1000);
      setTimebankActive({ userId: data.userId, msRemaining: data.msRemaining, countdown: secs });
      timebankIntervalRef.current = setInterval(() => {
        setTimebankActive(prev => {
          if (!prev) { clearInterval(timebankIntervalRef.current!); return null; }
          if (prev.countdown <= 1) { clearInterval(timebankIntervalRef.current!); return null; }
          return { ...prev, countdown: prev.countdown - 1 };
        });
      }, 1000);
    });

    socket.on('showdown:show-option', (data: { roomCode: string; holeCards: Card[]; type: 'uncontested' | 'contested'; timeoutMs: number }) => {
      if (showMuckTimerRef.current) clearInterval(showMuckTimerRef.current);
      setShowMuckOption({ ...data, countdown: Math.ceil(data.timeoutMs / 1000) });
      showMuckTimerRef.current = setInterval(() => {
        setShowMuckOption(prev => {
          if (!prev) { clearInterval(showMuckTimerRef.current!); return null; }
          if (prev.countdown <= 1) { clearInterval(showMuckTimerRef.current!); return null; }
          return { ...prev, countdown: prev.countdown - 1 };
        });
      }, 1000);
    });

    socket.on('showdown:card-reveal', (data: { userId: string; holeCards: Card[]; mucked: boolean }) => {
      setShowdown(s => s ? { ...s, revealedCards: { ...s.revealedCards, [data.userId]: data.holeCards } } : s);
    });

    return () => {
      socket.disconnect();
      showdownTimers.current.forEach(clearTimeout);
      cardFlipTimers.current.forEach(clearTimeout);
      holeFlipTimers.current.forEach(clearTimeout);
      animationTimers.current.forEach(clearTimeout);
      badgeTimers.current.forEach(t => clearTimeout(t));
    };
  }, [token, code, router, addChipFlights]);

  // ── raise amount defaults ──────────────────────────────────────────────────
  useEffect(() => {
    if (!gameState || !user) return;
    const myPlayer = gameState.players.find(p => p.userId === user.id);
    if (!myPlayer) return;
    const minTarget = gameState.currentBet + gameState.minRaise;
    const maxTarget = myPlayer.chips + myPlayer.currentBet;
    const initial = Math.min(minTarget, maxTarget);
    setRaiseAmount(initial);
    setRaiseInputStr(formatBB(initial, gameState.bigBlind));
    setSelectedPreset(null);
  }, [gameState?.currentBet, gameState?.minRaise, user]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── seat-available countdown ──────────────────────────────────────────────
  useEffect(() => {
    if (!seatAvailablePopup) {
      if (seatAvailableTimerRef.current) clearInterval(seatAvailableTimerRef.current);
      return;
    }
    seatAvailableTimerRef.current = setInterval(() => {
      const secsLeft = Math.ceil((seatAvailablePopup.expiresAt - Date.now()) / 1000);
      if (secsLeft <= 0) {
        setSeatAvailablePopup(null);
        clearInterval(seatAvailableTimerRef.current!);
      } else {
        setSeatAvailableSecsLeft(secsLeft);
      }
    }, 500);
    return () => { if (seatAvailableTimerRef.current) clearInterval(seatAvailableTimerRef.current); };
  }, [seatAvailablePopup]);

  // ── auto-fire pending pre-action when it becomes our turn ─────────────────
  useEffect(() => {
    if (!gameState || !user || !pendingAction) return;
    const myIdx = gameState.players.findIndex(p => p.userId === user.id);
    const nowMyTurn = myIdx >= 0 && gameState.currentPlayerIndex === myIdx && gameState.phase !== 'SHOWDOWN';
    if (!nowMyTurn) return;
    const action = pendingAction;
    setPendingAction(null);
    sendAction(action);
  }, [gameState?.currentPlayerIndex, gameState?.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── auto-check pre-action ─────────────────────────────────────────────────
  useEffect(() => {
    if (!gameState || !user || !preCheck) return;
    const myIdx = gameState.players.findIndex(p => p.userId === user.id);
    const nowMyTurn = myIdx >= 0 && gameState.currentPlayerIndex === myIdx && gameState.phase !== 'SHOWDOWN';
    if (!nowMyTurn) return;
    const me = gameState.players[myIdx];
    if (!me || me.currentBet !== gameState.currentBet) { setPreCheck(false); return; } // bet changed — cancel
    setPreCheck(false);
    sendAction('check');
  }, [gameState?.currentPlayerIndex, gameState?.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── sit-out next hand / sit-out at BB ─────────────────────────────────────
  useEffect(() => {
    if (!gameState || !user) return;
    const hn = gameState.handNumber;
    if (prevHandNumberRef.current === -1) { prevHandNumberRef.current = hn; return; }
    if (hn !== prevHandNumberRef.current) {
      prevHandNumberRef.current = hn;
      // Trigger card sweep animation briefly at start of new hand
      setCardSweeping(true);
      setTimeout(() => setCardSweeping(false), 500);
      if (sitOutNextHand) {
        setSitOutNextHand(false);
        void api.patch(`/rooms/${code}/sit-out`, { sittingOut: true });
        return;
      }
    }
    // BB sit-out: when it's my turn and I'm the BB (position just posted)
    if (sitOutAtBB && gameState.phase === 'PREFLOP') {
      const myIdx = gameState.players.findIndex(p => p.userId === user.id);
      const me = gameState.players[myIdx];
      const dealerIdx = gameState.dealerIndex;
      const activePlayers = gameState.players.filter(p => p.isActive);
      const bbIdx = (dealerIdx + 2) % activePlayers.length; // crude BB position
      if (myIdx === bbIdx && me && gameState.currentPlayerIndex !== myIdx) {
        setSitOutAtBB(false);
        void api.patch(`/rooms/${code}/sit-out`, { sittingOut: true });
      }
    }
  }, [gameState?.handNumber, gameState?.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── community card flip animation ─────────────────────────────────────────
  useEffect(() => {
    if (!gameState) return;

    const hand  = gameState.handNumber;
    const count = gameState.communityCards.length;

    // New hand — reset the display and all pending timers
    if (hand !== lastHandNumberRef.current || count === 0) {
      if (count === 0) {
        cardFlipTimers.current.forEach(clearTimeout);
        cardFlipTimers.current = [];
        prevCardCountRef.current = 0;
        setDisplayCards([]);
      }
      return;
    }

    const prevCount = prevCardCountRef.current;
    if (count <= prevCount) return;                     // no new cards

    prevCardCountRef.current = count;
    const newCards = gameState.communityCards.slice(prevCount);

    // Show new cards face-down immediately
    setDisplayCards(prev => [
      ...prev,
      ...newCards.map(card => ({ card, flipped: false })),
    ]);

    // Flip each card: 1s pause, then 300ms stagger for flop, 400ms for turn/river
    const isFlop = newCards.length === 3;
    const flipStagger = isFlop ? 300 : 400;
    cardFlipTimers.current.forEach(clearTimeout);
    cardFlipTimers.current = newCards.map((_, i) =>
      setTimeout(() => {
        setDisplayCards(prev =>
          prev.map((dc, idx) =>
            idx === prevCount + i ? { ...dc, flipped: true } : dc
          )
        );
        // River card: play dramatic sound if all-in situation
        const isRiver = gameState?.phase === 'RIVER';
        const hasAllIn = gameState?.players.some(p => p.isAllIn && !p.isFolded);
        if (isRiver && hasAllIn && i === 0) sounds.riverDramatic();
        else sounds.flipCard();
      }, 1000 + i * flipStagger)
    );
  }, [gameState?.communityCards.length, gameState?.handNumber]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── your-turn sound + per-second timer warning ticks ────────────────────
  const turnWarnTimerRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    if (!gameState || !user) return;
    const myIdx = gameState.players.findIndex(p => p.userId === user.id);
    const nowMyTurn = myIdx >= 0 && gameState.currentPlayerIndex === myIdx && gameState.phase !== 'SHOWDOWN';
    const speedTimeouts: Record<string, number> = { normal: 30_000, fast: 15_000, turbo: 8_000 };
    const totalMs = speedTimeouts[gameState.speed ?? 'normal'] ?? 30_000;
    if (nowMyTurn && !prevIsMyTurnRef.current) {
      sounds.yourTurn();
      turnWarnTimerRef.current.forEach(clearTimeout);
      turnWarnTimerRef.current = [];
      // Schedule one tick per second for last 5 seconds
      for (let s = 5; s >= 1; s--) {
        const delay = totalMs - s * 1000;
        if (delay > 0) {
          turnWarnTimerRef.current.push(setTimeout(() => sounds.timerWarning(), delay));
        }
      }
      // Schedule faster critical ticks for last 2 seconds (every 500ms)
      for (let i = 0; i < 4; i++) {
        const delay = totalMs - 2000 + i * 500;
        if (delay > 0) {
          turnWarnTimerRef.current.push(setTimeout(() => sounds.timerCritical(), delay));
        }
      }
    }
    if (!nowMyTurn) {
      turnWarnTimerRef.current.forEach(clearTimeout);
      turnWarnTimerRef.current = [];
    }
    prevIsMyTurnRef.current = nowMyTurn;
  }, [gameState?.currentPlayerIndex, gameState?.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── animated countdown timer bar ─────────────────────────────────────────
  useEffect(() => {
    if (!gameState || !user) return;
    const myIdx = gameState.players.findIndex(p => p.userId === user.id);
    const nowMyTurn = myIdx >= 0 && gameState.currentPlayerIndex === myIdx && gameState.phase !== 'SHOWDOWN';
    if (timerRafRef.current) cancelAnimationFrame(timerRafRef.current);
    if (!nowMyTurn) { setTimerPct(100); return; }
    const speedMs: Record<string, number> = { normal: 30_000, fast: 15_000, turbo: 8_000 };
    const totalMs = speedMs[gameState.speed ?? 'normal'] ?? 30_000;
    timerStartRef.current = performance.now();
    function tick() {
      const elapsed = performance.now() - timerStartRef.current;
      const pct = Math.max(0, 100 - (elapsed / totalMs) * 100);
      setTimerPct(pct);
      if (pct > 0) timerRafRef.current = requestAnimationFrame(tick);
    }
    timerRafRef.current = requestAnimationFrame(tick);
    return () => { if (timerRafRef.current) cancelAnimationFrame(timerRafRef.current); };
  }, [gameState?.currentPlayerIndex, gameState?.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── show/muck handlers ────────────────────────────────────────────────────
  const handleShowReveal = useCallback((cardIndex?: number) => {
    if (showMuckTimerRef.current) clearInterval(showMuckTimerRef.current);
    socketRef.current?.emit('showdown:reveal', { roomCode: code, cardIndex });
    setShowMuckOption(null);
  }, [code]);

  const handleShowMuck = useCallback(() => {
    if (showMuckTimerRef.current) clearInterval(showMuckTimerRef.current);
    socketRef.current?.emit('showdown:muck', { roomCode: code });
    setShowMuckOption(null);
  }, [code]);

  // ── actions ────────────────────────────────────────────────────────────────
  const sendAction = useCallback((action: string, amount?: number) => {
    socketRef.current?.emit('game:action', { roomCode: code, action, amount });
  }, [code]);

  const sendRebuy = useCallback(() => {
    socketRef.current?.emit('game:rebuy', { roomCode: code });
  }, [code]);

  const sendChat = useCallback((message: string) => {
    const msg = message.trim();
    if (!msg) return;
    socketRef.current?.emit('chat:message', { roomCode: code, message: msg });
  }, [code]);

  const SLASH_COMMANDS = [
    { cmd: '/gg',    icon: '👏', desc: 'Good game!' },
    { cmd: '/nh',    icon: '🎉', desc: 'Nice hand!' },
    { cmd: '/fold',  icon: '🃏', desc: 'Fold mesajı gönder' },
    { cmd: '/allin', icon: '💥', desc: 'All-in mesajı gönder' },
    { cmd: '/flip',  icon: '🪙', desc: 'Yazı-tura at' },
    { cmd: '/stats', icon: '📊', desc: 'Mevcut istatistikleri gör' },
    { cmd: '/dm',    icon: '💬', desc: '/dm @kullanici mesaj — özel mesaj' },
  ];

  const cmdSuggestions = chatInput.startsWith('/')
    ? SLASH_COMMANDS.filter(c => c.cmd.startsWith(chatInput.toLowerCase()))
    : [];

  function handleChatSubmit(raw: string) {
    const msg = raw.trim();
    if (!msg) return;
    setCmdIdx(-1);
    if (msg === '/gg')    { sendChat('GG 👏'); setChatInput(''); return; }
    if (msg === '/nh')    { sendChat('NH 🎉'); setChatInput(''); return; }
    if (msg === '/fold')  { sendChat('Bu elimi geçiyorum 🃏'); setChatInput(''); return; }
    if (msg === '/allin') { sendChat('ALL IN! 💥'); setChatInput(''); return; }
    if (msg === '/flip')  {
      const result = Math.random() < 0.5 ? 'Yazı! 🔵' : 'Tura! 🟡';
      sendChat(`/flip → ${result}`); setChatInput(''); return;
    }
    if (msg === '/stats') {
      const hud = playerHud[user?.id ?? ''];
      const stack = gameState?.players.find(p => p.userId === user?.id)?.chips ?? 0;
      const statsMsg = hud
        ? `📊 Stack: ${stack.toLocaleString()} 🪙 | VPIP: ${hud.vpip}% | ${hud.handsPlayed} el`
        : `📊 Stack: ${stack.toLocaleString()} 🪙`;
      setChatMessages(prev => [...prev, { id: `local-${Date.now()}`, username: 'System', message: statsMsg, timestamp: new Date().toTimeString().slice(0, 5), isSystem: true }]);
      setChatInput(''); return;
    }
    sendChat(msg);
    setChatInput('');
  }

  function handleChatKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (cmdSuggestions.length > 0) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setCmdIdx(i => Math.min(i + 1, cmdSuggestions.length - 1)); return; }
      if (e.key === 'ArrowUp')   { e.preventDefault(); setCmdIdx(i => Math.max(i - 1, 0)); return; }
      if (e.key === 'Tab' && cmdIdx >= 0) { e.preventDefault(); setChatInput(cmdSuggestions[cmdIdx].cmd); setCmdIdx(-1); return; }
      if (e.key === 'Enter' && cmdIdx >= 0) { e.preventDefault(); handleChatSubmit(cmdSuggestions[cmdIdx].cmd); return; }
    }
    if (e.key === 'Escape') { setCmdIdx(-1); setChatInput(''); return; }
    if (e.key === 'Enter') handleChatSubmit(chatInput);
  }

  // ── waiting-room REST actions ──────────────────────────────────────────────
  async function handleSitDown() {
    setSitting(true); setSitError('');
    try {
      const { data } = await api.post<Room & { midGame?: boolean }>(`/rooms/${code}/sit`, { buyIn, ...(selectedSeat !== null ? { seatNumber: selectedSeat } : {}) });
      setBuyInModal(false);
      void refreshBalance(); // buy-in deducted from chipBalance
      if (data.midGame) {
        // Joined a game in progress — ask BB preference
        setBBChoiceModal(true);
      } else if (data.status !== 'PLAYING') {
        setWaitingRoom(data);
      }
      // If status PLAYING and not midGame → game:state fires via socket and clears waitingRoom
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setSitError(msg ?? 'Oturulamadı');
    } finally { setSitting(false); }
  }

  async function handleBBChoice(choice: 'wait' | 'post') {
    setBBChoiceLoading(true);
    try {
      await api.post(`/rooms/${code}/bb-choice`, { choice });
      setBBChoiceModal(false);
      // game:state fires from socket → frontend switches to game view automatically
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg ?? 'Seçim yapılamadı');
      setTimeout(() => setError(''), 3000);
      setBBChoiceModal(false);
    } finally { setBBChoiceLoading(false); }
  }

  async function handleLeaveWaiting() {
    setWLeaving(true);
    try {
      await api.post(`/rooms/${code}/leave`);
      void refreshBalance(); // chips returned to chipBalance
      const { data } = await api.get<Room>(`/rooms/${code}`);
      setWaitingRoom(data);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      alert(msg ?? 'Failed to leave seat');
    } finally { setWLeaving(false); }
  }

  async function handleAddBot() {
    setAddingBot(true);
    try {
      const { data } = await api.post<Room>(`/rooms/${code}/add-bot`);
      if (data.status !== 'PLAYING') setWaitingRoom(data);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      alert(msg ?? 'Failed to add bot');
    } finally { setAddingBot(false); }
  }

  async function handleKickBot(userId: string) {
    const effectiveRoomId = waitingRoom?.id ?? roomId;
    console.log('[kick-bot] click — userId:', userId, 'roomId:', effectiveRoomId);
    if (!effectiveRoomId || kickingBotId) {
      console.warn('[kick-bot] aborted — effectiveRoomId:', effectiveRoomId, 'kickingBotId:', kickingBotId);
      return;
    }
    setKickingBotId(userId);
    try {
      await api.delete(`/rooms/${effectiveRoomId}/kick-bot/${userId}`);
      // Refresh waiting room so the bot disappears from the seat immediately
      if (waitingRoom) {
        const { data } = await api.get<Room>(`/rooms/${code}`);
        if (data.status !== 'PLAYING') setWaitingRoom(data);
      }
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg ?? 'Bot kaldırılamadı');
      setTimeout(() => setError(''), 3000);
    } finally {
      setKickingBotId(null);
    }
  }

  async function fetchHandHistory() {
    try {
      const { data } = await api.get<HandHistoryEntry[]>(`/rooms/${code}/hand-history`);
      setHandHistory(data);
    } catch { /* ignore */ }
  }

  async function fetchPlayerStats() {
    try {
      const { data } = await api.get<PlayerHudStats[]>(`/rooms/${code}/player-stats`);
      const map: Record<string, PlayerHudStats> = {};
      for (const s of data) map[s.userId] = s;
      setPlayerHud(map);
    } catch { /* ignore */ }
  }

  function openNotePopup(username: string, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setNotePopup({ username, x: e.clientX, y: e.clientY });
    setTimeout(() => noteTextRef.current?.focus(), 50);
  }

  function saveNote(username: string, text: string) {
    const updated = { ...playerNotes, [username]: text };
    if (!text.trim()) delete updated[username];
    setPlayerNotes(updated);
    try { localStorage.setItem('poker:player-notes', JSON.stringify(updated)); } catch { /* ignore */ }
    setNotePopup(null);
  }

  function handleRabbitHunt() {
    if (rabbitUsed) return;
    setRabbitUsed(true);
    socketRef.current?.emit('rabbit:hunt', { roomCode: code });
  }

  function handleInsuranceRespond(accept: boolean) {
    if (!insuranceOffer) return;
    setInsuranceOffer(null);
    if (insuranceTimerRef.current) clearInterval(insuranceTimerRef.current);
    socketRef.current?.emit('insurance:respond', { roomCode: code, accept });
  }

  function handleRitRespond(accept: boolean) {
    if (!ritOffer || ritOffer.responded) return;
    setRitOffer(o => o ? { ...o, responded: true } : null);
    if (ritTimerRef.current) clearInterval(ritTimerRef.current);
    socketRef.current?.emit('run-it-twice:respond', { roomCode: code, accept });
    setTimeout(() => setRitOffer(null), 1500);
  }

  async function handleToggleSitOut() {
    setSitOutLoading(true);
    try {
      await api.patch(`/rooms/${code}/sit-out`, { sittingOut: !isSittingOut });
      // sit-out:changed socket event updates local state
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg ?? 'Sit-out değiştirilemedi');
      setTimeout(() => setError(''), 3000);
    } finally {
      setSitOutLoading(false);
    }
  }

  // ── chat auto-scroll ───────────────────────────────────────────────────────
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  // ── tournament blind level countdown ──────────────────────────────────────
  useEffect(() => {
    if (!gameState?.tournamentId || !gameState.tournamentStart) return;
    function update() {
      const elapsed = Date.now() - gameState!.tournamentStart!;
      const levelIdx = Math.min(Math.floor(elapsed / BLIND_LEVEL_DURATION_MS), TOURNAMENT_BLIND_LEVELS.length - 1);
      const isLastLevel = levelIdx >= TOURNAMENT_BLIND_LEVELS.length - 1;
      if (isLastLevel) { setBlindCountdown(''); return; }
      const msUntilNext = BLIND_LEVEL_DURATION_MS - (elapsed % BLIND_LEVEL_DURATION_MS);
      const m = Math.floor(msUntilNext / 60000);
      const s = Math.floor((msUntilNext % 60000) / 1000);
      setBlindCountdown(`${m}:${String(s).padStart(2, '0')}`);
    }
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [gameState?.tournamentId, gameState?.tournamentStart]);

  const theme = TABLE_THEMES.find(t => t.id === themeId) ?? TABLE_THEMES[0];
  const rail = RAIL_STYLES.find(r => r.id === railId) ?? RAIL_STYLES[0];
  const tableBg = TABLE_BACKGROUNDS.find(b => b.id === bgId) ?? TABLE_BACKGROUNDS[0];
  const cardFaceStyle = CARD_FACE_STYLES.find(s => s.id === cardFaceStyleId) ?? CARD_FACE_STYLES[1];
  const cardBackStyle = CARD_BACK_STYLES.find(s => s.id === cardBackStyleId) ?? CARD_BACK_STYLES[0];

  // ── loading / error states ─────────────────────────────────────────────────
  // Before mount: both server and client render the same neutral screen so
  // React can hydrate without a mismatch, then re-render with real auth state.
  if (!mounted || !token) {
    return (
      <div className="min-h-screen game-bg flex items-center justify-center">
        <p className="text-slate-500 text-sm animate-pulse">Loading…</p>
      </div>
    );
  }

  if (socketStatus === 'error') {
    return (
      <div className="min-h-screen game-bg flex flex-col items-center justify-center gap-3">
        <p className="text-red-400 text-sm">{error || 'Bağlantı hatası'}</p>
        <button onClick={() => router.push('/lobby')} className="text-green-500 hover:text-green-400 text-sm transition-colors">
          ← Back to lobby
        </button>
      </div>
    );
  }

  // ── Waiting-room mode: socket connected, no active game yet ───────────────
  if (socketStatus === 'connected' && waitingRoom && !gameState) {
    const isAdmin      = user?.isAdmin === true;
    const seatedPlayer = waitingRoom.roomPlayers.find(p => p.user.id === (user?.id ?? '')) ?? null;
    const isSeated     = seatedPlayer !== null;
    const playerCount  = waitingRoom.roomPlayers.length;
    const isFull       = playerCount >= waitingRoom.maxPlayers;
    const minBuyIn     = waitingRoom.bigBlind * 20;
    const maxBuyIn     = waitingRoom.bigBlind * 100;
    const myChips      = user?.chipBalance ?? 0;
    const wSeatMap     = new Map<number, Room['roomPlayers'][number]>();
    for (const p of waitingRoom.roomPlayers) wSeatMap.set(p.seatNumber, p);
    const wPositions   = getGGPokerPositions(waitingRoom.maxPlayers);

    function openBuyIn() {
      const def = Math.min(Math.max(waitingRoom!.bigBlind * 40, minBuyIn), Math.min(maxBuyIn, myChips));
      setBuyIn(def); setSitError(''); setSelectedSeat(null); setSeatSelectModal(true);
    }

    return (
      <div className="game-page overflow-hidden game-bg game-table-touch flex flex-col select-none">

        {/* Header */}
        <header className="flex-none safe-top game-header-mobile bg-black/60 border-b border-white/5 backdrop-blur-sm px-3 sm:px-4 py-2 flex items-center justify-between text-sm">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button onClick={() => router.push('/lobby')} className="text-slate-500 hover:text-slate-300 shrink-0">←</button>
            <span className="text-white font-semibold truncate max-w-32 sm:max-w-none">{waitingRoom.name}</span>
            <span
              className="text-[11px] font-bold px-2.5 py-0.5 rounded-full shrink-0 border"
              style={{
                background: 'linear-gradient(135deg, rgba(212,168,40,0.18) 0%, rgba(180,120,10,0.12) 100%)',
                borderColor: 'rgba(212,168,40,0.35)',
                color: '#e8c050',
              }}
            >
              Bekliyor
            </span>
            <span className="text-slate-500 text-xs hidden sm:inline">
              {waitingRoom.smallBlind}/{waitingRoom.bigBlind} blind · {playerCount}/{waitingRoom.maxPlayers} oyuncu
            </span>
          </div>
          <div className="flex items-center gap-3">
            {user && (
              <div className="flex items-center gap-1.5 bg-[#101e13] border border-[#1a3320] rounded-lg px-2 py-1">
                <span className="text-yellow-500">🪙</span>
                <span className="text-yellow-400 font-semibold">{user.chipBalance.toLocaleString()}</span>
              </div>
            )}
            <button className="sm:hidden text-slate-400 hover:text-slate-200 text-lg leading-none" onClick={() => setChatOpen(o => !o)}>💬</button>
            <button onClick={() => setMuted(sounds.toggleMute())} className="text-slate-400 hover:text-slate-200 text-lg leading-none">
              {muted ? '🔇' : '🔊'}
            </button>
            <button onClick={() => { logout(); router.push('/login'); }} className="text-slate-500 hover:text-slate-300">Çıkış</button>
          </div>
        </header>

        {/* Table */}
        <div className="flex-1 min-h-0 relative overflow-hidden">
          <div className="absolute inset-0 flex items-center justify-center p-2 sm:p-4">
            <div className="relative w-full max-w-240" style={{ aspectRatio: '7/4', maxHeight: '100%' }}>
              {/* Table outer shadow */}
              <div className="absolute left-[3%] right-[3%] top-[2%] bottom-[2%] rounded-[50%]"
                style={{ background: 'linear-gradient(145deg, #4a2810 0%, #2a1608 50%, #3e2210 100%)', boxShadow: '0 0 100px rgba(0,0,0,0.95), 0 10px 60px rgba(0,0,0,0.8)' }} />
              {/* Gold brass rim */}
              <div className="absolute left-[4%] right-[4%] top-[3%] bottom-[3%] rounded-[50%]"
                style={{ background: 'linear-gradient(150deg, #e8c84a 0%, #c9922a 18%, #f5d860 35%, #b87010 55%, #e8c030 72%, #c08020 88%, #a06010 100%)', boxShadow: '0 0 22px rgba(212,168,40,0.35), inset 0 1px 0 rgba(255,255,255,0.22), inset 0 -1px 0 rgba(0,0,0,0.35)' }} />
              {/* Inner dark cushion edge */}
              <div className="absolute left-[5.5%] right-[5.5%] top-[4.5%] bottom-[4.5%] rounded-[50%]"
                style={{ background: 'linear-gradient(145deg, #3a1e08 0%, #1e0e04 55%, #2e1808 100%)' }} />
              {/* Felt */}
              <div className="absolute left-[6.5%] right-[6.5%] top-[5.5%] bottom-[5.5%] rounded-[50%]"
                style={{ background: theme.felt, boxShadow: theme.feltShadow }} />

              {/* Center label */}
              <div className="absolute left-[6.5%] right-[6.5%] top-[5.5%] bottom-[5.5%] rounded-[50%] flex flex-col items-center justify-center gap-1 pointer-events-none">
                <span className="text-[10px] sm:text-xs text-green-900/60 font-medium tracking-widest uppercase select-none">
                  {waitingRoom.gameType === 'omaha' ? 'Pot Limit Omaha' : "Texas Hold'em"}
                </span>
                <div className="flex items-center gap-2 text-sm select-none">
                  <span className="text-slate-700">♠</span><span className="text-red-900/70">♥</span>
                  <span className="text-red-900/70">♦</span><span className="text-slate-700">♣</span>
                </div>
                <span className="text-[10px] text-green-900/50 font-mono select-none">{waitingRoom.smallBlind}/{waitingRoom.bigBlind}</span>
              </div>

              {/* Seats */}
              {wPositions.map(([left, top]: [number, number], idx: number) => {
                const seatNum = idx + 1;
                const player  = wSeatMap.get(seatNum) ?? null;
                const isMe    = player?.user.id === (user?.id ?? '');
                const isWBot  = player?.user.username.startsWith('Bot_') ?? false;
                return (
                  <div key={seatNum} className="absolute" style={{ left: `${left}%`, top: `${top}%`, transform: 'translate(-50%, -50%)' }}>
                    {player ? (
                      <div className={`relative flex flex-col items-center gap-1 origin-center ${isMe ? 'scale-[0.9] sm:scale-110' : 'scale-75 sm:scale-90'}`}>
                        {isWBot && (
                          <button
                            onClick={() => void handleKickBot(player.user.id)}
                            disabled={kickingBotId === player.user.id}
                            className="absolute z-20 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-red-700 border border-red-500 text-white hover:bg-red-600 transition-colors shadow leading-none disabled:opacity-50"
                            style={{ top: '-14px', left: '50%', transform: 'translateX(-50%)', whiteSpace: 'nowrap' }}
                          >
                            ✕ Kick
                          </button>
                        )}
                        <div
                          className="relative w-13 h-13 rounded-full flex items-center justify-center text-2xl"
                          style={{
                            background: 'radial-gradient(circle at 38% 32%, #1e293b 0%, #0d1520 100%)',
                            border: `2px solid ${isMe ? '#3b82f6' : '#334155'}`,
                            boxShadow: isMe ? '0 0 12px 3px rgba(59,130,246,0.3)' : 'none',
                          }}
                        >
                          {player.user.avatar ?? '🦁'}
                          {player.isSittingOut && (
                            <span className="absolute top-0 right-0 bg-amber-500 rounded-full w-4 h-4 flex items-center justify-center text-[8px] leading-none z-10">⏸</span>
                          )}
                        </div>
                        <div className={`rounded-full px-2 py-0.5 text-[9px] font-semibold max-w-[72px] truncate text-center border ${isMe ? 'bg-blue-900/70 text-blue-100 border-blue-700/40' : 'bg-black/55 text-slate-200 border-white/10'}`}>
                          {player.user.username}
                        </div>
                        <div className="flex items-center gap-0.5 text-[9px]">
                          <span className="text-yellow-500">🪙</span>
                          <span className="text-yellow-400 font-bold">{formatBB(player.chips, waitingRoom.bigBlind)} BB</span>
                        </div>
                      </div>
                    ) : (
                      <div className="scale-75 sm:scale-100 origin-center">
                        <GhostSeat onClick={!isSeated && !isFull ? openBuyIn : undefined} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bottom status */}
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 z-10">
            {isSeated ? (
              <>
                <p className="text-slate-400 text-xs whitespace-nowrap">
                  {playerCount >= 2 ? 'Oyun başlıyor…' : 'Başlamak için 1 oyuncu daha bekleniyor…'}
                </p>
                <div className="flex gap-2">
                  {isAdmin && !isFull && (
                    <button onClick={handleAddBot} disabled={addingBot}
                      className="px-4 py-2 rounded-xl text-sm font-semibold border border-amber-800/50 text-amber-400 hover:bg-amber-950/30 transition-colors disabled:opacity-50">
                      {addingBot ? 'Ekleniyor…' : 'Bot Ekle'}
                    </button>
                  )}
                  <button onClick={handleLeaveWaiting} disabled={wLeaving}
                    className="px-5 py-2 rounded-xl text-sm font-semibold border border-red-900/50 text-red-400 hover:bg-red-950/30 transition-colors disabled:opacity-50">
                    {wLeaving ? 'Ayrılınıyor…' : 'Ayrıl'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="text-slate-600 text-xs whitespace-nowrap">
                  {isFull
                    ? `Masa dolu (${playerCount}/${waitingRoom.maxPlayers})`
                    : playerCount > 0 ? `${playerCount} oyuncu oturdu — katılmak için boş bir koltuk seçin` : 'Oturmak için boş bir koltuk seçin'}
                </p>
                {isFull && (
                  waitingListPos !== null ? (
                    <div className="flex flex-col items-center gap-1">
                      <p className="text-amber-400 text-xs font-semibold">⏳ Bekleme listesi #{waitingListPos}</p>
                      <button
                        onClick={async () => {
                          try { await api.delete(`/rooms/${code.toUpperCase()}/waiting-list`); setWaitingListPos(null); }
                          catch { /* ignore */ }
                        }}
                        className="text-slate-500 hover:text-red-400 text-xs underline transition-colors"
                      >Listeden Çıkar</button>
                    </div>
                  ) : (
                    <button
                      onClick={async () => {
                        try {
                          const { data } = await api.post<{ position: number }>(`/rooms/${code.toUpperCase()}/waiting-list`);
                          setWaitingListPos(data.position);
                        } catch { /* ignore */ }
                      }}
                      className="px-5 py-2 rounded-xl text-sm font-semibold border border-amber-800/50 text-amber-400 hover:bg-amber-950/30 transition-colors"
                    >⏳ Bekleme Listesine Gir</button>
                  )
                )}
                {isAdmin && !isFull && (
                  <button onClick={handleAddBot} disabled={addingBot}
                    className="px-4 py-2 rounded-xl text-sm font-semibold border border-amber-800/50 text-amber-400 hover:bg-amber-950/30 transition-colors disabled:opacity-50">
                    {addingBot ? 'Adding…' : '+ Add Bot'}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Chat panel */}
        <div className={['fixed z-30 left-2 bottom-20 w-72 flex flex-col', 'bg-[#0d1a10]/97 backdrop-blur-md border border-[#1a3320] rounded-2xl shadow-2xl', 'transition-all duration-300', chatOpen ? 'opacity-100 translate-x-0' : 'opacity-0 -translate-x-[calc(100%+20px)] pointer-events-none'].join(' ')} style={{ maxHeight: 'calc(100vh - 140px)' }}>
          <div className="flex-none flex items-center justify-between px-3 py-2 border-b border-[#1a3320]">
            <span className="text-slate-300 text-xs font-semibold tracking-wide uppercase">Sohbet</span>
            <button className="text-slate-500 hover:text-slate-300 text-sm" onClick={() => setChatOpen(false)}>✕</button>
          </div>
          <div className="flex-1 overflow-y-auto px-2 py-2 space-y-1 min-h-0">
            {chatMessages.map(msg => msg.isSystem ? (
              <div key={msg.id} className="flex items-center justify-center py-1 my-0.5">
                <span className="text-slate-500 italic text-[10px] text-center">{msg.message}</span>
              </div>
            ) : (
              <div key={msg.id} className="text-[11px] leading-snug wrap-break-word">
                <span className={`font-bold ${chatColorFor(msg.username, user?.username)}`}>{msg.username}</span>
                <span className="text-slate-600 ml-1 text-[9px]">{msg.timestamp}</span>
                <span className="text-slate-300 ml-1">{msg.message}</span>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>
          {!!showdown && (
            <div className="flex-none flex gap-1.5 px-2 py-1.5 border-t border-[#1a3320]">
              {['GG', 'NH', 'gg wp', '😎'].map(q => (
                <button key={q} onClick={() => sendChat(q)} className="flex-1 bg-slate-800/60 hover:bg-slate-700/60 text-slate-300 text-[10px] font-semibold rounded-md py-1 transition-colors border border-slate-700/40">{q}</button>
              ))}
            </div>
          )}
          <div className="flex-none flex justify-around px-2 py-1.5 border-t border-[#1a3320]">
            {['👍', '❤️', '😂', '😮', '😢', '😡'].map(emoji => (
              <button key={emoji} onClick={() => sendChat(emoji)} className="text-base hover:scale-125 active:scale-95 transition-transform">{emoji}</button>
            ))}
          </div>
          <div className="flex-none px-2 pb-2 pt-1 relative">
            {cmdSuggestions.length > 0 && (
              <div className="absolute bottom-full left-2 right-2 mb-1 bg-[#0d1a10] border border-[#1a3320] rounded-lg overflow-hidden z-10 shadow-xl">
                {cmdSuggestions.map((c, i) => (
                  <button key={c.cmd} onMouseDown={() => { setChatInput(c.cmd); setCmdIdx(-1); }}
                    className={['w-full px-3 py-1.5 text-left flex items-center gap-2 text-xs transition-colors', i === cmdIdx ? 'bg-green-800/40 text-white' : 'hover:bg-white/5 text-slate-300'].join(' ')}>
                    <span>{c.icon}</span>
                    <span className="font-mono text-green-400">{c.cmd}</span>
                    <span className="text-slate-500 text-[10px]">{c.desc}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="flex gap-1.5">
              <input ref={chatInputRef} value={chatInput}
                onChange={e => { setChatInput(e.target.value); setCmdIdx(-1); }}
                onKeyDown={handleChatKeyDown}
                placeholder="Mesaj yaz... (/ komutlar)" maxLength={200}
                className="flex-1 min-w-0 bg-[#101e13] border border-[#1a3320] focus:border-[#2a5a30] rounded-lg px-2 py-1.5 text-[11px] text-slate-200 placeholder-slate-600 outline-none transition-colors" />
              <button onClick={() => handleChatSubmit(chatInput)}
                className="flex-none bg-green-800 hover:bg-green-700 text-white text-sm font-bold px-2.5 rounded-lg transition-colors">↑</button>
            </div>
          </div>
        </div>

        {/* Buy-in modal */}
        {buyInModal && (
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50"
            onClick={e => { if (e.target === e.currentTarget) setBuyInModal(false); }}>
            <div className="bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-6 w-full max-w-sm shadow-2xl">
              <div className="flex items-center justify-between mb-5">
                <h3 className="text-white font-bold text-lg">
                  Giriş Ücreti {selectedSeat ? <span className="text-emerald-400 text-sm font-normal">· Koltuk {selectedSeat}</span> : ''}
                </h3>
                <button onClick={() => setBuyInModal(false)} className="text-slate-500 hover:text-slate-300 text-xl leading-none">✕</button>
              </div>
              {sitError && <div className="bg-red-950/60 border border-red-800/50 text-red-300 text-sm rounded-lg px-4 py-3 mb-4">{sitError}</div>}
              <div className="space-y-4">
                <div className="flex justify-between text-xs text-slate-500">
                  <span>Min: 🪙 {minBuyIn.toLocaleString()} (20× BB)</span>
                  <span>Max: 🪙 {maxBuyIn.toLocaleString()} (100× BB)</span>
                </div>
                <input type="range" min={minBuyIn} max={Math.min(maxBuyIn, myChips)} step={waitingRoom.bigBlind}
                  value={buyIn} onChange={e => setBuyIn(+e.target.value)}
                  className="w-full accent-green-500" disabled={myChips < minBuyIn} />
                <div className="text-center">
                  <span className="text-3xl font-bold text-yellow-400">🪙 {buyIn.toLocaleString()}</span>
                  <p className="text-slate-500 text-xs mt-1">Kalan: 🪙 {(myChips - buyIn).toLocaleString()}</p>
                </div>
                {myChips < minBuyIn ? (
                  <div className="bg-red-950/40 border border-red-900/50 rounded-lg px-4 py-3 text-red-400 text-sm text-center">
                    Yetersiz çip. En az {minBuyIn.toLocaleString()} çip gerekli.
                  </div>
                ) : (
                  <button onClick={handleSitDown}
                    disabled={sitting || buyIn < minBuyIn || buyIn > maxBuyIn || buyIn > myChips}
                    className="w-full bg-green-700 hover:bg-green-600 disabled:bg-green-900/40 disabled:cursor-not-allowed text-white font-bold py-3 rounded-xl transition-colors">
                    {sitting ? 'Oturuluyor…' : `🪙 ${buyIn.toLocaleString()} ile Otur`}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (!gameState) {
    return (
      <div className="min-h-screen game-bg flex items-center justify-center">
        <p className="text-slate-500 text-sm animate-pulse">
          {socketStatus === 'connecting' ? 'Oyun sunucusuna bağlanılıyor…' : 'Oyun yükleniyor…'}
        </p>
      </div>
    );
  }

  // ── derived state ──────────────────────────────────────────────────────────
  const isAdmin = user?.isAdmin === true;
  const myPlayerIndex = gameState.players.findIndex(p => p.userId === (user?.id ?? ''));
  const myPlayer = myPlayerIndex >= 0 ? gameState.players[myPlayerIndex] : null;
  const isMyTurn = myPlayerIndex >= 0
    && gameState.currentPlayerIndex === myPlayerIndex
    && gameState.phase !== 'SHOWDOWN';

  // seatNumbers are 1-indexed. We rotate so the local player always sits at
  // display position 0 (bottom-center). Empty seats become ghost slots.
  const maxPlayers = roomMaxPlayers || gameState.players.length;
  const seatPositions = getGGPokerPositions(maxPlayers);
  const myOffset = myPlayer?.seatNumber ?? 1;  // 1-indexed

  const seatSlots = Array.from({ length: maxPlayers }, (_, i) => {
    const seatNumber = ((myOffset - 1 + i) % maxPlayers) + 1;
    const player = gameState.players.find(p => p.seatNumber === seatNumber) ?? null;
    return { displayPos: i, seatNumber, player };
  });

  const dealerPlayer = gameState.players[gameState.dealerIndex];
  const dealerDisplayPos = dealerPlayer
    ? ((dealerPlayer.seatNumber - myOffset + maxPlayers) % maxPlayers)
    : -1;

  // SB / BB player IDs (derived from dealer index)
  const numP = gameState.players.length;
  const sbPlayer = numP >= 2 ? gameState.players[numP === 2 ? gameState.dealerIndex : (gameState.dealerIndex + 1) % numP] : null;
  const bbPlayer = numP >= 2 ? gameState.players[(gameState.dealerIndex + (numP === 2 ? 1 : 2)) % numP] : null;

  // Hero position name and M-ratio
  const heroPositionName = myPlayerIndex >= 0 ? getPositionName(myPlayerIndex, gameState.dealerIndex, numP) : '';
  const heroMRatio = gameState.tournamentId && myPlayer
    ? myPlayer.chips / (gameState.smallBlind + gameState.bigBlind)
    : undefined;

  // Keep seat position map in sync (used by chip animations)
  const newMap = new Map<string, [number, number]>();
  seatSlots.forEach(({ player, displayPos }) => {
    if (player) newMap.set(player.userId, seatPositions[displayPos]);
  });
  seatPosMapRef.current = newMap;

  // Update floating dealer button position (CSS transition does the slide)
  if (dealerDisplayPos >= 0 && dealerDisplayPos < seatPositions.length) {
    const [dl, dt] = seatPositions[dealerDisplayPos];
    const newDealerPos = { left: `${dl}%`, top: `${dt}%` };
    if (!dealerBtnPos || dealerBtnPos.left !== newDealerPos.left || dealerBtnPos.top !== newDealerPos.top) {
      setTimeout(() => setDealerBtnPos(newDealerPos), 0);
    }
  }

  // Blind posting: chip fly from SB/BB to center on new hand (PREFLOP, hand changed)
  if (gameState.phase === 'PREFLOP' && gameState.handNumber !== prevDealerIndexRef.current) {
    prevDealerIndexRef.current = gameState.handNumber;
    if (sbPlayer) {
      const pos = seatPosMapRef.current.get(sbPlayer.userId);
      if (pos) {
        setTimeout(() => {
          addChipFlights(pos, [50, 50], 1);
          setBlindFlashIds(prev => { const n = new Set(prev); n.add(sbPlayer.userId); return n; });
          setTimeout(() => setBlindFlashIds(prev => { const n = new Set(prev); n.delete(sbPlayer.userId); return n; }), 600);
        }, 300);
      }
    }
    if (bbPlayer) {
      const pos = seatPosMapRef.current.get(bbPlayer.userId);
      if (pos) {
        setTimeout(() => {
          addChipFlights(pos, [50, 50], 2);
          setBlindFlashIds(prev => { const n = new Set(prev); n.add(bbPlayer.userId); return n; });
          setTimeout(() => setBlindFlashIds(prev => { const n = new Set(prev); n.delete(bbPlayer.userId); return n; }), 600);
        }, 600);
      }
    }
  }

  const canCheck = myPlayer && myPlayer.currentBet === gameState.currentBet;
  const callAmount = myPlayer ? gameState.currentBet - myPlayer.currentBet : 0;
  const minRaiseTarget = gameState.currentBet + gameState.minRaise;
  const isOmahaTable = gameState.gameType === 'omaha';
  // Pot-limit cap: currentBet + (pot + callAmount). Applies only to Omaha.
  const callAmountForPL = myPlayer ? gameState.currentBet - myPlayer.currentBet : 0;
  const potAfterCall = gameState.pot + callAmountForPL;
  const potLimitMax = gameState.currentBet + potAfterCall;
  const rawMaxRaise = myPlayer ? myPlayer.chips + myPlayer.currentBet : 0;
  const maxRaiseTarget = isOmahaTable ? Math.min(rawMaxRaise, potLimitMax) : rawMaxRaise;
  const canRaise = myPlayer && myPlayer.chips > 0 && maxRaiseTarget > gameState.currentBet;

  const winnerIds = new Set(showdown?.winners.map(w => w.userId) ?? []);
  const isShowdownActive = !!showdown;

  // First winner for the announcement text in the table center
  const firstWinner = showdown?.winners[0];

  const showActionPanel = isMyTurn && !!myPlayer && !myPlayer.isFolded && !myPlayer.isAllIn && !isShowdownActive && !isDealing && !isAnimating && !isSittingOut;
  const showPreActionPanel = !isMyTurn && !!myPlayer && !myPlayer.isFolded && !myPlayer.isAllIn && !isShowdownActive && !isSittingOut;
  const preActionHasBet = showPreActionPanel && gameState.currentBet > (myPlayer?.currentBet ?? 0);

  // Pot odds calculation (shown when there's a bet to call)
  const totalPot = gameState.pot + gameState.players.reduce((s, p) => s + p.currentBet, 0);
  const potOddsRatio = callAmount > 0 ? totalPot / callAmount : 0;
  const requiredEquityPct = callAmount > 0 ? Math.round((callAmount / (totalPot + callAmount)) * 100) : 0;
  const showPotOdds = showActionPanel && callAmount > 0;

  return (
    <div className="game-page overflow-hidden game-bg game-table-touch flex flex-col select-none" style={{ background: tableBg.background }}>

      {/* ── Header ──────────────────────────────────────────────────────────── */}
      <header className="flex-none safe-top game-header-mobile bg-black/70 border-b border-white/5 backdrop-blur-sm px-2 sm:px-4 py-1.5 grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-sm">

        {/* Left group: back + room code + speed */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={() => router.push(`/room/${code}`)}
            className="flex items-center justify-center w-7 h-7 rounded-full bg-white/5 hover:bg-white/10 text-slate-400 hover:text-slate-200 transition-colors shrink-0 text-sm"
            title="Geri"
          >
            ←
          </button>
          <div className="hidden sm:flex flex-col">
            <span className="text-white font-bold text-xs leading-none">{code}</span>
            <span className="text-slate-600 text-[9px] leading-none mt-0.5">#{gameState.handNumber}</span>
          </div>
          {gameState.speed && gameState.speed !== 'normal' && (
            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full text-amber-300 border border-amber-800/50 bg-amber-950/40 shrink-0 hidden sm:block">
              {gameState.speed === 'fast' ? '⚡ Fast' : '🚀 Turbo'}
            </span>
          )}
        </div>

        {/* Center group: street label */}
        <div className="flex items-center gap-2 shrink-0">
          <span
            className="text-[12px] font-black px-3 py-1 rounded-full border shrink-0 tracking-wider uppercase"
            style={{
              background: 'linear-gradient(135deg, rgba(212,168,40,0.2) 0%, rgba(180,120,10,0.15) 100%)',
              borderColor: 'rgba(212,168,40,0.4)',
              color: '#f5d060',
              textShadow: '0 0 12px rgba(212,168,40,0.4)',
            }}
          >
            {PHASE_LABEL[gameState.phase] ?? gameState.phase}
          </span>
          <span className="text-slate-600 text-[10px] hidden sm:block">{gameState.smallBlind}/{gameState.bigBlind}</span>
        </div>

        {/* Right group: chips + settings */}
        <div className="flex items-center gap-1.5 justify-end">
          {myPlayer && (
            <div className="flex items-center gap-1.5 bg-yellow-950/60 border border-yellow-700/40 rounded-full px-2.5 py-1">
              <span className="text-yellow-500 text-xs">🪙</span>
              <span className="text-yellow-300 font-bold text-xs">{myPlayer.chips.toLocaleString()}</span>
            </div>
          )}
          {/* History */}
          <button
            onClick={() => { setHandHistoryOpen(o => !o); if (!handHistoryOpen) void fetchHandHistory(); }}
            title="El Geçmişi"
            className="w-7 h-7 items-center justify-center rounded-full bg-white/5 hover:bg-white/10 text-slate-400 hover:text-slate-200 transition-colors hidden sm:flex"
          >
            📋
          </button>
          {/* Stats */}
          <button
            onClick={() => setStatsOpen(o => !o)}
            title="Seans"
            className={`w-7 h-7 flex items-center justify-center rounded-full transition-colors ${statsOpen ? 'bg-emerald-800/60 text-emerald-300' : 'bg-white/5 hover:bg-white/10 text-slate-400 hover:text-slate-200'}`}
          >
            📊
          </button>
          {/* EV Calculator */}
          <button
            onClick={() => setEvOpen(o => !o)}
            title="EV"
            className={`w-7 h-7 flex items-center justify-center rounded-full text-[10px] font-bold transition-colors ${evOpen ? 'bg-purple-800/60 text-purple-300' : 'bg-white/5 hover:bg-white/10 text-slate-500 hover:text-slate-300'}`}
          >
            EV
          </button>
          {/* Language toggle */}
          <button
            onClick={() => setLang(lang === 'tr' ? 'en' : 'tr')}
            className="w-7 h-7 flex items-center justify-center rounded-full bg-white/5 hover:bg-white/10 text-sm transition-colors"
            title={lang === 'tr' ? 'English' : 'Türkçe'}
          >
            {lang === 'tr' ? '🇬🇧' : '🇹🇷'}
          </button>
          {/* Settings gear — houses theme + mute + exit */}
          <div className="relative" ref={themeRef}>
            <button
              onClick={() => setThemeOpen(o => !o)}
              title="Ayarlar"
              className={`w-7 h-7 flex items-center justify-center rounded-full transition-colors ${themeOpen ? 'bg-white/15 text-slate-200' : 'bg-white/5 hover:bg-white/10 text-slate-400 hover:text-slate-200'}`}
            >
              ⚙️
            </button>
            {themeOpen && (
              <div
                className="absolute right-0 top-8 w-52 rounded-2xl shadow-2xl z-50 overflow-hidden border border-white/8"
                style={{ background: 'rgba(6,10,20,0.96)', backdropFilter: 'blur(16px)' }}
              >
                <div className="px-3 pt-3 pb-1 space-y-3 max-h-[70vh] overflow-y-auto">
                  {/* Felt color */}
                  <div>
                    <p className="text-slate-600 text-[9px] font-semibold uppercase tracking-widest mb-2">Masa Zemin</p>
                    <div className="grid grid-cols-3 gap-1">
                      {TABLE_THEMES.map(t => (
                        <button
                          key={t.id}
                          onClick={() => { storeThemeId(t.id); setThemeId(t.id); }}
                          className="flex flex-col items-center gap-1 p-1.5 rounded-lg text-[10px] transition-colors"
                          style={{
                            background: themeId === t.id ? 'rgba(255,255,255,0.1)' : 'transparent',
                            border: `1px solid ${themeId === t.id ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.05)'}`,
                            color: themeId === t.id ? '#fff' : '#94a3b8',
                          }}
                        >
                          <span className="w-8 h-5 rounded shrink-0 border border-white/15" style={{ background: t.felt }} />
                          <span className="truncate text-center leading-tight">{t.name.split(' ').slice(-1)[0]}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Rail / border */}
                  <div>
                    <p className="text-slate-600 text-[9px] font-semibold uppercase tracking-widest mb-2">Tahta Bordürü</p>
                    <div className="grid grid-cols-2 gap-1">
                      {RAIL_STYLES.map(r => (
                        <button
                          key={r.id}
                          onClick={() => { storeRailId(r.id); setRailId(r.id); }}
                          className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[10px] transition-colors text-left"
                          style={{
                            background: railId === r.id ? 'rgba(255,255,255,0.1)' : 'transparent',
                            border: `1px solid ${railId === r.id ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.05)'}`,
                            color: railId === r.id ? '#fff' : '#94a3b8',
                          }}
                        >
                          <span className="w-5 h-3 rounded shrink-0 border border-white/10" style={{ background: r.gradient }} />
                          <span>{r.name}</span>
                          {railId === r.id && <span className="ml-auto text-emerald-400 text-[9px]">✓</span>}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Background */}
                  <div>
                    <p className="text-slate-600 text-[9px] font-semibold uppercase tracking-widest mb-2">Arka Plan</p>
                    <div className="grid grid-cols-3 gap-1">
                      {TABLE_BACKGROUNDS.map(b => (
                        <button
                          key={b.id}
                          onClick={() => { storeBgId(b.id); setBgId(b.id); }}
                          className="flex flex-col items-center gap-1 p-1.5 rounded-lg text-[10px] transition-colors"
                          style={{
                            background: bgId === b.id ? 'rgba(255,255,255,0.1)' : 'transparent',
                            border: `1px solid ${bgId === b.id ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.05)'}`,
                            color: bgId === b.id ? '#fff' : '#94a3b8',
                          }}
                        >
                          <span className="w-8 h-5 rounded border border-white/10" style={{ background: b.background }} />
                          <span>{b.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Card face style */}
                  <div>
                    <p className="text-slate-600 text-[9px] font-semibold uppercase tracking-widest mb-2">Kart Yüzü</p>
                    {/* 2-color / 4-color primary toggle */}
                    <div className="flex gap-1 mb-2">
                      {(['classic', 'fourcolor'] as const).map(id => {
                        const s = CARD_FACE_STYLES.find(x => x.id === id)!;
                        const active = cardFaceStyleId === id;
                        return (
                          <button key={id} onClick={() => { storeFaceStyleId(id); setCardFaceStyleId(id); }}
                            className="flex-1 flex flex-col items-center gap-1.5 py-2 rounded-xl text-[10px] transition-all"
                            style={{ background: active ? 'rgba(251,191,36,0.12)' : 'rgba(255,255,255,0.03)', border: `1.5px solid ${active ? '#fbbf24' : 'rgba(255,255,255,0.06)'}`, color: active ? '#fbbf24' : '#64748b' }}
                          >
                            {/* Large preview: A♥ + A♦ */}
                            <div className="flex gap-0.5">
                              {(['H', 'D'] as const).map(suit => (
                                <div key={suit} style={{ width: 22, height: 31, borderRadius: 3, background: 'linear-gradient(160deg,#fff 0%,#f8f8f8 100%)', border: '1px solid rgba(160,160,160,0.5)', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'flex-start', padding: '2px 2px', overflow: 'hidden', flexShrink: 0 }}>
                                  <span style={{ fontSize: 8, fontWeight: 900, color: s.suitColors[suit], lineHeight: 1 }}>A</span>
                                  <span style={{ fontSize: 7, color: s.suitColors[suit], lineHeight: 1 }}>{suit === 'H' ? '♥' : '♦'}</span>
                                </div>
                              ))}
                            </div>
                            <span className="font-semibold">{id === 'classic' ? '2 Renk' : '4 Renk'}</span>
                          </button>
                        );
                      })}
                    </div>
                    {/* Additional styles */}
                    <div className="grid grid-cols-2 gap-1">
                      {CARD_FACE_STYLES.filter(s => s.id !== 'classic' && s.id !== 'fourcolor').map(s => {
                        const active = cardFaceStyleId === s.id;
                        return (
                          <button key={s.id} onClick={() => { storeFaceStyleId(s.id); setCardFaceStyleId(s.id); }}
                            className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-[10px] transition-colors text-left"
                            style={{ background: active ? 'rgba(255,255,255,0.1)' : 'transparent', border: `1px solid ${active ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.05)'}`, color: active ? '#fff' : '#94a3b8' }}
                          >
                            <span style={{ width: 18, height: 25, borderRadius: 2, background: '#fff', border: `1px solid ${s.suitColors['H']}40`, display: 'inline-flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                              <span style={{ fontSize: 7, fontWeight: 900, color: s.suitColors['H'], lineHeight: 1 }}>A</span>
                              <span style={{ fontSize: 7, color: s.suitColors['H'], lineHeight: 1 }}>♥</span>
                            </span>
                            <span>{s.name}</span>
                            {active && <span className="ml-auto text-emerald-400 text-[9px]">✓</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Card back style */}
                  <div>
                    <p className="text-slate-600 text-[9px] font-semibold uppercase tracking-widest mb-2">Kart Arkası</p>
                    <div className="grid grid-cols-3 gap-1">
                      {CARD_BACK_STYLES.map(s => {
                        const active = cardBackStyleId === s.id;
                        return (
                          <button key={s.id} onClick={() => { storeBackStyleId(s.id); setCardBackStyleId(s.id); }}
                            className="flex flex-col items-center gap-1 p-1.5 rounded-lg text-[10px] transition-all"
                            style={{ background: active ? 'rgba(255,255,255,0.1)' : 'transparent', border: `1.5px solid ${active ? s.accentColor : 'rgba(255,255,255,0.05)'}`, color: active ? '#fff' : '#94a3b8' }}
                          >
                            {/* Card back preview with pattern */}
                            <div style={{ width: 24, height: 33, borderRadius: 3, background: s.bg, border: `1px solid ${s.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', position: 'relative' }}>
                              <div style={{ position: 'absolute', inset: 0, backgroundImage: [`repeating-linear-gradient(45deg, transparent, transparent 3px, ${s.patternColor} 3px, ${s.patternColor} 4px)`, `repeating-linear-gradient(-45deg, transparent, transparent 3px, ${s.patternColor} 3px, ${s.patternColor} 4px)`].join(',') }} />
                              <div style={{ position: 'absolute', inset: 2, borderRadius: 2, border: `1px solid ${s.accentColor}` }} />
                            </div>
                            <span>{s.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="border-t border-white/5 px-3 py-2 flex flex-col gap-1">
                  {/* Sound settings */}
                  <button
                    onClick={() => setShowSoundPanel(p => !p)}
                    className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-white/5 transition-colors text-left w-full"
                  >
                    {muted ? '🔇' : '🔊'} Ses Ayarları {showSoundPanel ? '▴' : '▾'}
                  </button>
                  {showSoundPanel && (
                    <div className="px-2 py-2 bg-black/20 rounded-lg space-y-2.5">
                      {/* Master volume */}
                      <div>
                        <div className="flex items-center justify-between text-[10px] text-slate-500 mb-1">
                          <span>Ana Ses</span>
                          <span>{Math.round(soundVolume * 100)}%</span>
                        </div>
                        <input type="range" min="0" max="100" step="5"
                          value={Math.round(soundVolume * 100)}
                          onChange={e => { const v = parseInt(e.target.value) / 100; sounds.setVolume(v); setSoundVolume(v); }}
                          className="w-full h-1 accent-emerald-400 cursor-pointer"
                        />
                      </div>
                      {/* Effects volume */}
                      <div>
                        <div className="flex items-center justify-between text-[10px] text-slate-500 mb-1">
                          <span>🎲 Efektler</span>
                          <span>{Math.round(effectsVolume * 100)}%</span>
                        </div>
                        <input type="range" min="0" max="100" step="5"
                          value={Math.round(effectsVolume * 100)}
                          onChange={e => { const v = parseInt(e.target.value) / 100; sounds.setEffectsVolume(v); setEffectsVolume(v); }}
                          className="w-full h-1 accent-amber-400 cursor-pointer"
                        />
                      </div>
                      {/* UI sounds volume */}
                      <div>
                        <div className="flex items-center justify-between text-[10px] text-slate-500 mb-1">
                          <span>🔔 Bildirimler</span>
                          <span>{Math.round(uiVolume * 100)}%</span>
                        </div>
                        <input type="range" min="0" max="100" step="5"
                          value={Math.round(uiVolume * 100)}
                          onChange={e => { const v = parseInt(e.target.value) / 100; sounds.setUiVolume(v); setUiVolume(v); }}
                          className="w-full h-1 accent-blue-400 cursor-pointer"
                        />
                      </div>
                      {/* Toggles */}
                      {([
                        ['🎮 Oyun Sesleri', gameSoundsOn, () => { const v = sounds.toggleGameSounds(); setGameSoundsOn(v); setMuted(!v); }],
                        ['🗣 Ses Uyarıları', voiceCuesOn, () => { const v = sounds.toggleVoiceCues(); setVoiceCuesOn(v); }],
                        ['🎵 Müzik', musicOn, () => { const v = sounds.toggleMusic(); setMusicOn(v); }],
                        ['🎰 Ortam Sesi', ambientOn, () => { const v = sounds.toggleAmbient(); setAmbientOn(v); }],
                      ] as [string, boolean, () => void][]).map(([label, on, toggle]) => (
                        <button key={label} onClick={toggle}
                          className="flex items-center justify-between w-full text-[10px] text-slate-400 hover:text-slate-200 transition-colors"
                        >
                          <span>{label}</span>
                          <span className={`w-7 h-4 rounded-full transition-colors relative ${on ? 'bg-emerald-600' : 'bg-slate-700'}`}>
                            <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all ${on ? 'left-3.5' : 'left-0.5'}`} />
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    onClick={() => { const next = !showStrengthMeter; setShowStrengthMeter(next); try { localStorage.setItem('poker-strength-meter', next ? 'on' : 'off'); } catch {} }}
                    className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-white/5 transition-colors text-left w-full"
                  >
                    {showStrengthMeter ? '📊' : '📊'} El Gücü {showStrengthMeter ? 'Açık' : 'Kapalı'}
                  </button>
                  <button
                    onClick={() => { setHandHistoryOpen(o => !o); setThemeOpen(false); if (!handHistoryOpen) void fetchHandHistory(); }}
                    className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-white/5 transition-colors text-left w-full sm:hidden"
                  >
                    📋 El Geçmişi
                  </button>
                  <button
                    onClick={() => { logout(); router.push('/login'); }}
                    className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs text-red-400 hover:bg-red-950/30 transition-colors text-left w-full"
                  >
                    ✕ Çıkış
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ── Tournament blind level bar ─────────────────────────────────────── */}
      {gameState.tournamentId && gameState.tournamentStart && (() => {
        const elapsed = Date.now() - gameState.tournamentStart;
        const levelIdx = Math.min(Math.floor(elapsed / BLIND_LEVEL_DURATION_MS), TOURNAMENT_BLIND_LEVELS.length - 1);
        const level = TOURNAMENT_BLIND_LEVELS[levelIdx];
        const nextLevel = levelIdx < TOURNAMENT_BLIND_LEVELS.length - 1 ? TOURNAMENT_BLIND_LEVELS[levelIdx + 1] : null;
        const activePlayers = gameState.players.filter(p => p.isActive).length;
        const totalPlayers  = gameState.players.length;
        const pctThrough = ((elapsed % BLIND_LEVEL_DURATION_MS) / BLIND_LEVEL_DURATION_MS) * 100;
        return (
          <div className="flex-none bg-amber-950/40 border-b border-amber-800/30 px-3 py-1.5 flex flex-col gap-1">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-3">
                <span className="text-amber-400 font-semibold">🏆 Turnuva</span>
                <span className="text-amber-300/80">
                  Seviye {levelIdx + 1} · Blinds: {level.small}/{level.big}
                </span>
                <span className="text-slate-500">
                  {activePlayers}/{totalPlayers} oyuncu
                </span>
              </div>
              <div className="flex items-center gap-2">
                {nextLevel && (
                  <span className="text-slate-600 hidden sm:inline">
                    Sonraki: {nextLevel.small}/{nextLevel.big}
                  </span>
                )}
                {blindCountdown && nextLevel && (
                  <span className="text-amber-500/80 font-mono">{blindCountdown}</span>
                )}
              </div>
            </div>
            {/* Progress bar within current blind level */}
            <div className="w-full h-0.5 bg-amber-950/60 rounded-full overflow-hidden">
              <div
                className="h-full bg-amber-600/60 rounded-full transition-all duration-1000"
                style={{ width: `${pctThrough}%` }}
              />
            </div>
            {/* Blind-up notification */}
            {blindUpNotif && (
              <div className="text-center text-amber-300 font-bold text-xs animate-pulse">
                ⬆ Blind seviyesi yükseldi! Seviye {blindUpNotif.level}: {blindUpNotif.smallBlind}/{blindUpNotif.bigBlind}
              </div>
            )}
          </div>
        );
      })()}

      {/* ── Add-on available banner ─────────────────────────────────────── */}
      {addonAvail && (
        <div className="flex-none bg-violet-950 border-b border-violet-700 flex items-center justify-between px-4 py-2 gap-3">
          <div className="text-violet-200 text-xs">
            <span className="font-bold">🎁 Add-on Mevcut!</span>
            <span className="text-violet-400 ml-1">{addonAvail.addonChips > 0 ? `+${addonAvail.addonChips.toLocaleString()} çip` : 'Ekstra çip satın al'}</span>
          </div>
          <div className="flex gap-1.5 shrink-0">
            <button
              disabled={addonTaking}
              onClick={async () => {
                setAddonTaking(true);
                try {
                  await api.post(`/tournaments/${addonAvail.tournamentId}/addon`);
                  setAddonAvail(null);
                } catch (err: unknown) {
                  const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
                  setError(msg ?? 'Add-on başarısız');
                  setTimeout(() => setError(''), 3000);
                } finally { setAddonTaking(false); }
              }}
              className="text-xs font-semibold px-3 py-1 rounded bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-50 transition-colors"
            >
              {addonTaking ? '…' : 'Al'}
            </button>
            <button onClick={() => setAddonAvail(null)} className="text-violet-500 hover:text-violet-300 text-sm px-1">✕</button>
          </div>
        </div>
      )}

      {/* ── Error banner ───────────────────────────────────────────────────── */}
      {error && (
        <div className="flex-none bg-red-950 border-b border-red-800 text-red-300 text-sm text-center py-2 px-4">
          {error}
        </div>
      )}

      {/* ── Game area ─────────────────────────────────────────────────────── */}
      <div className="flex-1 min-h-0 relative overflow-hidden">

        {/* ── Elimination overlay (tournament only) ──────────────────────── */}
        {elimData && gameState.tournamentId && (
          <div className="absolute inset-0 z-40 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center pointer-events-auto">
            <div className="bg-[#0d1a10] border border-amber-800/50 rounded-2xl p-8 text-center max-w-sm shadow-2xl">
              <div className="text-5xl mb-3">😔</div>
              <h2 className="text-white font-bold text-xl mb-1">Elendiniz</h2>
              <p className="text-slate-400 text-sm mb-4">
                {elimData.totalPlayers} oyuncu arasından{' '}
                <span className="text-amber-400 font-bold text-base">{elimData.position}. sıra</span>
              </p>
              <div className="flex flex-col gap-2 w-full">
                <button
                  onClick={async () => {
                    try {
                      await api.post(`/tournaments/${gameState.tournamentId}/rebuy`);
                      setElimData(null);
                    } catch (err: unknown) {
                      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
                      if (msg !== 'Sadece elenen oyuncular rebuy yapabilir') {
                        setError(msg ?? 'Rebuy başarısız');
                        setTimeout(() => setError(''), 3000);
                      }
                    }
                  }}
                  className="bg-violet-700 hover:bg-violet-600 text-white font-semibold px-6 py-2.5 rounded-lg transition-colors"
                >
                  🔄 Rebuy Yap
                </button>
                <button
                  onClick={() => router.push('/lobby')}
                  className="bg-slate-700 hover:bg-slate-600 text-white font-semibold px-6 py-2.5 rounded-lg transition-colors"
                >
                  Lobiye Dön
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── Tournament / Spin & Go over overlay ─────────────────────── */}
        {tournamentOver && (() => {
          const isSpinGo = gameState?.isSpinGo;
          const myPayout = tournamentOver.payouts.find(p => p.userId === user?.id);
          const iWon = myPayout && myPayout.place === 1;
          return (
            <div className="absolute inset-0 z-40 bg-black/85 backdrop-blur-sm flex flex-col items-center justify-center pointer-events-auto px-4">
              <div className={`rounded-2xl p-6 text-center max-w-sm w-full shadow-2xl border ${isSpinGo ? 'bg-[#1a0a1a] border-rose-700/60' : 'bg-[#0d1a10] border-amber-700/60'}`}>
                <div className="text-5xl mb-2">{isSpinGo ? (iWon ? '🎰' : '😢') : '🏆'}</div>
                {isSpinGo ? (
                  <>
                    <h2 className="text-white font-bold text-xl mb-1">{iWon ? 'Kazandınız!' : 'Kaybettiniz'}</h2>
                    {gameState?.spinGoMultiplier && (
                      <p className="text-rose-300 text-sm mb-1">{gameState.spinGoMultiplier}x çarpan</p>
                    )}
                    {myPayout && myPayout.amount > 0 && (
                      <p className="text-yellow-400 font-black text-3xl mb-3">+{myPayout.amount.toLocaleString()} 🪙</p>
                    )}
                    <div className="space-y-2 mb-5">
                      {tournamentOver.payouts.map(p => (
                        <div key={p.place} className="flex items-center justify-between px-3 py-1.5 bg-rose-900/20 border border-rose-800/30 rounded-lg text-sm">
                          <span className="text-slate-300">
                            {p.place === 1 ? '🥇' : p.place === 2 ? '🥈' : '🥉'}{' '}
                            {(p as { username?: string }).username ?? p.userId}
                          </span>
                          <span className={`font-bold font-mono ${p.amount > 0 ? 'text-yellow-400' : 'text-slate-500'}`}>
                            {p.amount > 0 ? `+${p.amount.toLocaleString()} 🪙` : '—'}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => router.push('/lobby?tab=spinGo')}
                        className="flex-1 bg-rose-700 hover:bg-rose-600 text-white font-semibold py-2.5 rounded-xl transition-colors"
                      >
                        🎰 Tekrar Oyna
                      </button>
                      <button
                        onClick={() => router.push('/lobby')}
                        className="flex-1 bg-slate-700 hover:bg-slate-600 text-white font-semibold py-2.5 rounded-xl transition-colors"
                      >
                        Lobi
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <h2 className="text-white font-bold text-xl mb-1">Turnuva Bitti!</h2>
                    <p className="text-amber-300 text-sm mb-4">
                      Kazanan: <span className="font-bold">{tournamentOver.winner.username}</span>
                    </p>
                    <div className="space-y-2 mb-5">
                      {tournamentOver.payouts.slice(0, 5).map(p => (
                        <div key={p.place} className="flex items-center justify-between px-3 py-1.5 bg-amber-900/20 border border-amber-800/30 rounded-lg text-sm">
                          <span className="text-slate-400">
                            {p.place === 1 ? '🥇' : p.place === 2 ? '🥈' : p.place === 3 ? '🥉' : `${p.place}.`}{' '}
                            {(p as { username?: string }).username ?? p.userId}
                          </span>
                          <span className="text-amber-400 font-bold font-mono">+{p.amount.toLocaleString()} 🪙</span>
                        </div>
                      ))}
                    </div>
                    <button
                      onClick={() => router.push('/lobby')}
                      className="w-full bg-amber-700 hover:bg-amber-600 text-white font-semibold py-2.5 rounded-xl transition-colors"
                    >
                      Lobiye Dön
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })()}

        {/* Run It Twice offer popup */}
        {ritOffer && ritOffer.playerIds.includes(user?.id ?? '') && (
          <div className="absolute inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center pointer-events-auto">
            <div className="bg-[#0d1a10] border border-emerald-700/60 rounded-2xl p-6 text-center max-w-xs shadow-2xl">
              <div className="text-3xl mb-2">🎲</div>
              <h3 className="text-white font-bold text-base mb-1">İki Kez Oynansın mı?</h3>
              <p className="text-slate-400 text-xs mb-4">Her iki taraf kabul ederse pot ikiye bölünür ve iki farklı board oynanır.</p>
              {ritOffer.responded ? (
                <p className="text-emerald-400 text-sm font-semibold">Yanıt bekleniyor…</p>
              ) : (
                <div className="flex gap-3 justify-center">
                  <button
                    onClick={() => handleRitRespond(true)}
                    className="flex-1 bg-emerald-700 hover:bg-emerald-600 text-white font-semibold py-2 rounded-lg text-sm transition-colors"
                  >
                    Evet ✓
                  </button>
                  <button
                    onClick={() => handleRitRespond(false)}
                    className="flex-1 bg-red-900 hover:bg-red-800 text-white font-semibold py-2 rounded-lg text-sm transition-colors"
                  >
                    Hayır ✕
                  </button>
                </div>
              )}
              <p className="text-slate-500 text-xs mt-3">{ritCountdown}s</p>
            </div>
          </div>
        )}

        {/* Show / Muck panel */}
        {showMuckOption && (
          <div className="absolute inset-0 z-50 flex items-center justify-center pointer-events-none">
            <div className="pointer-events-auto bg-[#0d1520]/95 border border-yellow-600/60 rounded-2xl p-5 max-w-xs w-full mx-4 shadow-2xl" style={{ backdropFilter: 'blur(8px)' }}>
              <div className="text-center mb-3">
                <div className="text-2xl mb-1">🃏</div>
                <h3 className="text-white font-bold text-sm">
                  {showMuckOption.type === 'uncontested' ? 'Kartlarını Göster?' : 'Kartlarını Göster mi?'}
                </h3>
                <p className="text-slate-400 text-xs mt-0.5">
                  {showMuckOption.type === 'uncontested'
                    ? 'Rakipler fold yaptı. İstersen kartlarını gösterebilirsin.'
                    : 'Tek bir kart da gösterebilirsin.'}
                </p>
              </div>

              {/* Card display — each card clickable for single-card reveal */}
              <div className="flex gap-2 justify-center mb-4">
                {showMuckOption.holeCards.map((card, i) => (
                  <button
                    key={i}
                    onClick={() => handleShowReveal(i)}
                    title="Sadece bu kartı göster"
                    className="rounded-lg hover:ring-2 hover:ring-yellow-400 transition-all active:scale-95"
                    style={{ padding: 0, background: 'none', border: 'none', cursor: 'pointer' }}
                  >
                    <CardFace card={card} size="md" faceStyle={cardFaceStyle} />
                  </button>
                ))}
              </div>
              <p className="text-center text-yellow-500/70 text-xs mb-3">Tek kart için üzerine tıkla</p>

              {/* Buttons */}
              <div className="flex gap-2">
                <button
                  onClick={() => handleShowReveal()}
                  className="flex-1 bg-emerald-700 hover:bg-emerald-600 active:bg-emerald-800 text-white font-bold py-2.5 rounded-xl text-sm transition-colors"
                >
                  Göster
                </button>
                <button
                  onClick={handleShowMuck}
                  className="flex-1 bg-slate-700 hover:bg-slate-600 active:bg-slate-800 text-white font-bold py-2.5 rounded-xl text-sm transition-colors"
                >
                  Kapat
                </button>
              </div>

              {/* Countdown bar */}
              <div className="mt-3">
                <div className="flex justify-between text-xs text-slate-500 mb-1">
                  <span>Otomatik kapat</span>
                  <span className={showMuckOption.countdown <= 3 ? 'text-red-400 font-bold' : 'text-slate-400'}>{showMuckOption.countdown}s</span>
                </div>
                <div className="w-full bg-slate-800 rounded-full h-1">
                  <div
                    className="bg-yellow-500 h-1 rounded-full transition-all duration-1000"
                    style={{ width: `${(showMuckOption.countdown / Math.ceil(showMuckOption.timeoutMs / 1000)) * 100}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Table — centered with responsive aspect ratio */}
        <div
          className="absolute inset-0 flex items-center justify-center pt-1 pb-2 px-1"
        >
          <div
            ref={tableRef}
            className="relative w-full"
            style={{ aspectRatio: '7/4', maxHeight: '100%', maxWidth: '95vw', transform: 'perspective(1200px) rotateX(7deg)', transformOrigin: 'center top' }}
          >
          {/* Table outer shadow */}
          <div
            className="absolute left-[2%] right-[2%] top-[1%] bottom-[1%] rounded-[50%]"
            style={{
              background: 'linear-gradient(145deg, #3a2208 0%, #1a0c04 50%, #2e1808 100%)',
              boxShadow: '0 0 120px rgba(0,0,0,0.98), 0 20px 80px rgba(0,0,0,0.9), 0 0 0 2px rgba(0,0,0,0.5)',
            }}
          />
          {/* Table rail */}
          <div
            className="absolute left-[3%] right-[3%] top-[2%] bottom-[2%] rounded-[50%]"
            style={{ background: rail.gradient, boxShadow: rail.glow }}
          />
          {/* Inner dark cushion/padding */}
          <div
            className="absolute left-[4.5%] right-[4.5%] top-[3.5%] bottom-[3.5%] rounded-[50%]"
            style={{
              background: 'linear-gradient(145deg, #2a1208 0%, #150804 55%, #1e1006 100%)',
              boxShadow: 'inset 0 4px 20px rgba(0,0,0,0.8), inset 0 -2px 8px rgba(0,0,0,0.5)'
            }}
          />
          {/* Felt oval */}
          <div
            className="absolute left-[6%] right-[6%] top-[5%] bottom-[5%] rounded-[50%] felt-texture"
            style={{ background: theme.felt, boxShadow: theme.feltShadow }}
          />
          {/* Felt grain animation */}
          <div className="absolute left-[6%] right-[6%] top-[5%] bottom-[5%] rounded-[50%] felt-grain" />
          {/* Subtle felt shimmer (depth effect) */}
          <div className="absolute left-[6%] right-[6%] top-[5%] bottom-[5%] rounded-[50%] felt-shimmer pointer-events-none" />
          {/* Spotlight — intensifies with big pots */}
          <div
            className="absolute left-[6%] right-[6%] top-[5%] bottom-[5%] rounded-[50%] felt-spotlight"
            style={{ opacity: Math.min(1, 1 + Math.max(0, (gameState.pot / (gameState.bigBlind * 100)) - 1) * 0.5) }}
          />
          {/* Table edge ambient glow overlay */}
          <div className="absolute left-[6%] right-[6%] top-[5%] bottom-[5%] rounded-[50%] table-edge-glow edge-breathe" />
          {/* Active player directional glow */}
          {(() => {
            const ap = gameState.players[gameState.currentPlayerIndex];
            if (!ap || gameState.phase === 'SHOWDOWN') return null;
            const pos = seatPosMapRef.current.get(ap.userId);
            if (!pos) return null;
            const glowClass = pos[1] < 35 ? 'active-glow-top' : pos[1] > 65 ? 'active-glow-bottom' : pos[0] < 40 ? 'active-glow-left' : 'active-glow-right';
            return <div className={`absolute inset-0 rounded-[50%] pointer-events-none player-glow-overlay ${glowClass}`} style={{ opacity: 0.7 }} />;
          })()}

          {/* Floating dealer button — slides between seat positions via CSS transition */}
          {dealerBtnPos && (
            <div className="dealer-btn-float" style={{ left: dealerBtnPos.left, top: dealerBtnPos.top }}>D</div>
          )}

          {/* Shuffle deck visual — brief fan animation at start of new hand */}
          {showShuffleDeck && (
            <div className="absolute pointer-events-none z-20" style={{ left: '50%', top: '44%', transform: 'translate(-50%, -50%)' }}>
              {[...Array(5)].map((_, i) => (
                <div
                  key={i}
                  className="shuffle-deck"
                  style={{
                    position: 'absolute',
                    width: 22,
                    height: 32,
                    borderRadius: 3,
                    border: '1px solid rgba(255,255,255,0.35)',
                    background: 'linear-gradient(145deg,#0f172a 0%,#1e293b 100%)',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.7)',
                    left: 0,
                    top: 0,
                    transformOrigin: '50% 100%',
                    animationDelay: `${i * 0.06}s`,
                  }}
                />
              ))}
            </div>
          )}

          {/* Center info */}
          <div className="absolute left-[6%] right-[6%] top-[5%] bottom-[5%] rounded-[50%] flex flex-col items-center justify-center gap-1.5 pointer-events-none">

            {/* Game type watermark */}
            <span className="text-[10px] sm:text-[12px] text-green-900/40 font-medium tracking-[0.2em] uppercase select-none mb-1">
              {gameState.gameType === 'omaha' ? 'Pot Limit Omaha' : "Texas Hold'em"}
            </span>

            {/* Card sweep overlay — appears briefly at start of new hand */}
            {cardSweeping && (
              <div
                className="card-sweep absolute inset-0 pointer-events-none z-10 rounded-[50%]"
                style={{ background: 'radial-gradient(ellipse 60% 50% at 50% 50%, rgba(180,130,0,0.18) 0%, transparent 70%)' }}
              />
            )}

            {/* Community cards — flip-animated; face-down until 1 s after dealt */}
            <div className="card-area-indent px-3 py-2 flex sm:hidden gap-1 items-center">
              {[0, 1, 2, 3, 4].map(i =>
                displayCards[i]
                  ? <FlipCard key={`cm${i}`} dc={displayCards[i]} size="md" glowWinner={isShowdownActive && winnerIds.size > 0} dealAnim faceStyle={cardFaceStyle} backStyle={cardBackStyle} />
                  : <div key={`gm${i}`} className="opacity-20" style={{ width: 58, height: 82, borderRadius: 7, border: '1px solid rgba(255,255,255,0.3)', background: 'rgba(255,255,255,0.04)' }} />
              )}
            </div>
            <div className="card-area-indent px-4 py-2 hidden sm:flex gap-1 -ml-1 items-center">
              {isShowdownActive && showdown.runItTwice && (
                <span className="text-emerald-400 text-[9px] font-bold mr-1">Board 1</span>
              )}
              {[0, 1, 2, 3, 4].map(i =>
                displayCards[i]
                  ? <FlipCard key={`cl${i}`} dc={displayCards[i]} size="lg" glowWinner={isShowdownActive && winnerIds.size > 0} dealAnim faceStyle={cardFaceStyle} backStyle={cardBackStyle} />
                  : <div key={`gl${i}`} className="opacity-20" style={{ width: 68, height: 96, borderRadius: 8, border: '1px solid rgba(255,255,255,0.3)', background: 'rgba(255,255,255,0.04)' }} />
              )}
            </div>

            {/* Run-it-twice: board 2 display */}
            {isShowdownActive && showdown.runItTwice && showdown.board2 && (
              <div className="hidden sm:flex gap-2 items-center mt-1">
                <span className="text-emerald-400 text-[9px] font-bold mr-1">Board 2</span>
                {showdown.board2.map((c, i) => <CardFace key={i} card={c} size="md" glowWinner faceStyle={cardFaceStyle} />)}
              </div>
            )}

            {/* Pot display */}
            {(() => {
              const allInPlayers = gameState.players.filter(p => p.isAllIn && !p.isFolded);
              const hasAllIn = allInPlayers.length > 0;
              const totalBets = gameState.players.reduce((s, p) => s + p.currentBet, 0);
              const effectivePot = gameState.pot + totalBets;
              return (
                <div className="flex flex-col items-center gap-1">
                  {/* Main pot */}
                  <div
                    key={`pot-${potPulseKey}`}
                    className={[
                      potPulseKey > 0 ? 'pot-pulse-anim' : '',
                      isShowdownActive && winnerIds.size > 0 ? 'pot-burst' : '',
                    ].join(' ')}
                  >
                    <div
                      className="flex items-center gap-2 rounded-full px-5 py-2 border shadow-2xl"
                      style={{
                        background: 'linear-gradient(135deg, rgba(0,0,0,0.85) 0%, rgba(20,14,0,0.90) 100%)',
                        borderColor: 'rgba(212,168,40,0.5)',
                        boxShadow: '0 4px 24px rgba(0,0,0,0.8), 0 0 12px rgba(180,130,0,0.15)',
                      }}
                    >
                      {/* Chip stack 3D */}
                      <div className="flex flex-col items-center gap-[1px] flex-none chip-stack-3d" style={{ transform: 'perspective(40px) rotateX(15deg)' }}>
                        <div className="w-5 h-[5px] rounded-full" style={{ background: 'linear-gradient(180deg,#fde68a,#eab308)', boxShadow: '0 1px 3px rgba(0,0,0,0.5)' }} />
                        <div className="w-5 h-[5px] rounded-full" style={{ background: 'linear-gradient(180deg,#fca5a5,#dc2626)', boxShadow: '0 1px 3px rgba(0,0,0,0.5)' }} />
                        <div className="w-5 h-[5px] rounded-full" style={{ background: 'linear-gradient(180deg,#93c5fd,#3b82f6)', boxShadow: '0 1px 3px rgba(0,0,0,0.5)' }} />
                        <div className="w-5 h-[5px] rounded-full" style={{ background: 'linear-gradient(180deg,#86efac,#16a34a)', boxShadow: '0 1px 3px rgba(0,0,0,0.5)' }} />
                      </div>
                      {gameState.pot > 0 ? (
                        <div className="flex flex-col leading-tight">
                          <span className="text-yellow-200 font-black text-base leading-none">
                            {effectivePot.toLocaleString()}
                          </span>
                          <span className="text-yellow-600/80 text-[9px] leading-none mt-0.5">
                            Pot · {formatBB(effectivePot, gameState.bigBlind)} BB
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-col leading-tight">
                          <span className="text-slate-400 text-xs font-semibold">Blinds</span>
                          <span className="text-slate-500 text-[10px]">{gameState.smallBlind}/{gameState.bigBlind}</span>
                        </div>
                      )}
                    </div>
                  </div>
                  {/* Side pot indicator when all-in players present */}
                  {hasAllIn && gameState.pot > 0 && (
                    <div className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[8px] font-semibold"
                      style={{ background: 'rgba(249,115,22,0.15)', border: '1px solid rgba(249,115,22,0.3)', color: '#fb923c' }}>
                      <span>⚡</span>
                      <span>Side Pot</span>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Winner announcement + countdown (no overlay — displayed in table center) */}
            {isShowdownActive && firstWinner && (
              <div className="flex flex-col items-center gap-0.5 mt-1">
                <span className="text-yellow-300 text-xs font-bold drop-shadow-lg">
                  {firstWinner.username} kazandı!
                </span>
                {firstWinner.handDescription !== 'Won uncontested' && (
                  <span className="text-slate-400 text-[10px] italic">{firstWinner.handDescription}</span>
                )}
                {showdown?.winners.some(w => w.userId === user?.id) && (
                  <button
                    onClick={() => {
                      const myWin = showdown!.winners.find(w => w.userId === user!.id)!;
                      const text = `🃏 ${myWin.handDescription !== 'Won uncontested' ? `${myWin.handDescription} ile` : ''} ${myWin.amount.toLocaleString()} çip kazandım! (${code}) #91Poker`;
                      void navigator.clipboard.writeText(text).then(() => {
                        setHandShared(true);
                        setTimeout(() => setHandShared(false), 2500);
                      });
                    }}
                    className="mt-1 text-[9px] px-2 py-0.5 rounded-full font-semibold transition-colors"
                    style={{ background: handShared ? 'rgba(34,197,94,0.2)' : 'rgba(255,255,255,0.08)', color: handShared ? '#86efac' : '#94a3b8', border: '1px solid rgba(255,255,255,0.1)' }}
                  >
                    {handShared ? '✓ Kopyalandı!' : '↗ Paylaş'}
                  </button>
                )}
              </div>
            )}

            {/* Countdown */}
            {isShowdownActive && showdown.countdown > 0 && (
              <div
                key={`countdown-${showdown.countdown}`}
                className="countdown-pop text-slate-500 text-[10px] font-mono mt-0.5"
              >
                sonraki el {showdown.countdown}…
              </div>
            )}
          </div>

          {/* Player seats + ghost seats */}
          {seatSlots.map(({ displayPos, player }) => {
            const [left, top] = seatPositions[displayPos];
            const adjustedTop = top; // GGPoker positions already account for hero at bottom
            const isLocalPlayer = player?.userId === (user?.id ?? '');

            if (!player) {
              return (
                <div
                  key={`ghost-${displayPos}`}
                  className="absolute"
                  style={{ left: `${left}%`, top: `${adjustedTop}%`, transform: 'translate(-50%, -50%)' }}
                >
                  <div className="scale-75 sm:scale-100 origin-center">
                    <GhostSeat />
                  </div>
                </div>
              );
            }

            const isCurrentPlayer = gameState.players[gameState.currentPlayerIndex]?.userId === player.userId;
            const isWinner = winnerIds.has(player.userId);
            return (
              <div
                key={player.userId}
                className="absolute"
                style={{ left: `${left}%`, top: `${adjustedTop}%`, transform: 'translate(-50%, -50%)' }}
              >
                {/* Blind post flash ring */}
                {blindFlashIds.has(player.userId) && (
                  <div className="blind-post-flash absolute inset-0 pointer-events-none z-30"
                    style={{ border: '3px solid rgba(59,130,246,0.85)', borderRadius: '50%', boxShadow: '0 0 18px 4px rgba(59,130,246,0.5)' }} />
                )}
                {/* Local player is ~1.4× larger than others */}
                <div className={isLocalPlayer ? 'scale-[1.05] sm:scale-[1.4] origin-center' : 'scale-75 sm:scale-100 origin-center'}>
                  <PlayerSeat
                    player={player}
                    isMe={isLocalPlayer}
                    isActive={isCurrentPlayer && gameState.phase !== 'SHOWDOWN'}
                    isDealer={displayPos === dealerDisplayPos}
                    isWinner={isWinner && isShowdownActive}
                    showCrown={isWinner && isShowdownActive}
                    holeCards={isLocalPlayer ? myCards : undefined}
                    holeCardFlipCount={isLocalPlayer ? holeFlipCount : undefined}
                    revealedCards={showdown?.revealedCards[player.userId]}
                    flashChips={isWinner && !!showdown?.chipsFlashing}
                    isThinking={thinkingBotId === player.userId}
                    actionBadge={actionBadges[player.userId]}
                    isSittingOut={sittingOutIds.has(player.userId)}
                    heroCards={isLocalPlayer}
                    isBot={player.username.startsWith('Bot_')}
                    onKickBot={player.username.startsWith('Bot_') ? () => void handleKickBot(player.userId) : undefined}
                    numCards={gameState.gameType === 'omaha' ? 4 : 2}
                    hudStats={!isLocalPlayer ? playerHud[player.userId] : undefined}
                    isStraddle={gameState.straddlePlayerId === player.userId}
                    hasNote={!isLocalPlayer && !!playerNotes[player.username]}
                    onNoteClick={!isLocalPlayer ? (e) => openNotePopup(player.username, e) : undefined}
                    onAvatarClick={(e) => setStatsPopup({ userId: player.userId, username: player.username, avatar: player.avatar ?? '🦁', isBot: player.username.startsWith('Bot_'), isMe: isLocalPlayer, x: e.clientX, y: e.clientY })}
                    bigBlind={gameState.bigBlind}
                    isSB={player.userId === sbPlayer?.userId && gameState.phase === 'PREFLOP'}
                    isBB={player.userId === bbPlayer?.userId && gameState.phase === 'PREFLOP'}
                    timerPct={isCurrentPlayer && gameState.phase !== 'SHOWDOWN' && !timebankActive ? timerPct : undefined}
                    timebankCountdown={timebankActive?.userId === player.userId ? timebankActive.countdown : undefined}
                    timebankTotalSecs={timebankActive?.userId === player.userId ? Math.ceil(timebankActive.msRemaining / 1000) : undefined}
                    cardFaceStyle={cardFaceStyle}
                    cardBackStyle={cardBackStyle}
                    bountyValue={gameState.tournamentBounties?.[player.userId]}
                    positionName={isLocalPlayer ? heroPositionName : undefined}
                    mRatio={isLocalPlayer ? heroMRatio : undefined}
                    showChips={showChips}
                    onToggleChipDisplay={isLocalPlayer ? () => {
                      setShowChips(prev => {
                        const next = !prev;
                        try { localStorage.setItem('poker:show-chips', String(next)); } catch {}
                        return next;
                      });
                    } : undefined}
                  />
                </div>
              </div>
            );
          })}

          {/* Chip flight animations */}
          {chipFlights.map(flight => <ChipFlightEl key={flight.id} flight={flight} />)}

          {/* Deal fly animations */}
          {dealFlies.map(f => (
            <div key={f.id} className="deal-fly"
              style={{ left: f.startLeft, top: f.startTop, animationDelay: `${f.delay}ms`,
                '--deal-dx': `${f.dx}px`, '--deal-dy': `${f.dy}px`, '--deal-rot': `${f.rotation}deg`
              } as React.CSSProperties}>
              <div style={{ width: 22, height: 32, borderRadius: 3, background: 'linear-gradient(145deg,#0f172a,#1e293b)', border: '1.5px solid rgba(180,140,20,0.6)', boxShadow: '0 2px 6px rgba(0,0,0,0.7)' }} />
            </div>
          ))}

          {/* Winner gold particles */}
          {winParticles.map(p => (
            <div key={p.id} className="win-particle"
              style={{ left: p.left, top: p.top, width: p.size, height: p.size, background: p.color,
                animationDelay: `${p.delay}ms`, '--wp-x': `${p.wx}px`, '--wp-y': `${p.wy}px`
              } as React.CSSProperties} />
          ))}

          {/* Check ripples */}
          {checkRipples.map(r => (
            <div key={r.id} className="check-ripple" style={{ left: r.left, top: r.top, width: 50, height: 50 }} />
          ))}

          {/* Floating emoji reactions */}
          {floatingReactions.map(r => {
            const pos = seatPosMapRef.current.get(r.userId);
            if (!pos) return null;
            return (
              <div
                key={r.id}
                className="emoji-float absolute text-2xl select-none z-40"
                style={{ left: `${pos[0]}%`, top: `${pos[1]}%` }}
              >
                {r.emoji}
              </div>
            );
          })}
          </div>
        </div>

        {/* Waiting indicator */}
        {!isMyTurn && !isShowdownActive && gameState.phase !== 'SHOWDOWN' && myPlayer && !myPlayer.isFolded && !isSittingOut && (
          <p className="absolute bottom-4 left-1/2 -translate-x-1/2 text-slate-600 text-sm whitespace-nowrap">
            {gameState.players[gameState.currentPlayerIndex]?.username ?? '…'} bekleniyor…
          </p>
        )}
        {/* BB wait indicator — player chose to wait for their BB before joining */}
        {isSittingOut && myPlayer && (
          <p className="absolute bottom-4 left-1/2 -translate-x-1/2 text-amber-500/80 text-sm whitespace-nowrap font-medium">
            Büyük Blind bekleniyor…
          </p>
        )}

        {/* Spectator join button — shown when watching a live game without a seat */}
        {!myPlayer && !isShowdownActive && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2">
            <button
              onClick={() => {
                const bb = gameState.bigBlind;
                const minB = bb * 20;
                const maxB = bb * 100;
                const def = Math.min(Math.max(bb * 40, minB), Math.min(maxB, user?.chipBalance ?? 0));
                setBuyIn(def); setSitError(''); setSelectedSeat(null); setSeatSelectModal(true);
              }}
              className="px-6 py-2.5 bg-green-700 hover:bg-green-600 active:bg-green-800 text-white font-semibold rounded-xl text-sm transition-colors shadow-lg"
            >
              Masaya Otur
            </button>
          </div>
        )}
      </div>

      {/* ── Action timer bar ─────────────────────────────────────────────────── */}
      {isMyTurn && !isShowdownActive && !isSittingOut && (
        <div className="fixed bottom-0 left-0 right-0 z-30 h-1 bg-white/10">
          <div
            className="h-full transition-none"
            style={{
              width: `${timerPct}%`,
              background: timerPct > 50
                ? '#22c55e'
                : timerPct > 25
                ? '#eab308'
                : '#ef4444',
            }}
          />
        </div>
      )}

      {/* ── Action panel — my turn ───────────────────────────────────────────── */}
      {showActionPanel && (() => {
        const clampedRaise = Math.max(minRaiseTarget, Math.min(raiseAmount, maxRaiseTarget));
        const sliderPct = maxRaiseTarget > minRaiseTarget
          ? ((clampedRaise - minRaiseTarget) / (maxRaiseTarget - minRaiseTarget)) * 100
          : 0;

        function applyChips(chips: number, label?: string) {
          const c = Math.max(minRaiseTarget, Math.min(chips, maxRaiseTarget));
          setRaiseAmount(c);
          setRaiseInputStr(formatBB(c, gameState!.bigBlind));
          setActivePctLabel(label ?? null);
        }

        const potPcts = isOmahaTable
          ? [
              { label: '¼',   chips: gameState.currentBet + Math.round(potAfterCall * 0.25) },
              { label: '½',   chips: gameState.currentBet + Math.round(potAfterCall * 0.50) },
              { label: '¾',   chips: gameState.currentBet + Math.round(potAfterCall * 0.75) },
              { label: 'POT', chips: potLimitMax },
              { label: 'MAX', chips: maxRaiseTarget },
            ]
          : [
              { label: '33%',  chips: gameState.currentBet + Math.round(gameState.pot * 0.33) },
              { label: '50%',  chips: gameState.currentBet + Math.round(gameState.pot * 0.50) },
              { label: '75%',  chips: gameState.currentBet + Math.round(gameState.pot * 0.75) },
              { label: 'POT',  chips: gameState.currentBet + gameState.pot },
              { label: 'MAX',  chips: maxRaiseTarget },
            ];

        return (
          <div
            className="fixed z-40 bottom-0 left-0 right-0 action-panel-enter"
            style={{ maxWidth: '100vw' }}
          >
            <div
              className="overflow-hidden shadow-2xl"
              style={{
                background: 'rgba(8,8,16,0.96)',
                backdropFilter: 'blur(12px)',
                borderRadius: '12px 12px 0 0',
                border: timebankActive?.userId === user?.id ? '1px solid rgba(234,179,8,0.45)' : '1px solid rgba(255,255,255,0.08)',
                borderBottom: 'none',
                transition: 'border-color 0.3s ease',
                padding: '10px 16px 16px',
              }}
            >
              {/* Timebank gold bar */}
              {timebankActive !== null && timebankActive.userId === user?.id && (() => {
                const tb = timebankActive;
                return (
                  <div className="relative h-1.5 bg-yellow-950/60 rounded-full mb-2 overflow-hidden">
                    <div
                      className="absolute inset-y-0 left-0 bg-yellow-400 rounded-full"
                      style={{
                        width: `${(tb.countdown / Math.ceil(tb.msRemaining / 1000)) * 100}%`,
                        transition: 'width 1s linear',
                        boxShadow: '0 0 8px rgba(234,179,8,0.8)',
                      }}
                    />
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-yellow-300 text-[9px] font-bold leading-none">
                      ⏱ {tb.countdown}s
                    </span>
                  </div>
                );
              })()}

              {/* Raise controls */}
              {canRaise && (
                <div className="space-y-2 mb-2">
                  {/* Pot-sizing chips + BB input */}
                  <div className="flex items-center gap-1.5">
                    {potPcts.map(({ label, chips }) => {
                      const isActive = activePctLabel === label;
                      return (
                        <button
                          key={label}
                          onClick={() => applyChips(chips, label)}
                          className="flex-1 transition-all active:scale-95"
                          style={{
                            height: 28,
                            fontSize: 12,
                            fontWeight: 500,
                            borderRadius: 4,
                            background: isActive ? 'rgba(255,165,0,0.3)' : 'rgba(255,255,255,0.08)',
                            border: `1px solid ${isActive ? 'rgba(255,165,0,0.7)' : 'rgba(255,255,255,0.15)'}`,
                            color: isActive ? '#fbbf24' : '#e2e8f0',
                            padding: '0 8px',
                          }}
                        >
                          {label}
                        </button>
                      );
                    })}
                    <div className="w-px h-5 bg-white/10 mx-0.5 flex-none" />
                    {/* Manual BB input */}
                    <div
                      className="flex items-center gap-1 flex-none"
                      style={{
                        background: 'rgba(0,0,0,0.4)',
                        border: '1px solid rgba(255,255,255,0.2)',
                        borderRadius: 4,
                        height: 32,
                        padding: '0 8px',
                        transition: 'border-color 0.2s',
                      }}
                    >
                      <input
                        type="number"
                        step="0.1"
                        min={formatBB(minRaiseTarget, gameState.bigBlind)}
                        max={formatBB(maxRaiseTarget, gameState.bigBlind)}
                        value={raiseInputStr}
                        onChange={e => {
                          setRaiseInputStr(e.target.value);
                          setActivePctLabel(null);
                          const chips = Math.round(parseFloat(e.target.value) * gameState.bigBlind);
                          if (!isNaN(chips)) setRaiseAmount(Math.max(minRaiseTarget, Math.min(chips, maxRaiseTarget)));
                        }}
                        onFocus={e => { (e.target.closest('div') as HTMLDivElement | null)?.style && ((e.target.closest('div') as HTMLDivElement).style.borderColor = 'rgba(230,81,0,0.8)'); }}
                        onBlur={e => { (e.target.closest('div') as HTMLDivElement | null)?.style && ((e.target.closest('div') as HTMLDivElement).style.borderColor = 'rgba(255,255,255,0.2)'); }}
                        className="w-14 text-center bg-transparent text-white font-bold text-sm outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                      <span className="text-slate-400 text-[10px] font-semibold flex-none">BB</span>
                    </div>
                  </div>

                  {/* Slider — 4px track, orange fill, white thumb */}
                  <input
                    type="range"
                    min={minRaiseTarget}
                    max={maxRaiseTarget}
                    step={Math.max(1, gameState.bigBlind)}
                    value={clampedRaise}
                    onChange={e => applyChips(+e.target.value)}
                    className="gg-slider w-full cursor-pointer appearance-none"
                    style={{
                      height: 4,
                      borderRadius: 2,
                      background: `linear-gradient(to right, #E65100 0%, #E65100 ${sliderPct}%, rgba(255,255,255,0.1) ${sliderPct}%, rgba(255,255,255,0.1) 100%)`,
                    }}
                  />
                </div>
              )}

              {/* Main action buttons */}
              <div className="flex gap-3">
                {/* Fold — dark red GGPoker style */}
                <button
                  onClick={() => sendAction('fold')}
                  className="flex items-center justify-center rounded-lg font-semibold text-[15px] transition-colors active:scale-95 select-none touch-target game-action-btn"
                  style={{
                    flex: '0 0 160px',
                    height: 68,
                    background: 'linear-gradient(180deg, #6B1A1A 0%, #4A0E0E 100%)',
                    border: '1px solid #8B2222',
                    color: '#ffffff',
                    borderRadius: 8,
                  }}
                  onMouseEnter={e => (e.currentTarget.style.background = 'linear-gradient(180deg, #7d2020 0%, #5a1212 100%)')}
                  onMouseLeave={e => (e.currentTarget.style.background = 'linear-gradient(180deg, #6B1A1A 0%, #4A0E0E 100%)')}
                >
                  {t('fold')}
                </button>

                {/* Timebank button */}
                {!timebankActive && (
                  <button
                    onClick={() => socketRef.current?.emit('timebank:activate', { roomCode: code })}
                    title="Timebank kullan"
                    className="flex flex-col items-center justify-center rounded-lg font-bold text-xs transition-all active:scale-95 select-none touch-target flex-none"
                    style={{
                      width: 52,
                      height: 68,
                      background: 'rgba(120,80,0,0.7)',
                      border: '1px solid rgba(234,179,8,0.5)',
                      color: '#fde047',
                      borderRadius: 8,
                    }}
                  >
                    <span style={{ fontSize: 16, lineHeight: 1 }}>⏱</span>
                    <span style={{ fontSize: 9, marginTop: 2 }}>Bank</span>
                  </button>
                )}

                {/* Check or Call — dark red GGPoker style */}
                {canCheck ? (
                  <button
                    onClick={() => sendAction('check')}
                    className="flex-1 flex items-center justify-center rounded-lg font-bold text-[15px] transition-all active:scale-95 select-none touch-target game-action-btn"
                    style={{
                      height: 68,
                      background: 'linear-gradient(180deg, #6B1A1A 0%, #4A0E0E 100%)',
                      border: '1px solid #8B2222',
                      color: '#ffffff',
                      borderRadius: 8,
                    }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'linear-gradient(180deg, #7d2020 0%, #5a1212 100%)')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'linear-gradient(180deg, #6B1A1A 0%, #4A0E0E 100%)')}
                  >
                    {t('check')}
                  </button>
                ) : (
                  <button
                    onClick={() => sendAction('call')}
                    className="flex-1 flex flex-col items-center justify-center rounded-lg font-bold transition-all active:scale-95 select-none touch-target game-action-btn"
                    style={{
                      height: 68,
                      background: 'linear-gradient(180deg, #6B1A1A 0%, #4A0E0E 100%)',
                      border: '1px solid #8B2222',
                      color: '#ffffff',
                      borderRadius: 8,
                    }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'linear-gradient(180deg, #7d2020 0%, #5a1212 100%)')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'linear-gradient(180deg, #6B1A1A 0%, #4A0E0E 100%)')}
                  >
                    <span style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.1 }}>{t('call')} {formatBB(callAmount, gameState.bigBlind)} BB</span>
                    <span style={{ fontSize: 11, fontWeight: 400, opacity: 0.75 }}>{callAmount} chips</span>
                  </button>
                )}

                {/* Raise or Bet — slightly brighter red to distinguish */}
                {canRaise && (
                  <button
                    onClick={() => sendAction('raise', clampedRaise)}
                    className="flex-1 flex flex-col items-center justify-center rounded-lg font-bold transition-all active:scale-95 select-none touch-target game-action-btn"
                    style={{
                      height: 68,
                      background: 'linear-gradient(180deg, #8B1A1A 0%, #6B0E0E 100%)',
                      border: '1px solid #BB2222',
                      color: '#ffffff',
                      borderRadius: 8,
                    }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'linear-gradient(180deg, #a02020 0%, #7d1010 100%)')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'linear-gradient(180deg, #8B1A1A 0%, #6B0E0E 100%)')}
                  >
                    <span style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.1 }}>
                      {gameState.currentBet > 0 ? 'Raise' : 'Bet'} {formatBB(clampedRaise, gameState.bigBlind)} BB
                    </span>
                    <span style={{ fontSize: 11, fontWeight: 400, opacity: 0.75 }}>{clampedRaise} chips</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── HUD: Pot odds + SPR + Effective Stack + All-in Equity ────────────── */}
      {myPlayer && totalPot > 0 && (showActionPanel || gameState.allInEquities?.[myPlayer.userId] !== undefined) && (
        <div className="fixed z-30 bottom-[calc(var(--action-panel-h,180px)+6px)] left-1/2 -translate-x-1/2 pointer-events-none">
          <div
            className="flex items-center gap-3 px-3 py-1.5 rounded-xl border text-center shadow-lg"
            style={{ background: 'rgba(6,10,20,0.88)', border: '1px solid rgba(255,255,255,0.08)', backdropFilter: 'blur(12px)' }}
          >
            {/* SPR */}
            {showActionPanel && (() => {
              const spr = myPlayer.chips / totalPot;
              const sprColor = spr < 4 ? '#ef4444' : spr < 13 ? '#eab308' : '#22c55e';
              const sprLabel = spr < 4 ? 'Short' : spr < 13 ? 'Mid' : 'Deep';
              return (
                <div className="flex flex-col items-center">
                  <span className="text-slate-600 text-[8px] font-semibold uppercase tracking-widest">SPR</span>
                  <span className="font-bold text-xs" style={{ color: sprColor }}>
                    {spr.toFixed(1)} <span className="text-[9px] font-normal">{sprLabel}</span>
                  </span>
                </div>
              );
            })()}

            {/* Effective stack */}
            {showActionPanel && (() => {
              const opponents = gameState.players.filter(p => p.userId !== myPlayer.userId && !p.isFolded && p.isActive);
              if (!opponents.length) return null;
              const effStack = Math.min(myPlayer.chips, Math.max(...opponents.map(p => p.chips)));
              const effBB = gameState.bigBlind > 0 ? (effStack / gameState.bigBlind).toFixed(0) : '';
              return (
                <>
                  <div className="w-px h-6 bg-white/10" />
                  <div className="flex flex-col items-center">
                    <span className="text-slate-600 text-[8px] font-semibold uppercase tracking-widest">Eff. Stack</span>
                    <span className="font-bold text-xs text-slate-200">
                      {effStack.toLocaleString()} <span className="text-[9px] font-normal text-slate-500">({effBB}bb)</span>
                    </span>
                  </div>
                </>
              );
            })()}

            {/* Divider */}
            {showActionPanel && showPotOdds && <div className="w-px h-6 bg-white/10" />}

            {/* Pot odds */}
            {showActionPanel && showPotOdds && (
              <div className="flex flex-col items-center">
                <span className="text-slate-600 text-[8px] font-semibold uppercase tracking-widest">Pot Odds</span>
                <span
                  className="font-bold text-xs"
                  style={{ color: requiredEquityPct <= 25 ? '#22c55e' : requiredEquityPct <= 33 ? '#eab308' : '#ef4444' }}
                >
                  {potOddsRatio.toFixed(1)}:1
                  <span className="text-[9px] font-normal ml-1">({requiredEquityPct}%)</span>
                </span>
              </div>
            )}

            {/* All-in equity */}
            {(() => {
              const eq = gameState.allInEquities?.[myPlayer.userId];
              if (eq === undefined) return null;
              return (
                <>
                  {showActionPanel && <div className="w-px h-6 bg-white/10" />}
                  <div className="flex flex-col items-center">
                    <span className="text-slate-600 text-[8px] font-semibold uppercase tracking-widest">Equity</span>
                    <span
                      className="font-bold text-sm"
                      style={{ color: eq >= 60 ? '#22c55e' : eq >= 40 ? '#eab308' : '#ef4444' }}
                    >
                      {eq}%
                    </span>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* ── Pre-action panel ────────────────────────────────────────────────── */}
      {showPreActionPanel && (
        <div
          className="fixed z-30 bottom-3 right-3 sm:right-5 shadow-xl"
          style={{
            background: 'rgba(0,0,0,0.75)',
            backdropFilter: 'blur(10px)',
            border: '1px solid rgba(255,255,255,0.07)',
            borderRadius: 12,
            padding: '10px 12px',
          }}
        >
          <p className="text-center text-slate-500 text-[9px] mb-2 font-medium tracking-widest uppercase">Ön Aksiyon</p>
          <div className="flex flex-col gap-1.5">
            {/* helper for pre-action checkbox rows */}
            {([
              { label: 'Sonraki Elde Oturma', on: sitOutNextHand, toggle: () => setSitOutNextHand(o => !o) },
              { label: "BB'de Oturma",        on: sitOutAtBB,      toggle: () => setSitOutAtBB(o => !o) },
            ] as { label: string; on: boolean; toggle: () => void }[]).map(({ label, on, toggle }) => (
              <button key={label} onClick={toggle}
                className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium transition-all text-left select-none"
                style={{
                  background: on ? 'rgba(230,81,0,0.18)' : 'rgba(255,255,255,0.04)',
                  border: `1px solid ${on ? 'rgba(230,81,0,0.55)' : 'rgba(255,255,255,0.1)'}`,
                  borderRadius: 6,
                  color: on ? '#fb923c' : '#cbd5e1',
                }}>
                <div className="w-3.5 h-3.5 rounded flex items-center justify-center border flex-none transition-all"
                  style={{ borderColor: on ? '#E65100' : 'rgba(255,255,255,0.25)', background: on ? '#E65100' : 'transparent' }}>
                  {on && <span style={{ fontSize: 7, fontWeight: 900, color: '#fff', lineHeight: 1 }}>✓</span>}
                </div>
                {label}
              </button>
            ))}
            {/* Auto-check (when no bet) */}
            {!preActionHasBet && (() => {
              const on = preCheck;
              return (
                <button onClick={() => { setPreCheck(o => !o); setPendingAction(null); }}
                  className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium transition-all text-left select-none"
                  style={{
                    background: on ? 'rgba(230,81,0,0.18)' : 'rgba(255,255,255,0.04)',
                    border: `1px solid ${on ? 'rgba(230,81,0,0.55)' : 'rgba(255,255,255,0.1)'}`,
                    borderRadius: 6,
                    color: on ? '#fb923c' : '#cbd5e1',
                  }}>
                  <div className="w-3.5 h-3.5 rounded flex items-center justify-center border flex-none transition-all"
                    style={{ borderColor: on ? '#E65100' : 'rgba(255,255,255,0.25)', background: on ? '#E65100' : 'transparent' }}>
                    {on && <span style={{ fontSize: 7, fontWeight: 900, color: '#fff', lineHeight: 1 }}>✓</span>}
                  </div>
                  Check / Fold
                </button>
              );
            })()}
            {/* Fold / Call pre-actions when there's a bet */}
            {preActionHasBet && (
              <>
                <button
                  onClick={() => { setPendingAction(prev => prev === 'fold' ? null : 'fold'); setPreCheck(false); }}
                  className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium transition-all text-left select-none"
                  style={{
                    background: pendingAction === 'fold' ? 'rgba(230,81,0,0.18)' : 'rgba(255,255,255,0.04)',
                    border: `1px solid ${pendingAction === 'fold' ? 'rgba(230,81,0,0.55)' : 'rgba(255,255,255,0.1)'}`,
                    borderRadius: 6,
                    color: pendingAction === 'fold' ? '#fb923c' : '#cbd5e1',
                  }}>
                  <div className="w-3.5 h-3.5 rounded flex items-center justify-center border flex-none transition-all"
                    style={{ borderColor: pendingAction === 'fold' ? '#E65100' : 'rgba(255,255,255,0.25)', background: pendingAction === 'fold' ? '#E65100' : 'transparent' }}>
                    {pendingAction === 'fold' && <span style={{ fontSize: 7, fontWeight: 900, color: '#fff', lineHeight: 1 }}>✓</span>}
                  </div>
                  Fold
                </button>
                <button
                  onClick={() => { setPendingAction(prev => prev === 'call' ? null : 'call'); setPreCheck(false); }}
                  className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium transition-all text-left select-none"
                  style={{
                    background: pendingAction === 'call' ? 'rgba(230,81,0,0.18)' : 'rgba(255,255,255,0.04)',
                    border: `1px solid ${pendingAction === 'call' ? 'rgba(230,81,0,0.55)' : 'rgba(255,255,255,0.1)'}`,
                    borderRadius: 6,
                    color: pendingAction === 'call' ? '#fb923c' : '#cbd5e1',
                  }}>
                  <div className="w-3.5 h-3.5 rounded flex items-center justify-center border flex-none transition-all"
                    style={{ borderColor: pendingAction === 'call' ? '#E65100' : 'rgba(255,255,255,0.25)', background: pendingAction === 'call' ? '#E65100' : 'transparent' }}>
                    {pendingAction === 'call' && <span style={{ fontSize: 7, fontWeight: 900, color: '#fff', lineHeight: 1 }}>✓</span>}
                  </div>
                  Call Any ({formatBB(callAmount, gameState.bigBlind)} BB)
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── Rabbit hunting — show when folded and board not complete ───────── */}
      {myPlayer && myPlayer.isFolded && !isShowdownActive && gameState.communityCards.length < 5 && !gameState.tournamentId && (
        <div className="fixed z-30 bottom-3 right-3 sm:right-5 flex flex-col items-end gap-2">
          {!rabbitCards && (
            <button
              onClick={handleRabbitHunt}
              disabled={rabbitUsed}
              className="px-4 py-2 bg-purple-900/80 hover:bg-purple-800/80 border border-purple-700/60 text-purple-200 text-sm font-semibold rounded-xl shadow-xl transition-colors disabled:opacity-50 backdrop-blur-sm"
            >
              {rabbitUsed ? 'Bekleniyor…' : 'Kartları Gör 👁 (5 çip)'}
            </button>
          )}
          {rabbitCards && rabbitCards.length > 0 && (
            <div className="flex gap-1.5 bg-purple-950/90 border border-purple-700/50 rounded-xl p-2 shadow-2xl backdrop-blur-sm">
              <span className="text-purple-300 text-[10px] font-bold self-center mr-1">👁</span>
              {rabbitCards.map((c, i) => <CardFace key={i} card={c} size="sm" faceStyle={cardFaceStyle} />)}
            </div>
          )}
        </div>
      )}

      {/* ── Rebuy — fixed bottom-center ───────────────────────────────────── */}
      {myPlayer && myPlayer.chips === 0 && (
        <div className="fixed z-40 bottom-3 left-1/2 -translate-x-1/2">
          <button
            onClick={sendRebuy}
            className="px-6 py-3 min-h-12 bg-amber-800 hover:bg-amber-700 active:bg-amber-900 text-amber-100 font-bold rounded-xl text-sm transition-colors border border-amber-700 shadow-2xl"
          >
            1.000 Çip Al
          </button>
        </div>
      )}

      {/* ── Bottom-left fixed controls ───────────────────────────────────── */}
      {/* Chat toggle */}
      <button
        onClick={() => setChatOpen(o => !o)}
        className="fixed z-40 bottom-5 left-5 w-11 h-11 flex items-center justify-center rounded-full shadow-2xl transition-all"
        style={{
          background: chatOpen ? 'rgba(22,163,74,0.9)' : 'rgba(13,26,16,0.9)',
          border: chatOpen ? '1px solid rgba(34,197,94,0.5)' : '1px solid rgba(26,51,32,0.8)',
          backdropFilter: 'blur(8px)',
        }}
        title={chatOpen ? 'Sohbeti kapat' : 'Sohbeti aç'}
      >
        💬
      </button>

      {/* Emote bar */}
      {myPlayer && (
        <div className="fixed z-40 bottom-5 left-[68px] flex items-center">
          <div className="flex gap-1 bg-black/70 border border-white/8 rounded-full px-2 py-1.5 backdrop-blur-sm shadow-xl">
            {['😎','🤔','😂','😮','💀','🔥','👏','🤑'].map(emoji => (
              <button
                key={emoji}
                onClick={() => {
                  if (Date.now() - reactionCooldownRef.current < 2000) return;
                  reactionCooldownRef.current = Date.now();
                  socketRef.current?.emit('game:chat', { roomCode: code, message: emoji });
                }}
                className="text-base hover:scale-125 active:scale-90 transition-transform leading-none"
                title={emoji}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Straddle toggle — shown during showdown/countdown, not in tournaments */}
      {myPlayer && isShowdownActive && !gameState.tournamentId && (
        <button
          onClick={() => {
            setStraddleOn(o => !o);
            socketRef.current?.emit('game:straddle', { roomCode: code });
          }}
          className={`fixed z-40 bottom-5 left-[396px] h-11 px-3 flex items-center rounded-full text-xs font-bold shadow-2xl border transition-colors ${
            straddleOn
              ? 'bg-cyan-800 border-cyan-600 text-white'
              : 'bg-[#0d1a10] border-[#1a3320] text-slate-500 hover:border-cyan-800 hover:text-cyan-400'
          }`}
          title="Straddle — sonraki elde 2×BB kör bahis yap"
        >
          STR
        </button>
      )}

      {/* Sit-out toggle — only when seated */}
      {myPlayer && (
        <button
          onClick={handleToggleSitOut}
          disabled={sitOutLoading}
          className={`fixed z-40 bottom-5 left-[340px] h-11 px-4 flex items-center rounded-full text-xs font-bold shadow-2xl border transition-colors disabled:opacity-50 ${
            isSittingOut
              ? 'bg-green-700 border-green-600 text-white hover:bg-green-600'
              : 'bg-[#0d1a10] border-[#1a3320] text-slate-300 hover:border-amber-700/60 hover:bg-[#101e13]'
          }`}
          title={isSittingOut ? 'Sonraki elde oyna' : 'Sonraki elden bekle'}
        >
          {isSittingOut ? 'Oyna' : 'Dur'}
        </button>
      )}

      {/* ── Session Stats overlay ──────────────────────────────────────────── */}
      {statsOpen && (() => {
        const elapsed = sessionStartRef.current > 0 ? Math.floor((Date.now() - sessionStartRef.current + sessionTick * 0) / 1000) : 0;
        void sessionTick; // refresh
        const h = Math.floor(elapsed / 3600);
        const m = Math.floor((elapsed % 3600) / 60);
        const s = elapsed % 60;
        const duration = h > 0
          ? `${h}s ${String(m).padStart(2,'0')}d ${String(s).padStart(2,'0')}s`
          : `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
        const meNow = gameState.players.find(p => p.userId === (user?.id ?? ''));
        const currentChips = meNow?.chips ?? sessionStartChipsRef.current;
        const netChips = currentChips - sessionStartChipsRef.current;
        const handsPlayed = sessionHandsRef.current;
        const biggestPot = sessionBiggestPotRef.current;
        const currentBB = gameState.bigBlind > 0 ? Math.round((currentChips / gameState.bigBlind) * 10) / 10 : 0;
        // Chip sparkline
        const hist = chipHistoryRef.current;
        const sparkW = 224, sparkH = 40;
        let sparkPath = '';
        if (hist.length >= 2) {
          const minC = Math.min(...hist.map(h => h.chips));
          const maxC = Math.max(...hist.map(h => h.chips));
          const range = maxC - minC || 1;
          const pts = hist.map((h, i) => {
            const x = (i / (hist.length - 1)) * sparkW;
            const y = sparkH - ((h.chips - minC) / range) * sparkH;
            return `${x},${y}`;
          });
          sparkPath = `M ${pts.join(' L ')}`;
        }
        // Goal progress
        const goalProgress = sessionGoal
          ? sessionGoal.type === 'win'
            ? Math.min(1, Math.max(0, netChips / sessionGoal.amount))
            : Math.min(1, Math.max(0, -netChips / sessionGoal.amount))
          : null;
        const goalReached = sessionGoal
          ? (sessionGoal.type === 'win' ? netChips >= sessionGoal.amount : netChips <= -sessionGoal.amount)
          : false;
        return (
          <div className="fixed z-30 right-2 top-14 w-64 bg-[#0d1a10]/97 backdrop-blur-md border border-[#1a3320] rounded-2xl shadow-2xl p-4">
            <div className="flex items-center justify-between mb-3">
              <span className="text-slate-200 text-xs font-semibold uppercase tracking-wide">📊 Seans</span>
              <button onClick={() => setStatsOpen(false)} className="text-slate-500 hover:text-slate-300 text-sm leading-none">✕</button>
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-400">Süre</span>
                <span className="text-slate-200 font-mono">{duration}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">El</span>
                <span className="text-slate-200">{handsPlayed}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Net çip</span>
                <span className={netChips >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                  {netChips >= 0 ? '+' : ''}{netChips.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">En büyük pot</span>
                <span className="text-slate-200">{biggestPot.toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Mevcut BB</span>
                <span className="text-slate-200">{currentBB}</span>
              </div>
            </div>
            {/* Chip chart sparkline */}
            {hist.length >= 2 && (
              <div className="mt-3">
                <p className="text-slate-600 text-[9px] mb-1 uppercase tracking-wide">Çip Grafiği</p>
                <svg width={sparkW} height={sparkH} className="w-full" viewBox={`0 0 ${sparkW} ${sparkH}`}>
                  <path d={sparkPath} fill="none" stroke={netChips >= 0 ? '#10b981' : '#f87171'} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
            )}
            {/* Goal */}
            {sessionGoal && (
              <div className={`mt-3 p-2 rounded-lg border ${goalReached ? 'border-yellow-600/50 bg-yellow-900/20' : 'border-[#1a3320] bg-white/5'}`}>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-slate-400 text-[10px]">{sessionGoal.type === 'win' ? '🎯 Kazanç Hedefi' : '🛑 Stop-Loss'}</span>
                  {goalReached && <span className="text-yellow-400 text-[10px] font-bold">✓ Ulaşıldı!</span>}
                </div>
                <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                  <div className="h-full rounded-full transition-all" style={{ width: `${Math.round((goalProgress ?? 0) * 100)}%`, background: sessionGoal.type === 'win' ? '#10b981' : '#f87171' }} />
                </div>
                <p className="text-slate-500 text-[9px] mt-1">{Math.round((goalProgress ?? 0) * 100)}% / {sessionGoal.amount.toLocaleString()} çip</p>
              </div>
            )}
            <button
              onClick={() => setGoalModalOpen(true)}
              className="mt-3 w-full text-slate-500 hover:text-slate-300 text-[10px] text-center transition-colors"
            >{sessionGoal ? 'Hedefi Değiştir' : '+ Hedef Belirle'}</button>
          </div>
        );
      })()}

      {/* ── Goal setting modal ─────────────────────────────────────────────── */}
      {goalModalOpen && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onClick={e => { if (e.target === e.currentTarget) setGoalModalOpen(false); }}>
          <div className="bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-5 w-full max-w-xs shadow-2xl">
            <h3 className="text-white font-bold mb-4">Seans Hedefi Belirle</h3>
            <div className="space-y-3">
              <div>
                <label className="text-slate-400 text-xs block mb-1">Hedef Çip Miktarı</label>
                <input type="number" value={goalInput} onChange={e => setGoalInput(e.target.value)}
                  placeholder="1000" min={1}
                  className="w-full bg-[#101e13] border border-[#1a3320] rounded-lg px-3 py-2 text-white text-sm outline-none focus:border-green-600" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => {
                    const amount = parseInt(goalInput, 10);
                    if (!amount || amount <= 0) return;
                    const goal = { type: 'win' as const, amount };
                    setSessionGoal(goal);
                    try { localStorage.setItem('poker-session-goal', JSON.stringify(goal)); } catch { /* ignore */ }
                    setGoalModalOpen(false);
                  }}
                  className="bg-green-800 hover:bg-green-700 text-white text-sm font-semibold py-2 rounded-xl transition-colors"
                >🎯 Kazanç Hedefi</button>
                <button
                  onClick={() => {
                    const amount = parseInt(goalInput, 10);
                    if (!amount || amount <= 0) return;
                    const goal = { type: 'stop_loss' as const, amount };
                    setSessionGoal(goal);
                    try { localStorage.setItem('poker-session-goal', JSON.stringify(goal)); } catch { /* ignore */ }
                    setGoalModalOpen(false);
                  }}
                  className="bg-red-900/60 hover:bg-red-800/60 text-red-300 text-sm font-semibold py-2 rounded-xl transition-colors"
                >🛑 Stop-Loss</button>
              </div>
              {sessionGoal && (
                <button onClick={() => {
                  setSessionGoal(null);
                  try { localStorage.removeItem('poker-session-goal'); } catch { /* ignore */ }
                  setGoalModalOpen(false);
                }} className="w-full text-slate-500 hover:text-slate-300 text-xs transition-colors">Hedefi Kaldır</button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Session Summary modal (shown on game:over) ────────────────────── */}
      {sessionSummary && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-6 w-full max-w-sm shadow-2xl text-center">
            <p className="text-slate-400 text-xs uppercase tracking-widest mb-2">Seans Özeti</p>
            <div className={`text-4xl font-extrabold mb-1 ${sessionSummary.chips >= sessionSummary.startChips ? 'text-emerald-400' : 'text-red-400'}`}>
              {sessionSummary.chips >= sessionSummary.startChips ? '+' : ''}{(sessionSummary.chips - sessionSummary.startChips).toLocaleString()} 🪙
            </div>
            <p className="text-slate-500 text-sm mb-5">{sessionSummary.hands} el · {Math.floor(sessionSummary.elapsed / 60)}d {sessionSummary.elapsed % 60}s</p>
            <div className="grid grid-cols-2 gap-3 text-sm mb-5">
              <div className="bg-white/5 rounded-xl p-3">
                <p className="text-slate-500 text-xs mb-1">Başlangıç</p>
                <p className="text-white font-bold">{sessionSummary.startChips.toLocaleString()}</p>
              </div>
              <div className="bg-white/5 rounded-xl p-3">
                <p className="text-slate-500 text-xs mb-1">Bitiş</p>
                <p className="text-white font-bold">{sessionSummary.chips.toLocaleString()}</p>
              </div>
              <div className="bg-white/5 rounded-xl p-3 col-span-2">
                <p className="text-slate-500 text-xs mb-1">En Büyük Pot</p>
                <p className="text-white font-bold">{sessionSummary.biggestPot.toLocaleString()}</p>
              </div>
            </div>
            {/* Bankroll tip */}
            <div className="bg-blue-950/40 border border-blue-800/30 rounded-xl p-3 text-left mb-4">
              <p className="text-blue-300 text-xs font-bold mb-1">💡 Bankroll Tavsiyesi</p>
              <p className="text-slate-400 text-xs">
                {sessionSummary.chips < sessionSummary.startChips * 0.7
                  ? 'Bu seans zor geçti. Küçük stake\'lere geçmeyi düşün ve stop-loss belirle.'
                  : sessionSummary.chips > sessionSummary.startChips * 1.5
                  ? 'Harika seans! Kazançlarının bir kısmını güvende tut ve stop-loss kullan.'
                  : sessionSummary.hands > 100
                  ? 'Uzun bir seans oldu. Ara vermen verimliliğini artırabilir.'
                  : 'İyi seans! Tutarlılık başarının anahtarıdır.'}
              </p>
            </div>
            <p className="text-slate-600 text-xs">Lobi&apos;ye yönlendiriliyorsun…</p>
          </div>
        </div>
      )}

      {/* ── Hand History panel — slides in from right ───────────────────────── */}
      <div
        className={[
          'fixed z-30 right-2 top-14 w-80 flex flex-col',
          'bg-[#0d1a10]/97 backdrop-blur-md border border-[#1a3320] rounded-2xl shadow-2xl',
          'transition-all duration-300',
          handHistoryOpen ? 'opacity-100 translate-x-0' : 'opacity-0 translate-x-[calc(100%+20px)] pointer-events-none',
        ].join(' ')}
        style={{ maxHeight: 'calc(100vh - 70px)' }}
      >
        <div className="flex-none flex items-center justify-between px-3 py-2 border-b border-[#1a3320]">
          <span className="text-slate-300 text-xs font-semibold tracking-wide uppercase">📋 El Geçmişi</span>
          <button className="text-slate-500 hover:text-slate-300 text-sm leading-none" onClick={() => setHandHistoryOpen(false)}>✕</button>
        </div>
        <div className="flex-1 overflow-y-auto min-h-0">
          {handHistory.length === 0 ? (
            <div className="flex items-center justify-center h-32 text-slate-600 text-sm">Henüz el oynanmadı</div>
          ) : (
            handHistory.map(h => {
              const me = h.players.find(p => p.userId === (user?.id ?? ''));
              const delta = me?.chipDelta ?? 0;
              const cardStr = (cards: string[]) => cards.map(c => {
                const suit = c.slice(-1);
                const rank = c.slice(0, -1);
                const suitMap: Record<string, string> = { h: '♥', d: '♦', s: '♠', c: '♣' };
                return `${rank}${suitMap[suit] ?? suit}`;
              }).join(' ');
              return (
                <div key={h.id} className="border-b border-[#1a3320] px-3 py-2.5 hover:bg-[#101e13] transition-colors">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-slate-400 text-xs font-semibold">El #{h.handNumber}</span>
                    <div className="flex items-center gap-2">
                      {me && (
                        <span className={`text-xs font-bold ${delta >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                          {delta >= 0 ? '+' : ''}{delta}
                        </span>
                      )}
                      <a href={`/hands/${h.id}`} target="_blank" rel="noreferrer"
                        className="text-[10px] text-blue-500 hover:text-blue-400 underline"
                        onClick={e => e.stopPropagation()}
                      >Detay</a>
                    </div>
                  </div>
                  {me && me.holeCards.length > 0 && (
                    <p className="text-yellow-300 text-[11px] font-mono mb-0.5">{cardStr(me.holeCards)}</p>
                  )}
                  {h.communityCards.length > 0 && (
                    <p className="text-slate-400 text-[10px] font-mono mb-0.5">{cardStr(h.communityCards)}</p>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 text-[10px]">Pot: {h.pot.toLocaleString()}</span>
                    <span className="text-slate-400 text-[10px]">🏆 {h.winnerNames.join(', ')}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* ── Achievement toasts ──────────────────────────────────────────────── */}
      {achievementToasts.length > 0 && (
        <div className="fixed top-16 right-3 z-50 flex flex-col gap-2 pointer-events-none">
          {achievementToasts.map(t => {
            const meta = ACHIEVEMENT_META[t.type] ?? { icon: '🎖', label: t.type };
            return (
              <div
                key={t.id}
                className="flex items-center gap-3 bg-yellow-950/95 border border-yellow-700/60 rounded-xl px-4 py-3 shadow-2xl backdrop-blur-sm"
                style={{ animation: 'bj-result-in 0.4s ease-out' }}
              >
                <span className="text-2xl">{meta.icon}</span>
                <div>
                  <p className="text-yellow-300 text-xs font-bold leading-none mb-0.5">Başarım Kazanıldı!</p>
                  <p className="text-white text-sm font-semibold">{meta.label}</p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Seat-available popup ─────────────────────────────────────────────── */}
      {seatAvailablePopup && (
        <div className="fixed z-[70] inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0d1117] border border-amber-700/50 rounded-2xl shadow-2xl w-80 overflow-hidden">
            <div className="h-1 bg-gradient-to-r from-amber-600 via-yellow-400 to-amber-600" />
            <div className="px-6 py-5 flex flex-col items-center gap-4 text-center">
              <div className="w-14 h-14 rounded-full bg-amber-900/30 border border-amber-700/50 flex items-center justify-center text-3xl">⏳</div>
              <div>
                <p className="text-white font-bold text-base">Koltuk Müsait!</p>
                <p className="text-slate-400 text-sm mt-1">
                  {seatAvailablePopup.roomCode} masasında bir koltuk açıldı.
                </p>
                <p className="text-amber-400 text-2xl font-bold mt-2 tabular-nums">{seatAvailableSecsLeft}s</p>
              </div>
              <div className="flex gap-3 w-full">
                <button
                  disabled={joiningFromWaitList}
                  onClick={async () => {
                    setJoiningFromWaitList(true);
                    try {
                      await api.delete(`/rooms/${seatAvailablePopup.roomCode}/waiting-list`);
                      setWaitingListPos(null);
                      setSeatAvailablePopup(null);
                      router.push(`/room/${seatAvailablePopup.roomCode}/game`);
                    } finally { setJoiningFromWaitList(false); }
                  }}
                  className="flex-1 py-2.5 rounded-xl text-sm font-bold bg-amber-600 hover:bg-amber-500 text-white transition-colors disabled:opacity-60"
                >
                  {joiningFromWaitList ? 'Oturuluyor…' : 'Otur'}
                </button>
                <button
                  onClick={async () => {
                    try { await api.delete(`/rooms/${seatAvailablePopup.roomCode}/waiting-list`); } catch { /* ignore */ }
                    setWaitingListPos(null);
                    setSeatAvailablePopup(null);
                  }}
                  className="flex-1 py-2.5 rounded-xl text-sm font-semibold border border-[#30363d] text-slate-400 hover:text-slate-200 hover:border-slate-500 transition-colors"
                >Reddet</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Player stats popup ──────────────────────────────────────────────── */}
      {statsPopup && (
        <div className="fixed z-[60] inset-0" onClick={() => setStatsPopup(null)}>
          <div
            className="absolute bg-[#0d1117] border border-[#21262d] rounded-2xl shadow-2xl w-64 overflow-hidden"
            style={{
              left: Math.min(statsPopup.x + 10, window.innerWidth - 280),
              top: Math.min(statsPopup.y - 10, window.innerHeight - 360),
            }}
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="relative bg-gradient-to-br from-[#1a1f2e] to-[#0d1117] border-b border-[#21262d] px-4 py-3">
              <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-transparent via-blue-500/40 to-transparent" />
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[#161b22] border border-[#30363d] flex items-center justify-center text-2xl leading-none shrink-0">
                  {statsPopup.avatar.startsWith('data:') ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={statsPopup.avatar} alt="" className="w-full h-full rounded-full object-cover" />
                  ) : statsPopup.avatar}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-white font-bold text-sm truncate">{statsPopup.username}</p>
                  <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                    {statsPopup.isMe && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-blue-900/50 border border-blue-700/50 text-blue-300">Sen</span>}
                    {statsPopup.isBot && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-slate-800 border border-slate-600 text-slate-300">🤖 Bot</span>}
                  </div>
                </div>
                <button onClick={() => setStatsPopup(null)} className="text-slate-600 hover:text-slate-400 text-lg leading-none ml-1">×</button>
              </div>
            </div>

            {/* Stats */}
            <div className="p-3 space-y-2">
              {(() => {
                const hud = playerHud[statsPopup.userId];
                return (
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { label: 'Oynanan El', value: hud ? hud.handsPlayed.toLocaleString() : '—' },
                      { label: 'VPIP', value: hud ? `${hud.vpip}%` : '—' },
                    ].map(({ label, value }) => (
                      <div key={label} className="bg-[#161b22] rounded-xl px-3 py-2">
                        <p className="text-slate-600 text-[10px] font-semibold uppercase tracking-wide">{label}</p>
                        <p className="text-slate-200 text-sm font-bold mt-0.5">{value}</p>
                      </div>
                    ))}
                  </div>
                );
              })()}

              {/* Note field (only for other players) */}
              {!statsPopup.isMe && !statsPopup.isBot && (
                <div>
                  <p className="text-slate-500 text-[10px] font-semibold uppercase tracking-wide mb-1">Not</p>
                  <textarea
                    key={statsPopup.username}
                    defaultValue={playerNotes[statsPopup.username] ?? ''}
                    rows={2}
                    className="w-full bg-[#161b22] border border-[#30363d] rounded-lg px-2.5 py-1.5 text-slate-200 text-xs resize-none focus:outline-none focus:border-[#1f6feb]/60 placeholder-slate-700 transition-colors"
                    placeholder="Bu oyuncu hakkında not al…"
                    onBlur={e => {
                      const text = e.target.value;
                      const updated = { ...playerNotes, [statsPopup.username]: text };
                      if (!text.trim()) delete updated[statsPopup.username];
                      setPlayerNotes(updated);
                      try { localStorage.setItem('poker:player-notes', JSON.stringify(updated)); } catch { /* ignore */ }
                    }}
                  />
                </div>
              )}

              {/* Self = profile link */}
              {statsPopup.isMe && (
                <button
                  onClick={() => { setStatsPopup(null); router.push('/profile'); }}
                  className="w-full py-2 rounded-xl text-xs font-semibold bg-[#1f6feb] hover:bg-[#388bfd] text-white transition-colors"
                >
                  Profilime Git →
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Player note popup ───────────────────────────────────────────────── */}
      {notePopup && (
        <div
          className="fixed z-[60] inset-0"
          onClick={() => setNotePopup(null)}
        >
          <div
            className="absolute bg-[#0d1a10] border border-[#1a3320] rounded-xl shadow-2xl p-3 w-64"
            style={{ left: Math.min(notePopup.x, window.innerWidth - 280), top: Math.min(notePopup.y, window.innerHeight - 180) }}
            onClick={e => e.stopPropagation()}
          >
            <p className="text-slate-400 text-xs font-semibold mb-2">📝 {notePopup.username} hakkında not</p>
            <textarea
              ref={noteTextRef}
              defaultValue={playerNotes[notePopup.username] ?? ''}
              rows={3}
              className="w-full bg-[#060d08] border border-[#1a3320] rounded-lg px-2 py-1.5 text-slate-200 text-sm resize-none focus:outline-none focus:border-green-600"
              placeholder="Bu oyuncu hakkında not al…"
            />
            <div className="flex gap-2 mt-2">
              <button
                onClick={() => saveNote(notePopup.username, noteTextRef.current?.value ?? '')}
                className="flex-1 bg-green-700 hover:bg-green-600 text-white text-xs font-semibold py-1.5 rounded-lg transition-colors"
              >
                Kaydet
              </button>
              <button
                onClick={() => setNotePopup(null)}
                className="px-3 border border-[#1a3320] text-slate-400 text-xs py-1.5 rounded-lg hover:border-slate-600 transition-colors"
              >
                İptal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Bounty toasts ───────────────────────────────────────────────────── */}
      {bountyToasts.length > 0 && (
        <div className="fixed top-32 right-3 z-50 flex flex-col gap-2 pointer-events-none">
          {bountyToasts.map(t => (
            <div
              key={t.id}
              className="flex items-center gap-3 bg-purple-950/95 border border-purple-600/60 rounded-xl px-4 py-3 shadow-2xl backdrop-blur-sm"
              style={{ animation: 'bj-result-in 0.4s ease-out' }}
            >
              <span className="text-2xl">🎁</span>
              <div>
                <p className="text-purple-300 text-xs font-bold leading-none mb-0.5">Gizli Ödül Açıldı!</p>
                <p className="text-white text-sm font-semibold">{t.eliminatedUsername} elenince</p>
                <p className="text-purple-200 text-sm font-bold">+{t.amount} çip kazandın!</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── Hand strength meter ─────────────────────────────────────────────── */}
      {showStrengthMeter && myCards.length > 0 && gameState && gameState.phase !== 'SHOWDOWN' && gameState.phase !== 'WAITING' && (() => {
        const rankVal: Record<string, number> = { A:14,K:13,Q:12,J:11,T:10,'9':9,'8':8,'7':7,'6':6,'5':5,'4':4,'3':3,'2':2 };
        const r1 = rankVal[myCards[0]?.rank ?? '2'] ?? 2;
        const r2 = rankVal[myCards[1]?.rank ?? '2'] ?? 2;
        const suited = myCards.length >= 2 && myCards[0]?.suit === myCards[1]?.suit;
        const paired = myCards.length >= 2 && myCards[0]?.rank === myCards[1]?.rank;
        const hi = Math.max(r1, r2), lo = Math.min(r1, r2);
        const cc = gameState.communityCards;
        let strength = 0; // 0-100

        if (cc.length === 0) {
          // Pre-flop Sklansky-ish
          if (paired) strength = hi >= 14 ? 95 : hi >= 12 ? 85 : hi >= 10 ? 72 : hi >= 7 ? 60 : 50;
          else if (hi === 14 && lo >= 13) strength = suited ? 82 : 78;
          else if (hi === 14 && lo >= 10) strength = suited ? 72 : 65;
          else if (hi === 14) strength = suited ? 58 : 50;
          else if (hi >= 13 && lo >= 10) strength = suited ? 68 : 60;
          else if (hi - lo <= 1 && hi >= 10) strength = suited ? 65 : 55;
          else if (hi - lo <= 2 && suited) strength = 50;
          else if (hi >= 12) strength = suited ? 45 : 38;
          else strength = Math.max(10, 30 + (hi - 7) * 2 + (suited ? 5 : 0) + (hi - lo <= 2 ? 5 : 0));
        } else {
          // Post-flop: rough rank-based + pair bonus
          const allCards = [...myCards, ...cc];
          const ranks = allCards.map(c => rankVal[c.rank] ?? 2);
          const suits = allCards.map(c => c.suit);
          const rankCounts: Record<number, number> = {};
          ranks.forEach(r => { rankCounts[r] = (rankCounts[r] ?? 0) + 1; });
          const counts = Object.values(rankCounts).sort((a, b) => b - a);
          const suitCounts: Record<string, number> = {};
          suits.forEach(s => { suitCounts[s] = (suitCounts[s] ?? 0) + 1; });
          const hasFlushDraw = Object.values(suitCounts).some(c => c >= 4);
          const hasFlush = Object.values(suitCounts).some(c => c >= 5);
          const maxCount = counts[0] ?? 0;
          const secondCount = counts[1] ?? 0;
          if (maxCount === 4) strength = 95;
          else if (maxCount === 3 && secondCount >= 2) strength = 90;
          else if (hasFlush) strength = 82;
          else if (maxCount === 3) strength = 72;
          else if (maxCount === 2 && secondCount === 2) strength = 62;
          else if (maxCount === 2) {
            const pairRank = parseInt(Object.keys(rankCounts).find(k => rankCounts[parseInt(k)] === 2) ?? '0');
            strength = 40 + (pairRank - 2) * 2;
          } else {
            strength = 20 + (hi - 7) * 2 + (hasFlushDraw ? 10 : 0);
          }
        }
        strength = Math.min(100, Math.max(5, strength));
        const label = strength >= 80 ? t('monster') : strength >= 60 ? t('veryStrong') : strength >= 40 ? t('strong') : strength >= 25 ? t('medium') : t('weak');
        const barColor = strength >= 65 ? '#22c55e' : strength >= 40 ? '#eab308' : strength >= 20 ? '#f97316' : '#ef4444';
        return (
          <div className="fixed bottom-[7.5rem] left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-0.5 pointer-events-none w-36 sm:w-44">
            <div className="flex justify-between w-full px-0.5">
              <span className="text-[9px] text-slate-500 font-medium">{t('handStrength')}</span>
              <span className="text-[9px] font-bold" style={{ color: barColor }}>{label}</span>
            </div>
            <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
              <div className="h-full rounded-full transition-all duration-500" style={{ width: `${strength}%`, background: barColor }} />
            </div>
          </div>
        );
      })()}

      {/* ── EV Calculator overlay ───────────────────────────────────────────── */}
      {evOpen && gameState && myPlayer && myCards.length > 0 && (() => {
        const pot = gameState.pot;
        const toCall = callAmount;
        // Pot odds: what % of the pot+call you need to win to break even
        const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;
        // Simplified hand strength heuristic (pre-flop Sklansky-style, post-flop rank-based)
        const communityCount = gameState.communityCards.length;
        const rankVal: Record<string, number> = { A:14,K:13,Q:12,J:11,T:10,'9':9,'8':8,'7':7,'6':6,'5':5,'4':4,'3':3,'2':2 };
        const r1 = rankVal[myCards[0]?.rank ?? '2'] ?? 2;
        const r2 = rankVal[myCards[1]?.rank ?? '2'] ?? 2;
        const suited = myCards[0]?.suit === myCards[1]?.suit;
        const paired = myCards[0]?.rank === myCards[1]?.rank;
        const hi = Math.max(r1, r2), lo = Math.min(r1, r2);
        // Rough equity estimate: pairs ~55%, broadway suited ~48%, connectors ~40%, else ~35%
        let equity: number;
        if (communityCount === 0) {
          if (paired) equity = hi >= 10 ? 0.70 : hi >= 7 ? 0.60 : 0.55;
          else if (hi >= 13 && lo >= 10) equity = suited ? 0.52 : 0.48;
          else if (hi - lo <= 1 && suited) equity = 0.46;
          else if (hi >= 12) equity = suited ? 0.44 : 0.40;
          else equity = suited ? 0.38 : 0.33;
        } else {
          // Post-flop: rough estimate based on card ranks
          equity = 0.35 + (hi - 7) * 0.02 + (paired ? 0.12 : 0) + (suited ? 0.04 : 0);
          equity = Math.min(0.85, Math.max(0.15, equity));
        }
        const activePlayers = gameState.players.filter(p => p.isActive && !p.isFolded).length;
        // Adjust for multi-way pot
        if (activePlayers > 2) equity = equity / (activePlayers * 0.7);
        equity = Math.min(0.95, Math.max(0.05, equity));
        const evCall = toCall > 0 ? equity * (pot + toCall) - toCall : null;
        const evFold = 0;
        const shouldCall = evCall !== null && evCall > evFold;
        const label = equity >= 0.70 ? 'Çok Güçlü' : equity >= 0.55 ? 'Güçlü' : equity >= 0.40 ? 'Orta' : equity >= 0.25 ? 'Zayıf' : 'Çok Zayıf';
        const labelColor = equity >= 0.60 ? 'text-green-400' : equity >= 0.40 ? 'text-yellow-400' : 'text-red-400';
        return (
          <div className="fixed bottom-40 left-3 z-40 w-52 bg-[#0a0f0c]/95 border border-purple-700/50 rounded-2xl p-3 shadow-2xl backdrop-blur-sm pointer-events-none">
            <div className="flex items-center justify-between mb-2">
              <span className="text-purple-300 text-xs font-bold">EV Hesaplayıcı</span>
              <span className={`text-xs font-semibold ${labelColor}`}>{label}</span>
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Tahmini Equity</span>
                <span className="text-white font-semibold">{Math.round(equity * 100)}%</span>
              </div>
              {toCall > 0 && (
                <>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Pot Odds</span>
                    <span className="text-white font-semibold">{Math.round(potOdds * 100)}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Call EV</span>
                    <span className={`font-semibold ${evCall && evCall > 0 ? 'text-green-400' : 'text-red-400'}`}>
                      {evCall !== null ? `${evCall > 0 ? '+' : ''}${Math.round(evCall)} 🪙` : '—'}
                    </span>
                  </div>
                  <div className={`mt-2 rounded-lg px-2 py-1 text-center text-xs font-bold ${shouldCall ? 'bg-green-900/60 text-green-300' : 'bg-red-900/60 text-red-300'}`}>
                    {shouldCall ? '✓ Call karlı' : '✗ Fold düşün'}
                  </div>
                </>
              )}
              {toCall === 0 && (
                <div className="mt-2 rounded-lg px-2 py-1 text-center text-xs font-bold bg-blue-900/60 text-blue-300">
                  Check / Raise değerlendir
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* ── Insurance offer modal ───────────────────────────────────────────── */}
      {insuranceOffer && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-[#0d1a10] border-2 border-blue-600/60 rounded-2xl p-6 w-full max-w-sm shadow-2xl">
            <div className="flex items-center gap-3 mb-4">
              <span className="text-3xl">🛡</span>
              <div>
                <h3 className="text-white font-bold text-lg">{t('insuranceOffer')}</h3>
                <p className="text-blue-300 text-sm">{t('winChance')}: %{insuranceOffer.equity}</p>
              </div>
              <span className="ml-auto text-slate-400 text-sm font-mono">{insuranceCountdown}s</span>
            </div>
            <div className="bg-black/30 rounded-xl p-4 mb-4 space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-slate-400">{t('insurancePremium')}</span>
                <span className="text-red-400 font-bold">-{insuranceOffer.premium.toLocaleString()} 🪙</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-slate-400">{t('ifYouLose')}</span>
                <span className="text-green-400 font-bold">+{insuranceOffer.payout.toLocaleString()} 🪙</span>
              </div>
              <div className="border-t border-white/10 pt-2 flex justify-between text-xs text-slate-500">
                <span>Pot</span>
                <span>{insuranceOffer.pot.toLocaleString()} 🪙</span>
              </div>
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => handleInsuranceRespond(true)}
                className="flex-1 bg-blue-700 hover:bg-blue-600 text-white font-bold py-3 rounded-xl transition-colors"
              >
                {t('accept')}
              </button>
              <button
                onClick={() => handleInsuranceRespond(false)}
                className="flex-1 bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold py-3 rounded-xl transition-colors"
              >
                {t('decline')}
              </button>
            </div>
            {/* countdown bar */}
            <div className="mt-3 h-1 bg-white/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-500 rounded-full transition-all duration-1000"
                style={{ width: `${(insuranceCountdown / Math.ceil((insuranceOffer.timeoutMs) / 1000)) * 100}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* ── Level-up toast ──────────────────────────────────────────────────── */}
      {levelUpToast && (
        <div className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-50 pointer-events-none">
          <div
            className="flex flex-col items-center gap-2 bg-[#0d1a10]/95 border-2 border-yellow-500/70 rounded-2xl px-8 py-5 shadow-2xl backdrop-blur-sm text-center"
            style={{ animation: 'bj-result-in 0.4s ease-out' }}
          >
            <span className="text-5xl">{levelUpToast.level >= 10 ? '💎' : levelUpToast.level >= 7 ? '🥇' : levelUpToast.level >= 4 ? '🥈' : '🥉'}</span>
            <p className="text-yellow-400 font-bold text-xl">Seviye Atladın!</p>
            <p className="text-white text-2xl font-extrabold">Lv. {levelUpToast.level}</p>
            <p className="text-slate-400 text-sm">{levelUpToast.xp.toLocaleString()} XP</p>
          </div>
        </div>
      )}

      {/* ── Multi-table mini-preview bar ────────────────────────────────────── */}
      {myTables.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-40 flex items-center gap-2 px-3 py-1.5 bg-[#060d08]/95 backdrop-blur-sm border-t border-[#1a3320] overflow-x-auto">
          <span className="text-slate-600 text-[10px] shrink-0 mr-1">Diğer Masalar:</span>
          {myTables.map(t => (
            <button
              key={t.code}
              onClick={() => router.push(`/room/${t.code}/game`)}
              className="shrink-0 flex flex-col items-start gap-0.5 bg-[#0d1a10] border border-[#1a3320] hover:border-green-700/60 rounded-lg px-3 py-1 transition-colors"
            >
              <span className="text-white text-[11px] font-semibold leading-none">{t.name}</span>
              <span className="text-slate-500 text-[9px] leading-none">{t.smallBlind}/{t.bigBlind} · {t.code}</span>
            </button>
          ))}
        </div>
      )}

      {/* ── Chat panel — slides in from left when chatOpen ───────────────────── */}
      <div
        className={[
          'fixed z-30 left-2 bottom-20 w-72 flex flex-col',
          'bg-[#0d1a10]/97 backdrop-blur-md border border-[#1a3320] rounded-2xl shadow-2xl',
          'transition-all duration-300',
          chatOpen ? 'opacity-100 translate-x-0' : 'opacity-0 -translate-x-[calc(100%+20px)] pointer-events-none',
        ].join(' ')}
        style={{ maxHeight: 'calc(100vh - 140px)' }}
      >
        {/* Panel header */}
        <div className="flex-none flex items-center justify-between px-3 py-2 border-b border-[#1a3320]">
          <span className="text-slate-300 text-xs font-semibold tracking-wide uppercase">Sohbet</span>
          <button className="text-slate-500 hover:text-slate-300 text-sm leading-none" onClick={() => setChatOpen(false)}>✕</button>
        </div>

        {/* Message list */}
        <div className="flex-1 overflow-y-auto px-2 py-2 space-y-1 min-h-0">
          {chatMessages
            .filter(msg => !mutedUsers.has(msg.username))
            .map(msg => {
              const isGif = /https?:\/\/\S+\.gif(\?[^\s]*)?$/i.test(msg.message);
              if (msg.isSystem) return (
                <div key={msg.id} className="flex items-center justify-center py-1 my-0.5">
                  <span className="text-slate-500 italic text-[10px] text-center">{msg.message}</span>
                </div>
              );
              if (msg.isDM) return (
                <div key={msg.id} className="bg-purple-950/40 border border-purple-700/40 rounded-lg px-2 py-1.5 text-[11px]">
                  <div className="flex items-center gap-1 mb-0.5">
                    <span className="text-purple-400 text-[9px] font-bold">💬 DM</span>
                    <span className="font-bold text-purple-300">{msg.dmFrom ?? msg.username}</span>
                    {msg.dmTo && <span className="text-purple-600 text-[9px]">→ {msg.dmTo}</span>}
                    <span className="text-slate-600 text-[9px] ml-auto">{msg.timestamp}</span>
                  </div>
                  <p className="text-slate-200">{msg.message}</p>
                </div>
              );
              return (
                <div key={msg.id} className="group text-[11px] leading-snug wrap-break-word relative">
                  <div className="flex items-start gap-1">
                    <div className="flex-1 min-w-0">
                      <span
                        className={`font-bold cursor-pointer hover:underline ${chatColorFor(msg.username, user?.username)}`}
                        onClick={() => {
                          if (msg.username !== user?.username && msg.username !== 'System') {
                            if (window.confirm(`@${msg.username} kullanıcısını sustur?`)) {
                              setMutedUsers(prev => new Set([...prev, msg.username]));
                            }
                          }
                        }}
                      >{msg.username}</span>
                      <span className="text-slate-600 ml-1 text-[9px]">{msg.timestamp}</span>
                      {isGif
                        ? <div className="mt-1"><img src={msg.message} alt="gif" className="max-w-full max-h-32 rounded-lg" loading="lazy" /></div>
                        : <span className="text-slate-300 ml-1">{msg.message}</span>
                      }
                    </div>
                    <button
                      className="opacity-0 group-hover:opacity-100 text-slate-600 hover:text-slate-300 text-[10px] shrink-0 mt-0.5 transition-opacity"
                      onClick={() => setReactionPickerMsgId(prev => prev === msg.id ? null : msg.id)}
                    >😊</button>
                  </div>
                  {reactionPickerMsgId === msg.id && (
                    <div className="flex gap-1 mt-1 flex-wrap">
                      {['👍','❤️','😂','😮','😢','😡'].map(emoji => (
                        <button key={emoji} className="text-base hover:scale-125 transition-transform"
                          onClick={() => {
                            socketRef.current?.emit('game:reaction', { roomCode: code, emoji });
                            setReactionPickerMsgId(null);
                          }}>{emoji}</button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          <div ref={chatEndRef} />
        </div>

        {/* GG/NH quick buttons — only during showdown */}
        {isShowdownActive && (
          <div className="flex-none flex gap-1.5 px-2 py-1.5 border-t border-[#1a3320]">
            {['GG', 'NH', 'gg wp', '😎'].map(q => (
              <button key={q} onClick={() => sendChat(q)} className="flex-1 bg-slate-800/60 hover:bg-slate-700/60 text-slate-300 text-[10px] font-semibold rounded-md py-1 transition-colors border border-slate-700/40">{q}</button>
            ))}
          </div>
        )}

        {/* Quick emoji reactions */}
        <div className="flex-none flex justify-around px-2 py-1.5 border-t border-[#1a3320]">
          {['👍', '❤️', '😂', '😮', '💀', '🔥', '👏', '🤑'].map(emoji => (
            <button
              key={emoji}
              onClick={() => {
                const now = Date.now();
                if (now - reactionCooldownRef.current < 2000) return;
                reactionCooldownRef.current = now;
                socketRef.current?.emit('game:reaction', { roomCode: code, emoji });
              }}
              className="text-base hover:scale-125 active:scale-95 transition-transform"
              aria-label={emoji}
            >
              {emoji}
            </button>
          ))}
        </div>

        {/* Text input */}
        <div className="flex-none px-2 pb-2 pt-1 relative">
          {cmdSuggestions.length > 0 && (
            <div className="absolute bottom-full left-2 right-2 mb-1 bg-[#0d1a10] border border-[#1a3320] rounded-lg overflow-hidden z-10 shadow-xl">
              {cmdSuggestions.map((c, i) => (
                <button key={c.cmd} onMouseDown={() => { setChatInput(c.cmd); setCmdIdx(-1); }}
                  className={['w-full px-3 py-1.5 text-left flex items-center gap-2 text-xs transition-colors', i === cmdIdx ? 'bg-green-800/40 text-white' : 'hover:bg-white/5 text-slate-300'].join(' ')}>
                  <span>{c.icon}</span>
                  <span className="font-mono text-green-400">{c.cmd}</span>
                  <span className="text-slate-500 text-[10px]">{c.desc}</span>
                </button>
              ))}
            </div>
          )}
          <div className="flex gap-1.5">
            <input
              ref={chatInputRef}
              value={chatInput}
              onChange={e => { setChatInput(e.target.value); setCmdIdx(-1); }}
              onKeyDown={handleChatKeyDown}
              placeholder="Mesaj yaz... (/ komutlar)"
              maxLength={200}
              className="flex-1 min-w-0 bg-[#101e13] border border-[#1a3320] focus:border-[#2a5a30] rounded-lg px-2 py-1.5 text-[11px] text-slate-200 placeholder-slate-600 outline-none transition-colors"
            />
            <button
              onClick={() => handleChatSubmit(chatInput)}
              className="flex-none bg-green-800 hover:bg-green-700 active:bg-green-900 text-white text-sm font-bold px-2.5 rounded-lg transition-colors"
            >
              ↑
            </button>
          </div>
        </div>
      </div>

      {/* ── Seat selection modal ──────────────────────────────────────────────── */}
      {seatSelectModal && (() => {
        const currentPlayers = gameState
          ? gameState.players.reduce((m, p) => { m.set(p.seatNumber, p.username); return m; }, new Map<number, string>())
          : waitingRoom
          ? waitingRoom.roomPlayers.reduce((m, p) => { m.set(p.seatNumber, p.user?.username ?? '?'); return m; }, new Map<number, string>())
          : new Map<number, string>();
        const maxP = gameState?.players.length ? Math.max(gameState.players.length, roomMaxPlayers ?? 9) : (roomMaxPlayers ?? 9);
        const totalSeats = Math.max(maxP, 2);
        // Oval seat positions: evenly spaced around an ellipse
        const seats = Array.from({ length: totalSeats }, (_, i) => {
          const angle = (i / totalSeats) * 2 * Math.PI - Math.PI / 2;
          const rx = 42, ry = 34; // % of container
          const cx = 50 + rx * Math.cos(angle);
          const cy = 50 + ry * Math.sin(angle);
          const seatNum = i + 1;
          const takenBy = currentPlayers.get(seatNum);
          const isEmpty = !takenBy;
          const isSelected = selectedSeat === seatNum;
          return { seatNum, cx, cy, isEmpty, takenBy, isSelected };
        });
        return (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50"
            onClick={e => { if (e.target === e.currentTarget) setSeatSelectModal(false); }}>
            <div className="bg-[#0d1520] border border-emerald-800/40 rounded-2xl p-5 w-full max-w-sm shadow-2xl">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-white font-bold text-base">Koltuk Seç</h3>
                <button onClick={() => setSeatSelectModal(false)} className="text-slate-500 hover:text-slate-300 text-xl leading-none">✕</button>
              </div>

              {/* Interactive table diagram */}
              <div className="relative rounded-xl overflow-hidden mb-4" style={{ paddingTop: '60%', background: 'radial-gradient(ellipse at 50% 50%, #0f2a18 0%, #071410 100%)', border: '2px solid rgba(180,130,20,0.3)' }}>
                {/* Felt */}
                <div className="absolute inset-[8%] rounded-[50%]" style={{ background: theme.felt, opacity: 0.7 }} />
                {/* Seat buttons */}
                {seats.map(({ seatNum, cx, cy, isEmpty, takenBy, isSelected }) => (
                  <button
                    key={seatNum}
                    disabled={!isEmpty}
                    onClick={() => isEmpty && setSelectedSeat(isSelected ? null : seatNum)}
                    className="absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-200"
                    style={{ left: `${cx}%`, top: `${cy}%` }}
                  >
                    <div
                      className="rounded-full flex items-center justify-center text-[9px] font-bold leading-none transition-all duration-200"
                      style={{
                        width: 34, height: 34,
                        background: !isEmpty
                          ? 'rgba(30,30,30,0.9)'
                          : isSelected
                          ? 'rgba(16,185,129,0.9)'
                          : 'rgba(5,100,50,0.5)',
                        border: !isEmpty
                          ? '1.5px solid rgba(80,80,80,0.6)'
                          : isSelected
                          ? '2px solid #10b981'
                          : '1.5px solid rgba(16,185,129,0.6)',
                        boxShadow: isEmpty && !isSelected
                          ? '0 0 10px rgba(16,185,129,0.4), 0 0 20px rgba(16,185,129,0.2)'
                          : isSelected
                          ? '0 0 16px rgba(16,185,129,0.8), 0 0 30px rgba(16,185,129,0.4)'
                          : 'none',
                        color: !isEmpty ? '#475569' : '#fff',
                        cursor: isEmpty ? 'pointer' : 'not-allowed',
                      }}
                    >
                      {!isEmpty
                        ? <span style={{ fontSize: 7, maxWidth: 28, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block', textAlign: 'center' }}>{takenBy?.slice(0, 4)}</span>
                        : isSelected ? '✓' : seatNum}
                    </div>
                  </button>
                ))}
              </div>

              <p className="text-slate-500 text-[10px] text-center mb-4">
                {selectedSeat ? `Koltuk ${selectedSeat} seçildi` : 'Boş koltuktan birini seç veya atla'}
              </p>

              <div className="flex gap-2">
                <button
                  onClick={() => { setSelectedSeat(null); setSeatSelectModal(false); setBuyInModal(true); }}
                  className="flex-1 py-2.5 rounded-xl border border-white/10 text-slate-400 hover:bg-white/5 text-sm font-medium transition-colors"
                >
                  Otomatik Seç
                </button>
                <button
                  onClick={() => { setSeatSelectModal(false); setBuyInModal(true); }}
                  disabled={!selectedSeat && currentPlayers.size >= totalSeats}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 active:bg-emerald-800 disabled:opacity-50 text-white font-bold text-sm transition-colors"
                >
                  Devam →
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Buy-in modal (game view — spectator joining mid-game) ─────────────── */}
      {buyInModal && !waitingRoom && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50"
          onClick={e => { if (e.target === e.currentTarget) setBuyInModal(false); }}>
          <div className="bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-6 w-full max-w-sm shadow-2xl">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-white font-bold text-lg">
                Giriş Ücreti {selectedSeat ? <span className="text-emerald-400 text-sm font-normal">· Koltuk {selectedSeat}</span> : ''}
              </h3>
              <button onClick={() => setBuyInModal(false)} className="text-slate-500 hover:text-slate-300 text-xl leading-none">✕</button>
            </div>
            {sitError && <div className="bg-red-950/60 border border-red-800/50 text-red-300 text-sm rounded-lg px-4 py-3 mb-4">{sitError}</div>}
            {(() => {
              const bb = gameState.bigBlind;
              const minB = bb * 20; const maxB = bb * 100;
              const myChips = user?.chipBalance ?? 0;
              return (
                <div className="space-y-4">
                  <div className="flex justify-between text-xs text-slate-500">
                    <span>Min: 🪙 {minB.toLocaleString()} (20× BB)</span>
                    <span>Max: 🪙 {maxB.toLocaleString()} (100× BB)</span>
                  </div>
                  <input type="range" min={minB} max={Math.min(maxB, myChips)} step={bb}
                    value={buyIn} onChange={e => setBuyIn(+e.target.value)}
                    className="w-full accent-green-500" disabled={myChips < minB} />
                  <div className="text-center">
                    <span className="text-3xl font-bold text-yellow-400">🪙 {buyIn.toLocaleString()}</span>
                    <p className="text-slate-500 text-xs mt-1">Kalan: 🪙 {(myChips - buyIn).toLocaleString()}</p>
                  </div>
                  {myChips < minB ? (
                    <div className="bg-red-950/40 border border-red-900/50 rounded-lg px-4 py-3 text-red-400 text-sm text-center">
                      Yetersiz çip. En az {minB.toLocaleString()} çip gerekli.
                    </div>
                  ) : (
                    <button onClick={handleSitDown}
                      disabled={sitting || buyIn < minB || buyIn > maxB || buyIn > myChips}
                      className="w-full bg-green-700 hover:bg-green-600 disabled:bg-green-900/40 disabled:cursor-not-allowed text-white font-bold py-3 rounded-xl transition-colors">
                      {sitting ? 'Oturuluyor…' : `🪙 ${buyIn.toLocaleString()} ile Otur`}
                    </button>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ── BB choice modal ───────────────────────────────────────────────────── */}
      {bbChoiceModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-[#0d1a10] border border-[#1a3320] rounded-2xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-white font-bold text-lg mb-1">Oyuna Katıl</h3>
            <p className="text-slate-400 text-sm mb-6">El devam ediyor. Nasıl katılmak istersiniz?</p>
            <div className="space-y-3">
              <button
                onClick={() => handleBBChoice('wait')}
                disabled={bbChoiceLoading}
                className="w-full text-left bg-[#101e13] hover:bg-[#1a3320] border border-[#1a3320] hover:border-green-700 disabled:opacity-50 rounded-xl p-4 transition-colors"
              >
                <p className="text-white font-semibold text-sm">BB için Bekle</p>
                <p className="text-slate-500 text-xs mt-0.5">Büyük blind sırası gelene kadar seyret, sonra oyna</p>
              </button>
              <button
                onClick={() => handleBBChoice('post')}
                disabled={bbChoiceLoading}
                className="w-full text-left bg-[#1a2810] hover:bg-[#22370f] border border-green-900/50 hover:border-green-600 disabled:opacity-50 rounded-xl p-4 transition-colors"
              >
                <p className="text-white font-semibold text-sm">BB&apos;yi At — Hemen Katıl</p>
                <p className="text-slate-500 text-xs mt-0.5">Bir big blind post et ve sonraki elde hemen oyna</p>
              </button>
            </div>
            {bbChoiceLoading && <p className="text-slate-500 text-xs text-center mt-4">İşleniyor…</p>}
          </div>
        </div>
      )}

    </div>
  );
}

export default function GamePage() {
  return (
    <ErrorBoundary>
      <GamePageInner />
    </ErrorBoundary>
  );
}
