import pytest

from app.db.dsn import to_psycopg_dsn


@pytest.mark.unit
def test_to_psycopg_dsn_strips_sqlalchemy_driver_suffix() -> None:
    assert (
        to_psycopg_dsn(
            "postgresql+psycopg://cf_user:secret@host.rds.amazonaws.com:5432/db?sslmode=require"
        )
        == "postgresql://cf_user:secret@host.rds.amazonaws.com:5432/db?sslmode=require"
    )


@pytest.mark.unit
@pytest.mark.parametrize(
    "database_url",
    [
        "postgresql://cf_user:secret@localhost:5432/db",
        "postgres://cf_user:secret@localhost:5432/db",
    ],
)
def test_to_psycopg_dsn_leaves_plain_libpq_urls_unchanged(database_url: str) -> None:
    assert to_psycopg_dsn(database_url) == database_url


@pytest.mark.unit
def test_to_psycopg_dsn_passes_through_non_url_dsn() -> None:
    dsn = "host=localhost port=5432 dbname=db user=cf_user"
    assert to_psycopg_dsn(dsn) == dsn
