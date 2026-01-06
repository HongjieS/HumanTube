function storageGet(keys) {
  return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}

function storageSet(obj) {
  return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
}

async function refreshUI() {
  const settings = await storageGet([
    "preai_enabled",
    "preai_hideShorts",
    "preai_hideLivestreams",
    "preai_hidePlaylists"
  ]);

  const enabled = settings.preai_enabled !== false;
  const hideShorts = settings.preai_hideShorts !== false;          // default true
  const hideLivestreams = settings.preai_hideLivestreams === true; // default true
  const hidePlaylists = settings.preai_hidePlaylists === true;     // default true

  document.getElementById("enabledToggle").checked = enabled;
  document.getElementById("hideShortsToggle").checked = hideShorts;
  document.getElementById("hideLivestreamsToggle").checked = hideLivestreams;
  document.getElementById("hidePlaylistsToggle").checked = hidePlaylists;

  document.getElementById("statusText").textContent = enabled ? "ON" : "OFF";
  document.getElementById("statusLine").textContent = enabled ? "Pre-AI Filter Active" : "Filter is OFF";
}

document.addEventListener("DOMContentLoaded", async () => {
  await refreshUI();

  document.getElementById("enabledToggle").addEventListener("change", async (e) => {
    await storageSet({ preai_enabled: Boolean(e.target.checked) });
    await refreshUI();
  });

  document.getElementById("hideShortsToggle").addEventListener("change", async (e) => {
    await storageSet({ preai_hideShorts: Boolean(e.target.checked) });
    await refreshUI();
  });

  document.getElementById("hideLivestreamsToggle").addEventListener("change", async (e) => {
    await storageSet({ preai_hideLivestreams: Boolean(e.target.checked) });
    await refreshUI();
  });

  document.getElementById("hidePlaylistsToggle").addEventListener("change", async (e) => {
    await storageSet({ preai_hidePlaylists: Boolean(e.target.checked) });
    await refreshUI();
  });
});
