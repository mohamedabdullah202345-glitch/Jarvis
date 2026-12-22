'use client';

import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { MonitorIcon, MoonIcon, SunIcon } from '@phosphor-icons/react';
import { cn } from '@/lib/shadcn/utils';

interface ThemeToggleProps {
  className?: string;
}

const OPTIONS = [
  { value: 'light', label: 'Use light color scheme', Icon: SunIcon },
  { value: 'dark', label: 'Use dark color scheme', Icon: MoonIcon },
  { value: 'system', label: 'Use system color scheme', Icon: MonitorIcon },
] as const;

export function ThemeToggle({ className }: ThemeToggleProps) {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <div
      role="group"
      aria-label="Color scheme"
      className={cn(
        'text-foreground bg-background/85 border-border inline-flex flex-row items-center divide-x overflow-hidden rounded-full border backdrop-blur-sm',
        className
      )}
    >
      {OPTIONS.map(({ value, label, Icon }) => {
        const isActive = mounted && theme === value;
        return (
          <button
            key={value}
            type="button"
            aria-label={label}
            aria-pressed={isActive}
            onClick={() => setTheme(value)}
            className={cn(
              'hover:bg-accent focus-visible:ring-ring cursor-pointer px-2 py-1.5 transition-colors focus-visible:z-10 focus-visible:ring-2 focus-visible:outline-none',
              isActive ? 'bg-accent text-foreground' : 'text-muted-foreground'
            )}
          >
            <Icon size={15} weight={isActive ? 'bold' : 'regular'} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
