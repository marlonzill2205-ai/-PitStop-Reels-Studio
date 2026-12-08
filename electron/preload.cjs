const { contextBridge, ipcRenderer, webUtils } = require('electron');

const electronBridge = {
  isElectron: true,
  getFilePath(file) {
    if (!file) return null;
    try {
      const resolved = webUtils.getPathForFile(file);
      if (resolved) return resolved;
    } catch {
      // fallback to legacy file.path if available
    }
    if (typeof file.path === 'string' && file.path.length > 0) {
      return file.path;
    }
    if (typeof file.localFilePath === 'string' && file.localFilePath.length > 0) {
      return file.localFilePath;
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
  exportVideoNative(config) {
    return ipcRenderer.invoke('export-video-native', config);
  },
  startFfmpegExport(config) {
    return ipcRenderer.invoke('export-video-native', config);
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
};

contextBridge.exposeInMainWorld('electronAPI', electronBridge);
contextBridge.exposeInMainWorld('pitstopElectron', electronBridge);
