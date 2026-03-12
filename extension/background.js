const API_BASE = "http://localhost:4000";

chrome.runtime.onInstalled.addListener(async () => {
  try {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch (_error) {
    // no-op: side panel behavior can fail on unsupported surfaces
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "GET_API_BASE") {
    sendResponse({ apiBase: API_BASE });
    return true;
  }

  if (message?.type === "OPEN_SIDE_PANEL") {
    chrome.windows.getCurrent((window) => {
      chrome.sidePanel.open({ windowId: window.id });
      sendResponse({ success: true });
    });
    return true;
  }

  return false;
});
