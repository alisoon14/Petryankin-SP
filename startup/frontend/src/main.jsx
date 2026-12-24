import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

const API_BASE = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? 'http://localhost:8000'
  : '/api';
const secureConnection = window.isSecureContext
  || window.location.hostname === 'localhost'
  || window.location.hostname === '127.0.0.1';

const emptyForm = { name: '', location: '', status: 'Планирование', description: '' };

async function apiRequest(path, options = {}, token = localStorage.getItem('accessToken')) {
  const headers = { ...(options.headers || {}) };
  if (options.body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (!response.ok) {
    let message = `Ошибка сервера: ${response.status}`;
    try {
      const body = await response.json();
      if (typeof body.detail === 'string') message = body.detail;
      else if (Array.isArray(body.detail)) message = body.detail.map((item) => item.msg).join(', ');
    } catch {
      // The response may not contain JSON.
    }
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  if (response.status === 204) return null;
  return response.json();
}

function App() {
  const [token, setToken] = useState(null);
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState({ email: '', password: '' });
  const [projects, setProjects] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  function endSession() {
    localStorage.removeItem('accessToken');
    setToken(null);
    setUser(null);
    setProjects([]);
  }

  useEffect(() => {
    const storedToken = localStorage.getItem('accessToken');
    if (!storedToken) {
      setAuthChecking(false);
      return;
    }
    if (!secureConnection) {
      endSession();
      setError('Вход отключён: для защиты пароля сначала нужен HTTPS.');
      setAuthChecking(false);
      return;
    }

    apiRequest('/auth/me', {}, storedToken)
      .then((profile) => {
        setToken(storedToken);
        setUser(profile);
      })
      .catch(() => endSession())
      .finally(() => setAuthChecking(false));
  }, []);

  useEffect(() => {
    if (token) loadProjects(token);
  }, [token]);

  async function loadProjects(authToken = token) {
    setLoading(true);
    setError('');
    try {
      setProjects(await apiRequest('/projects', {}, authToken));
    } catch (err) {
      if (err.status === 401) endSession();
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function updateField(event) {
    setForm({ ...form, [event.target.name]: event.target.value });
  }

  function updateAuthField(event) {
    setAuthForm({ ...authForm, [event.target.name]: event.target.value });
  }

  async function submitAuth(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const endpoint = authMode === 'register' ? '/auth/register' : '/auth/login';
      const result = await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify(authForm)
      }, null);
      localStorage.setItem('accessToken', result.access_token);
      setToken(result.access_token);
      setUser(result.user);
      setAuthForm({ email: '', password: '' });
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function logout() {
    try {
      await apiRequest('/auth/logout', { method: 'POST' }, token);
    } catch (err) {
      if (err.status !== 401) setError(err.message);
    } finally {
      endSession();
    }
  }

  async function saveProject(event) {
    event.preventDefault();
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const url = editingId ? `/projects/${editingId}` : '/projects';
      const result = await apiRequest(url, {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify(form)
      });
      if (editingId) {
        setMessage('Данные проекта обновлены');
        setEditingId(null);
        setForm(emptyForm);
        await loadProjects();
      } else {
        window.location.href = `/Generator/index.html?projectId=${result.id}`;
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  function editProjectDetails(project) {
    setEditingId(project.id);
    setForm({
      name: project.name,
      location: project.location,
      status: project.status,
      description: project.description || ''
    });
    setMessage('');
    setError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function deleteProject(project) {
    if (!window.confirm(`Удалить проект «${project.name}» и его схему?`)) return;
    setError('');
    setMessage('');
    try {
      await apiRequest(`/projects/${project.id}`, { method: 'DELETE' });
      setProjects(projects.filter((item) => item.id !== project.id));
      setMessage('Проект удалён');
    } catch (err) {
      setError(err.message);
    }
  }

  if (authChecking) {
    return <main className="app-shell"><p className="muted">Проверяем сессию...</p></main>;
  }

  if (!token) {
    return (
      <main className="auth-shell">
        <section className="card auth-card">
          <p className="eyebrow">Учёт проектов застройки</p>
          <h1>{authMode === 'login' ? 'Вход' : 'Регистрация'}</h1>
          <p className="muted">Войдите, чтобы просматривать и редактировать свои проекты.</p>
          {!secureConnection && (
            <div className="alert error" role="alert">
              Сайт открыт по HTTP. Вход временно отключён, чтобы пароль и проекты
              не передавались по незащищённому соединению. Настройте HTTPS.
            </div>
          )}
          {error && <div className="alert error" role="alert">{error}</div>}
          <form className="form-card" onSubmit={submitAuth} aria-disabled={!secureConnection}>
            <label>Email
              <input
                type="email"
                name="email"
                autoComplete="email"
                value={authForm.email}
                onChange={updateAuthField}
                maxLength="320"
                disabled={!secureConnection}
                required
              />
            </label>
            <label>Пароль
              <input
                type="password"
                name="password"
                autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                value={authForm.password}
                onChange={updateAuthField}
                minLength="8"
                maxLength="128"
                disabled={!secureConnection}
                required
              />
            </label>
            <button type="submit" disabled={saving || !secureConnection}>
              {saving ? 'Подождите...' : authMode === 'login' ? 'Войти' : 'Создать аккаунт'}
            </button>
          </form>
          <button className="text-button" type="button" disabled={!secureConnection} onClick={() => {
            setAuthMode(authMode === 'login' ? 'register' : 'login');
            setError('');
          }}>
            {authMode === 'login' ? 'Нет аккаунта? Зарегистрироваться' : 'Уже есть аккаунт? Войти'}
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Личный кабинет</p>
          <h1>Мои проекты застройки</h1>
          <p className="muted">{user?.email}</p>
        </div>
        <button className="refresh" type="button" onClick={logout}>Выйти</button>
      </header>

      {message && <div className="alert success" role="status">{message}</div>}
      {error && <div className="alert error" role="alert">{error}</div>}

      <section className="layout">
        <form className="card form-card" onSubmit={saveProject}>
          <h2>{editingId ? 'Данные проекта' : 'Новый проект'}</h2>
          <label>Название *
            <input name="name" value={form.name} onChange={updateField} minLength="2" maxLength="200" required />
          </label>
          <label>Местоположение *
            <input name="location" value={form.location} onChange={updateField} minLength="2" maxLength="255" required />
          </label>
          <label>Статус
            <select name="status" value={form.status} onChange={updateField}>
              <option>Планирование</option>
              <option>Проектирование</option>
              <option>Строительство</option>
              <option>Сдан</option>
            </select>
          </label>
          <label>Описание
            <textarea name="description" value={form.description} onChange={updateField} maxLength="2000" rows="4" />
          </label>
          <button type="submit" disabled={saving}>
            {saving ? 'Сохранение...' : editingId ? 'Сохранить данные' : 'Создать и открыть редактор'}
          </button>
          {editingId && <button className="refresh" type="button" onClick={() => {
            setEditingId(null);
            setForm(emptyForm);
          }}>Отмена</button>}
        </form>

        <section className="card list-card">
          <div className="list-header">
            <h2>Ваши проекты</h2>
            <button className="refresh" type="button" onClick={() => loadProjects()} disabled={loading}>
              {loading ? 'Загрузка...' : 'Обновить'}
            </button>
          </div>
          {loading ? (
            <p className="muted">Получение данных с сервера...</p>
          ) : projects.length === 0 ? (
            <p className="empty">У вас пока нет проектов. Создайте первый — откроется редактор схемы.</p>
          ) : (
            <div className="project-grid">
              {projects.map((project) => (
                <article className="project" key={project.id}>
                  <div className="project-title">
                    <h3>{project.name}</h3>
                    <span className="status">{project.status}</span>
                  </div>
                  <p className="location">{project.location}</p>
                  {project.description && <p>{project.description}</p>}
                  <div className="project-actions">
                    <a className="button-link" href={`/Generator/index.html?projectId=${project.id}`}>
                      Открыть редактор
                    </a>
                    <button className="refresh" type="button" onClick={() => editProjectDetails(project)}>
                      Править данные
                    </button>
                    <button className="danger" type="button" onClick={() => deleteProject(project)}>
                      Удалить
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
