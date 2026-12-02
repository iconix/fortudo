import { startApp } from '../../public/js/app.js';
import { clearLocalStorage, setupIntegrationTestEnvironment } from '../../__tests__/test-utils.js';
import { resetEventDelegation } from '../../public/js/dom-renderer.js';
import { loadConfig, loadTasks, putConfig } from '../../public/js/storage.js';

export function resetTaskRoom() {
    document.body.innerHTML = '';
    clearLocalStorage();
    resetEventDelegation();
    jest.clearAllMocks();
    loadTasks.mockReturnValue([]);
    loadConfig.mockResolvedValue(null);
    putConfig.mockResolvedValue(undefined);
}

export function setupAppWithTasks(tasks) {
    loadTasks.mockReturnValue(tasks);
    return setupIntegrationTestEnvironment(startApp);
}
