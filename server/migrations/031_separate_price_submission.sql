-- Preserve prior access for roles holding both the price button and project edit.
-- Updating the old permission is the one-time marker. Replaying cannot regrant access.
DO $price$
DECLARE
    button_id text;
BEGIN
    UPDATE sys_menus SET perms = 'sales.priceApproval:submitPrice', updated_at = now()
    WHERE is_system AND menu_key = 'priceApprovalAnalysis.submitPrice'
        AND perms = 'sales.projects:update'
    RETURNING id INTO button_id;
    IF button_id IS NULL THEN
        RETURN;
    END IF;

    UPDATE sys_role_permissions p
       SET default_actions = default_actions || '["sales.priceApproval:submitPrice"]'::jsonb,
           updated_at = now()
      FROM sys_role_menus g
     WHERE g.menu_id = button_id AND p.role_id = g.role_id
       AND jsonb_exists(p.default_actions, 'sales.projects:update')
       AND NOT jsonb_exists(p.default_actions, 'sales.priceApproval:submitPrice');

    INSERT INTO sys_user_action_overrides(user_id, user_name, resource_code, action_code, effect, updated_by)
    SELECT user_id, user_name, 'sales.priceApproval', 'submitPrice', effect, updated_by
      FROM sys_user_action_overrides
     WHERE resource_code = 'sales.projects' AND action_code = 'update'
    ON CONFLICT DO NOTHING;
    IF to_regclass('casbin_rule') IS NOT NULL THEN
        INSERT INTO casbin_rule(ptype,v0,v1,v2,v3,v4,v5)
        SELECT ptype,v0,'sales.priceApproval','submitPrice',v3,v4,v5
          FROM casbin_rule
         WHERE ptype='p' AND v0 LIKE 'role:%' AND v1='sales.projects' AND v2='update' AND v3='deny'
        ON CONFLICT DO NOTHING;
    END IF;
END
$price$;
