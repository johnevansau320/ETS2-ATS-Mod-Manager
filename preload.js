const { contextBridge, ipcRenderer } = require('electron');
const call = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('api', {
  games: call('games'), profiles: call('profiles'), mods: call('mods'),
  loadProfile: call('load-profile'), saveProfile: call('save-profile'),
  folders: call('folders'), addFolder: call('add-folder'), removeFolder: call('remove-folder'),
  gameVersion: call('game-version'), findUpdate: call('find-update'),
  backup: call('backup'), launch: call('launch'), reveal: call('reveal'), deleteMods: call('delete-mods'),
  checkOrder: call('check-order'), orderRules: call('order-rules'), setOrderRules: call('set-order-rules'),
  onCheckProgress: (cb) => { ipcRenderer.removeAllListeners('check-progress'); ipcRenderer.on('check-progress', (_e, p) => cb(p)); },
});
