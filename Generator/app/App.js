import { SceneManager } from './SceneManager.js';
import { DrawingManager } from './DrawingManager.js';
import { BuildingManager } from './BuildingManager.js';
import { SelectionManager } from './SelectionManager.js';

const API_BASE = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? 'http://localhost:8000'
    : '';

export class App {
    constructor(projectId, token, callbacks = {}) {
        console.log('Запуск архитектурного редактора...');
        this.projectId = projectId;
        this.token = token;
        this.callbacks = callbacks;
        this.project = null;
        this.saving = false;
        this.fps = 60;

        this.sceneManager = new SceneManager();
        this.drawingManager = new DrawingManager(
            this.sceneManager,
            (message) => this.callbacks.onStatusChange?.(message)
        );
        this.buildingManager = new BuildingManager(this.sceneManager, () => this.updateStats());
        this.selectionManager = new SelectionManager(this.sceneManager, this.buildingManager);

        this.sceneManager.drawingManager = this.drawingManager;
        this.setupEventListeners();
        this.setupFPSCounter();

        console.log('Редактор инициализирован');
    }

    setupEventListeners() {
        this.drawingManager.onPolygonComplete = (polygon) => {
            console.log('Полигон завершен, точек:', polygon.length);
            this.buildingManager.setPolygon(polygon);
            this.callbacks.onModeChange?.('editing');
        };

        this.selectionManager.onBuildingSelected = (building) => {
            console.log('Здание выбрано:', building.type);
            this.callbacks.onSelectionChange?.(building);
        };

        this.selectionManager.onBuildingDeselected = () => {
            console.log('Здание отменено');
            this.callbacks.onSelectionChange?.(null);
        };
    }

    start() {
        this.sceneManager.animate();
        this.updateStats();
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
        this.callbacks.onProjectLoaded?.(this.project);
        this.loadScene(this.project.scene);
    }

    loadScene(scene) {
        this.clearScene();
        this.drawingManager.restorePolygon(scene.polygon || []);
        this.buildingManager.loadBuildings(scene.buildings || []);
        if (scene.polygon?.length >= 3) {
            this.drawingManager.setDrawingMode(false);
        this.callbacks.onModeChange?.('editing');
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

    async saveProject(projectDetails) {
        if (this.saving) return null;
        this.saving = true;
        try {
            const response = await fetch(`${API_BASE}/api/projects/${this.projectId}`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${this.token}`
                },
                body: JSON.stringify({
                    ...projectDetails,
                    scene: this.serializeScene()
                })
            });
            if (response.status === 401) {
                localStorage.removeItem('accessToken');
                this.callbacks.onUnauthorized?.();
                return null;
            }
            if (!response.ok) {
                let message = `Ошибка сохранения (${response.status})`;
                try {
                    const body = await response.json();
                    if (typeof body.detail === 'string') message = body.detail;
                } catch {
                    // Keep the HTTP status message for non-JSON error responses.
                }
                throw new Error(message);
            }
            this.project = await response.json();
            return this.project;
        } catch (error) {
            console.error('Ошибка сохранения проекта:', error);
            throw error;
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
                this.fps = Math.round((frameCount * 1000) / (currentTime - lastTime));
                this.updateStats();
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
        this.callbacks.onModeChange?.('drawing');
        console.log('Сцена очищена');
    }

    deleteBuilding(building) {
        const index = this.buildingManager.buildings.indexOf(building);
        if (index === -1) return;

        this.sceneManager.removeObject(building.mesh);
        this.buildingManager.buildings.splice(index, 1);
        this.selectionManager.deselectBuilding();
        this.buildingManager.updateStats();
    }

    updateStats() {
        this.callbacks.onStatsChange?.({
            buildings: this.buildingManager.buildings.length,
            floors: this.buildingManager.buildings.reduce((sum, building) => sum + building.totalFloors, 0),
            fps: this.fps
        });
    }

    generateBuildings() {
        console.log('Генерация реалистичных зданий...');
        this.buildingManager.generateBuildings();
        this.callbacks.onModeChange?.('editing');
    }
}
