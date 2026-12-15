-- $1 recipe id, $2 privacy floor. Pass the rows to selectPopularEdits() in @ulticap/core, which
-- applies the unlock thresholds and hides edits the original has moved on from.
SELECT parent_id, target_key, block_id, field, from_key, to_key, from_value, to_value, fork_count
FROM popular_edits
WHERE parent_id = $1 AND fork_count >= $2
ORDER BY fork_count DESC;
