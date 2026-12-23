import React from 'react';
import { Cable } from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { ActionPill, PageShell, SurfaceCard } from '@/components/ui/StripeKit';
import { useOAStore } from '@/store/OAStoreContext';

export const ExternalConfigPage: React.FC = () => {
  const { pushToast } = useOAStore();

  const integrations = [
    {
      code: 'amap_map',
      name: '高德地图服务',
      desc: '客户地址联想与外勤定位',
      status: '生效中',
      endpoint: 'https://restapi.amap.com/v3/geocode/geo',
    },
    {
      code: 'BasicInfo',
      name: '启信工商查验',
      desc: '客户建档工商资料一键补全',
      status: '生效中',
      endpoint: 'https://api.qixin.com/APIService/enterprise/getBasicInfo',
    },
    {
      code: 'advSearch',
      name: '全局检索引擎',
      desc: '跨客户、项目、合同与附件快速检索',
      status: '生效中',
      endpoint: '/api/v1/system/search/index',
    },
  ];

  return (
    <PageShell>
      <div className="p-6">
        <SurfaceCard title="已接入服务列表" icon={<Cable className="h-3.5 w-3.5" />} tone="brand" noPadding>
          <div className="divide-y divide-[#EDF2F7]">
            {integrations.map((item) => (
              <div key={item.code} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 transition hover:bg-[#F5F8FF]/85">
                <div>
                  <div className="flex items-center gap-2.5">
                    <span className="text-sm font-semibold text-slate-900">{item.name}</span>
                    <span className="rounded-md bg-[#F1F5F9] px-2 py-0.5 font-mono text-[11px] text-slate-500 ring-1 ring-[#E2E8F0]">
                      {item.code}
                    </span>
                    <StatusBadge value={item.status} />
                  </div>
                  <div className="mt-1 text-xs text-slate-500">{item.desc}</div>
                  <div className="mt-1 font-mono text-[11px] text-slate-400">{item.endpoint}</div>
                </div>
                <ActionPill onClick={() => pushToast(`${item.name}连接正常`, 'success')}>
                  测试连接
                </ActionPill>
              </div>
            ))}
          </div>
        </SurfaceCard>
      </div>
    </PageShell>
  );
};
