// Turn YouTube back to pre-AI.

const DEFAULTS = {
  preai_enabled: true,
  preai_hideShorts: true,       // Default ON: hide YouTube Shorts
  preai_hideLivestreams: false, // Default OFF: show livestreams
  preai_hidePlaylists: false    // Default OFF: show playlists
};

function storageGet(keys) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get(keys, (items) => {
      const err = chrome.runtime.lastError;
      if (err) reject(err);
      else resolve(items);
    });
  });
}

function storageSet(obj) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.set(obj, () => {
      const err = chrome.runtime.lastError;
      if (err) reject(err);
      else resolve();
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  storageGet(Object.keys(DEFAULTS))
    .then((cur) => {
      const toSet = {};
      for (const [k, v] of Object.entries(DEFAULTS)) {
        if (cur[k] === undefined) toSet[k] = v;
      }
      if (Object.keys(toSet).length) return storageSet(toSet);
    })
    .catch(() => {});
});
