import React from 'react';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';

/**
 * 商务蓝铂统一 Ant Design v5 主题注入器
 * 严格对齐 AGENTS.md 色板（主色 #2356D8、边框 #E2E8F0、冷铂底 #F3F6FA、工作区 #F7F9FC），
 * 为部门树、菜单权限树、成员穿梭框、日期范围选择器等成熟企业组件提供无缝视觉融合。
 */
export const AntdThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: '#2356D8',
          colorInfo: '#2356D8',
          colorSuccess: '#0F8A5F',
          colorWarning: '#D97706',
          colorError: '#DC2626',
          colorTextBase: '#0F172A',
          colorTextSecondary: '#475569',
          colorBorder: '#E2E8F0',
          colorBorderSecondary: '#EDF2F7',
          colorBgContainer: '#FFFFFF',
          colorBgElevated: '#FFFFFF',
          colorBgLayout: '#F7F9FC',
          borderRadius: 8,
          borderRadiusSM: 6,
          controlHeight: 34,
          controlHeightSM: 30,
          fontSize: 13,
          fontFamily:
            'Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
        },
        components: {
          Tree: {
            nodeSelectedBg: '#EEF3FF',
            nodeHoverBg: '#F1F5F9',
            directoryNodeSelectedBg: '#EEF3FF',
            directoryNodeSelectedColor: '#2356D8',
            titleHeight: 32,
          },
          Table: {
            headerBg: '#F8FAFC',
            headerColor: '#475569',
            borderColor: '#EDF2F7',
            rowHoverBg: '#F8FAFC',
            cellPaddingBlockSM: 8,
          },
          Select: {
            optionSelectedBg: '#EEF3FF',
            optionSelectedColor: '#2356D8',
          },
          Transfer: {
            listWidth: 260,
            listHeight: 340,
          },
        },
      }}
    >
      {children}
    </ConfigProvider>
  );
};
