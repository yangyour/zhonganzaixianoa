import { useEffect, useState } from 'react';
import { IS_DMP } from '@/config/productLine';
import { API_MODE } from '@/services/http';
import { listChannels } from '@/services/api/assetChannel.api';
import { CHANNEL_PARTNER_OPTIONS, type ChannelPartnerOption } from '@/services/api/salesProject.api';

export function useProjectChannels(enabled = true) {
  const [options, setOptions] = useState<ChannelPartnerOption[]>([]);
  useEffect(() => {
    if (!enabled || !IS_DMP || API_MODE !== 'remote') return;
    const ctrl = new AbortController();
    setOptions([]);
    void listChannels({}, undefined, ctrl.signal).then(({ items, source }) => {
      if (ctrl.signal.aborted || source !== 'remote') return;
      setOptions(items.filter((p) => !p.isPublicSea && p.status !== '已冻结')
        .map((p) => ({ ...p, tier: p.level || p.tier })));
    }).catch(() => {});
    return () => ctrl.abort();
  }, [enabled]);
  return !IS_DMP ? [] : API_MODE === 'remote' ? options : CHANNEL_PARTNER_OPTIONS;
}
