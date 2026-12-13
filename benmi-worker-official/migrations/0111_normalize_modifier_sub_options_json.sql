-- Migration 0111: Normalize legacy modifier_options.sub_options_json entries
-- (plain string arrays and partial objects missing id/productId/price) into the
-- single canonical object array schema:
--   [{"id":"...","name":"...","price":0,"productId":null}]
-- Preserves existing id/name/price/productId/isOutOfStock values and uses
-- trimmed string value as both id and name for legacy string entries so
-- historical drafts and order receipts remain 100% compatible.
UPDATE modifier_options
SET sub_options_json = COALESCE(
  (
    SELECT json_group_array(
      CASE
        WHEN je.type = 'text' THEN
          json_object(
            'id', TRIM(CAST(je.value AS TEXT)),
            'name', TRIM(CAST(je.value AS TEXT)),
            'price', 0,
            'productId', NULL
          )
        WHEN je.type = 'object' THEN
          CASE
            WHEN COALESCE(json_extract(je.value, '$.isOutOfStock'), json_extract(je.value, '$.isOos')) = 1 THEN
              json_object(
                'id', COALESCE(
                  NULLIF(TRIM(CAST(json_extract(je.value, '$.id') AS TEXT)), ''),
                  NULLIF(TRIM(CAST(json_extract(je.value, '$.productId') AS TEXT)), ''),
                  TRIM(CAST(json_extract(je.value, '$.name') AS TEXT))
                ),
                'name', COALESCE(
                  NULLIF(TRIM(CAST(json_extract(je.value, '$.name') AS TEXT)), ''),
                  NULLIF(TRIM(CAST(json_extract(je.value, '$.id') AS TEXT)), ''),
                  TRIM(CAST(json_extract(je.value, '$.productId') AS TEXT))
                ),
                'price', COALESCE(CAST(json_extract(je.value, '$.price') AS REAL), 0),
                'productId', NULLIF(TRIM(CAST(json_extract(je.value, '$.productId') AS TEXT)), ''),
                'isOutOfStock', json('true')
              )
            ELSE
              json_object(
                'id', COALESCE(
                  NULLIF(TRIM(CAST(json_extract(je.value, '$.id') AS TEXT)), ''),
                  NULLIF(TRIM(CAST(json_extract(je.value, '$.productId') AS TEXT)), ''),
                  TRIM(CAST(json_extract(je.value, '$.name') AS TEXT))
                ),
                'name', COALESCE(
                  NULLIF(TRIM(CAST(json_extract(je.value, '$.name') AS TEXT)), ''),
                  NULLIF(TRIM(CAST(json_extract(je.value, '$.id') AS TEXT)), ''),
                  TRIM(CAST(json_extract(je.value, '$.productId') AS TEXT))
                ),
                'price', COALESCE(CAST(json_extract(je.value, '$.price') AS REAL), 0),
                'productId', NULLIF(TRIM(CAST(json_extract(je.value, '$.productId') AS TEXT)), '')
              )
          END
        ELSE NULL
      END
    )
    FROM json_each(modifier_options.sub_options_json) AS je
    WHERE (je.type = 'text' AND TRIM(CAST(je.value AS TEXT)) <> '')
       OR (
         je.type = 'object'
         AND COALESCE(
           NULLIF(TRIM(CAST(json_extract(je.value, '$.id') AS TEXT)), ''),
           NULLIF(TRIM(CAST(json_extract(je.value, '$.productId') AS TEXT)), ''),
           NULLIF(TRIM(CAST(json_extract(je.value, '$.name') AS TEXT)), '')
         ) IS NOT NULL
       )
  ),
  '[]'
),
updated_at = datetime('now')
WHERE sub_options_json IS NOT NULL
  AND TRIM(sub_options_json) NOT IN ('', '[]')
  AND json_valid(sub_options_json)
  AND json_type(sub_options_json) = 'array'
  AND EXISTS (
    SELECT 1
    FROM json_each(modifier_options.sub_options_json) AS je
    WHERE CASE
      WHEN je.type <> 'object' THEN 1
      WHEN json_extract(je.value, '$.id') IS NULL
        OR TRIM(CAST(json_extract(je.value, '$.id') AS TEXT)) = ''
        OR json_extract(je.value, '$.name') IS NULL
        OR json_extract(je.value, '$.price') IS NULL
        OR json_type(je.value, '$.productId') IS NULL THEN 1
      ELSE 0
    END = 1
  );
