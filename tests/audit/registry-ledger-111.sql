-- Read-only check of the two seeds, adjacent index file and seven later files.
-- Values are raw file SHA-256 digests from e523c421.
WITH files(stamp,digest) AS (VALUES
('20260925131001','6466a434f5935a124ec46e80a151ab032e28d0b2442753997a534b35676b5032'),
('20260925142000','810c29616d3899342e6de4ffab90a1469848086253b1fd31c9493ae23ff8d1eb'),
('20260925142001','4e6261f7309f5c8da60f6535acad6fb00269a6035ece9da2b36b2961ac47892c'),
('20260927100000','f5879c4ac876a0ca9f08d505d521944460fbc297c8ba39ab3eefadbf39bfaba3'),
('20260927110000','d0cb4ccc4f17dd5909e3e233b9db57ecae721509a6dc92514d09ddc1d79eb5de'),
('20260927120000','9a6ac4857f06f1bbd135216a2c90311534b408bca2696a97807570ab197de77a'),
('20261001100000','bce91188f1e6863a8a4df760b57281c5e20735bf0e75d694e54d0aefd29943e5'),
('20261001120000','425fa11d3c06a79c457c090078e172e68bf8e09696039a4548be4ccfad50cf57'),
('20261001130000','f925f8a39f26e4d565e8e97e373b8d8c1c448b7f3bfba7bff6beffa262ca1722'),
('20261001140000','e2641c0f365386785e4e32ce114dd5c4297dcb8975ecc1bcf2bbe37c71b2eabb'))
SELECT count(*) AS files, count(m.version) AS recorded, count(*) FILTER (WHERE m.checksum = f.digest) AS same_checksum, array_agg(f.stamp) FILTER (WHERE m.version IS NULL) AS missing, array_agg(f.stamp) FILTER (WHERE m.checksum IS DISTINCT FROM f.digest AND m.version IS NOT NULL) AS differing FROM files f LEFT JOIN public.nordklart_schema_migrations m ON left(m.version,14)=f.stamp;

SELECT left(version,14) AS migration, source, applied_at
FROM public.nordklart_schema_migrations
WHERE left(version,14) BETWEEN '20260925131001' AND '20261001140000'
ORDER BY version;
