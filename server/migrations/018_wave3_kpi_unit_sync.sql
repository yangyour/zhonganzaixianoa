-- 018_wave3_kpi_unit_sync.sql
-- 前向幂等迁移：将存量远程库中回款核销额（KPI_RECEIPT_VERIFIED）的计量单位由「元」统一为「万」。

UPDATE kpi_metric_definitions
SET unit = '万'
WHERE code = 'KPI_RECEIPT_VERIFIED' AND unit = '元';
