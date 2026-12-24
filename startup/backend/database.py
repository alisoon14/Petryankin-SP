from sqlalchemy import create_engine, Column, String, DateTime, Integer, ForeignKey, Text, inspect, text
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker
from datetime import datetime
import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

DEFAULT_DATABASE_PATH = Path(__file__).resolve().with_name("startup.db")
DATABASE_URL = os.getenv(
    "DATABASE_URL",
    f"sqlite:///{DEFAULT_DATABASE_PATH.as_posix()}"
)

engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False} if "sqlite" in DATABASE_URL else {}
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


class AccessKey(Base):
    __tablename__ = "access_keys"

    email = Column(String(255), primary_key=True, index=True)
    access_key = Column(String(255), nullable=False, unique=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    expires_at = Column(DateTime, nullable=True)
    tg_username = Column(String(255), nullable=True)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(320), nullable=False, unique=True, index=True)
    password_hash = Column(String(255), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class AuthSession(Base):
    __tablename__ = "auth_sessions"

    token_hash = Column(String(64), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    expires_at = Column(DateTime, nullable=False)


class Project(Base):
    __tablename__ = "projects"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(200), nullable=False)
    location = Column(String(255), nullable=False)
    status = Column(String(50), nullable=False, default="Планирование")
    description = Column(String(2000), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    scene_json = Column(Text, nullable=False, default="{}")


# Создаем таблицы при импорте
Base.metadata.create_all(bind=engine)

# `create_all` не добавляет новые колонки в уже существующие таблицы —
# для баз, созданных до появления expires_at, дописываем колонку вручную.
# Старые ключи останутся с expires_at = NULL (бессрочные), новые будут с TTL.
_inspector = inspect(engine)
if "projects" in _inspector.get_table_names():
    _columns = {col["name"] for col in _inspector.get_columns("projects")}
    with engine.begin() as _conn:
        if "owner_id" not in _columns:
            _conn.execute(text("ALTER TABLE projects ADD COLUMN owner_id INTEGER REFERENCES users(id)"))
        if "scene_json" not in _columns:
            _conn.execute(text("ALTER TABLE projects ADD COLUMN scene_json TEXT NOT NULL DEFAULT '{}'"))

if "access_keys" in _inspector.get_table_names():
    _columns = {col["name"] for col in _inspector.get_columns("access_keys")}
    if "expires_at" not in _columns:
        with engine.connect() as _conn:
            _conn.execute(text("ALTER TABLE access_keys ADD COLUMN expires_at DATETIME"))
            _conn.commit()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
