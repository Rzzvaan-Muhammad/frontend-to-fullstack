#!/bin/bash
# L24: start a READ REPLICA of the "postgres" service.
# First start: copy the primary with pg_basebackup and set up streaming replication with a 2 s apply delay.
# Later starts: just run Postgres (it keeps streaming from where it stopped).
set -e
export PGDATA=/var/lib/postgresql/data
if [ ! -s "$PGDATA/PG_VERSION" ]; then
  echo "replica: copying the primary with pg_basebackup (first start only)..."
  mkdir -p "$PGDATA"
  chown -R postgres:postgres "$PGDATA"
  chmod 700 "$PGDATA"
  until gosu postgres pg_basebackup -h postgres -p 5432 -U practice -D "$PGDATA" -Fp -Xs -R; do
    echo "replica: primary not ready yet, retrying in 2 s"
    sleep 2
    rm -rf "${PGDATA:?}"/*
  done
  {
    echo "primary_conninfo = 'host=postgres port=5432 user=practice password=practice application_name=replica'"
    echo "recovery_min_apply_delay = '2s'"
  } >> "$PGDATA/postgresql.auto.conf"
  echo "replica: ready, applying changes 2 s after the primary"
fi
exec gosu postgres postgres
