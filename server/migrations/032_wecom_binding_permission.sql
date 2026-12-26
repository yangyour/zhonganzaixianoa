-- Bindings are managed from the ticket page, independently of hidden channel menus.
-- Snapshot the old authorization once. Reruns must never restore a revoked grant.
DO $binding$
DECLARE
    button_id text;
    page_id text;
BEGIN
    INSERT INTO sys_menus (id, parent_id, menu_key, menu_type, title, perms, feature_key,
                           sort_order, visible, status, is_system)
    SELECT p.id || ':bindWecom', p.id, p.menu_key || '.bindWecom', 'F', '管理企微群绑定',
           'integration.wecomTicket:bind', 'integration.wecomTicket', 90, p.visible, p.status, true
    FROM sys_menus p
    WHERE p.menu_key = 'serviceManagementOverview' AND p.menu_type = 'C' AND p.is_system
    ON CONFLICT DO NOTHING
    RETURNING id, parent_id INTO button_id, page_id;

    IF button_id IS NULL THEN
        RETURN;
    END IF;

    UPDATE sys_role_permissions
    SET default_actions = default_actions || '["integration.wecomTicket:bind"]'::jsonb,
        updated_at = now()
    WHERE jsonb_exists(default_actions, 'channel:manage')
      AND NOT jsonb_exists(default_actions, 'integration.wecomTicket:bind');

    -- Prefer the organization ID and use the legacy code only when it cannot
    -- identify another role. Do not grant access to any additional page.
    INSERT INTO sys_role_menus(role_id, menu_id)
    SELECT r.id, button_id
    FROM sys_roles r
    JOIN sys_role_menus page ON page.role_id = r.id AND page.menu_id = page_id
    LEFT JOIN sys_role_permissions direct ON direct.role_id = r.id
    LEFT JOIN sys_role_permissions legacy
        ON legacy.role_id = 'role:' || regexp_replace(r.code, '^role:', '')
       AND r.code <> '' AND NOT EXISTS (
           SELECT 1 FROM sys_roles other WHERE other.id <> r.id
             AND 'role:' || regexp_replace(other.id, '^role:', '') = legacy.role_id
       )
    WHERE jsonb_exists(coalesce(direct.default_actions, legacy.default_actions), 'integration.wecomTicket:bind')
    ON CONFLICT DO NOTHING;

    INSERT INTO sys_user_action_overrides(user_id, user_name, resource_code, action_code, effect, updated_by)
    SELECT user_id, user_name, 'integration.wecomTicket', 'bind', effect, updated_by
    FROM sys_user_action_overrides
    WHERE resource_code = 'channel' AND action_code = 'manage'
    ON CONFLICT (user_id, resource_code, action_code) DO NOTHING;

    -- The normal RBAC refresh rebuilds role allows and individual overrides,
    -- but preserves explicit Casbin role denials (including inherited ones).
    IF to_regclass('casbin_rule') IS NOT NULL THEN
        INSERT INTO casbin_rule(ptype,v0,v1,v2,v3,v4,v5)
        SELECT ptype,v0,'integration.wecomTicket','bind',v3,v4,v5
        FROM casbin_rule
        WHERE ptype='p' AND v0 LIKE 'role:%' AND v1='channel' AND v2='manage' AND v3='deny'
        ON CONFLICT DO NOTHING;
    END IF;
END
$binding$;
