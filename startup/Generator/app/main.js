import { App } from './App.js';

window.addEventListener('load', () => {
    console.log('Страница загружена, запускаем архитектурный редактор...');

    const projectId = Number(new URLSearchParams(window.location.search).get('projectId'));
    const token = localStorage.getItem('accessToken');
    if (!Number.isInteger(projectId) || projectId < 1 || !token) {
        window.location.replace('/');
        return;
    }

    try {
        const app = new App(projectId, token);
        app.start();
        window.app = app;
        app.loadProject()
            .then(() => console.log('✓ Проект загружен в редактор'))
            .catch(error => {
                console.error('Ошибка загрузки проекта:', error);
                alert(error.message);
                window.location.replace('/');
            });
    } catch (error) {
        console.error('Ошибка запуска редактора:', error);
        alert('Ошибка запуска: ' + error.message);
    }
});
