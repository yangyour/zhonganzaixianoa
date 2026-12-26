import React, { useState } from 'react';
import { AiAssistantWorkspace } from '@/components/ai/AiAssistantWorkspace';
import { AiAgentConfigDrawer } from '@/components/ai/AiAgentConfigPanel';

export const AiAssistantPage: React.FC = () => {
  const [configOpen, setConfigOpen] = useState(false);
  const [configAgentId, setConfigAgentId] = useState<string | undefined>(undefined);

  return (
    <div className="h-[calc(100vh-48px)] w-full overflow-hidden">
      <AiAssistantWorkspace
        mode="page"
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
