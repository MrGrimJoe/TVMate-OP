const { contextBridge, ipcRenderer } = require('electron');

contextBridge.executeInMainWorld({
  func: (pipe) => {
    const bridge = { postMessage: pipe.send, onmessage: null };
    pipe.listen((data) => bridge.onmessage?.({ data }));
    window.tvmateNative = bridge;
  },
  args: [{
    send: (message) => ipcRenderer.send('bridge', message),
    listen: (handler) => ipcRenderer.on('bridge', (_event, data) => handler(data)),
  }],
});
