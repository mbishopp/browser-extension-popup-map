chrome.runtime.onInstalled.addListener(details => {
  chrome.contextMenus.create({ id: 'map-selection', title: 'Show “%s” on map', contexts: ['selection'] });
  if (details.reason === 'install') chrome.runtime.openOptionsPage();
});

// Fallback for addresses the hover matcher misses: select the text, right-click.
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== 'map-selection' || tab?.id == null) return;
  chrome.tabs.sendMessage(tab.id, { type: 'openMap', text: info.selectionText }).catch(() => {
    // The page was open before the extension was installed or reloaded, so it has no content script.
  });
});

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
