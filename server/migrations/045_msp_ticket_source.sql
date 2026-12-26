-- 工单来源必须保留 MSP 转建关系，已有人工记录不推断、不补写。
ALTER TABLE srv_tickets_400 DROP CONSTRAINT IF EXISTS srv_tickets_400_source_check;
ALTER TABLE srv_tickets_400 ADD CONSTRAINT srv_tickets_400_source_check
    CHECK (source IN ('400热线','企微群截图','SN反查','人工建单','MSP平台联动'));
