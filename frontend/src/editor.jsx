import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../../Generator/app/App.js';
import { ARCHITECTURE } from '../../Generator/app/constants.js';
import './style.css';

const projectId = Number(new URLSearchParams(window.location.search).get('projectId'));
const token = localStorage.getItem('accessToken');

function Editor() {
  const appRef = useRef(null);
  const [project, setProject] = useState(null);
  const [projectForm, setProjectForm] = useState({ name: '', location: '', status: '', description: '' });
  const [selectedBuilding, setSelectedBuilding] = useState(null);
  const [mode, setMode] = useState('drawing');
  const [stats, setStats] = useState({ buildings: 0, floors: 0, fps: 60 });
  const [statusMessage, setStatusMessage] = useState('Готов к работе. Кликните на земле, чтобы добавить точку');
  const [saveStatus, setSaveStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!Number.isInteger(projectId) || projectId < 1 || !token) {
      window.location.replace('/');
      return;
    }

    const app = new App(projectId, token, {
      onProjectLoaded: (loadedProject) => {
        setProject(loadedProject);
        setProjectForm({
          name: loadedProject.name,
          location: loadedProject.location,
          status: loadedProject.status,
          description: loadedProject.description || ''
        });
        setLoading(false);
      },
      onSelectionChange: setSelectedBuilding,
      onModeChange: setMode,
      onStatsChange: setStats,
      onStatusChange: setStatusMessage,
      onUnauthorized: () => window.location.replace('/')
    });
    appRef.current = app;
    app.start();
    app.loadProject().catch((loadError) => {
      console.error('Ошибка загрузки проекта:', loadError);
      setError(loadError.message);
      setLoading(false);
    });
  }, []);

  async function saveProject(event) {
    event.preventDefault();
    if (!appRef.current || saving) return;

    setSaving(true);
    setSaveStatus('Сохранение...');
    setError('');
    try {
      const savedProject = await appRef.current.saveProject(projectForm);
      if (savedProject) {
        setProject(savedProject);
        setProjectForm({
          name: savedProject.name,
          location: savedProject.location,
          status: savedProject.status,
          description: savedProject.description || ''
        });
        setSaveStatus('Сохранено');
      }
    } catch (saveError) {
      setError(saveError.message);
      setSaveStatus('Ошибка сохранения');
    } finally {
      setSaving(false);
    }
  }

  function updateProjectField(event) {
    setProjectForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  function setDrawingMode(drawing) {
    appRef.current?.drawingManager.setDrawingMode(drawing);
    if (drawing) appRef.current?.selectionManager.deselectBuilding();
    setMode(drawing ? 'drawing' : 'editing');
  }

  if (loading || (error && !project)) {
    return (
      <div id="app-container">
        <div id="scene-container" />
        <main className="editor-loading">
          {loading ? <p>Загрузка проекта...</p> : <p role="alert">{error}</p>}
          {!loading && <a href="/">К проектам</a>}
        </main>
        <div className="status-bar">{statusMessage}</div>
      </div>
    );
  }

  return (
    <div id="app-container">
      <div id="scene-container" />
      <aside id="ui-container">
        <a className="editor-back" href="/">К моим проектам</a>
        <div className="editor-project-name">{project?.name}</div>
        <form onSubmit={saveProject}>
          <button className="success editor-save" type="submit" disabled={saving}>
            {saving ? 'Сохранение...' : 'Сохранить проект'}
          </button>
          <div className="instruction editor-save-status" role="status">{saveStatus}</div>
          <details className="project-metadata">
            <summary>Данные проекта</summary>
            <label className="metadata-field">Название
              <input name="name" value={projectForm.name} onChange={updateProjectField} minLength="2" maxLength="200" required />
            </label>
            <label className="metadata-field">Местоположение
              <input name="location" value={projectForm.location} onChange={updateProjectField} minLength="2" maxLength="255" required />
            </label>
            <label className="metadata-field">Статус
              <select name="status" value={projectForm.status} onChange={updateProjectField}>
                <option>Планирование</option>
                <option>Проектирование</option>
                <option>Строительство</option>
                <option>Сдан</option>
              </select>
            </label>
            <label className="metadata-field">Описание
              <textarea name="description" value={projectForm.description} onChange={updateProjectField} maxLength="2000" rows="3" />
            </label>
          </details>

          <section className="control-section">
          <h3>Режимы</h3>
          <div className="mode-indicator">
            {mode === 'drawing' ? 'Контур участка' : 'Редактирование объектов'}
          </div>
          <div className="compact-row">
            <button className={mode === 'drawing' ? 'active' : ''} type="button" onClick={() => setDrawingMode(true)}>
              Рисовать
            </button>
            <button className={mode === 'editing' ? 'active' : ''} type="button" onClick={() => setDrawingMode(false)}>
              Выбирать
            </button>
          </div>
          </section>

          <section className="control-section">
          <h3>Контур и сцена</h3>
          <div className="btn-group">
            <button className="warning" type="button" onClick={() => appRef.current?.drawingManager.completePolygon()}>
              Завершить контур
            </button>
            <button type="button" onClick={() => appRef.current?.drawingManager.removeLastPoint()}>
              Удалить последнюю точку
            </button>
            <button className="warning" type="button" onClick={() => appRef.current?.generateBuildings()}>
              Сгенерировать здания
            </button>
            <button className="danger" type="button" onClick={() => {
              if (window.confirm('Очистить всю сцену?')) {
                appRef.current?.clearScene();
                setMode('drawing');
              }
            }}>
              Очистить сцену
            </button>
            <button type="button" onClick={() => appRef.current?.sceneManager.resetView()}>
              Сбросить вид камеры
            </button>
          </div>
          </section>

          <section className="control-section">
          <h3>Управление</h3>
          <div className="instruction">
            <p><span className="hotkey">ЛКМ</span> — добавить точку</p>
            <p><span className="hotkey">Двойной клик</span> или <span className="hotkey">Enter</span> — завершить полигон</p>
            <p><span className="hotkey">ESC</span> — отмена рисования</p>
            <p><span className="hotkey">ЛКМ + движение</span> — вращение камеры</p>
            <p><span className="hotkey">ПКМ + движение</span> — панорамирование</p>
            <p><span className="hotkey">Колесо</span> — масштабирование</p>
          </div>
          </section>
          {error && <p className="editor-error" role="alert">{error}</p>}
        </form>
      </aside>

      <aside id="stats">
        <div className="stat-row"><span className="stat-label">Здания:</span><span className="stat-value">{stats.buildings}</span></div>
        <div className="stat-row"><span className="stat-label">Этажи:</span><span className="stat-value">{stats.floors}</span></div>
        <div className="stat-row"><span className="stat-label">FPS:</span><span className="stat-value">{stats.fps}</span></div>
      </aside>

      <BuildingEditor
        building={selectedBuilding}
        onDelete={() => {
          if (selectedBuilding && window.confirm('Удалить это здание?')) {
            appRef.current?.deleteBuilding(selectedBuilding);
          }
        }}
      />
      <div className="status-bar">
        {error ? <span role="alert">{error}</span> : statusMessage}
      </div>
    </div>
  );
}

function BuildingEditor({ building, onDelete }) {
  const [selectedFloor, setSelectedFloor] = useState(null);
  const [, setRevision] = useState(0);
  const refresh = () => setRevision((revision) => revision + 1);

  useEffect(() => setSelectedFloor(null), [building]);

  if (!building) {
    return <aside id="editor-container" className="editor-container" />;
  }

  const typeNames = {
    RESIDENTIAL: 'Жилой комплекс',
    SKYSCRAPER: 'Небоскрёб',
    COMMERCIAL: 'Бизнес-центр',
    HOUSE: 'Особняк'
  };
  const floor = selectedFloor === null ? null : building.floors[selectedFloor];

  function updateBuildingSize(key, value) {
    building[key] = Number(value);
    building.updateBuilding();
    refresh();
  }

  function updateFloor(values) {
    Object.assign(floor, values);
    building.updateFloor(selectedFloor, values);
    refresh();
  }

  return (
    <aside id="editor-container" className="editor-container" style={{ display: 'block' }}>
      <h3 className="building-editor-title">{typeNames[building.type] || building.type}</h3>
      <div className="building-summary">
        <div className="building-summary-row">
          <div>
            <div className="building-editor-label">Этажи</div>
            <div className="floor-count">
              <button type="button" aria-label="Удалить этаж" onClick={() => {
                building.removeFloor();
                setSelectedFloor(null);
                refresh();
              }}>−</button>
              <span>{building.totalFloors}</span>
              <button type="button" aria-label="Добавить этаж" onClick={() => {
                building.addFloor();
                setSelectedFloor(null);
                refresh();
              }}>+</button>
            </div>
          </div>
          <div>
            <div className="building-editor-label">Высота</div>
            <strong>{building.getTotalHeight().toFixed(1)} м</strong>
          </div>
        </div>
        <Slider label="Ширина здания" value={building.baseWidth} min="5" max="100" onChange={(value) => updateBuildingSize('baseWidth', value)} />
        <Slider label="Глубина здания" value={building.baseDepth} min="5" max="100" onChange={(value) => updateBuildingSize('baseDepth', value)} />
      </div>

      <h4 className="floor-list-title">Редактирование этажей</h4>
      <div className="floor-list">
        {building.floors.map((item, index) => (
          <button
            type="button"
            className={`floor-item ${selectedFloor === index ? 'active' : ''}`}
            key={index}
            onClick={() => setSelectedFloor(index)}
          >
            <span className="floor-header">
              <span className="floor-number">Этаж {index + 1}</span>
              <span className="floor-height">{item.height.toFixed(1)} м</span>
            </span>
            <span className="floor-description">{item.material} • {windowNames[item.windowType] || item.windowType}</span>
          </button>
        ))}
      </div>

      {floor && (
        <section className="floor-editor">
          <div className="floor-editor-header">
            <h4>Этаж {selectedFloor + 1}</h4>
            <button type="button" aria-label="Закрыть редактор этажа" onClick={() => setSelectedFloor(null)}>Закрыть</button>
          </div>
          <Slider label="Высота этажа" value={floor.height} min="2.5" max="5" step="0.1" onChange={(value) => updateFloor({ height: Number(value) })} />
          <EditorOptions
            title="Геометрия этажа"
            values={['RECTANGULAR', 'CIRCULAR']}
            selected={floor.geometryType}
            labels={{ RECTANGULAR: 'Прямоугольная', CIRCULAR: 'Круглая' }}
            onSelect={(value) => updateFloor({ geometryType: value })}
          />
          <div className="building-editor-label">Материал фасада</div>
          <div className="material-selector">
            {Object.keys(ARCHITECTURE.MATERIALS).map((material) => (
              <button
                type="button"
                aria-label={material}
                title={material}
                className={`material-option ${floor.material === material ? 'active' : ''}`}
                key={material}
                style={{ backgroundColor: `#${ARCHITECTURE.MATERIALS[material].color.toString(16).padStart(6, '0')}` }}
                onClick={() => updateFloor({ material })}
              />
            ))}
          </div>
          <EditorOptions
            title="Тип окон"
            values={['OFFICE', 'RESIDENTIAL', 'PANORAMIC', 'SMALL', 'NONE']}
            selected={floor.windowType}
            labels={windowNames}
            onSelect={(value) => updateFloor({ windowType: value })}
          />
        </section>
      )}

      <button className="building-delete" type="button" onClick={onDelete}>Удалить здание</button>
    </aside>
  );
}

const windowNames = {
  OFFICE: 'Офисные',
  RESIDENTIAL: 'Жилые',
  PANORAMIC: 'Панорамные',
  SMALL: 'Малые',
  NONE: 'Без окон'
};

function Slider({ label, value, min, max, step = '0.5', onChange }) {
  return (
    <label className="slider-container">
      <span className="slider-label"><span>{label}</span><span className="slider-value">{Number(value).toFixed(1)} м</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function EditorOptions({ title, values, selected, labels, onSelect }) {
  return (
    <div className="editor-options">
      <div className="building-editor-label">{title}</div>
      <div className="editor-option-buttons">
        {values.map((value) => (
          <button
            type="button"
            className={selected === value ? 'active' : ''}
            key={value}
            onClick={() => onSelect(value)}
          >{labels[value] || value}</button>
        ))}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<Editor />);
