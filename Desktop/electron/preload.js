const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  onDeviceFound: (callback) => {
    ipcRenderer.on("dispositivo-encontrado", (event, device) =>
      callback(device),
    );
  },
  onUploadProgress: (callback) => {
    const listener = (event, data) => callback(data);
    ipcRenderer.on("progreso-carga", listener);
    return () => ipcRenderer.removeListener("progreso-carga", listener);
  },
  onTransferError: (callback) => {
    const listener = (event, data) => callback(data);
    ipcRenderer.on("transferencia-error", listener);
    return () => ipcRenderer.removeListener("transferencia-error", listener);
  },
  sendFile: (file, device) => {
    ipcRenderer.send("enviar-archivo", { file, device });
  },
  onIncomingRequest: (callback) => {
    const listener = (event, data) => callback(data);
    ipcRenderer.on("incoming-request", listener);
    return () => ipcRenderer.removeListener("incoming-request", listener);
  },
  responderSolicitud: (requestId, accepted) => {
    return ipcRenderer.invoke("responder-solicitud", { requestId, accepted });
  },
  abrirCarpetaRecibidos: (nombreArchivo) => {
    return ipcRenderer.invoke("abrir-carpeta-recibidos", nombreArchivo);
  },
});