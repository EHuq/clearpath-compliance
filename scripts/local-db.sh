#!/usr/bin/env bash
# Starts a local Postgres 16 with a dev and a test database. Safe to run again.
set -euo pipefail
cd "$(dirname "$0")/.."
service postgresql start >/dev/null
until pg_isready -q -h 127.0.0.1; do sleep 0.5; done
as_postgres() { su postgres -c "psql -tAqc \"$1\""; }
[ "$(as_postgres "select 1 from pg_roles where rolname='dev'")" = 1 ] || as_postgres "create role dev login superuser password 'dev'"
for name in clearpath clearpath_test; do
  [ "$(as_postgres "select 1 from pg_database where datname='$name'")" = 1 ] || as_postgres "create database $name owner dev"
done
[ -f .env.local ] || echo "DATABASE_URL=postgres://dev:dev@127.0.0.1/clearpath" > .env.local
echo "Local Postgres is ready."
