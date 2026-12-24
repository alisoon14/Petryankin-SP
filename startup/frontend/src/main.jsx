import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

const API_BASE = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  ? 'http://localhost:8000'
  : '/api';

const emptyForm = { name: '', location: '', status: 'Планирование', description: '' };

function App() {
  const [projects, setProjects] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function loadProjects() {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${API_BASE}/projects`);
      if (!response.ok) throw new Error(`Ошибка сервера: ${response.status}`);
      setProjects(await response.json());
    } catch (err) {
      setError(`${err.message}. Проверьте, запущен ли backend.`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadProjects(); }, []);

  function updateField(event) {
    setForm({ ...form, [event.target.name]: event.target.value });
  }

  async function addProject(event) {
    event.preventDefault();
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const response = await fetch(`${API_BASE}/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form)
      });
      if (!response.ok) {
        const body = await response.json();
        throw new Error(body.detail || 'Не удалось создать проект');
      }
      setForm(emptyForm);
      setMessage('Проект успешно добавлен');
      await loadProjects();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteProject(project) {
    if (!window.confirm(`Удалить проект «${project.name}»?`)) return;
    setError('');
    setMessage('');
    try {
      const response = await fetch(`${API_BASE}/projects/${project.id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Не удалось удалить проект');
      setProjects(projects.filter((item) => item.id !== project.id));
      setMessage('Проект удалён');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Учебное веб-приложение</p>
          <h1>Учёт проектов застройки</h1>
        </div>
        <a className="secondary-link" href="/Generator/index.html">Открыть 3D-редактор</a>
      </header>

      {message && <div className="alert success" role="status">{message}</div>}
      {error && <div className="alert error" role="alert">{error}</div>}

      <section className="layout">
        <form className="card form-card" onSubmit={addProject}>
          <h2>Новый проект</h2>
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
          <button type="submit" disabled={saving}>{saving ? 'Сохранение...' : 'Добавить проект'}</button>
        </form>

        <section className="card list-card">
          <div className="list-header">
            <h2>Список проектов</h2>
            <button className="refresh" type="button" onClick={loadProjects} disabled={loading}>
              {loading ? 'Загрузка...' : 'Обновить'}
            </button>
          </div>
          {loading ? (
            <p className="muted">Получение данных с сервера...</p>
          ) : projects.length === 0 ? (
            <p className="empty">Записей пока нет. Добавьте первый проект в форме слева.</p>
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
                  <button className="danger" type="button" onClick={() => deleteProject(project)}>
                    Удалить
                  </button>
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
