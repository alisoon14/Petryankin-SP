import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

const API_BASE = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? 'http://localhost:8000'
  : '/api';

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
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('Все');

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
    apiRequest('/auth/me', {}, storedToken)
      .then((profile) => {
        setToken(storedToken);
        setUser(profile);
      })
      .catch((authError) => {
        endSession();
        setError(authError.message);
      })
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

  const filteredProjects = projects.filter((project) => {
    const matchesSearch = `${project.name} ${project.location} ${project.description || ''}`
      .toLowerCase()
      .includes(search.trim().toLowerCase());
    const matchesStatus = statusFilter === 'Все' || project.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  if (authChecking) {
    return <main className="app-shell"><p className="muted">Проверяем сессию...</p></main>;
  }

  if (!token) {
    return (
      <main className="auth-shell">
        <section className="card auth-card">
          <p className="eyebrow">Учёт проектов застройки</p>
          <h1>{authMode === 'login' ? 'С возвращением' : 'Создайте аккаунт'}</h1>
          <p className="muted">{authMode === 'login' ? 'Войдите, чтобы продолжить работу.' : 'Начните управлять проектами застройки.'}</p>
          {error && <div className="alert error" role="alert">{error}</div>}
          <form className="form-card" onSubmit={submitAuth}>
            <label>Email
              <input
                type="email"
                name="email"
                autoComplete="email"
                value={authForm.email}
                onChange={updateAuthField}
                maxLength="320"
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
                required
              />
            </label>
            <button className="primary" type="submit" disabled={saving}>
              {saving ? 'Подождите...' : authMode === 'login' ? 'Войти' : 'Создать аккаунт'}
            </button>
          </form>
          <button className="text-button" type="button" onClick={() => {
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
        <div className="brand-block">
          <div className="brand-word" aria-hidden="true">ПЗ</div>
          <div>
            <p className="eyebrow">Личный кабинет</p>
            <h1>Мои проекты</h1>
          </div>
        </div>
        <div className="topbar-meta">
          <div className="user-chip">
            <span className="avatar">{(user?.email || 'U').charAt(0)}</span>
            <span className="user-email">{user?.email}</span>
          </div>
          <button className="refresh" type="button" onClick={logout}>Выйти</button>
        </div>
      </header>

      {message && <div className="alert success" role="status">{message}</div>}
      {error && <div className="alert error" role="alert">{error}</div>}

      <section className="layout">
        <form className="card form-card" onSubmit={saveProject}>
          <div className="form-heading">
            <h2>{editingId ? 'Редактирование' : 'Новый проект'}</h2>
            <span>{editingId ? 'Изменение' : 'Шаг 1 из 1'}</span>
          </div>
          <label>Название *
            <input name="name" value={form.name} onChange={updateField} minLength="2" maxLength="200" placeholder="Например, Жилой квартал" required />
          </label>
          <label>Местоположение *
            <input name="location" value={form.location} onChange={updateField} minLength="2" maxLength="255" placeholder="Город, район или адрес" required />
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
            <textarea name="description" value={form.description} onChange={updateField} maxLength="2000" rows="4" placeholder="Краткое описание проекта" />
          </label>
          <button className="primary" type="submit" disabled={saving}>
            {saving ? 'Сохранение...' : editingId ? 'Сохранить данные' : 'Создать и открыть редактор'}
          </button>
          {editingId && <button className="refresh" type="button" onClick={() => {
            setEditingId(null);
            setForm(emptyForm);
          }}>Отмена</button>}
        </form>

        <section className="card list-card">
          <div className="list-header">
            <div>
              <h2>Ваши проекты</h2>
              <div className="project-count">{projects.length} {projects.length === 1 ? 'проект' : 'проектов'}</div>
            </div>
            <button className="refresh" type="button" onClick={() => loadProjects()} disabled={loading} aria-label="Обновить список проектов">
              {loading ? 'Обновление...' : 'Обновить'}
            </button>
          </div>
          <div className="list-toolbar">
            <div className="search-wrap">
              <svg className="search-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="6.5" stroke="currentColor" strokeWidth="2"/><path d="m16 16 4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Поиск по названию или адресу" />
            </div>
            <select className="filter-select" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Фильтр по статусу">
              {['Все', 'Планирование', 'Проектирование', 'Строительство', 'Сдан'].map((status) => <option key={status}>{status}</option>)}
            </select>
            <button className="primary" type="button" onClick={() => {
              setEditingId(null);
              setForm(emptyForm);
              document.querySelector('.form-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              document.querySelector('.form-card input')?.focus();
            }}>Создать</button>
          </div>
          {loading ? (
            <p className="muted">Получение данных с сервера...</p>
          ) : projects.length === 0 ? (
            <div className="empty">
              <div>
                <div className="empty-icon">＋</div>
                <h3>Проектов пока нет</h3>
                <p>Создайте первый проект и откройте 3D-редактор.</p>
              </div>
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="empty"><p>Ничего не найдено. Измените запрос или фильтр.</p></div>
          ) : (
            <div className="project-grid">
              {filteredProjects.map((project) => (
                <article className="project" key={project.id}>
                  <div className="project-title">
                    <h3>{project.name}</h3>
                    <span className="status" data-status={project.status}>{project.status}</span>
                  </div>
                  <p className="location">{project.location}</p>
                  {project.description && <p className="project-description">{project.description}</p>}
                  <div className="project-actions">
                    <a className="button-link primary" href={`/Generator/index.html?projectId=${project.id}`}>
                      Открыть редактор
                    </a>
                    <button className="icon-button" type="button" onClick={() => editProjectDetails(project)} title="Редактировать данные" aria-label={`Редактировать ${project.name}`}>
                      Изм.
                    </button>
                    <button className="danger" type="button" onClick={() => deleteProject(project)} title="Удалить проект" aria-label={`Удалить ${project.name}`}>
                      Удал.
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
