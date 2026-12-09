// Context menu: right click on a page, a link or a selection. The choice is handed to the popup
// through chrome.storage.session, then the popup is opened.

const MENUS = [
  { id: 'taskman', title: 'Taskman', contexts: ['page', 'link', 'selection'] },
  { id: 'new-page', parentId: 'taskman', title: 'Nouvelle tâche avec cette page', contexts: ['page', 'selection'] },
  { id: 'new-link', parentId: 'taskman', title: 'Nouvelle tâche avec ce lien', contexts: ['link'] },
  { id: 'attach-page', parentId: 'taskman', title: 'Ajouter cette page à une tâche existante…', contexts: ['page', 'selection'] },
  { id: 'attach-link', parentId: 'taskman', title: 'Ajouter ce lien à une tâche existante…', contexts: ['link'] },
];

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await chrome.contextMenus.removeAll();
  for (const m of MENUS) chrome.contextMenus.create(m);
  if (reason === 'install') chrome.runtime.openOptionsPage();
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const onLink = info.menuItemId.endsWith('-link');
  const pending = {
    at: Date.now(),
    mode: info.menuItemId.startsWith('attach') ? 'attach' : 'new',
    url: onLink ? info.linkUrl : (info.pageUrl ?? tab?.url ?? ''),
    title: onLink ? (info.selectionText || info.linkUrl) : (tab?.title ?? ''),
    selection: onLink ? '' : (info.selectionText ?? ''),
  };
  await chrome.storage.session.set({ pending });
  try {
    await chrome.action.openPopup();
  } catch {
    // Older Chrome, or no focused window: open the same page in a small window.
    await chrome.windows.create({ url: chrome.runtime.getURL('popup.html?window=1'), type: 'popup', width: 400, height: 640 });
  }
});
