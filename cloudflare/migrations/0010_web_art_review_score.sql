-- Güire Web v0.2: store the Steam review score (1-9) alongside the cached StoreBrowse art so the
-- game detail page can show the official rating tag without another Steam request.
ALTER TABLE web_art ADD COLUMN review_score INTEGER;
