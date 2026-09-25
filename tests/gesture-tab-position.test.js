const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function createGestureHandler({ gestureEnabled = false, hostPermission = true, persistedScript = false } = {}) {
  const createdTabs = [];
  const searches = [];
  const registeredScripts = new Set(persistedScript ? ["gesture-script"] : []);
  let registrationCount = 0;
  let handleMessage;
  const addListener = () => {};
  const browser = {
    storage: { local: { get: async () => ({ "gesture.enabled": gestureEnabled }), onChanged: { addListener } } },
    permissions: {
      contains: async () => hostPermission,
      onAdded: { addListener },
      onRemoved: { addListener },
    },
    scripting: {
      unregisterContentScripts: async () => { registeredScripts.clear(); },
      registerContentScripts: async scripts => {
        for (const script of scripts) {
          assert.equal(registeredScripts.has(script.id), false);
          registeredScripts.add(script.id);
          registrationCount++;
        }
      },
    },
    runtime: { onMessage: { addListener: listener => { handleMessage = listener; } } },
    tabs: { create: async properties => {
      createdTabs.push(properties);
      return { id: 42 };
    } },
    search: { query: async properties => { searches.push(properties); } },
  };
  const source = fs.readFileSync(path.join(__dirname, "../extension/bg/gestureDragDrop.js"), "utf8");
  vm.runInNewContext(source, { browser, console, URL });
  return { handleMessage, createdTabs, searches, registeredScripts, getRegistrationCount: () => registrationCount };
}

const sender = {
  tab: { id: 10, index: 2, windowId: 1, incognito: false, cookieStoreId: "firefox-default" },
};

test("dragging a link opens immediately after its source tab", async () => {
  const { handleMessage, createdTabs } = createGestureHandler();
  await handleMessage({ type: "dragstart", data: { X: 10, Y: 20 } }, sender);
  await handleMessage({ type: "link", data: { X: 40, Y: 50, data: "https://example.org/" } }, sender);
  assert.equal(createdTabs.length, 1);
  assert.equal(createdTabs[0].url, "https://example.org/");
  assert.equal(createdTabs[0].index, 3);
});

test("dragging text searches in a tab immediately after its source tab", async () => {
  const { handleMessage, createdTabs, searches } = createGestureHandler();
  await handleMessage({ type: "dragstart", data: { X: 10, Y: 20 } }, sender);
  await handleMessage({ type: "text", data: { X: 40, Y: 50, data: "search terms" } }, sender);
  assert.equal(createdTabs.length, 1);
  assert.equal(createdTabs[0].url, "about:blank");
  assert.equal(createdTabs[0].index, 3);
  assert.equal(searches.length, 1);
  assert.equal(searches[0].text, "search terms");
  assert.equal(searches[0].tabId, 42);
});

test("startup refreshes a persisted gesture script when permission remains granted", async () => {
  const { registeredScripts, getRegistrationCount } = createGestureHandler({
    gestureEnabled: true,
    persistedScript: true,
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([...registeredScripts], ["gesture-script"]);
  assert.equal(getRegistrationCount(), 1);
});

test("startup removes a persisted gesture script when host permission was revoked", async () => {
  const { registeredScripts, getRegistrationCount } = createGestureHandler({
    gestureEnabled: true,
    hostPermission: false,
    persistedScript: true,
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([...registeredScripts], []);
  assert.equal(getRegistrationCount(), 0);
});
