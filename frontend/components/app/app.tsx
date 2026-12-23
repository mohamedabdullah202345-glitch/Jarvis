'use client';

import { useMemo, useState } from 'react';
import { TokenSource } from 'livekit-client';
import { useSession } from '@livekit/components-react';
import { WarningIcon } from '@phosphor-icons/react/dist/ssr';
import { AgentSessionProvider } from '@/components/agents-ui/agent-session-provider';
import { StartAudioButton } from '@/components/agents-ui/start-audio-button';
import { type VexNavId, VexNavRail } from '@/components/app/vex-nav-rail';
import { VexSessionRpcBridge } from '@/components/app/vex-session-rpc-bridge';
import { Toaster } from '@/components/ui/sonner';
import { AccountView } from '@/components/views/account-view';
import { AssistantView } from '@/components/views/assistant-view';
import { HomeView } from '@/components/views/home-view';
import { PlayCreateView } from '@/components/views/play-create-view';
import { ResourcesView } from '@/components/views/resources-view';
import { SettingsView } from '@/components/views/settings-view';
import { StudioView } from '@/components/views/studio-view';
import { WorkspaceView } from '@/components/views/workspace-view';
import { useAgentErrors } from '@/hooks/useAgentErrors';
import { useDebugMode } from '@/hooks/useDebug';
import { useVexPreferences } from '@/lib/vex/preferences';

const IN_DEVELOPMENT = process.env.NODE_ENV !== 'production';

function AppSetup() {
  useDebugMode({ enabled: IN_DEVELOPMENT });
  useAgentErrors();

  return null;
}

interface AppProps {
  tokenServerId?: string;
  tokenEndpoint: string;
  agentName?: string;
  isVideoInputSupported: boolean;
}

export function App({ tokenServerId, tokenEndpoint, agentName, isVideoInputSupported }: AppProps) {
  const [activeView, setActiveView] = useState<VexNavId>('home');
  const { preferences, updatePreferences, resetPreferences } = useVexPreferences();

  const tokenSource = useMemo(
    () =>
      tokenServerId
        ? TokenSource.developmentTokenServer(tokenServerId)
        : TokenSource.endpoint(tokenEndpoint),
    [tokenServerId, tokenEndpoint]
  );

  const session = useSession(tokenSource, agentName ? { agentName } : undefined);

  return (
    <AgentSessionProvider session={session}>
      <AppSetup />
      {/* Keep RPC confirmation & device execution handlers mounted across all views */}
      <VexSessionRpcBridge />
      <VexNavRail activeId={activeView} onSelect={setActiveView} />

      <main id="main-content" className="min-h-svh w-full">
        {activeView === 'home' && (
          <HomeView
            preferences={preferences}
            onUpdatePreferences={updatePreferences}
            onNavigate={setActiveView}
            isVideoInputSupported={isVideoInputSupported}
          />
        )}
        {activeView === 'assistant' && (
          <AssistantView preferences={preferences} isVideoInputSupported={isVideoInputSupported} />
        )}
        {activeView === 'studio' && (
          <StudioView preferences={preferences} onUpdatePreferences={updatePreferences} />
        )}
        {activeView === 'workspace' && <WorkspaceView />}
        {activeView === 'play-create' && <PlayCreateView />}
        {activeView === 'resources' && <ResourcesView />}
        {activeView === 'settings' && (
          <SettingsView
            preferences={preferences}
            onUpdatePreferences={updatePreferences}
            onResetPreferences={resetPreferences}
          />
        )}
        {activeView === 'account' && <AccountView />}
      </main>

      <StartAudioButton label="Start Audio" />
      <Toaster
        icons={{
          warning: <WarningIcon weight="bold" />,
        }}
        position="top-center"
        className="toaster group"
        style={
          {
            '--normal-bg': 'var(--popover)',
            '--normal-text': 'var(--popover-foreground)',
            '--normal-border': 'var(--border)',
          } as React.CSSProperties
        }
      />
    </AgentSessionProvider>
  );
}
