from pathlib import Path


def test_nginx_proxy_routes_api_without_large_payloads() -> None:
    config = Path("nginx.conf").read_text(encoding="utf-8")

    assert "server api:8000;" in config
    assert "client_max_body_size 256k;" in config
    assert "location /v1/" in config
    assert "X-Forwarded-Proto" in config
