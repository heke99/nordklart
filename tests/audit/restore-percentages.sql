-- Local fixture only. Keep the two PostgreSQL representations explicit.
-- A future change to either expression must be reviewed independently.
WITH edge(value) AS (
  VALUES (NULL::numeric), (-1), (-0.0001), (0), (0.00001), (0.00005),
    (0.0001), (25), (49.99995), (50), (50.00005), (75), (99.9999),
    (99.99995), (99.99999), (100), (100.00001), (101)
), pairs AS (
  SELECT a.value AS private_use_percentage, b.value AS business_use_percentage
  FROM edge a CROSS JOIN edge b
), verdicts AS (
  SELECT
    (((private_use_percentage >= (0)::numeric) AND (private_use_percentage <= (100)::numeric)) AND ((business_use_percentage >= (0)::numeric) AND (business_use_percentage <= (100)::numeric)) AND (round((private_use_percentage + business_use_percentage), 4) = (100)::numeric)) AS original,
    ((private_use_percentage >= (0)::numeric) AND (private_use_percentage <= (100)::numeric) AND ((business_use_percentage >= (0)::numeric) AND (business_use_percentage <= (100)::numeric)) AND (round((private_use_percentage + business_use_percentage), 4) = (100)::numeric)) AS restored
  FROM pairs
)
SELECT count(*) AS cases, count(*) FILTER (WHERE original IS DISTINCT FROM restored) AS differences,
  count(*) FILTER (WHERE restored) AS accepted, count(*) FILTER (WHERE NOT restored) AS rejected,
  count(*) FILTER (WHERE restored IS NULL) AS unknown
FROM verdicts;
