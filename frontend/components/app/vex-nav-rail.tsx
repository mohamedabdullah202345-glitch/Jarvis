'use client';

import React from 'react';
import Link from 'next/link';
import {
  Bookmark,
  Gamepad2,
  Home,
  LayoutPanelLeft,
  type LucideIcon,
  Palette,
  Settings,
  Sparkles,
  User,
} from 'lucide-react';
import { cn } from '@/lib/shadcn/utils';

export type VexNavId =
  | 'home'
  | 'assistant'
  | 'studio'
  | 'workspace'
  | 'play-create'
  | 'resources'
  | 'settings'
  | 'account';

export interface VexNavItem {
  id: VexNavId;
  label: string;
  icon: LucideIcon;
  href?: string;
}

export const VEX_PRIMARY_NAV_ITEMS: readonly VexNavItem[] = [
  { id: 'home', label: 'Home', icon: Home, href: '/' },
  { id: 'assistant', label: 'Assistant', icon: Sparkles },
  { id: 'studio', label: 'Studio', icon: Palette },
  { id: 'workspace', label: 'Workspace', icon: LayoutPanelLeft },
  { id: 'play-create', label: 'Play & Create', icon: Gamepad2 },
  { id: 'resources', label: 'Resources', icon: Bookmark },
];

export const VEX_UTILITY_NAV_ITEMS: readonly VexNavItem[] = [
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'account', label: 'Account', icon: User },
];

export function VexLogoMark({ className }: { className?: string }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={cn('shrink-0', className)}
    >
      <defs>
        <linearGradient
          id="vex-iso-cyan"
          x1="4"
          y1="5"
          x2="12"
          y2="14"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#06B6D4" />
          <stop offset="100%" stopColor="#0EA5E9" />
        </linearGradient>
        <linearGradient
          id="vex-iso-blue"
          x1="12"
          y1="5"
          x2="20"
          y2="14"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#06B6D4" />
          <stop offset="100%" stopColor="#2563EB" />
        </linearGradient>
        <linearGradient
          id="vex-iso-deep"
          x1="8"
          y1="12"
          x2="16"
          y2="21"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#2563EB" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
      </defs>
      <path d="M4.2 7.5L8.2 5.2L12 7.4V12L8.2 14.2L4.2 11.9V7.5Z" fill="url(#vex-iso-cyan)" />
      <path d="M12 7.4L15.8 5.2L19.8 7.5V11.9L15.8 14.2L12 12V7.4Z" fill="url(#vex-iso-blue)" />
      <path d="M8.2 14.2L12 12L15.8 14.2V18.8L12 21L8.2 18.8V14.2Z" fill="url(#vex-iso-deep)" />
      <path
        d="M4.2 7.5L12 12L19.8 7.5M12 12V21"
        stroke="#F8FAFC"
        strokeOpacity="0.28"
        strokeWidth="0.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export interface VexNavRailProps {
  /** Currently active navigation destination. */
  activeId?: VexNavId;
  /** Optional callback for client-side view switching when wired by a parent. */
  onSelect?: (id: VexNavId) => void;
  /** Optional custom class names merged onto the outer `<aside>`. */
  className?: string;
}

interface NavRailButtonProps {
  item: VexNavItem;
  isActive: boolean;
  onSelect?: (id: VexNavId) => void;
}

function NavRailButton({ item, isActive, onSelect }: NavRailButtonProps) {
  const Icon = item.icon;
  const isInteractive = Boolean(item.href || onSelect);
  const sharedClassName = cn(
    'group relative flex size-10 items-center justify-center rounded-xl transition-all duration-200',
    isActive
      ? 'bg-card border-vex-cyan/35 text-vex-cyan border shadow-[0_0_16px_rgba(6,182,212,0.2)]'
      : isInteractive
        ? 'text-muted-foreground hover:text-foreground hover:bg-foreground/[0.06]'
        : 'text-muted-foreground/55 cursor-not-allowed'
  );

  const inner = (
    <>
      {isActive && (
        <span
          aria-hidden="true"
          className="bg-vex-cyan absolute left-0 h-5 w-0.5 rounded-r-full shadow-[0_0_10px_rgba(6,182,212,0.75)]"
        />
      )}
      <Icon
        size={20}
        strokeWidth={1.75}
        aria-hidden="true"
        className={cn(isActive && 'text-vex-cyan fill-vex-cyan/15')}
      />
      <span
        aria-hidden="true"
        className="bg-card/95 border-border text-foreground pointer-events-none absolute left-full ml-3 rounded-lg border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap opacity-0 shadow-lg backdrop-blur-md transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        {item.label}
      </span>
    </>
  );

  if (item.href && !onSelect) {
    return (
      <Link
        href={item.href}
        aria-label={item.label}
        aria-current={isActive ? 'page' : undefined}
        className={sharedClassName}
      >
        {inner}
      </Link>
    );
  }

  return (
    <button
      type="button"
      aria-label={item.label}
      aria-current={isActive ? 'page' : undefined}
      aria-disabled={!isInteractive || undefined}
      disabled={!isInteractive}
      onClick={onSelect ? () => onSelect(item.id) : undefined}
      className={sharedClassName}
    >
      {inner}
    </button>
  );
}

/**
 * Floating translucent spatial navigation rail following the Vex Obsidian Dark
 * design system. Destinations without an active route or handler remain safely
 * disabled so no fake navigation or broken links are introduced.
 */
export function VexNavRail({ activeId = 'home', onSelect, className }: VexNavRailProps) {
  return (
    <>
      {/* Desktop floating spatial rail */}
      <aside
        aria-label="Spatial navigation"
        className={cn(
          'pointer-events-none fixed inset-y-0 left-0 z-40 hidden w-[84px] flex-col justify-center py-5 pl-4 md:flex',
          className
        )}
      >
        <div className="vex-glass pointer-events-auto flex flex-col items-center justify-between gap-4 rounded-2xl px-2 py-4">
          <Link
            href="/"
            aria-label="Vex Home"
            onClick={(e) => {
              if (onSelect) {
                e.preventDefault();
                onSelect('home');
              }
            }}
            className="bg-card/80 hover:bg-secondary flex flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 transition-colors duration-200"
          >
            <VexLogoMark />
            <span className="text-foreground text-[10px] leading-none font-semibold tracking-tight">
              Vex
            </span>
          </Link>

          <div className="bg-foreground/[0.08] h-px w-6" aria-hidden="true" />

          <nav aria-label="Primary navigation" className="flex flex-col items-center gap-2">
            {VEX_PRIMARY_NAV_ITEMS.map((item) => (
              <NavRailButton
                key={item.id}
                item={item}
                isActive={activeId === item.id}
                onSelect={onSelect}
              />
            ))}
          </nav>

          <div className="bg-foreground/[0.08] h-px w-6" aria-hidden="true" />

          <nav aria-label="Utility navigation" className="flex flex-col items-center gap-2">
            {VEX_UTILITY_NAV_ITEMS.map((item) => (
              <NavRailButton
                key={item.id}
                item={item}
                isActive={activeId === item.id}
                onSelect={onSelect}
              />
            ))}
          </nav>
        </div>
      </aside>

      {/* Mobile compact bottom navigation bar */}
      <nav
        aria-label="Mobile navigation"
        className="vex-glass fixed inset-x-2 bottom-2 z-40 flex items-center justify-around rounded-2xl px-1.5 py-1.5 md:hidden"
      >
        {[...VEX_PRIMARY_NAV_ITEMS, ...VEX_UTILITY_NAV_ITEMS].map((item) => {
          const Icon = item.icon;
          const isActive = activeId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
              disabled={!onSelect && !item.href}
              onClick={onSelect ? () => onSelect(item.id) : undefined}
              className={cn(
                'flex size-9 items-center justify-center rounded-xl transition-colors',
                isActive
                  ? 'bg-vex-cyan/15 text-vex-cyan ring-vex-cyan/35 ring-1'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
          );
        })}
      </nav>
    </>
  );
}
