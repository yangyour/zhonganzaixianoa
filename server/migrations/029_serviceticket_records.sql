ALTER TABLE srv_inspections
    ADD COLUMN IF NOT EXISTS brand text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS sn_code text NOT NULL DEFAULT '';

-- A saved dispatch may still be waiting for the external MSP platform to assign its number.
ALTER TABLE srv_msp_synced_tickets ALTER COLUMN external_ticket_id DROP NOT NULL;
