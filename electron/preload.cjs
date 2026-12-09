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
  getTempVideoPath(defaultName) {
    return ipcRenderer.invoke('pitstop:get-temp-video-path', defaultName);
  },
  openExternalUrl(url) {
    return ipcRenderer.invoke('pitstop:open-external', url);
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
  connectYoutubeOAuth(creds) {
    return ipcRenderer.invoke('pitstop:youtube-oauth', creds);
  },
  uploadYoutubeVideo(params) {
    return ipcRenderer.invoke('pitstop:youtube-upload', params);
  },
  abortYoutubeUpload() {
    return ipcRenderer.invoke('pitstop:youtube-upload-abort');
  },
  onYoutubeUploadProgress(callback) {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('pitstop:youtube-upload-progress', handler);
    return () => ipcRenderer.removeListener('pitstop:youtube-upload-progress', handler);
  },
};

contextBridge.exposeInMainWorld('electronAPI', electronBridge);
contextBridge.exposeInMainWorld('pitstopElectron', electronBridge);
