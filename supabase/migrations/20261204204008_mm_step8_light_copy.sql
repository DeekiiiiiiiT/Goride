-- R8-04 (docs/manuals-self-running-audit.md §4): Honda's books are too heavy for the server to open, so a locked one is
-- stored as the light copy Dominion makes in the browser before sending it — every page's /B article-thread links and
-- /Annots page links deleted, every page copied, saved unlocked.
--
-- `file_sha256` keeps holding the SHA-256 of the owner's own file: that is what "Already in library", the sibling books
-- and the library's grouping are keyed on, and what the owner chose must stay findable after the copy is stored.
-- This column holds the SHA-256 of the file that is actually in the bucket, and `/uploaded` checks the stored file
-- against it when it is set. Null — every book uploaded so far — means the stored file is the original file itself.

alter table public.maintenance_manual add column if not exists stored_sha256 text;
