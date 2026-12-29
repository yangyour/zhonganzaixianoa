ALTER TABLE srv_msp_synced_tickets
 ADD COLUMN IF NOT EXISTS channel_id text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS channel_name text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS contract_no text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS asset_sn text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS product_line text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS service_mode text NOT NULL DEFAULT '' CHECK(service_mode IN ('','远程','上门','驻场')),
 ADD COLUMN IF NOT EXISTS planned_man_days numeric(10,2) CHECK(planned_man_days>=0),
 ADD COLUMN IF NOT EXISTS actual_man_days numeric(10,2) CHECK(actual_man_days>=0),
 ADD COLUMN IF NOT EXISTS source_platform text NOT NULL DEFAULT '';
