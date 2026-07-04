from app import __version__


def test_api_package_imports() -> None:
    assert __version__ == "0.1.0"
