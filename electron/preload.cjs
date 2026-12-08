const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('pitstopElectron', {
  isElectron: true,
  getFilePath(file) {
    if (!file) return null;
    try {
      const p = webUtils.getPathForFile(file);
      if (p) return p;
    } catch {
      // ignore and try legacy fallback
    }
    if (typeof file.path === 'string' && file.path.length > 0) {
      return file.path;
    }
    return null;
  },
  checkFfmpegReady() {
    return ipcRenderer.invoke('pitstop:check-ffmpeg');
  },
  chooseSaveVideoPath(defaultName) {
    return ipcRenderer.invoke('pitstop:choose-save-video', defaultName);
  },
  probeVideoInfo(filePath) {
    return ipcRenderer.invoke('pitstop:probe-video', filePath);
  },
  startFfmpegExport(config) {
    return ipcRenderer.invoke('pitstop:ffmpeg-start', config);
  },
  writeFfmpegFrame(rgbaBytes) {
    return ipcRenderer.invoke('pitstop:ffmpeg-frame', rgbaBytes);
  },
  finishFfmpegExport() {
    return ipcRenderer.invoke('pitstop:ffmpeg-finish');
  },
  abortFfmpegExport() {
    return ipcRenderer.invoke('pitstop:ffmpeg-abort');
  },
});
