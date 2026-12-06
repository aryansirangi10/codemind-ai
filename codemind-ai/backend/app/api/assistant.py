from typing import List, Optional

from fastapi import APIRouter, Depends, Query, Response
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user, get_owned_project
from app.models import ChatMessage, User
from app.schemas import ChatMessageOut, ChatReply, ChatRequest
from app.services import assistant

router = APIRouter()


@router.get("/messages", response_model=List[ChatMessageOut])
def history(project_id: Optional[int] = None, limit: int = Query(default=50, ge=1, le=200),
            db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    q = db.query(ChatMessage).filter(ChatMessage.user_id == user.id, ChatMessage.project_id == project_id)
    return list(reversed(q.order_by(ChatMessage.id.desc()).limit(limit).all()))


@router.delete("/messages", status_code=204)
def clear(project_id: Optional[int] = None, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    db.query(ChatMessage).filter(ChatMessage.user_id == user.id, ChatMessage.project_id == project_id).delete()
    db.commit()
    return Response(status_code=204)


@router.post("/messages", response_model=ChatReply)
async def send(payload: ChatRequest, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    project = get_owned_project(payload.project_id, db, user) if payload.project_id else None

    def work():
        text, engine, suggestions, review = assistant.answer(db, user, payload.message, project, payload.review_id)
        review_id = review.id if review else None
        db.add(ChatMessage(user_id=user.id, project_id=payload.project_id, review_id=review_id, role="user", content=payload.message))
        reply = ChatMessage(user_id=user.id, project_id=payload.project_id, review_id=review_id, role="assistant",
                            content=text, engine=engine)
        db.add(reply)
        db.commit()
        db.refresh(reply)
        return {"reply": reply, "suggestions": suggestions}

    return await run_in_threadpool(work)
