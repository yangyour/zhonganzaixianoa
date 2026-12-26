-- Existing configurations remain unchanged. Nothing is activated by this migration.
ALTER TABLE sys_external_configs DROP CONSTRAINT IF EXISTS sys_external_configs_service_type_check;
ALTER TABLE sys_external_configs ADD CONSTRAINT sys_external_configs_service_type_check
    CHECK(service_type IN ('地图定位','工商查验','全文检索','电子签章','财税同步','ERP 订单','企业微信','截图识别','MSP 派单'));
