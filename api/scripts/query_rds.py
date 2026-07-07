"""Ad-hoc read-only RDS query helper.

Usage (from the api/ directory):

    uv run python scripts/query_rds.py                 # summary: tables + row counts
    uv run python scripts/query_rds.py "SELECT ..."    # run an arbitrary SELECT

Connection is read from DATABASE_URL if set, otherwise from the RDS_* pieces
below. The password is read from the PGPASSWORD env var so it never lands in
shell history. This script only runs SELECT statements.
"""

from __future__ import annotations

import os
import sys

import psycopg

# libpq connection string. sslmode=verify-full validates the server cert against
# the Amazon RDS trust bundle you downloaded (global-bundle.pem).
DEFAULT_CONNINFO = (
    "host=cf-postgres.cbwseme4sbje.ap-southeast-1.rds.amazonaws.com "
    "port=5432 dbname=cognitive_fingerprint user=cf_user "
    "sslmode=verify-full sslrootcert=../global-bundle.pem"
)

SUMMARY = """
SELECT 'daily_feature_vectors' AS table, count(*) FROM daily_feature_vectors
UNION ALL
SELECT 'daily_detection_results', count(*) FROM daily_detection_results
"""


def conninfo() -> str:
    url = os.environ.get("DATABASE_URL")
    if url:
        # psycopg wants plain postgresql://, not the SQLAlchemy +psycopg dialect.
        return url.replace("postgresql+psycopg://", "postgresql://", 1)
    pwd = os.environ.get("PGPASSWORD")
    return DEFAULT_CONNINFO + (f" password={pwd}" if pwd else "")


def main() -> None:
    query = sys.argv[1] if len(sys.argv) > 1 else SUMMARY
    if not query.lstrip().lower().startswith(("select", "with")):
        raise SystemExit("Refusing to run a non-SELECT statement.")

    with psycopg.connect(conninfo()) as conn, conn.cursor() as cur:
        cur.execute(query)
        cols = [d.name for d in cur.description] if cur.description else []
        rows = cur.fetchall()

    if cols:
        print(" | ".join(cols))
    for row in rows:
        print(" | ".join(str(v) for v in row))
    print(f"\n({len(rows)} rows)")


if __name__ == "__main__":
    main()
