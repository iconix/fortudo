import { COLOR_FAMILIES } from '../category-colors.js';
import {
    getTaxonomySnapshot,
    getSelectableCategoryOptions
} from '../taxonomy/taxonomy-selectors.js';
import {
    addGroup,
    updateGroup,
    archiveGroup,
    restoreGroup,
    archiveAndCreateGroupReplacement,
    deleteGroup,
    addCategory,
    updateCategory,
    cycleLinkedCategoryColor,
    archiveCategory,
    restoreCategory,
    archiveAndCreateCategoryReplacement,
    deleteCategory
} from '../taxonomy/taxonomy-mutations.js';
import { populateCategoryDropdown } from '../tasks/form-utils.js';
import { showToast } from '../toast-manager.js';

const groupEditor = { adding: false, editingKey: null };
const categoryEditor = { adding: false, editingKey: null };
const SHOW_ARCHIVED_TAXONOMY_KEY = 'fortudo-show-archived-taxonomy';
let showArchivedTaxonomy = readShowArchivedTaxonomyPreference();

export function resetTaxonomySettingsViewState() {
    groupEditor.adding = false;
    categoryEditor.adding = false;
    groupEditor.editingKey = null;
    categoryEditor.editingKey = null;
    showArchivedTaxonomy = readShowArchivedTaxonomyPreference();
}

export function renderTaxonomyManagementContent() {
    return `
        <section data-taxonomy-section="groups" class="space-y-3 text-left">
            <div class="flex items-start justify-between gap-3 text-left">
                <div class="min-w-0 text-left">
                    <h4 class="text-slate-200 font-medium text-sm">Groups</h4>
                    <p class="text-xs text-slate-400">Top-level task categories. Renaming changes the label shown on historical records.</p>
                </div>
                <button id="add-group-btn" type="button" aria-label="Add group" class="shrink-0 text-violet-300 hover:text-violet-200 focus-visible:text-violet-200 text-sm flex items-center gap-1 transition-colors">
                    <i class="fa-solid fa-plus text-xs"></i> Add
                </button>
            </div>
            <div id="groups-list" class="space-y-2">
                ${renderGroupsList()}
            </div>
            ${renderAddGroupForm()}
        </section>

        <section data-taxonomy-section="categories" class="space-y-3 text-left">
            <div class="flex items-start justify-between gap-3 text-left">
                <div class="min-w-0 text-left">
                    <h4 class="text-slate-200 font-medium text-sm">Categories</h4>
                    <p class="text-xs text-slate-400">Optional categories within a group. Renaming changes the label shown on historical records.</p>
                </div>
                <button id="add-category-btn" type="button" aria-label="Add category" class="shrink-0 text-violet-300 hover:text-violet-200 focus-visible:text-violet-200 text-sm flex items-center gap-1 transition-colors">
                    <i class="fa-solid fa-plus text-xs"></i> Add
                </button>
            </div>
            <div id="categories-list" class="space-y-5">
                ${renderCategoriesList()}
            </div>
            ${renderAddCategoryForm()}
        </section>
        ${renderArchivedVisibilityControl()}
    `;
}

export function bindTaxonomySettingsEvents(options = {}) {
    bindArchivedVisibilityControl(options);
    bindEditor('group', groupEditor, saveGroupForm, options);
    bindEditor('category', categoryEditor, saveCategoryForm, options);

    bindRecordAction('delete-group', deleteGroup, 'delete group', options);
    bindRecordAction('archive-group', archiveGroup, 'archive group', options);
    bindRecordAction('restore-group', restoreGroup, 'restore group', options);
    bindRecordAction('delete-category', deleteCategory, 'delete category', options);
    bindRecordAction('archive-category', archiveCategory, 'archive category', options);
    bindRecordAction('restore-category', restoreCategory, 'restore category', options);
    bindRecordAction(
        'regenerate-category-color',
        cycleLinkedCategoryColor,
        'regenerate category color',
        options
    );

    document.querySelectorAll('.edit-category-form').forEach((form) => {
        const mode = form.querySelector('[name="edit-category-color-mode"]');
        mode?.addEventListener('change', () => syncCategoryColorControls(form));
        syncCategoryColorControls(form);
    });
}

export function refreshTaxonomySettingsSection(options = {}) {
    const taxonomyContent = document.getElementById('taxonomy-management-content');
    if (!taxonomyContent) {
        return;
    }

    const settingsContent = document.getElementById('settings-content');
    const scrollTop = settingsContent?.scrollTop ?? 0;
    const draftState = captureTaxonomyDraftState();

    taxonomyContent.innerHTML = renderTaxonomyManagementContent();
    restoreTaxonomyDraftState(draftState);
    bindTaxonomySettingsEvents(options);

    if (settingsContent) {
        settingsContent.scrollTop = scrollTop;
    }
}

export function refreshTaskCategoryDropdownUI() {
    const categorySelect = document.getElementById('category-select');
    if (!(categorySelect instanceof HTMLSelectElement)) {
        return;
    }

    populateCategoryDropdown(categorySelect, getSelectableCategoryOptions());
    categorySelect.dispatchEvent(new Event('change'));
}

function renderGroupsList() {
    const { groups } = getTaxonomySnapshot();
    const visibleGroups = groups.filter(
        (group) => showArchivedTaxonomy || group.status === 'active'
    );
    if (visibleGroups.length === 0) {
        return `<p class="text-sm text-slate-400">${groups.length ? 'No active groups.' : 'No groups yet.'}</p>`;
    }

    return visibleGroups
        .map((group) => {
            if (groupEditor.editingKey === group.key && group.status === 'active') {
                return renderGroupEditor(group);
            }

            const colorFamilyLabel = getColorFamilyLabel(group.colorFamily);

            return `
                <div data-group-key="${escapeHtml(group.key)}" class="flex items-center justify-between gap-3 py-2 px-3 rounded-lg border border-slate-700 bg-slate-800/40 text-left">
                    <div class="flex items-center gap-3 min-w-0">
                        <span
                            data-group-color-dot
                            role="img"
                            aria-label="${escapeAttribute(colorFamilyLabel)} group color"
                            title="${escapeAttribute(colorFamilyLabel)}"
                            class="w-3 h-3 rounded-full shrink-0"
                            style="background-color: ${group.color}"
                        ></span>
                        <div class="min-w-0 text-sm text-slate-200">${escapeHtml(group.label)}</div>
                        ${renderStatusBadge(group)}
                    </div>
                    <div class="flex shrink-0 items-center gap-1">
                        ${
                            group.status === 'active'
                                ? `<button type="button" class="btn-edit-group text-slate-400 hover:text-slate-200 p-1 text-xs" data-key="${escapeHtml(group.key)}" aria-label="Edit ${escapeAttribute(group.label)} group">
                                    <i class="fa-solid fa-pen"></i>
                                </button>
                                <button type="button" class="btn-archive-group text-slate-400 hover:text-amber-300 p-1 text-xs" data-key="${escapeHtml(group.key)}" aria-label="Archive ${escapeAttribute(group.label)} group">
                                    <i class="fa-solid fa-box-archive"></i>
                                </button>`
                                : `<button type="button" class="btn-restore-group text-slate-400 hover:text-emerald-300 p-1 text-xs" data-key="${escapeHtml(group.key)}" aria-label="Restore ${escapeAttribute(group.label)} group">
                                    <i class="fa-solid fa-rotate-left"></i>
                                </button>`
                        }
                        <button type="button" class="btn-delete-group text-slate-400 hover:text-rose-400 p-1 text-xs" data-key="${escapeHtml(group.key)}" aria-label="Delete ${escapeAttribute(group.label)} group">
                            <i class="fa-solid fa-trash"></i>
                        </button>
                    </div>
                </div>
            `;
        })
        .join('');
}

function renderGroupEditor(group) {
    return `
        <form class="edit-group-form space-y-3 py-3 px-3 rounded-lg border border-slate-600 bg-slate-700/30" data-key="${escapeHtml(group.key)}">
            <div class="space-y-1">
                <label class="text-xs text-slate-400" for="edit-group-label-${escapeHtml(group.key)}">Group name</label>
                <input
                    id="edit-group-label-${escapeHtml(group.key)}"
                    type="text"
                    name="edit-group-label"
                    value="${escapeAttribute(group.label)}"
                    class="bg-slate-700 p-2 rounded-lg w-full border border-slate-600 focus:border-violet-400 focus:outline-none text-sm"
                />
            </div>
            <div class="space-y-1">
                <label class="text-xs text-slate-400" for="edit-group-family-${escapeHtml(group.key)}">Group color</label>
                <select
                    id="edit-group-family-${escapeHtml(group.key)}"
                    name="edit-group-family"
                    class="bg-slate-700 p-2 rounded-lg w-full border border-slate-600 focus:border-violet-400 focus:outline-none text-sm"
                >
                    ${renderColorFamilyOptions(group.colorFamily)}
                </select>
            </div>
            <div class="flex gap-2 pt-1">
                <button type="submit" class="bg-violet-500 hover:bg-violet-400 text-white px-3 py-1.5 rounded-lg text-sm transition-colors">Save</button>
                <button type="button" class="btn-cancel-edit-group bg-slate-600 hover:bg-slate-500 text-slate-200 px-3 py-1.5 rounded-lg text-sm transition-colors">Cancel</button>
            </div>
            <div class="border-t border-slate-600 pt-3 space-y-2">
                <p class="text-xs text-slate-400">If the meaning is changing, preserve historical records by creating a new identity.</p>
                <button type="button" class="btn-replace-group text-amber-300 hover:text-amber-200 text-sm" data-key="${escapeHtml(group.key)}">Archive and create replacement</button>
            </div>
        </form>
    `;
}

function renderAddGroupForm() {
    return `
        <form id="add-group-form" class="${groupEditor.adding ? '' : 'hidden '}space-y-3 bg-slate-700/30 rounded-lg p-3 border border-slate-600">
            <div class="space-y-1">
                <label class="text-xs text-slate-400" for="group-label">Group name</label>
                <input
                    id="group-label"
                    type="text"
                    name="group-label"
                    placeholder="Group name"
                    class="bg-slate-700 p-2 rounded-lg w-full border border-slate-600 focus:border-violet-400 focus:outline-none text-sm"
                />
            </div>
            <div class="space-y-1">
                <label class="text-xs text-slate-400" for="group-family">Group color</label>
                <select
                    id="group-family"
                    name="group-family"
                    class="bg-slate-700 p-2 rounded-lg w-full border border-slate-600 focus:border-violet-400 focus:outline-none text-sm"
                >
                    ${renderColorFamilyOptions('blue')}
                </select>
            </div>
            <div class="flex gap-2 pt-1">
                <button type="submit" class="bg-violet-500 hover:bg-violet-400 text-white px-3 py-1.5 rounded-lg text-sm transition-colors">Save</button>
                <button type="button" id="cancel-add-group" class="bg-slate-600 hover:bg-slate-500 text-slate-200 px-3 py-1.5 rounded-lg text-sm transition-colors">Cancel</button>
            </div>
        </form>
    `;
}

function renderCategoriesList() {
    const { groups, categories } = getTaxonomySnapshot();
    const visibleGroups = groups.filter(
        (group) => showArchivedTaxonomy || group.status === 'active'
    );
    const visibleCategories = categories.filter(
        (category) => showArchivedTaxonomy || category.status === 'active'
    );
    if (visibleCategories.length === 0) {
        return `<p class="text-sm text-slate-400">${categories.length ? 'No active categories.' : 'No child categories yet.'}</p>`;
    }

    return visibleGroups
        .map((group) => {
            const childCategories = visibleCategories.filter(
                (category) => category.groupKey === group.key
            );
            if (childCategories.length === 0) {
                return '';
            }

            const colorFamilyLabel = getColorFamilyLabel(group.colorFamily);

            return `
                <div data-category-group-key="${escapeHtml(group.key)}" class="space-y-2">
                    <div data-category-group-heading class="flex min-w-0 items-center gap-2 px-1 text-left">
                        <div class="flex min-w-0 items-center gap-2 text-sm font-medium text-slate-300">
                            <span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background-color: ${group.color}" aria-hidden="true"></span>
                            <span class="truncate">${escapeHtml(group.label)}</span>
                        </div>
                        <span data-category-color-default class="min-w-0 truncate text-[10px] font-normal leading-none text-slate-500">
                            ${escapeHtml(colorFamilyLabel)} tones by default
                        </span>
                    </div>
                    <div class="space-y-2">
                        ${childCategories.map((category) => renderCategoryRow(category, group)).join('')}
                    </div>
                </div>
            `;
        })
        .filter(Boolean)
        .join('');
}

function renderCategoryRow(category, group) {
    if (categoryEditor.editingKey === category.key && category.status === 'active') {
        return renderCategoryEditor(category, group);
    }

    const colorFamilyLabel = getColorFamilyLabel(group.colorFamily);
    const colorDotLabel = category.isLinkedToGroupFamily
        ? `${colorFamilyLabel} tone`
        : `Custom color ${category.color}`;
    const customColorLabel = category.isLinkedToGroupFamily
        ? ''
        : `<span data-custom-color-label class="shrink-0 text-[10px] font-normal leading-none text-slate-500">custom color</span>`;

    return `
        <div data-category-key="${escapeHtml(category.key)}" class="flex items-center justify-between gap-3 py-2 px-3 rounded-lg border border-slate-700 bg-slate-800/40 text-left">
            <div class="flex items-center gap-3 min-w-0">
                <span
                    class="category-dot w-3 h-3 rounded-full shrink-0"
                    style="background-color: ${category.color}"
                    role="img"
                    aria-label="${escapeAttribute(colorDotLabel)}"
                    title="${escapeAttribute(colorDotLabel)}"
                ></span>
                <div class="flex min-w-0 items-center gap-2">
                    <div class="truncate text-sm text-slate-200">${escapeHtml(category.label)}</div>
                    ${customColorLabel}
                    ${renderStatusBadge(category)}
                </div>
            </div>
            <div class="flex shrink-0 items-center gap-1">
                ${
                    category.status === 'active'
                        ? `${
                              category.isLinkedToGroupFamily
                                  ? `<button type="button" class="btn-regenerate-category-color text-slate-400 hover:text-violet-300 p-1 text-xs" data-key="${escapeHtml(category.key)}" aria-label="Try another ${escapeAttribute(colorFamilyLabel)} tone for ${escapeAttribute(category.label)} category" title="Try another ${escapeAttribute(colorFamilyLabel)} tone">
                                    <i class="fa-solid fa-circle-half-stroke"></i>
                                </button>`
                                  : ''
                          }
                        <button type="button" class="btn-edit-category text-slate-400 hover:text-slate-200 p-1 text-xs" data-key="${escapeHtml(category.key)}" aria-label="Edit ${escapeAttribute(category.label)} category">
                            <i class="fa-solid fa-pen"></i>
                        </button>
                        <button type="button" class="btn-archive-category text-slate-400 hover:text-amber-300 p-1 text-xs" data-key="${escapeHtml(category.key)}" aria-label="Archive ${escapeAttribute(category.label)} category">
                            <i class="fa-solid fa-box-archive"></i>
                        </button>`
                        : `<button type="button" class="btn-restore-category text-slate-400 hover:text-emerald-300 p-1 text-xs" data-key="${escapeHtml(category.key)}" aria-label="Restore ${escapeAttribute(category.label)} category">
                            <i class="fa-solid fa-rotate-left"></i>
                        </button>`
                }
                <button type="button" class="btn-delete-category text-slate-400 hover:text-rose-400 p-1 text-xs" data-key="${escapeHtml(category.key)}" aria-label="Delete ${escapeAttribute(category.label)} category">
                    <i class="fa-solid fa-trash"></i>
                </button>
            </div>
        </div>
    `;
}

function renderCategoryEditor(category, group) {
    const colorMode = category.isLinkedToGroupFamily ? 'follow' : 'custom';
    const toneLabel = getColorFamilyLabel(group.colorFamily).toLowerCase();

    return `
        <form class="edit-category-form space-y-3 py-3 px-3 rounded-lg border border-slate-600 bg-slate-700/30" data-key="${escapeHtml(category.key)}">
            <div class="space-y-1">
                <label class="text-xs text-slate-400" for="edit-category-label-${escapeHtml(category.key)}">Category name</label>
                <input
                    id="edit-category-label-${escapeHtml(category.key)}"
                    type="text"
                    name="edit-category-label"
                    value="${escapeAttribute(category.label)}"
                    class="bg-slate-700 p-2 rounded-lg w-full border border-slate-600 focus:border-violet-400 focus:outline-none text-sm"
                />
            </div>
            <div class="space-y-1">
                <label class="text-xs text-slate-400" for="edit-category-color-mode-${escapeHtml(category.key)}">Category color</label>
                <select
                    id="edit-category-color-mode-${escapeHtml(category.key)}"
                    name="edit-category-color-mode"
                    class="bg-slate-700 p-2 rounded-lg w-full border border-slate-600 focus:border-violet-400 focus:outline-none text-sm"
                >
                    <option value="follow" ${colorMode === 'follow' ? 'selected' : ''}>Inherit ${escapeHtml(toneLabel)} tones from ${escapeHtml(group.label)}</option>
                    <option value="custom" ${colorMode === 'custom' ? 'selected' : ''}>Custom color</option>
                </select>
            </div>
            <div data-custom-color-field class="space-y-1 ${colorMode === 'custom' ? '' : 'hidden'}">
                <label class="text-xs text-slate-400" for="edit-category-color-${escapeHtml(category.key)}">Custom color</label>
                <input
                    id="edit-category-color-${escapeHtml(category.key)}"
                    type="color"
                    name="edit-category-color"
                    value="${category.color}"
                    ${colorMode === 'custom' ? '' : 'disabled'}
                    class="h-10 w-full rounded cursor-pointer bg-transparent border border-slate-600"
                />
            </div>
            <div class="flex gap-2 pt-1">
                <button type="submit" class="bg-violet-500 hover:bg-violet-400 text-white px-3 py-1.5 rounded-lg text-sm transition-colors">Save</button>
                <button type="button" class="btn-cancel-edit-category bg-slate-600 hover:bg-slate-500 text-slate-200 px-3 py-1.5 rounded-lg text-sm transition-colors">Cancel</button>
            </div>
            <div class="border-t border-slate-600 pt-3 space-y-2">
                <p class="text-xs text-slate-400">If the meaning is changing, preserve historical records by creating a new identity.</p>
                <button type="button" class="btn-replace-category text-amber-300 hover:text-amber-200 text-sm" data-key="${escapeHtml(category.key)}">Archive and create replacement</button>
            </div>
        </form>
    `;
}

function renderAddCategoryForm() {
    const { groups } = getTaxonomySnapshot();

    return `
        <form id="add-category-form" class="${categoryEditor.adding ? '' : 'hidden '}bg-slate-700/30 rounded-lg p-3 border border-slate-600">
            <div class="flex flex-wrap items-center gap-2">
                <select
                    id="parent-group"
                    name="parent-group"
                    aria-label="Parent group"
                    class="bg-slate-700 p-2 rounded-lg min-w-[9rem] flex-1 border border-slate-600 focus:border-violet-400 focus:outline-none text-sm"
                >
                    <option value="">Group</option>
                    ${groups
                        .filter((group) => group.status === 'active')
                        .map(
                            (group) =>
                                `<option value="${escapeHtml(group.key)}">${escapeHtml(group.label)}</option>`
                        )
                        .join('')}
                </select>
                <span
                    data-category-path-separator
                    class="text-slate-400 sm:text-slate-500 text-lg leading-none shrink-0"
                    aria-hidden="true"
                >/</span>
                <input
                    id="category-label"
                    type="text"
                    name="category-label"
                    aria-label="Category name"
                    placeholder="Category name"
                    class="bg-slate-700 p-2 rounded-lg min-w-[11rem] flex-[2] border border-slate-600 focus:border-violet-400 focus:outline-none text-sm"
                />
                <button type="submit" class="bg-violet-500 hover:bg-violet-400 text-white px-3 py-2 rounded-lg text-sm transition-colors">Save</button>
                <button type="button" id="cancel-add-category" class="bg-slate-600 hover:bg-slate-500 text-slate-200 px-3 py-2 rounded-lg text-sm transition-colors">Cancel</button>
            </div>
        </form>
    `;
}

function renderColorFamilyOptions(selectedFamily) {
    return Object.keys(COLOR_FAMILIES)
        .map((familyName) => {
            const selected = familyName === selectedFamily ? 'selected' : '';
            return `<option value="${familyName}" ${selected}>${getColorFamilyLabel(familyName)}</option>`;
        })
        .join('');
}

function getColorFamilyLabel(familyName) {
    const labels = {
        amber: 'Orange',
        rose: 'Red',
        violet: 'Purple'
    };
    return labels[familyName] || titleCase(familyName);
}

function renderStatusBadge(record) {
    if (record.status !== 'archived') {
        return '';
    }
    return '<span class="shrink-0 rounded bg-slate-700 px-1.5 py-0.5 text-[10px] text-slate-400">Archived</span>';
}

function renderArchivedVisibilityControl() {
    const { groups, categories } = getTaxonomySnapshot();
    const hasArchivedTaxonomy = [...groups, ...categories].some(
        (record) => record.status === 'archived'
    );
    if (!hasArchivedTaxonomy) {
        return '';
    }

    return `
        <label class="flex items-center gap-2 text-sm text-slate-300 text-left">
            <input id="show-archived-taxonomy" type="checkbox" ${showArchivedTaxonomy ? 'checked' : ''} class="accent-violet-500" />
            Show archived
        </label>
    `;
}

function bindArchivedVisibilityControl(options) {
    const toggle = document.getElementById('show-archived-taxonomy');
    if (!toggle) {
        return;
    }

    toggle.addEventListener('change', () => {
        showArchivedTaxonomy = toggle.checked;
        writeShowArchivedTaxonomyPreference(showArchivedTaxonomy);
        refreshTaxonomySettingsSection(options);
    });
}

function bindRecordAction(action, mutate, description, options) {
    document.querySelectorAll(`.btn-${action}`).forEach((button) => {
        button.addEventListener('click', () => {
            const key = button.dataset.key;
            if (key) return applyAndRefresh(() => mutate(key), description, options);
        });
    });
}

function bindEditor(kind, state, saveForm, options) {
    function showEditor(adding, editingKey = null) {
        state.adding = adding;
        state.editingKey = editingKey;
        refreshTaxonomySettingsSection(options);
    }

    document
        .getElementById(`add-${kind}-btn`)
        ?.addEventListener('click', () => showEditor(!state.adding));
    document
        .getElementById(`cancel-add-${kind}`)
        ?.addEventListener('click', () => showEditor(false));
    document.querySelectorAll(`.btn-edit-${kind}`).forEach((button) => {
        button.addEventListener('click', () => showEditor(false, button.dataset.key || null));
    });
    document.querySelectorAll(`.btn-cancel-edit-${kind}`).forEach((button) => {
        button.addEventListener('click', () => showEditor(false));
    });

    function submit(form, action, key) {
        if (action === 'update' && !key) return;
        const data = new FormData(form);
        const prefix = action === 'add' ? '' : 'edit-';
        const label = data.get(`${prefix}${kind}-label`)?.toString().trim();
        if (!label || (action === 'replace' && !key)) {
            showToast(`${titleCase(kind)} name is required`, { theme: 'rose' });
            return;
        }
        return applyAndRefresh(
            async () => {
                await saveForm(action, key, label, data);
                if (action === 'add') state.adding = false;
                else state.editingKey = null;
            },
            `${action} ${kind}`,
            options
        );
    }

    const addForm = document.getElementById(`add-${kind}-form`);
    addForm?.addEventListener('submit', (event) => {
        event.preventDefault();
        return submit(addForm, 'add');
    });
    document.querySelectorAll(`.edit-${kind}-form`).forEach((form) => {
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            return submit(form, 'update', form.dataset.key);
        });
        const replace = form.querySelector(`.btn-replace-${kind}`);
        replace?.addEventListener('click', () => submit(form, 'replace', replace.dataset.key));
    });
}

function saveGroupForm(action, key, label, data) {
    const field = action === 'add' ? 'group-family' : 'edit-group-family';
    const values = { label, colorFamily: data.get(field)?.toString() || 'blue' };
    if (action === 'add') return addGroup(values);
    if (action === 'replace') return archiveAndCreateGroupReplacement(key, values);
    return updateGroup(key, values);
}

function saveCategoryForm(action, key, label, data) {
    if (action === 'add') {
        const groupKey = data.get('parent-group')?.toString().trim();
        if (!groupKey) throw new Error('Parent group is required');
        return addCategory({ groupKey, label });
    }

    const mode = data.get('edit-category-color-mode') || 'follow';
    const color = data.get('edit-category-color');
    if (action === 'replace') {
        return archiveAndCreateCategoryReplacement(key, {
            label,
            color: mode === 'custom' ? color : null
        });
    }
    return updateCategory(
        key,
        mode === 'follow' ? { label, linkToGroupFamily: true } : { label, color }
    );
}

function syncCategoryColorControls(form) {
    const colorMode = form.querySelector('[name="edit-category-color-mode"]')?.value;
    const customColorField = form.querySelector('[data-custom-color-field]');
    const customColorInput = form.querySelector('[name="edit-category-color"]');
    const usesCustomColor = colorMode === 'custom';

    customColorField?.classList.toggle('hidden', !usesCustomColor);
    if (customColorInput) {
        customColorInput.disabled = !usesCustomColor;
    }
}

async function applyAndRefresh(mutate, description, options) {
    try {
        await mutate();
        refreshTaxonomySettingsSection(options);
        options.onTaxonomyChanged?.();
    } catch (error) {
        showToast(error.message || `Failed to ${description}`, { theme: 'rose' });
    }
}

function captureTaxonomyDraftState() {
    return {
        groupAdd: captureFormDraftState('add-group-form', ['group-label', 'group-family']),
        categoryAdd: captureFormDraftState('add-category-form', ['category-label', 'parent-group']),
        groupEdit: captureFormDraftState(
            `.edit-group-form[data-key="${groupEditor.editingKey}"]`,
            ['edit-group-label', 'edit-group-family'],
            true
        ),
        categoryEdit: captureFormDraftState(
            `.edit-category-form[data-key="${categoryEditor.editingKey}"]`,
            ['edit-category-label', 'edit-category-color-mode', 'edit-category-color'],
            true
        )
    };
}

function captureFormDraftState(formSelector, fieldNames, useQuerySelector = false) {
    const form = useQuerySelector
        ? document.querySelector(formSelector)
        : document.getElementById(formSelector);
    if (!form) {
        return null;
    }

    return fieldNames.reduce(
        (state, fieldName) => {
            const field = form.querySelector(`[name="${fieldName}"]`);
            state.values[fieldName] = field ? field.value : '';
            return state;
        },
        {
            isVisible: !form.classList.contains('hidden'),
            values: {}
        }
    );
}

function restoreTaxonomyDraftState(draftState) {
    restoreFormDraftState(
        'add-group-form',
        draftState.groupAdd,
        groupEditor.adding && !groupEditor.editingKey
    );
    restoreFormDraftState(
        'add-category-form',
        draftState.categoryAdd,
        categoryEditor.adding && !categoryEditor.editingKey
    );
    restoreFormDraftState(
        `.edit-group-form[data-key="${groupEditor.editingKey}"]`,
        draftState.groupEdit,
        !!groupEditor.editingKey,
        true
    );
    restoreFormDraftState(
        `.edit-category-form[data-key="${categoryEditor.editingKey}"]`,
        draftState.categoryEdit,
        !!categoryEditor.editingKey,
        true
    );
}

function restoreFormDraftState(formSelector, draftState, shouldRestore, useQuerySelector = false) {
    if (!draftState || !shouldRestore) {
        return;
    }

    const form = useQuerySelector
        ? document.querySelector(formSelector)
        : document.getElementById(formSelector);
    if (!form) {
        return;
    }

    Object.entries(draftState.values).forEach(([fieldName, value]) => {
        const field = form.querySelector(`[name="${fieldName}"]`);
        if (!field) {
            return;
        }

        if (field instanceof HTMLSelectElement) {
            if (Array.from(field.options).some((option) => option.value === value)) {
                field.value = value;
            }
            return;
        }

        field.value = value;
    });
}

function titleCase(value) {
    return value.charAt(0).toUpperCase() + value.slice(1);
}

function readShowArchivedTaxonomyPreference() {
    try {
        return globalThis.localStorage?.getItem(SHOW_ARCHIVED_TAXONOMY_KEY) === 'true';
    } catch {
        return false;
    }
}

function writeShowArchivedTaxonomyPreference(value) {
    try {
        globalThis.localStorage?.setItem(SHOW_ARCHIVED_TAXONOMY_KEY, String(value));
    } catch {
        // The view preference is optional when storage is unavailable.
    }
}

function escapeHtml(value) {
    return String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function escapeAttribute(value) {
    return escapeHtml(value);
}
