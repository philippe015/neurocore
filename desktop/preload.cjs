'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('neurocoreWindowsVoice',{
  platform:'windows',
  isAvailable:()=>ipcRenderer.invoke('nc-tts-available'),
  getVoices:()=>ipcRenderer.invoke('nc-tts-voices'),
  speak:options=>ipcRenderer.invoke('nc-tts-speak',options),
  stop:()=>ipcRenderer.invoke('nc-tts-stop'),
  addListener:(event,callback)=>{
    if(event==='ttsState'&&typeof callback==='function') ipcRenderer.on('nc-tts-state',(_event,state)=>callback(state));
  }
});

contextBridge.exposeInMainWorld('neurocoreDesktopSaves',{
  saveBackup:({key,content})=>ipcRenderer.invoke('nc-save',{key,content}),
  loadBackup:({key})=>ipcRenderer.invoke('nc-load',key),
  deleteBackup:({key})=>ipcRenderer.invoke('nc-delete',key),
  saveExternalBackup:({content})=>ipcRenderer.invoke('nc-mirror',content),
  getBackupStatus:()=>ipcRenderer.invoke('nc-backup-status'),
  pickRestoreFile:()=>ipcRenderer.invoke('nc-pick-restore'),
  list:()=>ipcRenderer.invoke('nc-history-list'),
  archive:(content,kind)=>ipcRenderer.invoke('nc-history-archive',{content,kind}),
  read:id=>ipcRenderer.invoke('nc-history-read',id),
  openFolder:()=>ipcRenderer.invoke('nc-open-backups')
});
contextBridge.exposeInMainWorld('neurocoreDesktopRuntime',{
  state:()=>ipcRenderer.invoke('nc-window-state'),
  onState:callback=>{if(typeof callback==='function')ipcRenderer.on('nc-window-state',(_event,state)=>callback(state));}
});

contextBridge.exposeInMainWorld('neurocoreLocalAI',{
  models:input=>ipcRenderer.invoke('nc-ai-models',input),
  chat:input=>ipcRenderer.invoke('nc-ai-chat',input),
  cancel:()=>ipcRenderer.invoke('nc-ai-cancel')
});
