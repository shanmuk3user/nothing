// The only door between the page and the desktop part.
'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (channel) => (listener) => ipcRenderer.on(channel, (_event, ...args) => listener(...args));

contextBridge.exposeInMainWorld('desktop', {
  hello: () => ipcRenderer.invoke('hello'),
  onLayout: on('layout'),
  onCursor: on('cursor'),
  onCommand: on('command'),
  onServer: on('server'),
  onApproval: on('approval'),
  ignoreMouse: (ignore) => ipcRenderer.send('ignore-mouse', ignore),
  drag: (phase, x, y) => ipcRenderer.send('drag', phase, x, y),
  walkRange: () => ipcRenderer.invoke('walk-range'),
  walkTo: (x, done) => ipcRenderer.send('walk-to', x, done),
  resize: (height) => ipcRenderer.send('resize', height),
  panel: (open) => ipcRenderer.invoke('panel', open),
  set: (patch) => ipcRenderer.invoke('set', patch),
  menu: (info) => ipcRenderer.send('menu', info),
  describe: (name, args) => ipcRenderer.invoke('describe', name, args),
  tool: (name, args) => ipcRenderer.invoke('tool', name, args),
  answer: (id, choice) => ipcRenderer.send('approval-answer', id, choice),
  stopTools: () => ipcRenderer.send('stop-tools'),
  warmSpeech: () => ipcRenderer.send('warm-speech'),
  transcribe: (wav) => ipcRenderer.invoke('transcribe', wav),
  chooseModel: (character) => ipcRenderer.invoke('choose-model', character),
  dropModel: (file, character) => ipcRenderer.invoke('drop-model', webUtils.getPathForFile(file), character),
  openLogs: () => ipcRenderer.send('open-logs'),
});
