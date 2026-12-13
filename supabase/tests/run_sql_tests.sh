#!/bin/bash
# Rejoue les migrations sur une base JETABLE puis exécute les tests SQL.
# Usage : PGHOST=... PGPORT=... PGUSER=postgres PGDATABASE=dm_test bash supabase/tests/run_sql_tests.sh
# La base doit fournir les schémas Supabase (auth, storage, cron) — voir docs/PLAN_DE_TEST_DABBYMARKET.md.
set -e
cd "$(dirname "$0")/../.."
P="psql -q -v ON_ERROR_STOP=1"
for f in supabase/migrations/*.sql; do $P -f "$f" >/dev/null; done
$P -f supabase/tests/test_0031_notifications.sql
