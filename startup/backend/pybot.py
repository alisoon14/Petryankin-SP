import logging
import re
from datetime import datetime, timedelta

from fastapi import FastAPI, Request, Depends, HTTPException
from pydantic import BaseModel, Field, ConfigDict, field_validator
from sqlalchemy.orm import Session
import uvicorn
import smtplib
import os
from email.mime.text import MIMEText
from secrets import token_hex
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from database import SessionLocal, AccessKey, Project, get_db

load_dotenv()

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("pybot")

SMTP_SERVER = os.getenv("SMTP_SERVER", "smtp.gmail.com")
SMTP_PORT = int(os.getenv("SMTP_PORT", 465))
SMTP_USER = os.getenv("SMTP_USER")
SMTP_PASS = os.getenv("SMTP_PASS")

# Список доменов фронтенда, которым разрешено ходить в API (через запятую в .env)
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(",")
    if origin.strip()
]

ACCESS_KEY_TTL_DAYS = int(os.getenv("ACCESS_KEY_TTL_DAYS", 30))

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class ProjectCreate(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    location: str = Field(min_length=2, max_length=255)
    status: str = Field(default="Планирование", max_length=50)
    description: str = Field(default="", max_length=2000)

    @field_validator("name", "location")
    @classmethod
    def required_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Поле не может быть пустым")
        return value


class ProjectResponse(ProjectCreate):
    model_config = ConfigDict(from_attributes=True)
    id: int


def is_valid_email(email: str) -> bool:
    return bool(email) and bool(EMAIL_RE.match(email))


limiter = Limiter(key_func=get_remote_address)

app = FastAPI()
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def generate_key():
    return token_hex(8)


def send_email(email, key):
    msg = MIMEText(f"Ваш ключ доступа: {key}", 'plain', 'utf-8')
    msg['Subject'] = "Ключ для демо-доступа"
    msg['From'] = SMTP_USER
    msg['To'] = email

    logger.info("Sending key to %s via %s:%s as %s", email, SMTP_SERVER, SMTP_PORT, SMTP_USER)

    with smtplib.SMTP_SSL(SMTP_SERVER, SMTP_PORT) as server:
        server.login(SMTP_USER, SMTP_PASS)
        server.sendmail(SMTP_USER, [email], msg.as_string())


@app.post("/get-key")
@limiter.limit("5/minute")
async def get_key(request: Request, db: Session = Depends(get_db)):
    data = await request.json()
    email = data.get("email")
    tg_username = data.get("tg_username", "anonymous")

    if not is_valid_email(email):
        return {"error": "Укажите корректный email"}

    existing_key = db.query(AccessKey).filter(AccessKey.email == email).first()
    if existing_key:
        key = existing_key.access_key
    else:
        key = generate_key()
        db.add(AccessKey(
            email=email,
            access_key=key,
            tg_username=tg_username,
            expires_at=datetime.utcnow() + timedelta(days=ACCESS_KEY_TTL_DAYS)
        ))
        db.commit()

    # Ключ отправляется только на почту и никогда не возвращается в ответе API —
    # иначе любой, кто знает чужой email, мог бы получить чужой ключ доступа.
    try:
        send_email(email, key)
        return {"email_sent": True, "message": "Ключ отправлен на почту. Проверьте inbox и спам."}
    except Exception as e:
        logger.error("Ошибка при отправке email: %s", e)
        return {"email_sent": False, "error": "Не удалось отправить письмо. Попробуйте позже."}


@app.post("/validate-key")
@limiter.limit("20/minute")
async def validate_key(request: Request, db: Session = Depends(get_db)):
    data = await request.json()
    email = data.get("email")
    tg_username = data.get("tg_username", "anonymous")
    access_key = data.get("access_key")

    if not email or not access_key:
        return {"valid": False, "error": "Email and access_key required"}

    record = db.query(AccessKey).filter(
        AccessKey.email == email,
        AccessKey.access_key == access_key
    ).first()

    is_expired = record is not None and record.expires_at is not None and record.expires_at < datetime.utcnow()
    is_valid = record is not None and not is_expired

    # Обновляем tg_username если он передан
    if is_valid and tg_username != "anonymous":
        record.tg_username = tg_username
        db.commit()

    if is_expired:
        return {"valid": False, "error": "Срок действия ключа истёк, запросите новый"}

    return {"valid": is_valid}

@app.get("/health")
async def health():
    return {"status": "ok"}


async def get_projects(db: Session = Depends(get_db)):
    projects = db.query(Project).order_by(Project.created_at.desc()).all()
    return projects


async def create_project(payload: ProjectCreate, db: Session = Depends(get_db)):
    name = payload.name.strip()
    location = payload.location.strip()
    status = payload.status.strip()
    if not name or not location:
        raise HTTPException(status_code=400, detail="Название и местоположение обязательны")

    project = Project(
        name=name,
        location=location,
        status=status or "Планирование",
        description=payload.description.strip()
    )
    db.add(project)
    db.commit()
    db.refresh(project)
    return project


async def delete_project(project_id: int, db: Session = Depends(get_db)):
    project = db.query(Project).filter(Project.id == project_id).first()
    if not project:
        raise HTTPException(status_code=404, detail="Проект не найден")
    db.delete(project)
    db.commit()
    return {"deleted": True, "id": project_id}


app.add_api_route("/projects", get_projects, methods=["GET"], response_model=list[ProjectResponse])
app.add_api_route("/projects", create_project, methods=["POST"], response_model=ProjectResponse, status_code=201)
app.add_api_route("/projects/{project_id}", delete_project, methods=["DELETE"])
app.add_api_route("/api/projects", get_projects, methods=["GET"], response_model=list[ProjectResponse])
app.add_api_route("/api/projects", create_project, methods=["POST"], response_model=ProjectResponse, status_code=201)
app.add_api_route("/api/projects/{project_id}", delete_project, methods=["DELETE"])


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
