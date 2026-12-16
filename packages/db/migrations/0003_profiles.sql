-- What a person says about themselves. display_name may be empty until they fill it in.

ALTER TABLE users
  ADD COLUMN about text NOT NULL DEFAULT '',
  -- A reference to a stored file, never image data.
  ADD COLUMN photo text CHECK (photo NOT LIKE 'data:%');
