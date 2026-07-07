from __future__ import annotations


def to_psycopg_dsn(database_url: str) -> str:
    """Convert a SQLAlchemy-style URL to a libpq DSN ``psycopg.connect`` accepts.

    SQLAlchemy selects the psycopg v3 driver with a ``postgresql+psycopg://``
    dialect prefix, but raw ``psycopg.connect`` only understands a plain
    ``postgresql://`` (libpq) URI and rejects the ``+psycopg`` suffix. Strip the
    ``+driver`` from the scheme so the psycopg-backed stores can share the same
    ``DATABASE_URL`` as the SQLAlchemy engine (including query args like
    ``?sslmode=require``). Non-URL DSNs and other schemes pass through unchanged.
    """

    scheme, separator, rest = database_url.partition("://")
    if not separator:
        return database_url
    base_scheme = scheme.split("+", 1)[0]
    return f"{base_scheme}{separator}{rest}"
