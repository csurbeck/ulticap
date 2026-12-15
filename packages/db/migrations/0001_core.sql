-- Core tables. Requires Postgres 15+ (ON DELETE SET NULL with a column list).
-- Ids are UUIDs created by the client, so recipes made offline keep theirs.

CREATE TABLE users (
  id           uuid PRIMARY KEY,
  display_name text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE folders (
  id        uuid PRIMARY KEY,
  owner_id  uuid NOT NULL REFERENCES users (id),
  parent_id uuid,
  name      text NOT NULL CHECK (btrim(name) <> ''),
  position  integer NOT NULL DEFAULT 0,
  UNIQUE (id, owner_id),
  -- Longer cycles are prevented by the application.
  CHECK (parent_id <> id),
  FOREIGN KEY (parent_id, owner_id) REFERENCES folders (id, owner_id)
    ON DELETE SET NULL (parent_id)
);
CREATE INDEX folders_owner_idx ON folders (owner_id, parent_id, position);

CREATE TABLE recipes (
  id               uuid PRIMARY KEY,
  owner_id         uuid NOT NULL REFERENCES users (id),
  origin           text NOT NULL CHECK (origin IN ('authored', 'imported', 'fork')),
  visibility       text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'link', 'public')),
  share_token      text UNIQUE,
  folder_id        uuid, -- null = standalone
  head_version_id  uuid NOT NULL, -- an unedited fork points at its parent's version
  parent_id        uuid REFERENCES recipes (id),
  root_id          uuid REFERENCES recipes (id),
  base_version_id  uuid, -- the parent version a fork was made from; never changes
  is_customized    boolean NOT NULL DEFAULT false,
  source_url       text,
  source_site_name text,
  source_author    text, -- null when the site names no author
  published_at     timestamptz,
  forks_allowed_at timestamptz, -- when the author agreed to forking
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz,

  UNIQUE (id, owner_id),
  UNIQUE (id, parent_id),
  FOREIGN KEY (folder_id, owner_id) REFERENCES folders (id, owner_id)
    ON DELETE SET NULL (folder_id),

  CONSTRAINT public_needs_author_consent
    CHECK (visibility <> 'public' OR (origin = 'authored' AND forks_allowed_at IS NOT NULL)),
  CONSTRAINT link_needs_token
    CHECK (visibility <> 'link' OR share_token IS NOT NULL),
  CONSTRAINT imported_has_source CHECK (
    CASE WHEN origin = 'imported'
      THEN source_url IS NOT NULL AND source_site_name IS NOT NULL
      ELSE num_nonnulls(source_url, source_site_name, source_author) = 0
    END
  ),
  CONSTRAINT fork_has_lineage CHECK (
    num_nonnulls(parent_id, root_id, base_version_id) = CASE WHEN origin = 'fork' THEN 3 ELSE 0 END
  ),
  CONSTRAINT only_forks_customized CHECK (NOT is_customized OR origin = 'fork'),
  CONSTRAINT not_own_parent CHECK (parent_id <> id)
);
CREATE UNIQUE INDEX recipes_one_live_fork_idx ON recipes (owner_id, parent_id) WHERE deleted_at IS NULL;
CREATE INDEX recipes_owner_idx ON recipes (owner_id, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX recipes_folder_idx ON recipes (folder_id);
CREATE INDEX recipes_parent_idx ON recipes (parent_id) WHERE deleted_at IS NULL;

CREATE TABLE recipe_versions (
  id         uuid PRIMARY KEY,
  recipe_id  uuid NOT NULL REFERENCES recipes (id),
  number     integer NOT NULL CHECK (number > 0),
  content    jsonb NOT NULL, -- contentSchema in @ulticap/core
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (recipe_id, number)
);

-- A recipe and its first version refer to each other, so check at commit.
ALTER TABLE recipes
  ADD FOREIGN KEY (head_version_id) REFERENCES recipe_versions (id) DEFERRABLE INITIALLY DEFERRED,
  ADD FOREIGN KEY (base_version_id) REFERENCES recipe_versions (id);

-- Forks, and later menus, rely on a version never changing.
CREATE FUNCTION reject_version_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'recipe_versions rows are immutable';
END $$;
CREATE TRIGGER recipe_versions_immutable BEFORE UPDATE ON recipe_versions
  FOR EACH ROW EXECUTE FUNCTION reject_version_update();

CREATE TABLE tags (
  id       uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users (id),
  name     text NOT NULL CHECK (btrim(name) <> ''),
  UNIQUE (id, owner_id)
);
CREATE UNIQUE INDEX tags_owner_name_idx ON tags (owner_id, lower(name));

CREATE TABLE recipe_tags (
  recipe_id uuid NOT NULL,
  tag_id    uuid NOT NULL,
  owner_id  uuid NOT NULL, -- keeps a recipe's tags with the same owner
  PRIMARY KEY (recipe_id, tag_id),
  FOREIGN KEY (recipe_id, owner_id) REFERENCES recipes (id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (tag_id, owner_id) REFERENCES tags (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX recipe_tags_tag_idx ON recipe_tags (tag_id);
