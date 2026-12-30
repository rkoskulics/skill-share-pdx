#!/bin/sh
# Loads the schema into a fresh database and checks the privacy rules.
# Uses the usual PGHOST, PGPORT, PGUSER and PGPASSWORD settings; the roles it needs are made once per server.
set -eu
cd "$(dirname "$0")/.."
db=skill_share_test
psql -d postgres -qc "drop database if exists $db" -c "create database $db"
psql -d $db -v ON_ERROR_STOP=1 -q -f tests/stub.sql -f supabase/schema.sql -f tests/rules.sql >/dev/null
echo "Privacy rules passed"
