import { ARCHITECTURE } from './constants.js';

export class Floor {
    constructor(number, building) {
        this.number = number;
        this.building = building;
        this.height = this.getDefaultHeight();
        this.geometryType = 'RECTANGULAR';
        this.material = 'CONCRETE';
        this.windowType = 'OFFICE';
        this.hasBalcony = number > 0 && number % 3 === 0;

        this.mesh = null;
        this.windows = [];
        this.balconies = [];
    }

    getDefaultHeight() {
        if (this.number === 0) return ARCHITECTURE.FLOOR_HEIGHTS.BASE;
        if (this.number === this.building.totalFloors - 1) return ARCHITECTURE.FLOOR_HEIGHTS.PENTHOUSE;
        if (this.number % 10 === 0) return ARCHITECTURE.FLOOR_HEIGHTS.COMMERCIAL;
        return ARCHITECTURE.FLOOR_HEIGHTS.STANDARD;
    }

    createMesh() {
        const group = new THREE.Group();
        const width = this.building.baseWidth;
        const depth = this.building.baseDepth;

        let floorGeometry;
        if (this.geometryType === 'CIRCULAR') {
            const radius = Math.min(width, depth) / 2;
            floorGeometry = new THREE.CylinderGeometry(radius, radius, this.height, 32);
        } else {
            floorGeometry = new THREE.BoxGeometry(width, this.height, depth);
        }

        const material = this.getMaterial(this.material);
        const floorMesh = new THREE.Mesh(floorGeometry, material);
        floorMesh.castShadow = true;
        floorMesh.receiveShadow = true;
        floorMesh.position.y = this.height / 2;

        this.createWindows(group, width, depth);

        if (this.hasBalcony) {
            this.createBalconies(group, width, depth);
        }

        group.add(floorMesh);
        this.mesh = group;

        return group;
    }

    createWindows(parent, width, depth) {
        this.windows.forEach(window => {
            if (window.parent) window.parent.remove(window);
            window.geometry.dispose();
            window.material.dispose();
        });
        this.windows = [];

        if (this.windowType === 'NONE') return;

        const windowType = ARCHITECTURE.WINDOW_TYPES[this.windowType];
        const windowGeometry = new THREE.BoxGeometry(windowType.width, windowType.height, 0.1);
        const windowMaterial = new THREE.MeshPhysicalMaterial({
            color: 0x88CCFF,
            metalness: 0.9,
            roughness: 0.05,
            transparent: true,
            opacity: 0.7
        });

        const spacing = 3.0;
        const offset = 0.15;

        const northCount = Math.floor(width / spacing);
        const eastCount = Math.floor(depth / spacing);
        const instanceCount = 2 * (northCount + eastCount);
        if (instanceCount === 0) return;

        const windows = new THREE.InstancedMesh(windowGeometry, windowMaterial, instanceCount);
        const transform = new THREE.Object3D();
        let instanceIndex = 0;
        const addWindow = (x, z, rotationY) => {
            transform.position.set(x, 0, z);
            transform.rotation.set(0, rotationY, 0);
            transform.updateMatrix();
            windows.setMatrixAt(instanceIndex++, transform.matrix);
        };

        for (let i = 0; i < northCount; i++) {
            const x = (i - (northCount-1)/2) * spacing;
            addWindow(x, depth/2 + offset, 0);
        }

        for (let i = 0; i < northCount; i++) {
            const x = (i - (northCount-1)/2) * spacing;
            addWindow(x, -depth/2 - offset, Math.PI);
        }

        for (let i = 0; i < eastCount; i++) {
            const z = (i - (eastCount-1)/2) * spacing;
            addWindow(width/2 + offset, z, Math.PI / 2);
        }

        for (let i = 0; i < eastCount; i++) {
            const z = (i - (eastCount-1)/2) * spacing;
            addWindow(-width/2 - offset, z, -Math.PI / 2);
        }

        windows.instanceMatrix.needsUpdate = true;
        parent.add(windows);
        this.windows.push(windows);
    }

    createBalconies(parent, width, depth) {
        this.balconies.forEach(balcony => {
            if (balcony.parent) balcony.parent.remove(balcony);
        });
        this.balconies = [];

        const balconyGeometry = new THREE.BoxGeometry(width * 0.8, 0.3, 1.5);
        const balconyMaterial = new THREE.MeshStandardMaterial({
            color: 0x888888,
            metalness: 0.3,
            roughness: 0.7
        });

        const balcony = new THREE.Mesh(balconyGeometry, balconyMaterial);
        balcony.position.set(0, -this.height/2 - 0.15, depth/2 + 0.75);
        balcony.castShadow = true;
        parent.add(balcony);
        this.balconies.push(balcony);
    }

    getMaterial(materialType) {
        const matProps = ARCHITECTURE.MATERIALS[materialType];
        return new THREE.MeshStandardMaterial(matProps);
    }

    update() {
        if (this.mesh && this.mesh.parent) {
            const oldMesh = this.mesh;
            const oldPosition = oldMesh.position.clone();
            const oldParent = oldMesh.parent;

            const newMesh = this.createMesh();
            newMesh.position.copy(oldPosition);

            oldParent.remove(oldMesh);
            oldParent.add(newMesh);
            oldMesh.traverse(child => {
                child.geometry?.dispose();
                const materials = Array.isArray(child.material) ? child.material : [child.material];
                materials.forEach(material => material?.dispose());
            });
            this.mesh = newMesh;
        }
    }

    getInfo() {
        return {
            number: this.number,
            height: this.height,
            geometry: this.geometryType,
            material: this.material,
            windowType: this.windowType,
            hasBalcony: this.hasBalcony
        };
    }
}
