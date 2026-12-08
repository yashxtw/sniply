-- ============================================================================
-- Indexed PostgreSQL Full-Text Search RPC for Margin
-- Searches across note titles, block content, source titles/domains, and collection names.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.search_user_notes(
  p_user_id UUID,
  p_query TEXT,
  p_collection_id UUID DEFAULT NULL,
  p_favorites_only BOOLEAN DEFAULT FALSE,
  p_limit INTEGER DEFAULT 25
)
RETURNS TABLE (
  note_id UUID,
  matched_fields TEXT[],
  snippet TEXT,
  rank DOUBLE PRECISION
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tsq TSQUERY;
  v_pattern TEXT;
BEGIN
  v_tsq := websearch_to_tsquery('english', p_query);
  v_pattern := '%' || p_query || '%';

  RETURN QUERY
  WITH candidate_notes AS (
    SELECT
      n.id,
      n.title,
      n.updated_at,
      c.name AS collection_name
    FROM public.notes n
    LEFT JOIN public.collections c ON c.id = n.collection_id
    WHERE n.user_id = p_user_id
      AND n.deleted_at IS NULL
      AND (p_collection_id IS NULL OR n.collection_id = p_collection_id)
      AND (NOT p_favorites_only OR n.is_favorite = TRUE)
  ),
  block_matches AS (
    SELECT
      b.note_id,
      BOOL_OR(
        to_tsvector('english', coalesce(b.content, '')) @@ v_tsq
        OR b.content ILIKE v_pattern
      ) AS content_matched,
      BOOL_OR(
        to_tsvector('english', coalesce(b.source_title, '') || ' ' || coalesce(b.source_domain, '')) @@ v_tsq
        OR coalesce(b.source_title, '') ILIKE v_pattern
        OR coalesce(b.source_domain, '') ILIKE v_pattern
      ) AS source_matched,
      MAX(
        ts_rank(
          to_tsvector(
            'english',
            coalesce(b.content, '') || ' ' || coalesce(b.source_title, '') || ' ' || coalesce(b.source_domain, '')
          ),
          v_tsq
        )
      ) AS max_block_rank,
      (ARRAY_AGG(b.content ORDER BY b.position ASC) FILTER (
        WHERE b.content ILIKE v_pattern
           OR to_tsvector('english', coalesce(b.content, '')) @@ v_tsq
      ))[1] AS first_matching_content
    FROM public.note_blocks b
    INNER JOIN candidate_notes cn ON cn.id = b.note_id
    WHERE b.deleted_at IS NULL
    GROUP BY b.note_id
  )
  SELECT
    cn.id AS note_id,
    ARRAY_REMOVE(ARRAY[
      CASE WHEN (to_tsvector('english', cn.title) @@ v_tsq OR cn.title ILIKE v_pattern) THEN 'title' END,
      CASE WHEN coalesce(bm.content_matched, FALSE) THEN 'content' END,
      CASE WHEN coalesce(bm.source_matched, FALSE) THEN 'source' END,
      CASE WHEN (cn.collection_name IS NOT NULL AND cn.collection_name ILIKE v_pattern) THEN 'collection' END
    ], NULL) AS matched_fields,
    coalesce(bm.first_matching_content, cn.title) AS snippet,
    (
      CASE WHEN (to_tsvector('english', cn.title) @@ v_tsq OR cn.title ILIKE v_pattern)
           THEN 1.0 + ts_rank(to_tsvector('english', cn.title), v_tsq)
           ELSE 0.0 END
      + coalesce(bm.max_block_rank, 0.0)
      + CASE WHEN (cn.collection_name IS NOT NULL AND cn.collection_name ILIKE v_pattern)
             THEN 0.4 ELSE 0.0 END
    )::DOUBLE PRECISION AS rank
  FROM candidate_notes cn
  LEFT JOIN block_matches bm ON bm.note_id = cn.id
  WHERE
    (to_tsvector('english', cn.title) @@ v_tsq OR cn.title ILIKE v_pattern)
    OR coalesce(bm.content_matched, FALSE)
    OR coalesce(bm.source_matched, FALSE)
    OR (cn.collection_name IS NOT NULL AND cn.collection_name ILIKE v_pattern)
  ORDER BY rank DESC, cn.updated_at DESC
  LIMIT GREATEST(1, LEAST(p_limit, 50));
END;
$$;
