import pytest

from app.db.session import _normalize_database_url


@pytest.mark.unit
def test_normalize_database_url_uses_psycopg_v3_for_plain_postgresql_url() -> None:
    assert (
        _normalize_database_url("postgresql://cf_user:cf_password@localhost:5432/test")
        == "postgresql+psycopg://cf_user:cf_password@localhost:5432/test"
    )


@pytest.mark.unit
@pytest.mark.parametrize(
    "database_url",
    [
        "postgresql+psycopg://cf_user:cf_password@localhost:5432/test",
        "sqlite+pysqlite:///:memory:",
    ],
)
def test_normalize_database_url_leaves_explicit_driver_urls_unchanged(database_url: str) -> None:
    assert _normalize_database_url(database_url) == database_url
