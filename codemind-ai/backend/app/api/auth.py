from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import client_ip, get_current_user
from app.models import User
from app.schemas import Token, UserCreate, UserOut, UserUpdate
from app.security import create_access_token, hash_password, login_limiter, verify_password

router = APIRouter()


def _token_for(user: User) -> dict:
    return {"access_token": create_access_token(user.id), "token_type": "bearer",
            "expires_in": settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60, "user": user}


@router.post("/register", response_model=Token, status_code=status.HTTP_201_CREATED)
def register(payload: UserCreate, request: Request, db: Session = Depends(get_db)):
    if not login_limiter.allow(f"register:{client_ip(request)}"):
        raise HTTPException(429, "Too many attempts. Try again in a minute.")
    email = payload.email.lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(409, "An account with this email already exists.")
    user = User(email=email, hashed_password=hash_password(payload.password),
                full_name=(payload.full_name or "").strip() or None)
    db.add(user)
    db.commit()
    db.refresh(user)
    return _token_for(user)


@router.post("/login", response_model=Token)
def login(request: Request, form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    if not login_limiter.allow(f"login:{client_ip(request)}"):
        raise HTTPException(429, "Too many sign-in attempts. Try again in a minute.")
    user = db.query(User).filter(User.email == form.username.lower().strip()).first()
    if not user or not verify_password(form.password, user.hashed_password):
        raise HTTPException(401, "Incorrect email or password.")
    if not user.is_active:
        raise HTTPException(403, "This account is disabled.")
    return _token_for(user)


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user


@router.patch("/me", response_model=UserOut)
def update_me(payload: UserUpdate, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if payload.full_name is not None:
        user.full_name = payload.full_name.strip() or None
    if payload.password:
        if not payload.current_password or not verify_password(payload.current_password, user.hashed_password):
            raise HTTPException(400, "Current password is incorrect.")
        user.hashed_password = hash_password(payload.password)
    db.commit()
    db.refresh(user)
    return user
