import { ReactNode, useEffect } from 'react';
import { toast as sonnerToast } from 'sonner';
import { useAgent, useSessionContext } from '@livekit/components-react';
import { WarningIcon, XIcon } from '@phosphor-icons/react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

interface ToastProps {
  title: ReactNode;
  description: ReactNode;
}

function toastAlert(toast: ToastProps) {
  const { title, description } = toast;

  return sonnerToast.custom(
    (id) => (
      <Alert role="alert" className="bg-accent relative w-full pr-10 md:w-[380px]">
        <WarningIcon weight="bold" aria-hidden="true" />
        <AlertTitle>{title}</AlertTitle>
        {description && <AlertDescription>{description}</AlertDescription>}
        <button
          type="button"
          aria-label="Dismiss notification"
          onClick={() => sonnerToast.dismiss(id)}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute top-2.5 right-2.5 rounded-sm p-1 transition-colors focus-visible:ring-2 focus-visible:outline-none"
        >
          <XIcon size={14} weight="bold" aria-hidden="true" />
        </button>
      </Alert>
    ),
    { duration: 10_000 }
  );
}

export function useAgentErrors() {
  const agent = useAgent();
  const { isConnected, end } = useSessionContext();

  useEffect(() => {
    if (isConnected && agent.state === 'failed') {
      const reasons = agent.failureReasons;

      toastAlert({
        title: 'Session ended unexpectedly',
        description: (
          <div className="space-y-1.5">
            {reasons.length > 1 && (
              <ul className="list-inside list-disc">
                {reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            )}
            {reasons.length === 1 && <p className="w-full">{reasons[0]}</p>}
            <p className="text-muted-foreground w-full text-xs leading-5">
              Check that the Jarvis agent is running, verify your network and microphone access,
              then start a new call.
            </p>
          </div>
        ),
      });

      end();
    }
  }, [agent, isConnected, end]);
}
