-- These two flags were unconditionally disabled before DMP support.
UPDATE sys_edition_config SET enabled_features=enabled_features || '{"basics.channel":true,"commerce.loan":true}'::jsonb
WHERE edition_id='enterprise' AND updated_by='system';

-- Extend default sales and delivery roles, retaining personal denials and custom scopes.
WITH grants(role_id, actions) AS (VALUES
 ('role:sales','["commerce.loan:view","commerce.loan:edit","consign.pmpDelivery:view"]'::jsonb),
 ('role:director','["commerce.loan:view","commerce.loan:edit","commerce.loan:approve","consign.pmpDelivery:view","consign.pmpDelivery:edit"]'::jsonb),
 ('role:delivery','["commerce.loan:view","consign.pmpDelivery:view","consign.pmpDelivery:edit"]'::jsonb),
 ('role:presales','["commerce.loan:view","consign.pmpDelivery:view","consign.pmpDelivery:edit"]'::jsonb),
 ('role:finance','["commerce.loan:view","commerce.loan:sign"]'::jsonb)
)
UPDATE sys_role_permissions p SET default_actions=p.default_actions || (
 SELECT coalesce(jsonb_agg(a),'[]'::jsonb) FROM jsonb_array_elements_text(g.actions) a
 WHERE NOT jsonb_exists(p.default_actions,a))
FROM grants g WHERE g.role_id=p.role_id AND p.denied_menu_keys='[]'::jsonb
AND ((p.role_id='role:finance' AND jsonb_exists(p.default_actions,'workflow:batchApprove'))
 OR jsonb_exists(p.default_actions,'sales.projects:view'));
