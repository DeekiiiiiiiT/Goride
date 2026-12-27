-- Roam Plug's Tolls switch never did anything. The app no longer asks for it.
-- Undo: insert into public.platform_feature_flags (name, enabled) values ('plug.tolls', true);
delete from public.platform_feature_flags where name = 'plug.tolls';
