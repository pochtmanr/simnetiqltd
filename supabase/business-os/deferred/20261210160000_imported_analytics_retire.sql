-- Apply only after the direct Google pull (20261210130000_web_analytics.sql) is
-- verified live: every site shows fresh GA4 / Search Console figures on the
-- Audience tab. Until then the products' analytics/* snapshots are the only
-- traffic data, and this would take them away.
--
-- The products stop being pulled for analytics/*: Business OS reads Google
-- directly. Their last copies are retired (pruned later with the rest) and the
-- dataset cursors go.

update business_os.source_connections c
set enabled_datasets = array(select d from unnest(c.enabled_datasets) d where d not like 'analytics/%'),
    updated_at = clock_timestamp()
where exists (select 1 from unnest(c.enabled_datasets) d where d like 'analytics/%');

update business_os.imported_snapshots
set status = 'retained'
where dataset like 'analytics/%'
  and status in ('current', 'stale');

delete from business_os.sync_cursors
where endpoint like 'analytics/%';
