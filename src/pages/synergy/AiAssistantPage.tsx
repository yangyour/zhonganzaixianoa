import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AiAssistantWorkspace } from '@/components/ai/AiAssistantWorkspace';
import { AiAgentConfigDrawer } from '@/components/ai/AiAgentConfigPanel';
import { useOAStore } from '@/store/OAStoreContext';

export const AiAssistantPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { setActiveAiAgentId } = useOAStore();
  const [configOpen, setConfigOpen] = useState(false);
  const [configAgentId, setConfigAgentId] = useState<string | undefined>(undefined);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);

  useEffect(() => {
    const agentParam = searchParams.get('agent');
    const promptParam = searchParams.get('q');
    if (agentParam) {
      setActiveAiAgentId(agentParam);
    }
    if (promptParam) {
      setPendingPrompt(promptParam);
      const next = new URLSearchParams(searchParams);
      next.delete('q');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setActiveAiAgentId, setSearchParams]);

  return (
    <div className="h-[calc(100dvh-107px-env(safe-area-inset-bottom))] w-full overflow-hidden md:h-[calc(100dvh-48px)]">
      <AiAssistantWorkspace
        mode="page"
        initialPrompt={pendingPrompt}
        onInitialPromptConsumed={() => setPendingPrompt(null)}
        onOpenConfigDrawer={(agentId) => {
          setConfigAgentId(agentId);
          setConfigOpen(true);
        }}
      />
      <AiAgentConfigDrawer
        open={configOpen}
        onClose={() => setConfigOpen(false)}
        initialAgentId={configAgentId}
      />
    </div>
  );
};
