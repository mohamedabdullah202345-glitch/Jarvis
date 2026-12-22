'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { useAgent, useConnectionState, useSessionContext } from '@livekit/components-react';
import { AgentSessionView_01 } from '@/components/agents-ui/blocks/agent-session-view-01';
import { WelcomeView } from '@/components/app/welcome-view';
import { getConnectionStatusMessage, normalizeAvatarState } from '@/lib/vrm/types';

const MotionWelcomeView = motion.create(WelcomeView);
const MotionSessionView = motion.create(AgentSessionView_01);

const VIEW_MOTION_PROPS = {
  variants: {
    visible: {
      opacity: 1,
    },
    hidden: {
      opacity: 0,
    },
  },
  initial: 'hidden',
  animate: 'visible',
  exit: 'hidden',
  transition: {
    duration: 0.4,
    ease: 'easeOut' as const,
  },
};

interface ViewControllerProps {
  isVideoInputSupported: boolean;
}

export function ViewController({ isVideoInputSupported }: ViewControllerProps) {
  const { isConnected, start } = useSessionContext();
  const agent = useAgent();
  const connectionState = useConnectionState();
  const { resolvedTheme } = useTheme();
  const [isStarting, setIsStarting] = useState(false);

  useEffect(() => {
    if (isConnected) {
      setIsStarting(false);
    }
  }, [isConnected]);

  const handleStartCall = useCallback(async () => {
    setIsStarting(true);
    try {
      await start();
    } catch (error) {
      console.error('Failed to start Jarvis session:', error);
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Could not connect to the voice session. Verify the agent is running and check your microphone permissions.';
      toast.error('Could not start call', {
        description: message,
        duration: 8000,
      });
    } finally {
      setIsStarting(false);
    }
  }, [start]);

  const avatarState = normalizeAvatarState(agent.state);
  const statusMessage = getConnectionStatusMessage(connectionState, avatarState);

  return (
    <AnimatePresence mode="wait">
      {/* Welcome view */}
      {!isConnected && (
        <MotionWelcomeView
          key="welcome"
          {...VIEW_MOTION_PROPS}
          startButtonText="Start call"
          isStarting={isStarting}
          onStartCall={() => {
            void handleStartCall();
          }}
        />
      )}
      {/* Session view */}
      {isConnected && (
        <MotionSessionView
          key="session-view"
          {...VIEW_MOTION_PROPS}
          preConnectMessage={statusMessage}
          supportsChatInput={true}
          supportsVideoInput={isVideoInputSupported}
          supportsScreenShare={isVideoInputSupported}
          isPreConnectBufferEnabled={true}
          audioVisualizerType="grid"
          audioVisualizerColor="#FF6A00"
          themeMode={resolvedTheme === 'dark' ? 'dark' : 'light'}
          className="fixed inset-0"
        />
      )}
    </AnimatePresence>
  );
}
