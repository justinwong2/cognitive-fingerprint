from __future__ import annotations

from uuid import uuid4

from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse


def request_id_for(request: Request) -> str:
    return request.headers.get("x-request-id") or f"req_{uuid4().hex}"


def error_content(code: str, message: str, request: Request) -> dict[str, dict[str, str]]:
    return {
        "error": {
            "code": code,
            "message": message,
            "request_id": request_id_for(request),
        }
    }


def api_error(status_code: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status_code, detail={"code": code, "message": message})


async def http_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    if not isinstance(exc, HTTPException):
        return JSONResponse(
            status_code=500,
            content=error_content(
                "internal_error",
                "The request could not be processed.",
                request,
            ),
        )

    detail = exc.detail
    if isinstance(detail, dict):
        code = detail.get("code")
        message = detail.get("message")
        if isinstance(code, str) and isinstance(message, str):
            return JSONResponse(
                status_code=exc.status_code,
                content=error_content(code, message, request),
                headers=exc.headers,
            )

    return JSONResponse(
        status_code=exc.status_code,
        content=error_content(
            "request_error",
            "The request could not be processed.",
            request,
        ),
        headers=exc.headers,
    )


async def validation_exception_handler(
    request: Request,
    _exc: Exception,
) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content=error_content(
            "validation_error",
            "The request could not be processed.",
            request,
        ),
    )
