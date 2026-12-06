"""SQLAlchemy ORM models."""
from sqlalchemy import JSON, Boolean, Column, DateTime, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import relationship

from app.db import Base


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)
    full_name = Column(String(120), nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    projects = relationship("Project", back_populates="owner", cascade="all, delete-orphan")


class Project(Base):
    __tablename__ = "projects"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), nullable=False)
    description = Column(String(500), nullable=True)
    repo_url = Column(String(500), nullable=True)
    color = Column(String(16), nullable=True)
    owner_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    owner = relationship("User", back_populates="projects")
    reviews = relationship("Review", back_populates="project", cascade="all, delete-orphan",
                           order_by="desc(Review.created_at)")
    messages = relationship("ChatMessage", back_populates="project", cascade="all, delete-orphan")


class Review(Base):
    __tablename__ = "code_reviews"

    id = Column(Integer, primary_key=True, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    language = Column(String(32), nullable=False, default="text")
    status = Column(String(16), nullable=False, default="completed")
    engine = Column(String(120), nullable=False, default="static")

    overall_score = Column(Integer, nullable=False, default=100)
    grade = Column(String(2), nullable=False, default="A")
    security_score = Column(Integer, nullable=False, default=100)
    reliability_score = Column(Integer, nullable=False, default=100)
    performance_score = Column(Integer, nullable=False, default=100)
    maintainability_score = Column(Integer, nullable=False, default=100)
    documentation_score = Column(Integer, nullable=False, default=100)

    summary = Column(Text, nullable=True)
    ai_summary = Column(Text, nullable=True)
    ai_error = Column(String(500), nullable=True)
    stats = Column(JSON, nullable=True)
    score_notes = Column(JSON, nullable=True)
    duration_ms = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)

    project = relationship("Project", back_populates="reviews")
    files = relationship("ReviewFile", back_populates="review", cascade="all, delete-orphan", order_by="ReviewFile.id")
    findings = relationship("ReviewFinding", back_populates="review", cascade="all, delete-orphan",
                            order_by="ReviewFinding.id")


class ReviewFile(Base):
    __tablename__ = "review_files"

    id = Column(Integer, primary_key=True)
    review_id = Column(Integer, ForeignKey("code_reviews.id", ondelete="CASCADE"), nullable=False, index=True)
    path = Column(String(500), nullable=False)
    language = Column(String(32), nullable=False)
    content = Column(Text, nullable=False)
    metrics = Column(JSON, nullable=True)

    review = relationship("Review", back_populates="files")


class ReviewFinding(Base):
    __tablename__ = "review_findings"

    id = Column(Integer, primary_key=True)
    review_id = Column(Integer, ForeignKey("code_reviews.id", ondelete="CASCADE"), nullable=False, index=True)
    rule_id = Column(String(32), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    message = Column(Text, nullable=False)
    category = Column(String(32), nullable=False)
    severity = Column(String(16), nullable=False)
    file_path = Column(String(500), nullable=False)
    line = Column(Integer, nullable=False, default=1)
    end_line = Column(Integer, nullable=True)
    snippet = Column(Text, nullable=True)
    suggestion = Column(Text, nullable=True)
    fix_code = Column(Text, nullable=True)
    cwe = Column(String(32), nullable=True)
    owasp = Column(String(120), nullable=True)
    confidence = Column(String(16), nullable=False, default="high")
    source = Column(String(16), nullable=False, default="static")
    status = Column(String(16), nullable=False, default="open")  # open | resolved | ignored
    patch = Column(JSON, nullable=True)  # machine-applicable fix, see analysis/fixes.py

    review = relationship("Review", back_populates="findings")


class ChatMessage(Base):
    __tablename__ = "assistant_messages"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True)
    review_id = Column(Integer, ForeignKey("code_reviews.id", ondelete="SET NULL"), nullable=True)
    role = Column(String(16), nullable=False)  # user | assistant
    content = Column(Text, nullable=False)
    engine = Column(String(120), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    project = relationship("Project", back_populates="messages")
