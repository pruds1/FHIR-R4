"""HS256 JWT validation using the claims defined in docs/architecture/CONTRACT.md."""
from __future__ import annotations

import os

import jwt
from fastapi import Depends, HTTPException, Request

ISSUER = "threatintel-auth"


def _secret() -> str:
    secret = os.environ.get("JWT_SECRET", "")
    if len(secret) < 32:
        raise HTTPException(status_code=503, detail="Service is not configured with a JWT secret")
    return secret


def current_user(request: Request) -> dict:
    header = request.headers.get("authorization", "")
    if not header.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Authentication required")
    try:
        return jwt.decode(header[7:], _secret(), algorithms=["HS256"], issuer=ISSUER,
                          options={"require": ["exp", "sub", "iss"]})
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid token") from None


def require(permission: str):
    def checker(user: dict = Depends(current_user)) -> dict:
        if permission not in user.get("permissions", []):
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        return user

    return checker
