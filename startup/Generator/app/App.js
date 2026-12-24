import { SceneManager } from './SceneManager.js';
import { DrawingManager } from './DrawingManager.js';
import { BuildingManager } from './BuildingManager.js';
import { SelectionManager } from './SelectionManager.js';
import { ControlPanel } from './ControlPanel.js';
import { BuildingEditor } from './BuildingEditor.js';

const API_BASE = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? 'http://localhost:8000'
    : '';

export class App {
    constructor(projectId, token) {
        console.log('Запуск архитектурного редактора...');
        this.projectId = projectId;
        this.token = token;
        this.project = null;
        this.saving = false;

        this.sceneManager = new SceneManager();
        this.drawingManager = new DrawingManager(this.sceneManager);
        this.buildingManager = new BuildingManager(this.sceneManager);
        this.selectionManager = new SelectionManager(this.sceneManager, this.buildingManager);
        this.controlPanel = new ControlPanel(this);
        this.buildingEditor = new BuildingEditor(this.buildingManager);

        this.sceneManager.drawingManager = this.drawingManager;
        this.setupEventListeners();
        this.setupFPSCounter();

        console.log('Редактор инициализирован');
    }

    setupEventListeners() {
        this.drawingManager.onPolygonComplete = (polygon) => {
            console.log('Полигон завершен, точек:', polygon.length);
            this.buildingManager.setPolygon(polygon);
            this.controlPanel.updateMode('editing');
        };

        this.selectionManager.onBuildingSelected = (building) => {
            console.log('Здание выбрано:', building.type);
            this.buildingEditor.show(building);
        };

        this.selectionManager.onBuildingDeselected = () => {
            console.log('Здание отменено');
            this.buildingEditor.hide();
        };
    }

    start() {
        this.sceneManager.animate();
        this.controlPanel.render();
        console.log('Редактор запущен');
    }

    async loadProject() {
        const response = await fetch(`${API_BASE}/api/projects/${this.projectId}`, {
            headers: { Authorization: `Bearer ${this.token}` }
        });
        if (response.status === 401) {
            localStorage.removeItem('accessToken');
            window.location.replace('/');
            return;
        }
        if (!response.ok) {
            throw new Error(response.status === 404
                ? 'Проект не найден или у вас нет к нему доступа'
                : `Не удалось загрузить проект (${response.status})`);
        }

        this.project = await response.json();
        this.controlPanel.setProjectDetails(this.project);
        this.loadScene(this.project.scene);
    }

    loadScene(scene) {
        this.clearScene();
        this.drawingManager.restorePolygon(scene.polygon || []);
        this.buildingManager.loadBuildings(scene.buildings || []);
        if (scene.polygon?.length >= 3) {
            this.drawingManager.setDrawingMode(false);
            this.controlPanel.updateMode('editing');
        }
    }

    serializeScene() {
        return {
            polygon: this.drawingManager.points.map(point => ({ x: point.x, z: point.z })),
            buildings: this.buildingManager.buildings.map(building => ({
                type: building.type,
                position: {
                    x: building.mesh.position.x,
                    y: building.mesh.position.y,
                    z: building.mesh.position.z
                },
                totalFloors: building.totalFloors,
                baseWidth: building.baseWidth,
                baseDepth: building.baseDepth,
                roofType: building.roofType,
                rotationY: building.mesh.rotation.y,
                floors: building.floors.map(floor => ({
                    height: floor.height,
                    geometryType: floor.geometryType,
                    material: floor.material,
                    windowType: floor.windowType,
                    hasBalcony: floor.hasBalcony
                }))
            }))
        };
    }

    async saveProject() {
        if (this.saving) return;
        this.saving = true;
        this.controlPanel.setSaveState('Сохранение...');
        try {
            const response = await fetch(`${API_BASE}/api/projects/${this.projectId}`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${this.token}`
                },
                body: JSON.stringify({
                    ...this.controlPanel.getProjectDetails(),
                    scene: this.serializeScene()
                })
            });
            if (response.status === 401) {
                localStorage.removeItem('accessToken');
                window.location.replace('/');
                return;
            }
            if (!response.ok) {
                const body = await response.json();
                const detail = typeof body.detail === 'string'
                    ? body.detail
                    : `Ошибка сохранения (${response.status})`;
                throw new Error(detail);
            }
            this.project = await response.json();
            this.controlPanel.setProjectName(this.project.name);
            this.controlPanel.setSaveState('Сохранено');
        } catch (error) {
            console.error('Ошибка сохранения проекта:', error);
            this.controlPanel.setSaveState('Ошибка сохранения');
            alert(error.message);
        } finally {
            this.saving = false;
        }
    }

    setupFPSCounter() {
        let frameCount = 0;
        let lastTime = performance.now();

        const updateFPS = () => {
            frameCount++;
            const currentTime = performance.now();
            if (currentTime >= lastTime + 1000) {
                const fps = Math.round((frameCount * 1000) / (currentTime - lastTime));
                const fpsElement = document.getElementById('stat-fps');
                if (fpsElement) {
                    fpsElement.textContent = fps;
                }
                frameCount = 0;
                lastTime = currentTime;
            }
            requestAnimationFrame(updateFPS);
        };

        updateFPS();
    }

    clearScene() {
        this.buildingManager.clearBuildings();
        this.drawingManager.clearPolygon();
        this.selectionManager.deselectBuilding();
        this.buildingEditor.hide();
        console.log('Сцена очищена');
    }

    generateBuildings() {
        console.log('Генерация реалистичных зданий...');
        this.buildingManager.generateBuildings();
        this.controlPanel.updateMode('editing');
    }
}
