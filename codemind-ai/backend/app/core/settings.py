from typing import List, Optional, Union
from pydantic import AnyHttpUrl, validator
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    API_V1_STR: str = "/api/v1"
    PROJECT_NAME: str = "CodeMind AI Engine"
    SECRET_KEY: str = "09d25e094faa6ca2556c818166b7a9563b93f7099f6f0f4caa6cf63b88e8d3e7"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 8  # 8 days

    # Optional LLM providers for AI-powered review analysis
    GEMINI_API_KEY: Optional[str] = None
    OPENROUTER_API_KEY: Optional[str] = None
    OPENAI_API_KEY: Optional[str] = None
    
    # CORS Origins
    BACKEND_CORS_ORIGINS: List[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8123",
        "http://127.0.0.1:8123",
        "http://localhost:8000",
        "http://127.0.0.1:8000"
    ]
    
    # Database
    SQLALCHEMY_DATABASE_URI: str = "sqlite:///./codemind.db"
    DATABASE_URL: str = "sqlite:///./codemind.db"
    
    model_config = SettingsConfigDict(case_sensitive=True, extra="ignore", env_file=".env")

settings = Settings()
