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
