import logging
import re
import hashlib
import hmac
import json
import secrets
from datetime import datetime, timedelta

from fastapi import FastAPI, Request, Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field, ConfigDict, field_validator, model_validator
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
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
from database import SessionLocal, AccessKey, AuthSession, Project, User, get_db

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
    for origin in os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173"
    ).split(",")
    if origin.strip()
]

ACCESS_KEY_TTL_DAYS = int(os.getenv("ACCESS_KEY_TTL_DAYS", 30))

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PASSWORD_ITERATIONS = 310_000
SESSION_TTL_DAYS = 30
bearer_scheme = HTTPBearer(auto_error=False)


class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        email = value.strip().lower()
        if not is_valid_email(email):
            raise ValueError("Укажите корректный email")
        return email


class ScenePoint(BaseModel):
    model_config = ConfigDict(extra="forbid")
    x: float = Field(ge=-250, le=250)
    z: float = Field(ge=-250, le=250)


class BuildingPosition(BaseModel):
    model_config = ConfigDict(extra="forbid")
    x: float = Field(ge=-250, le=250)
    y: float = Field(ge=-100, le=500)
    z: float = Field(ge=-250, le=250)


class FloorData(BaseModel):
    model_config = ConfigDict(extra="forbid")
    height: float = Field(ge=2.5, le=5)
    geometryType: str = Field(pattern="^(RECTANGULAR|CIRCULAR)$")
    material: str = Field(pattern="^(CONCRETE|GLASS|BRICK|STEEL|WOOD|MARBLE|GRANITE)$")
    windowType: str = Field(pattern="^(OFFICE|RESIDENTIAL|PANORAMIC|SMALL|NONE)$")
    hasBalcony: bool


class BuildingData(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: str = Field(pattern="^(RESIDENTIAL|SKYSCRAPER|COMMERCIAL|HOUSE)$")
    position: BuildingPosition
    totalFloors: int = Field(ge=1, le=100)
    baseWidth: float = Field(ge=5, le=100)
    baseDepth: float = Field(ge=5, le=100)
    roofType: str = Field(pattern="^(FLAT|SLOPED)$")
    rotationY: float = Field(ge=-6.3, le=6.3)
    floors: list[FloorData] = Field(max_length=100)

    @model_validator(mode="after")
    def floors_match_count(self):
        if len(self.floors) != self.totalFloors:
            raise ValueError("Количество этажей не совпадает с параметром totalFloors")
        return self


class ProjectScene(BaseModel):
    model_config = ConfigDict(extra="forbid")
    polygon: list[ScenePoint] = Field(default_factory=list, max_length=100)
    buildings: list[BuildingData] = Field(default_factory=list, max_length=50)

    @model_validator(mode="after")
    def valid_polygon_size(self):
        if self.polygon and len(self.polygon) < 3:
            raise ValueError("Полигон должен содержать минимум 3 точки")
        return self


class ProjectCreate(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    location: str = Field(min_length=2, max_length=255)
    status: str = Field(default="Планирование", max_length=50)
    description: str = Field(default="", max_length=2000)
    scene: ProjectScene = Field(default_factory=ProjectScene)

    @field_validator("name", "location")
    @classmethod
    def required_text(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Поле не может быть пустым")
        return value


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    location: str | None = Field(default=None, min_length=2, max_length=255)
    status: str | None = Field(default=None, max_length=50)
    description: str | None = Field(default=None, max_length=2000)
    scene: ProjectScene | None = None

    @field_validator("name", "location")
    @classmethod
    def required_text(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            raise ValueError("Поле не может быть пустым")
        return value


class ProjectResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    location: str
    status: str
    description: str
    scene: ProjectScene


class UserResponse(BaseModel):
    id: int
    email: str


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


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


def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    password_hash = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, PASSWORD_ITERATIONS
    )
    return f"pbkdf2_sha256${PASSWORD_ITERATIONS}${salt.hex()}${password_hash.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algorithm, iterations, salt_hex, expected_hash = stored_hash.split("$")
        if algorithm != "pbkdf2_sha256":
            return False
        candidate = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            bytes.fromhex(salt_hex),
            int(iterations)
        ).hex()
        return hmac.compare_digest(candidate, expected_hash)
    except (ValueError, TypeError):
        return False


def create_auth_response(db: Session, user: User) -> dict:
    token = secrets.token_urlsafe(32)
    db.add(AuthSession(
        token_hash=hashlib.sha256(token.encode("utf-8")).hexdigest(),
        user_id=user.id,
        expires_at=datetime.utcnow() + timedelta(days=SESSION_TTL_DAYS)
    ))
    db.commit()
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": user.id, "email": user.email}
    }


def require_secure_request(request: Request) -> None:
    if request.url.hostname not in ("localhost", "127.0.0.1", "testserver"):
        if request.headers.get("x-forwarded-proto", request.url.scheme) != "https":
            raise HTTPException(
                status_code=426,
                detail="Для входа нужен защищённый HTTPS-сайт"
            )


async def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db)
) -> User:
    require_secure_request(request)
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=401, detail="Требуется вход в аккаунт")

    token_hash = hashlib.sha256(credentials.credentials.encode("utf-8")).hexdigest()
    session = db.query(AuthSession).filter(AuthSession.token_hash == token_hash).first()
    if session is None:
        raise HTTPException(status_code=401, detail="Сессия недействительна")
    if session.expires_at <= datetime.utcnow():
        db.delete(session)
        db.commit()
        raise HTTPException(status_code=401, detail="Срок сессии истёк, войдите снова")

    user = db.query(User).filter(User.id == session.user_id).first()
    if user is None:
        db.delete(session)
        db.commit()
        raise HTTPException(status_code=401, detail="Аккаунт не найден")
    return user


@limiter.limit("5/minute")
async def register(request: Request, payload: Credentials, db: Session = Depends(get_db)):
    require_secure_request(request)
    user = User(email=payload.email, password_hash=hash_password(payload.password))
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Аккаунт с таким email уже существует")
    return create_auth_response(db, user)


@limiter.limit("10/minute")
async def login(request: Request, payload: Credentials, db: Session = Depends(get_db)):
    require_secure_request(request)
    user = db.query(User).filter(User.email == payload.email).first()
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Неверный email или пароль")
    return create_auth_response(db, user)


async def current_user(user: User = Depends(get_current_user)):
    return {"id": user.id, "email": user.email}


async def logout(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db)
):
    if credentials is not None:
        token_hash = hashlib.sha256(credentials.credentials.encode("utf-8")).hexdigest()
        session = db.query(AuthSession).filter(AuthSession.token_hash == token_hash).first()
        if session is not None:
            db.delete(session)
            db.commit()
    return {"logged_out": True}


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


def project_response(project: Project) -> dict:
    return {
        "id": project.id,
        "name": project.name,
        "location": project.location,
        "status": project.status,
        "description": project.description or "",
        "scene": ProjectScene.model_validate(json.loads(project.scene_json or "{}"))
    }


async def get_projects(
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    projects = db.query(Project).filter(
        Project.owner_id == user.id
    ).order_by(Project.created_at.desc()).all()
    return [project_response(project) for project in projects]


async def get_project(
    project_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    project = db.query(Project).filter(
        Project.id == project_id,
        Project.owner_id == user.id
    ).first()
    if project is None:
        raise HTTPException(status_code=404, detail="Проект не найден")
    return project_response(project)


async def create_project(
    payload: ProjectCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    name = payload.name.strip()
    location = payload.location.strip()
    status = payload.status.strip()
    if not name or not location:
        raise HTTPException(status_code=400, detail="Название и местоположение обязательны")

    project = Project(
        name=name,
        location=location,
        status=status or "Планирование",
        description=payload.description.strip(),
        owner_id=user.id,
        scene_json=payload.scene.model_dump_json()
    )
    db.add(project)
    db.commit()
    db.refresh(project)
    return project_response(project)


async def update_project(
    project_id: int,
    payload: ProjectUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    project = db.query(Project).filter(
        Project.id == project_id,
        Project.owner_id == user.id
    ).first()
    if not project:
        raise HTTPException(status_code=404, detail="Проект не найден")

    changes = payload.model_dump(exclude_unset=True)
    for field in ("name", "location", "status", "description"):
        if field in changes:
            value = changes[field]
            if value is None and field in ("name", "location"):
                raise HTTPException(status_code=422, detail=f"Поле {field} обязательно")
            if value is not None:
                setattr(project, field, value.strip())
    if "scene" in changes:
        if changes["scene"] is None:
            raise HTTPException(status_code=422, detail="Схема проекта не может быть null")
        project.scene_json = payload.scene.model_dump_json()

    if not changes:
        raise HTTPException(status_code=400, detail="Нет данных для обновления")

    db.commit()
    db.refresh(project)
    return project_response(project)


async def delete_project(
    project_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user)
):
    project = db.query(Project).filter(
        Project.id == project_id,
        Project.owner_id == user.id
    ).first()
    if not project:
        raise HTTPException(status_code=404, detail="Проект не найден")
    db.delete(project)
    db.commit()
    return {"deleted": True, "id": project_id}


app.add_api_route("/auth/register", register, methods=["POST"], response_model=AuthResponse, status_code=201)
app.add_api_route("/api/auth/register", register, methods=["POST"], response_model=AuthResponse, status_code=201)
app.add_api_route("/auth/login", login, methods=["POST"], response_model=AuthResponse)
app.add_api_route("/api/auth/login", login, methods=["POST"], response_model=AuthResponse)
app.add_api_route("/auth/me", current_user, methods=["GET"], response_model=UserResponse)
app.add_api_route("/api/auth/me", current_user, methods=["GET"], response_model=UserResponse)
app.add_api_route("/auth/logout", logout, methods=["POST"])
app.add_api_route("/api/auth/logout", logout, methods=["POST"])
app.add_api_route("/projects", get_projects, methods=["GET"], response_model=list[ProjectResponse])
app.add_api_route("/projects", create_project, methods=["POST"], response_model=ProjectResponse, status_code=201)
app.add_api_route("/projects/{project_id}", delete_project, methods=["DELETE"])
app.add_api_route("/projects/{project_id}", get_project, methods=["GET"], response_model=ProjectResponse)
app.add_api_route("/projects/{project_id}", update_project, methods=["PUT"], response_model=ProjectResponse)
app.add_api_route("/api/projects", get_projects, methods=["GET"], response_model=list[ProjectResponse])
app.add_api_route("/api/projects", create_project, methods=["POST"], response_model=ProjectResponse, status_code=201)
app.add_api_route("/api/projects/{project_id}", delete_project, methods=["DELETE"])
app.add_api_route("/api/projects/{project_id}", get_project, methods=["GET"], response_model=ProjectResponse)
app.add_api_route("/api/projects/{project_id}", update_project, methods=["PUT"], response_model=ProjectResponse)


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
