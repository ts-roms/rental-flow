-- Describes a RentFlow database as sorted text lines, one fact per line.
--
-- backup.sh runs this inside the same snapshot the dump is taken from;
-- restore.sh runs it against the restored copy and compares the two. Lines
-- starting with "info|" describe the server and are not compared.
--
-- Run with: psql -X -q -At -v ON_ERROR_STOP=1 -f manifest.sql
-- The role must see every row: a superuser or one with BYPASSRLS, otherwise the
-- row counts of tenant-owned tables come out as zero.

SELECT 'info|server_version|' || current_setting('server_version');
SELECT 'info|bypasses_rls|' || (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user);

-- Exact row count of every table.
SELECT 'rows|' || schemaname || '.' || tablename || '|' ||
       (xpath('/row/c/text()',
              query_to_xml(format('SELECT count(*) AS c FROM %I.%I', schemaname, tablename),
                           false, true, '')))[1]::text
FROM pg_tables
WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
ORDER BY 1;

SELECT 'sequence|' || schemaname || '.' || sequencename || '|' || coalesce(last_value::text, 'unused')
FROM pg_sequences
WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
ORDER BY 1;

SELECT 'extension|' || extname || '|' || extversion
FROM pg_extension WHERE extname <> 'plpgsql' ORDER BY 1;

SELECT 'enum|' || t.typname || '|' || string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder)
FROM pg_type t
JOIN pg_enum e ON e.enumtypid = t.oid
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public'
GROUP BY t.typname ORDER BY 1;

SELECT 'column|' || c.relname || '|' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) || '|' ||
       CASE WHEN a.attnotnull THEN 'not null' ELSE 'null' END || '|' ||
       coalesce(md5(pg_get_expr(d.adbin, d.adrelid)), '-') || '|' || a.attgenerated::text
FROM pg_attribute a
JOIN pg_class c ON c.oid = a.attrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped
ORDER BY 1;

-- Row-level security switches and policies.
SELECT 'rls|' || c.relname || '|enabled=' || c.relrowsecurity || '|forced=' || c.relforcerowsecurity
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
ORDER BY 1;

SELECT 'policy|' || tablename || '|' || policyname || '|' || permissive || '|' || roles::text || '|' || cmd ||
       '|' || md5(coalesce(qual, '')) || '|' || md5(coalesce(with_check, ''))
FROM pg_policies WHERE schemaname = 'public' ORDER BY 1;

-- Constraints: p primary key, u unique, f foreign key, c check, x exclusion, n not null.
SELECT 'constraint|' || coalesce(nullif(con.conrelid, 0)::regclass::text, '-') || '|' || con.conname || '|' ||
       con.contype::text || '|' || md5(pg_get_constraintdef(con.oid))
FROM pg_constraint con JOIN pg_namespace n ON n.oid = con.connamespace
WHERE n.nspname = 'public' ORDER BY 1;

SELECT 'constraint_count|' || con.contype::text || '|' || count(*)
FROM pg_constraint con JOIN pg_namespace n ON n.oid = con.connamespace
WHERE n.nspname = 'public' GROUP BY con.contype ORDER BY 1;

SELECT 'index|' || tablename || '|' || indexname || '|' || md5(indexdef)
FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1;

SELECT 'index_count|' || count(*) FROM pg_indexes WHERE schemaname = 'public';

SELECT 'trigger|' || t.tgrelid::regclass || '|' || t.tgname || '|' || t.tgenabled::text || '|' || md5(pg_get_triggerdef(t.oid))
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND NOT t.tgisinternal ORDER BY 1;

-- Functions written by migrations (those belonging to an extension are left out).
SELECT 'function|' || p.oid::regprocedure || '|' || md5(pg_get_functiondef(p.oid))
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p')
  AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
ORDER BY 1;

-- Ownership and privileges.
SELECT 'owner|' || c.relkind::text || '|' || c.relname || '|' || c.relowner::regrole
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'S', 'v', 'm') ORDER BY 1;

SELECT 'grant|' || c.relkind::text || '|' || c.relname || '|' ||
       CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE x.grantee::regrole::text END || '|' ||
       string_agg(x.privilege_type || CASE WHEN x.is_grantable THEN '*' ELSE '' END, ',' ORDER BY x.privilege_type)
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL aclexplode(c.relacl) x
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'S', 'v', 'm')
GROUP BY c.relkind, c.relname, x.grantee ORDER BY 1;

SELECT 'column_grant|' || c.relname || '|' || a.attname || '|' ||
       CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE x.grantee::regrole::text END || '|' ||
       string_agg(x.privilege_type, ',' ORDER BY x.privilege_type)
FROM pg_attribute a
JOIN pg_class c ON c.oid = a.attrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN LATERAL aclexplode(a.attacl) x
WHERE n.nspname = 'public' AND a.attnum > 0 AND NOT a.attisdropped
GROUP BY c.relname, a.attname, x.grantee ORDER BY 1;

SELECT 'default_privileges|' || d.defaclrole::regrole || '|' || d.defaclobjtype::text || '|' ||
       CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE x.grantee::regrole::text END || '|' ||
       string_agg(x.privilege_type, ',' ORDER BY x.privilege_type)
FROM pg_default_acl d
CROSS JOIN LATERAL aclexplode(d.defaclacl) x
GROUP BY d.defaclrole, d.defaclobjtype, x.grantee ORDER BY 1;

SELECT 'schema_grant|' || n.nspname || '|' || n.nspowner::regrole || '|' ||
       CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE x.grantee::regrole::text END || '|' ||
       string_agg(x.privilege_type, ',' ORDER BY x.privilege_type)
FROM pg_namespace n
CROSS JOIN LATERAL aclexplode(n.nspacl) x
WHERE n.nspname = 'public'
GROUP BY n.nspname, n.nspowner, x.grantee ORDER BY 1;

-- Database-level settings. A dump does not carry these; restore.sh puts them back.
SELECT 'database_owner|' || d.datdba::regrole FROM pg_database d WHERE d.datname = current_database();

SELECT 'database_grant|' ||
       CASE WHEN x.grantee = 0 THEN 'PUBLIC' ELSE x.grantee::regrole::text END || '|' ||
       string_agg(x.privilege_type, ',' ORDER BY x.privilege_type)
FROM pg_database d
CROSS JOIN LATERAL aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) x
WHERE d.datname = current_database()
GROUP BY x.grantee ORDER BY 1;

-- Prisma's record of applied migrations, when the table exists.
SELECT 'migration|' || m.name || '|' || m.checksum || '|finished=' || (m.finished_at IS NOT NULL) ||
       '|rolled_back=' || (m.rolled_back_at IS NOT NULL) || '|steps=' || m.steps
FROM (
  SELECT (xpath('/row/migration_name/text()', node))[1]::text AS name,
         (xpath('/row/checksum/text()', node))[1]::text AS checksum,
         (xpath('/row/finished_at/text()', node))[1]::text AS finished_at,
         (xpath('/row/rolled_back_at/text()', node))[1]::text AS rolled_back_at,
         (xpath('/row/applied_steps_count/text()', node))[1]::text AS steps
  FROM unnest(xpath('/table/row', query_to_xml(
         CASE WHEN to_regclass('public._prisma_migrations') IS NULL
              THEN 'SELECT NULL::text AS migration_name WHERE false'
              ELSE 'SELECT migration_name, checksum, finished_at, rolled_back_at, applied_steps_count FROM public._prisma_migrations'
         END, false, false, ''))) AS node
) m
ORDER BY 1;
