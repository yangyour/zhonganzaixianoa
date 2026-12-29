import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AiAssistantWorkspace } from '@/components/ai/AiAssistantWorkspace';
import { AiAgentConfigDrawer } from '@/components/ai/AiAgentConfigPanel';
import { useOAStore } from '@/store/OAStoreContext';

export const AiAssistantPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, setActiveAiAgentId } = useOAStore();
  const [configOpen, setConfigOpen] = useState(false);
  const [configAgentId, setConfigAgentId] = useState<string | undefined>(undefined);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);

  useEffect(() => {
    const agentParam = searchParams.get('agent');
    const promptParam = searchParams.get('q');
    if (agentParam) {
      setActiveAiAgentId(agentParam);
    }
    if (promptParam !== null) {
      setPendingPrompt(promptParam.trim() || null);
      const next = new URLSearchParams(searchParams);
      next.delete('q');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setActiveAiAgentId, setSearchParams]);

  return (
    <div className="h-[calc(100dvh-108px-env(safe-area-inset-bottom,0px))] min-h-0 w-full overflow-hidden md:h-[calc(100dvh-50px)]">
      <AiAssistantWorkspace
        key={user?.id}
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
