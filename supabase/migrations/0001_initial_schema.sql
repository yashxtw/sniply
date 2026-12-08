-- ============================================================================
-- Margin Initial Database Schema, Indexes, FTS, Triggers, and RLS Policies
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- Helper trigger function for automatic updated_at timestamps
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. Profiles table (extends Supabase auth.users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Automatically create profile on user signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'display_name', split_part(NEW.email, '@', 1)),
    NEW.raw_user_meta_data ->> 'avatar_url'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 2. Collections table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.collections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_collections_user_id ON public.collections(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_collections_user_name_unique
  ON public.collections(user_id, lower(name));

CREATE TRIGGER trg_collections_updated_at
  BEFORE UPDATE ON public.collections
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. Notes table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  collection_id UUID NULL REFERENCES public.collections(id) ON DELETE SET NULL,
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 240),
  is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
  revision BIGINT NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_notes_user_updated ON public.notes(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_notes_user_collection ON public.notes(user_id, collection_id);
CREATE INDEX IF NOT EXISTS idx_notes_user_favorite ON public.notes(user_id, is_favorite) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notes_deleted_at ON public.notes(user_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_notes_title_fts ON public.notes USING gin(to_tsvector('english', title));

-- Validate collection ownership when assigning collection_id
CREATE OR REPLACE FUNCTION public.validate_note_collection_ownership()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  col_owner UUID;
BEGIN
  IF NEW.collection_id IS NOT NULL THEN
    SELECT user_id INTO col_owner
    FROM public.collections
    WHERE id = NEW.collection_id;

    IF col_owner IS NULL OR col_owner <> NEW.user_id THEN
      RAISE EXCEPTION 'Invalid collection_id: collection does not belong to note owner.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_notes_validate_collection
  BEFORE INSERT OR UPDATE OF collection_id, user_id ON public.notes
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_note_collection_ownership();

CREATE TRIGGER trg_notes_updated_at
  BEFORE UPDATE ON public.notes
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. Note blocks table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.note_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  note_id UUID NOT NULL REFERENCES public.notes(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (
    type IN ('highlight', 'thought', 'paragraph', 'heading', 'bullet_list', 'numbered_list', 'code')
  ),
  content TEXT NOT NULL CHECK (char_length(content) <= 50000 AND char_length(trim(content)) > 0),
  formatting JSONB NULL,
  original_text TEXT NULL CHECK (original_text IS NULL OR char_length(original_text) <= 50000),
  source_url TEXT NULL CHECK (source_url IS NULL OR source_url ~* '^https?://'),
  source_title TEXT NULL CHECK (source_title IS NULL OR char_length(source_title) <= 500),
  source_domain TEXT NULL CHECK (source_domain IS NULL OR char_length(source_domain) <= 255),
  anchor_metadata JSONB NULL,
  position BIGINT NOT NULL CHECK (position >= 0),
  revision BIGINT NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_note_blocks_note_pos
  ON public.note_blocks(note_id, position ASC)
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_note_blocks_updated_at
  ON public.note_blocks(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_note_blocks_fts
  ON public.note_blocks USING gin(
    to_tsvector(
      'english',
      coalesce(content, '') || ' ' || coalesce(source_title, '') || ' ' || coalesce(source_domain, '')
    )
  );

CREATE TRIGGER trg_note_blocks_updated_at
  BEFORE UPDATE ON public.note_blocks
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Touch parent note updated_at when blocks change
CREATE OR REPLACE FUNCTION public.touch_parent_note_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE public.notes
  SET updated_at = NOW()
  WHERE id = COALESCE(NEW.note_id, OLD.note_id);
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_note_blocks_touch_note
  AFTER INSERT OR UPDATE OR DELETE ON public.note_blocks
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_parent_note_updated_at();

-- ----------------------------------------------------------------------------
-- 5. Shares table (stores SHA-256 hash of share token)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shares (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  note_id UUID NOT NULL REFERENCES public.notes(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NULL,
  revoked_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_shares_note_id ON public.shares(note_id);
CREATE INDEX IF NOT EXISTS idx_shares_active_hash
  ON public.shares(token_hash)
  WHERE revoked_at IS NULL;

-- ----------------------------------------------------------------------------
-- 6. Synchronization operations table (idempotency log)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sync_operations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  operation_id UUID NOT NULL,
  operation_type TEXT NOT NULL CHECK (
    operation_type IN (
      'UPSERT_NOTE',
      'DELETE_NOTE',
      'RESTORE_NOTE',
      'UPSERT_BLOCK',
      'DELETE_BLOCK',
      'REORDER_BLOCKS'
    )
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_sync_operations_user_op UNIQUE (user_id, operation_id)
);

CREATE INDEX IF NOT EXISTS idx_sync_operations_user_created
  ON public.sync_operations(user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 7. Extension PKCE authorization codes (short-lived single-use exchange)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.extension_auth_codes (
  code_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_challenge TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  session_payload JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_extension_auth_codes_expires
  ON public.extension_auth_codes(expires_at);

-- ----------------------------------------------------------------------------
-- 8. Transactional block reorder function
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reorder_note_blocks(
  p_note_id UUID,
  p_user_id UUID,
  p_block_ids UUID[]
)
RETURNS SETOF public.note_blocks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner UUID;
  v_idx INTEGER := 0;
  v_block_id UUID;
BEGIN
  SELECT user_id INTO v_owner
  FROM public.notes
  WHERE id = p_note_id AND deleted_at IS NULL;

  IF v_owner IS NULL OR v_owner <> p_user_id THEN
    RAISE EXCEPTION 'Note not found or unauthorized.'
      USING ERRCODE = '42501';
  END IF;

  FOREACH v_block_id IN ARRAY p_block_ids
  LOOP
    UPDATE public.note_blocks
    SET position = v_idx,
        revision = revision + 1,
        updated_at = NOW()
    WHERE id = v_block_id
      AND note_id = p_note_id
      AND deleted_at IS NULL;
    v_idx := v_idx + 1;
  END LOOP;

  UPDATE public.notes
  SET revision = revision + 1,
      updated_at = NOW()
  WHERE id = p_note_id;

  RETURN QUERY
  SELECT *
  FROM public.note_blocks
  WHERE note_id = p_note_id AND deleted_at IS NULL
  ORDER BY position ASC;
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.note_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shares ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.extension_auth_codes ENABLE ROW LEVEL SECURITY;

-- Profiles policies
CREATE POLICY "profiles_select_own"
  ON public.profiles FOR SELECT
  USING (auth.uid() = id);

CREATE POLICY "profiles_insert_own"
  ON public.profiles FOR INSERT
  WITH CHECK (auth.uid() = id);

CREATE POLICY "profiles_update_own"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- Collections policies
CREATE POLICY "collections_select_own"
  ON public.collections FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "collections_insert_own"
  ON public.collections FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "collections_update_own"
  ON public.collections FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "collections_delete_own"
  ON public.collections FOR DELETE
  USING (auth.uid() = user_id);

-- Notes policies
CREATE POLICY "notes_select_own"
  ON public.notes FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "notes_insert_own"
  ON public.notes FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "notes_update_own"
  ON public.notes FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "notes_delete_own"
  ON public.notes FOR DELETE
  USING (auth.uid() = user_id);

-- Note blocks policies (verified via parent note ownership)
CREATE POLICY "note_blocks_select_own"
  ON public.note_blocks FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.notes n
      WHERE n.id = note_blocks.note_id
        AND n.user_id = auth.uid()
    )
  );

CREATE POLICY "note_blocks_insert_own"
  ON public.note_blocks FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.notes n
      WHERE n.id = note_blocks.note_id
        AND n.user_id = auth.uid()
    )
  );

CREATE POLICY "note_blocks_update_own"
  ON public.note_blocks FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.notes n
      WHERE n.id = note_blocks.note_id
        AND n.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.notes n
      WHERE n.id = note_blocks.note_id
        AND n.user_id = auth.uid()
    )
  );

CREATE POLICY "note_blocks_delete_own"
  ON public.note_blocks FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM public.notes n
      WHERE n.id = note_blocks.note_id
        AND n.user_id = auth.uid()
    )
  );

-- Shares policies (only note owner can view/manage share records; public read goes via service-role validated API)
CREATE POLICY "shares_select_own"
  ON public.shares FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.notes n
      WHERE n.id = shares.note_id
        AND n.user_id = auth.uid()
    )
  );

CREATE POLICY "shares_insert_own"
  ON public.shares FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.notes n
      WHERE n.id = shares.note_id
        AND n.user_id = auth.uid()
    )
  );

CREATE POLICY "shares_update_own"
  ON public.shares FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.notes n
      WHERE n.id = shares.note_id
        AND n.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.notes n
      WHERE n.id = shares.note_id
        AND n.user_id = auth.uid()
    )
  );

CREATE POLICY "shares_delete_own"
  ON public.shares FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM public.notes n
      WHERE n.id = shares.note_id
        AND n.user_id = auth.uid()
    )
  );

-- Sync operations policies
CREATE POLICY "sync_operations_select_own"
  ON public.sync_operations FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "sync_operations_insert_own"
  ON public.sync_operations FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- Extension auth codes: server-only via service role (no public/authenticated direct access)
CREATE POLICY "extension_auth_codes_deny_all"
  ON public.extension_auth_codes FOR ALL
  USING (FALSE)
  WITH CHECK (FALSE);
