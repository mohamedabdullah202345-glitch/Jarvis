'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ConnectionState, type RpcInvocationData } from 'livekit-client';
import { AnimatePresence, type MotionProps, motion } from 'motion/react';
import {
  useAgent,
  useConnectionState,
  useRoomContext,
  useSessionContext,
  useSessionMessages,
} from '@livekit/components-react';
import { AgentChatTranscript } from '@/components/agents-ui/agent-chat-transcript';
import {
  AgentControlBar,
  type AgentControlBarControls,
} from '@/components/agents-ui/agent-control-bar';
import { cn } from '@/lib/shadcn/utils';
import { TileLayout } from './tile-view';

const BOTTOM_VIEW_MOTION_PROPS: MotionProps = {
  variants: {
    visible: {
      opacity: 1,
      translateY: '0%',
    },
    hidden: {
      opacity: 0,
      translateY: '100%',
    },
  },
  initial: 'hidden',
  animate: 'visible',
  exit: 'hidden',
  transition: {
    duration: 0.3,
    delay: 0.5,
    ease: 'easeOut',
  },
};

const CHAT_MOTION_PROPS: MotionProps = {
  variants: {
    hidden: {
      opacity: 0,
      transition: {
        ease: 'easeOut',
        duration: 0.3,
      },
    },
    visible: {
      opacity: 1,
      transition: {
        delay: 0.2,
        ease: 'easeOut',
        duration: 0.3,
      },
    },
  },
  initial: 'hidden',
  animate: 'visible',
  exit: 'hidden',
};

const SHIMMER_MOTION_PROPS: MotionProps = {
  variants: {
    visible: {
      opacity: 1,
      transition: {
        ease: 'easeIn',
        duration: 0.5,
        delay: 0.8,
      },
    },
    hidden: {
      opacity: 0,
      transition: {
        ease: 'easeIn',
        duration: 0.5,
        delay: 0,
      },
    },
  },
  initial: 'hidden',
  animate: 'visible',
  exit: 'hidden',
};

interface FadeProps {
  top?: boolean;
  bottom?: boolean;
  className?: string;
}

export function Fade({ top = false, bottom = false, className }: FadeProps) {
  return (
    <div
      className={cn(
        'from-background pointer-events-none h-4 bg-linear-to-b to-transparent',
        top && 'bg-linear-to-b',
        bottom && 'bg-linear-to-t',
        className
      )}
    />
  );
}

export interface AgentSessionView_01Props {
  /**
   * Theme mode forwarded to the aura visualizer (`audioVisualizerType="aura"`) so
   * the shader's blend mode adapts to the theme mode.
   * Ignored by other visualizer types.
   */
  themeMode?: 'dark' | 'light';
  /**
   * Message shown above the controls before the first chat message is sent.
   *
   * @default 'Agent is listening, ask it a question'
   */
  preConnectMessage?: string;
  /**
   * Enables or disables the chat toggle and transcript input controls.
   *
   * @default true
   */
  supportsChatInput?: boolean;
  /**
   * Enables or disables camera controls in the bottom control bar.
   *
   * @default true
   */
  supportsVideoInput?: boolean;
  /**
   * Enables or disables screen sharing controls in the bottom control bar.
   *
   * @default true
   */
  supportsScreenShare?: boolean;
  /**
   * Shows a pre-connect buffer state with a shimmer message before messages appear.
   *
   * @default true
   */
  isPreConnectBufferEnabled?: boolean;

  /** Selects the visualizer style rendered in the main tile area. */
  audioVisualizerType?: 'bar' | 'wave' | 'grid' | 'radial' | 'aura';
  /** Primary hex color used by supported audio visualizer variants. */
  audioVisualizerColor?: `#${string}`;
  /** Hue shift intensity used by certain visualizers. */
  audioVisualizerColorShift?: number;
  /** Number of bars to render when `audioVisualizerType` is `bar`. */
  audioVisualizerBarCount?: number;
  /** Number of rows in the visualizer when `audioVisualizerType` is `grid`. */
  audioVisualizerGridRowCount?: number;
  /** Number of columns in the visualizer when `audioVisualizerType` is `grid`. */
  audioVisualizerGridColumnCount?: number;
  /** Number of radial bars when `audioVisualizerType` is `radial`. */
  audioVisualizerRadialBarCount?: number;
  /** Base radius of the radial visualizer when `audioVisualizerType` is `radial`. */
  audioVisualizerRadialRadius?: number;
  /** Stroke width of the wave path when `audioVisualizerType` is `wave`. */
  audioVisualizerWaveLineWidth?: number;
  /** Optional class name merged onto the outer `<section>` container. */
  className?: string;
}

export function AgentSessionView_01({
  preConnectMessage = 'Agent is listening, ask it a question',
  supportsChatInput = true,
  supportsVideoInput = true,
  supportsScreenShare = true,
  isPreConnectBufferEnabled = true,
  audioVisualizerType,
  audioVisualizerColor,
  audioVisualizerColorShift,
  audioVisualizerBarCount,
  audioVisualizerGridRowCount,
  audioVisualizerGridColumnCount,
  audioVisualizerRadialBarCount,
  audioVisualizerRadialRadius,
  audioVisualizerWaveLineWidth,
  themeMode,
  ref,
  className,
  ...props
}: React.ComponentProps<'section'> & AgentSessionView_01Props) {
  const session = useSessionContext();
  const { messages } = useSessionMessages(session);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const { state: agentState } = useAgent();
  const connectionState = useConnectionState();
  const room = useRoomContext();
  const isReconnecting =
    connectionState === ConnectionState.Reconnecting ||
    connectionState === ConnectionState.SignalReconnecting;

  useEffect(() => {
    if (!room) return;

    const handleDeviceCommand = async (data: RpcInvocationData) => {
      try {
        const parsed: unknown = JSON.parse(data.payload);
        if (!parsed || typeof parsed !== 'object') {
          return JSON.stringify({ status: 'error', message: 'Invalid command payload.' });
        }

        const cmd = parsed as { action?: unknown; device?: unknown; target?: unknown };
        const action = typeof cmd.action === 'string' ? cmd.action.trim().toLowerCase() : '';
        const device = typeof cmd.device === 'string' ? cmd.device.trim().toLowerCase() : 'unknown';

        if (!action) {
          return JSON.stringify({ status: 'error', message: 'Missing command action.' });
        }

        if (action === 'open_link' || action === 'send_link') {
          if (typeof cmd.target !== 'string' || !cmd.target.trim()) {
            return JSON.stringify({ status: 'error', message: 'Missing target URL.' });
          }

          let url: URL;
          try {
            url = new URL(cmd.target.trim());
          } catch {
            return JSON.stringify({ status: 'error', message: 'Invalid target URL.' });
          }

          if (url.protocol !== 'http:' && url.protocol !== 'https:') {
            return JSON.stringify({
              status: 'error',
              message: 'Only http and https URLs are allowed.',
            });
          }

          window.open(url.toString(), '_blank', 'noopener,noreferrer');
          return JSON.stringify({
            status: 'ok',
            message: `Opened link on ${device}.`,
          });
        }

        return JSON.stringify({
          status: 'unsupported',
          message: `The web client cannot perform "${action}" on ${device}.`,
        });
      } catch (err) {
        console.error('deviceCommand failed:', err);
        return JSON.stringify({ status: 'error', message: String(err) });
      }
    };

    const handleMemoryConfirmation = async (data: RpcInvocationData) => {
      try {
        const parsed: unknown = JSON.parse(data.payload);
        if (!parsed || typeof parsed !== 'object') {
          return JSON.stringify({ status: 'error', message: 'Invalid confirmation payload.' });
        }

        const request = parsed as {
          request_id?: unknown;
          challenge?: unknown;
          fingerprint?: unknown;
          operation?: unknown;
          details?: unknown;
          expires_at?: unknown;
        };
        if (
          typeof request.request_id !== 'string' ||
          typeof request.challenge !== 'string' ||
          typeof request.fingerprint !== 'string' ||
          typeof request.operation !== 'string' ||
          typeof request.expires_at !== 'number' ||
          !['remember_fact', 'update_memory', 'forget_memory'].includes(request.operation)
        ) {
          return JSON.stringify({ status: 'error', message: 'Invalid confirmation request.' });
        }

        const baseResponse = {
          request_id: request.request_id,
          challenge: request.challenge,
          fingerprint: request.fingerprint,
          operation: request.operation,
        };
        if (Date.now() / 1000 > request.expires_at) {
          return JSON.stringify({ ...baseResponse, status: 'expired', approved: false });
        }

        const operationLabels: Record<string, string> = {
          remember_fact: 'save this information to persistent memory',
          update_memory: 'change this saved memory',
          forget_memory: 'delete this saved memory',
        };
        const detailText = JSON.stringify(request.details, null, 2);
        const approved = window.confirm(
          `Jarvis is asking permission to ${operationLabels[request.operation]}.

Review the exact information below:

${detailText}

Choose OK to approve or Cancel to reject. This request expires in 60 seconds.`
        );
        return JSON.stringify({
          ...baseResponse,
          status: approved ? 'approved' : 'rejected',
          approved,
        });
      } catch (err) {
        console.error('memory confirmation failed:', err);
        return JSON.stringify({ status: 'error', message: 'Could not confirm memory change.' });
      }
    };

    room.localParticipant.registerRpcMethod('deviceCommand', handleDeviceCommand);
    room.localParticipant.registerRpcMethod('confirmMemoryMutation', handleMemoryConfirmation);

    return () => {
      room.localParticipant.unregisterRpcMethod?.('deviceCommand');
      room.localParticipant.unregisterRpcMethod?.('confirmMemoryMutation');
    };
  }, [room]);
  const controls: AgentControlBarControls = {
    leave: true,
    microphone: true,
    chat: supportsChatInput,
    camera: supportsVideoInput,
    screenShare: supportsScreenShare,
  };

  useEffect(() => {
    const lastMessage = messages.at(-1);
    const lastMessageIsLocal = lastMessage?.from?.isLocal === true;

    if (scrollAreaRef.current && lastMessageIsLocal) {
      scrollAreaRef.current.scrollTop = scrollAreaRef.current.scrollHeight;
    }
  }, [messages]);

  return (
    <section
      ref={ref}
      className={cn('bg-background relative z-10 h-full w-full overflow-hidden', className)}
      {...props}
    >
      <Fade top className="absolute inset-x-4 top-0 z-10 h-40" />
      <AnimatePresence>
        {isReconnecting && (
          <motion.div
            key="reconnecting-banner"
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="pointer-events-none fixed inset-x-0 top-14 z-[55] flex justify-center px-4 md:top-16"
          >
            <span className="text-foreground bg-background/90 border-border rounded-full border px-3 py-1 font-mono text-[11px] font-medium tracking-wide backdrop-blur-sm">
              Connection interrupted &mdash; reconnecting&hellip;
            </span>
          </motion.div>
        )}
      </AnimatePresence>
      {/* transcript */}
      <AnimatePresence>
        {isChatOpen && (
          <motion.div
            {...CHAT_MOTION_PROPS}
            className="absolute inset-x-0 top-0 bottom-[135px] overflow-hidden md:bottom-[170px]"
          >
            <AgentChatTranscript
              agentState={agentState}
              messages={messages}
              className="mx-auto max-w-2xl **:data-[slot=message-scroller-content]:p-4 **:data-[slot=message-scroller-content]:pt-40! md:**:data-[slot=message-scroller-content]:p-6"
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Tile layout */}
      <TileLayout
        isChatOpen={isChatOpen}
        themeMode={themeMode}
        audioVisualizerType={audioVisualizerType}
        audioVisualizerColor={audioVisualizerColor}
        audioVisualizerColorShift={audioVisualizerColorShift}
        audioVisualizerBarCount={audioVisualizerBarCount}
        audioVisualizerRadialBarCount={audioVisualizerRadialBarCount}
        audioVisualizerRadialRadius={audioVisualizerRadialRadius}
        audioVisualizerGridRowCount={audioVisualizerGridRowCount}
        audioVisualizerGridColumnCount={audioVisualizerGridColumnCount}
        audioVisualizerWaveLineWidth={audioVisualizerWaveLineWidth}
      />
      {/* Bottom */}
      <motion.div
        {...BOTTOM_VIEW_MOTION_PROPS}
        className="absolute inset-x-3 bottom-0 z-50 md:inset-x-12"
      >
        {/* Pre-connect message */}
        {isPreConnectBufferEnabled && (
          <AnimatePresence>
            {messages.length === 0 && (
              <motion.p
                key="pre-connect-message"
                aria-hidden={messages.length > 0}
                {...SHIMMER_MOTION_PROPS}
                className="shimmer shimmer-duration-2000 pointer-events-none mx-auto block w-full max-w-2xl pb-4 text-center text-sm font-semibold"
              >
                {preConnectMessage}
              </motion.p>
            )}
          </AnimatePresence>
        )}
        <div className="bg-background relative mx-auto max-w-2xl pb-3 md:pb-12">
          <AgentControlBar
            variant="livekit"
            controls={controls}
            isChatOpen={isChatOpen}
            isConnected={session.isConnected}
            onDisconnect={session.end}
            onIsChatOpenChange={setIsChatOpen}
          />
        </div>
      </motion.div>
    </section>
  );
}
