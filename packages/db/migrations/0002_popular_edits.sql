-- Change records and the precomputed popular edits.

-- Net difference between a fork and the version it was made from. Replaced on every save.
CREATE TABLE recipe_changes (
  fork_id    uuid NOT NULL,
  parent_id  uuid NOT NULL,
  block_id   uuid NOT NULL,
  field      text NOT NULL CHECK (field IN ('amount', 'item', 'note', 'text', 'removed', 'added')),
  from_value jsonb,
  to_value   jsonb,
  -- Normalized by diffContent() in @ulticap/core, which is the only place that logic lives.
  target_key text NOT NULL, -- block id, or the normalized item or text for 'added'
  from_key   text NOT NULL,
  to_key     text NOT NULL,
  PRIMARY KEY (fork_id, block_id, field),
  FOREIGN KEY (fork_id, parent_id) REFERENCES recipes (id, parent_id) ON DELETE CASCADE
);
CREATE INDEX recipe_changes_parent_idx ON recipe_changes (parent_id);

CREATE TABLE recipe_stats (
  recipe_id           uuid PRIMARY KEY REFERENCES recipes (id) ON DELETE CASCADE,
  save_count          integer NOT NULL DEFAULT 0,
  customization_count integer NOT NULL DEFAULT 0,
  refreshed_at        timestamptz
);

CREATE TABLE popular_edits (
  parent_id  uuid NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
  target_key text NOT NULL,
  block_id   uuid, -- null for 'added'
  field      text NOT NULL,
  from_key   text NOT NULL,
  to_key     text NOT NULL,
  from_value jsonb,
  to_value   jsonb,
  fork_count integer NOT NULL
);
CREATE INDEX popular_edits_parent_idx ON popular_edits (parent_id, fork_count DESC);

-- Append the parent's id in the same transaction as any fork created, saved or removed.
-- Deliberately not unique per recipe: a writer that skipped an existing entry could commit
-- after the worker had already consumed it, and its change would be missed.
CREATE TABLE stats_queue (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  recipe_id uuid NOT NULL REFERENCES recipes (id) ON DELETE CASCADE
);
CREATE INDEX stats_queue_recipe_idx ON stats_queue (recipe_id);

-- Mirrors aggregateChanges() in @ulticap/core.
CREATE FUNCTION refresh_popular_edits(p_recipe_id uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO recipe_stats (recipe_id, save_count, customization_count, refreshed_at)
  SELECT p_recipe_id, count(*), count(*) FILTER (WHERE is_customized), now()
  FROM recipes
  WHERE parent_id = p_recipe_id AND deleted_at IS NULL
  ON CONFLICT (recipe_id) DO UPDATE SET
    save_count = excluded.save_count,
    customization_count = excluded.customization_count,
    refreshed_at = excluded.refreshed_at;

  DELETE FROM popular_edits WHERE parent_id = p_recipe_id;

  INSERT INTO popular_edits
    (parent_id, target_key, block_id, field, from_key, to_key, from_value, to_value, fork_count)
  WITH live AS (
    -- Added rows group by item alone, and then report the most common amount.
    SELECT c.*, CASE WHEN c.field = 'added' THEN '' ELSE c.to_key END AS group_to
    FROM recipe_changes c
    JOIN recipes f ON f.id = c.fork_id
    WHERE c.parent_id = p_recipe_id AND f.deleted_at IS NULL
  ),
  totals AS (
    SELECT target_key, field, from_key, group_to, count(DISTINCT fork_id) AS fork_count
    FROM live
    GROUP BY target_key, field, from_key, group_to
  ),
  variants AS (
    SELECT target_key, field, from_key, group_to, to_key, count(DISTINCT fork_id) AS forks
    FROM live
    GROUP BY target_key, field, from_key, group_to, to_key
  ),
  top_variant AS (
    SELECT DISTINCT ON (target_key, field, from_key, group_to) *
    FROM variants
    ORDER BY target_key, field, from_key, group_to, forks DESC, to_key COLLATE "C"
  ),
  example AS (
    SELECT DISTINCT ON (target_key, field, from_key, group_to)
      target_key, field, from_key, group_to, to_key, l.block_id, l.from_value, l.to_value
    FROM live l
    JOIN top_variant USING (target_key, field, from_key, group_to, to_key)
    ORDER BY target_key, field, from_key, group_to, l.fork_id, l.block_id
  )
  SELECT p_recipe_id, target_key, CASE WHEN field = 'added' THEN NULL ELSE block_id END,
         field, from_key, to_key, from_value, to_value, fork_count
  FROM totals
  JOIN example USING (target_key, field, from_key, group_to);
END $$;

-- Run on a schedule, at the default READ COMMITTED isolation. Returns the recipes refreshed.
CREATE FUNCTION process_stats_queue(p_limit integer DEFAULT 100) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  v_recipe_id uuid;
  v_count integer := 0;
BEGIN
  FOR v_recipe_id IN
    SELECT recipe_id FROM
      (SELECT recipe_id FROM stats_queue GROUP BY recipe_id ORDER BY min(id) LIMIT p_limit) oldest
    ORDER BY recipe_id -- same lock order in every worker
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(v_recipe_id::text, 0));
    -- Delete before reading: anything committed later has its own queue entry.
    DELETE FROM stats_queue WHERE recipe_id = v_recipe_id;
    PERFORM refresh_popular_edits(v_recipe_id);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END $$;
