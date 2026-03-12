const openPanelBtn = document.getElementById("openPanelBtn");

openPanelBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "OPEN_SIDE_PANEL" }, () => {
    window.close();
  });
});
