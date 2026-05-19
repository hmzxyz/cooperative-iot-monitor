import os
from datetime import datetime, timedelta, timezone

from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db

SECRET_KEY = os.getenv("JWT_SECRET_KEY", "change-me-in-production")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 8  # 8-hour sessions

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")
VALID_RUNTIME_ROLES = {"admin", "technician"}


def hash_password(plain: str) -> str:
    return pwd_context.hash(plain)


def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)


def is_valid_runtime_role(role: str | None) -> bool:
    return role in VALID_RUNTIME_ROLES


def invalid_role_exc() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Invalid user role",
    )


def create_access_token(data: dict) -> str:
    role = data.get("role")
    if role is not None and not is_valid_runtime_role(role):
        raise invalid_role_exc()
    payload = data.copy()
    payload["exp"] = datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def _credentials_exc() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired token",
        headers={"WWW-Authenticate": "Bearer"},
    )


def _decode_token(token: str) -> dict:
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except JWTError:
        raise _credentials_exc()
    if not payload.get("sub"):
        raise _credentials_exc()
    return payload


async def get_current_user(token: str = Depends(oauth2_scheme), db: AsyncSession = Depends(get_db)):
    from app.models.user import User

    payload = _decode_token(token)
    subject: str = payload.get("sub")
    # Tokens use `sub` as the user's email; keep a username fallback for older tokens.
    result = await db.execute(
        select(User).where((User.email == subject) | (User.username == subject))
    )
    user = result.scalar_one_or_none()
    if not user:
        raise _credentials_exc()
    if not is_valid_runtime_role(user.role):
        raise invalid_role_exc()
    if user.is_blocked:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account suspended — contact your administrator",
        )
    return user


async def get_current_user_ws(token: str | None):
    if not token:
        raise _credentials_exc()
    payload = _decode_token(token)
    role = payload.get("role")
    if role is not None and not is_valid_runtime_role(role):
        raise invalid_role_exc()
    return payload
