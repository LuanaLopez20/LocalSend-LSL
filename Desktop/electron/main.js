import { app, BrowserWindow, ipcMain, shell } from "electron";
import path from "path";
import http from "http";
import fs from "fs";
import os from "os";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow;
const PORT = 4000;

const CARPETA_RECIBIDOS = path.join(os.homedir(), "Downloads", "archivos recibidos");
if (!fs.existsSync(CARPETA_RECIBIDOS)) {
  fs.mkdirSync(CARPETA_RECIBIDOS, { recursive: true });
}

const ARCHIVO_DATOS = path.join(app.getPath("userData"), "localsend_datos.json");
let ipsGuardadas = {};
let historialRecepcion = [];
let archivoListoParaDescargar = null;
const solicitudesPendientes = new Map();

// Mapa de dispositivos conectados actualmente en la red: ip -> { ip, name, lastSeen }
const dispositivosActivos = new Map();

function registrarActividadDispositivo(ip, nombreReportado) {
  if (!ip || ip === "UNKNOWN" || ip === "127.0.0.1") return;
  const existente = dispositivosActivos.get(ip);
  const nombreFinal =
    ipsGuardadas[ip] ||
    (nombreReportado && nombreReportado.trim()) ||
    existente?.name ||
    `Dispositivo (${ip})`;

  dispositivosActivos.set(ip, {
    ip,
    name: nombreFinal,
    lastSeen: Date.now(),
  });
}

function cargarDatosPersistentes() {
  try {
    if (fs.existsSync(ARCHIVO_DATOS)) {
      const raw = JSON.parse(fs.readFileSync(ARCHIVO_DATOS, "utf-8"));
      ipsGuardadas = raw.ipsGuardadas || {};
      historialRecepcion = raw.historialRecepcion || [];
    }
  } catch (e) {
    console.error("Error cargando datos:", e);
  }
}

function guardarDatosPersistentes() {
  try {
    fs.writeFileSync(
      ARCHIVO_DATOS,
      JSON.stringify({ ipsGuardadas, historialRecepcion }, null, 2)
    );
  } catch (e) {
    console.error("Error guardando datos:", e);
  }
}

function obtenerIpLocal() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === "IPv4" && !iface.internal) {
        return iface.address;
      }
    }
  }
  return "127.0.0.1";
}

function createWindow() {
  const preloadEnElectron = path.join(__dirname, "preload.js");
  const preloadEnRaiz = path.join(__dirname, "..", "preload.js");
  const preloadPath = fs.existsSync(preloadEnElectron) ? preloadEnElectron : preloadEnRaiz;

  mainWindow = new BrowserWindow({
    width: 960,
    height: 720,
    minWidth: 780,
    minHeight: 600,
    backgroundColor: "#0b1116",
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadURL("http://localhost:5173");
  }
}

const server = http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, x-file-name, x-sender-name"
  );
  res.setHeader("Access-Control-Expose-Headers", "x-file-name, Content-Length");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const clientIp =
    req.socket.remoteAddress?.replace("::ffff:", "") || "UNKNOWN";

  if (req.url === "/ping" && req.method === "GET") {
    const rawSender = req.headers["x-sender-name"] || "";
    const senderName = rawSender ? decodeURIComponent(rawSender) : "";
    registrarActividadDispositivo(clientIp, senderName);

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        status: "ONLINE",
        node: os.hostname(),
        ip: obtenerIpLocal(),
        port: PORT,
      })
    );
    return;
  }

  // Heartbeat enviado periódicamente desde el celular para aparecer como conectado en la PC
  if (req.url === "/heartbeat" && req.method === "POST") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        const { deviceName } = JSON.parse(body || "{}");
        registrarActividadDispositivo(clientIp, deviceName);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, ip: clientIp }));
      } catch {
        registrarActividadDispositivo(clientIp, "");
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      }
    });
    return;
  }

  if (req.url === "/dispositivos" && req.method === "GET") {
    const ahora = Date.now();
    const enRed = [];

    // Eliminar dispositivos que no enviaron heartbeat en los últimos 12 segundos
    for (const [ip, info] of dispositivosActivos.entries()) {
      if (ahora - info.lastSeen > 12000) {
        dispositivosActivos.delete(ip);
      } else {
        enRed.push({
          ip: info.ip,
          name: ipsGuardadas[ip] || info.name,
          conectado: true,
        });
      }
    }

    // Guardados que actualmente NO están conectados (para evitar duplicados)
    const guardados = Object.entries(ipsGuardadas)
      .filter(([ip]) => !dispositivosActivos.has(ip))
      .map(([ip, name]) => ({
        ip,
        name,
        conectado: false,
      }));

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        miIp: obtenerIpLocal(),
        hostname: os.hostname(),
        carpetaDescargas: CARPETA_RECIBIDOS,
        enRed,
        guardados,
      })
    );
    return;
  }

  if (req.url === "/historial" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(historialRecepcion));
    return;
  }

  if (req.url === "/guardar-alias" && req.method === "POST") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        const { ip, alias } = JSON.parse(body || "{}");
        if (ip && alias) {
          const ipLimpia = ip.trim();
          const aliasLimpio = alias.trim();
          ipsGuardadas[ipLimpia] = aliasLimpio;
          if (dispositivosActivos.has(ipLimpia)) {
            const actual = dispositivosActivos.get(ipLimpia);
            dispositivosActivos.set(ipLimpia, { ...actual, name: aliasLimpio });
          }
          guardarDatosPersistentes();
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      } catch {
        res.writeHead(400);
        res.end("Error JSON");
      }
    });
    return;
  }

  if (req.url === "/eliminar-guardado" && req.method === "POST") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        const { ip } = JSON.parse(body || "{}");
        if (ip) {
          delete ipsGuardadas[ip];
          dispositivosActivos.delete(ip);
          guardarDatosPersistentes();
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      } catch {
        res.writeHead(400);
        res.end("Error JSON");
      }
    });
    return;
  }

  if (req.url === "/request-upload" && req.method === "POST") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        const { senderName, fileName, fileSize } = JSON.parse(body || "{}");
        registrarActividadDispositivo(clientIp, senderName);
        const requestId = `${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 7)}`;

        if (mainWindow && !mainWindow.isDestroyed()) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.focus();
          mainWindow.webContents.send("incoming-request", {
            requestId,
            senderName: ipsGuardadas[clientIp] || senderName || clientIp,
            senderIp: clientIp,
            fileName: fileName || "archivo",
            fileSize: fileSize || 0,
          });
        }

        const timer = setTimeout(() => {
          if (solicitudesPendientes.has(requestId)) {
            solicitudesPendientes.delete(requestId);
            res.writeHead(408, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ accepted: false, reason: "TIMEOUT" }));
          }
        }, 45000);

        solicitudesPendientes.set(requestId, { res, timer });
      } catch {
        res.writeHead(400);
        res.end("JSON inválido");
      }
    });
    return;
  }

  if (req.url === "/upload" && req.method === "POST") {
    const rawName = req.headers["x-file-name"] || "archivo_recibido";
    const fileName = decodeURIComponent(rawName);
    const rawSender = req.headers["x-sender-name"] || "";
    const senderHeader = rawSender ? decodeURIComponent(rawSender) : "";
    registrarActividadDispositivo(clientIp, senderHeader);

    const totalBytes = parseInt(req.headers["content-length"] || "0", 10);
    const nombreDispositivo =
      ipsGuardadas[clientIp] || senderHeader || `Dispositivo (${clientIp})`;

    const rutaDestino = path.join(CARPETA_RECIBIDOS, fileName);
    const writeStream = fs.createWriteStream(rutaDestino);

    let recibidosBytes = 0;
    let transferenciaFallida = false;
    const inicioMs = Date.now();
    let ultimoEnvioIpcMs = 0;

    const MENSAJE_ERROR_RED =
      "No se ha podido terminar de recibir el archivo por pérdida de conexión.";

    let watchdogTimer = setTimeout(() => {
      abortarPorDesconexion(MENSAJE_ERROR_RED);
    }, 6000);

    function abortarPorDesconexion(mensajeError) {
      if (transferenciaFallida) return;
      transferenciaFallida = true;
      clearTimeout(watchdogTimer);

      req.unpipe(writeStream);
      writeStream.destroy();
      fs.unlink(rutaDestino, () => {});

      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
        mainWindow.webContents.send("transferencia-error", {
          fileName,
          mensaje: mensajeError,
        });
      }

      if (!res.writableEnded) {
        res.writeHead(499, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: mensajeError }));
      }
    }

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("progreso-carga", {
        fileName,
        senderName: nombreDispositivo,
        senderIp: clientIp,
        porcentaje: 0,
        recibidos: 0,
        total: totalBytes,
        velocidadBps: 0,
        tiempoRestanteSeg: null,
        tiempoTranscurridoSeg: 0,
        completado: false,
      });
    }

    req.on("data", (chunk) => {
      if (transferenciaFallida) return;
      recibidosBytes += chunk.length;
      registrarActividadDispositivo(clientIp, senderHeader);

      clearTimeout(watchdogTimer);
      watchdogTimer = setTimeout(() => {
        abortarPorDesconexion(MENSAJE_ERROR_RED);
      }, 6000);

      const ahora = Date.now();
      if (ahora - ultimoEnvioIpcMs >= 120) {
        ultimoEnvioIpcMs = ahora;
        const transcurridoSeg = Math.max(0.1, (ahora - inicioMs) / 1000);
        const velocidadBps = recibidosBytes / transcurridoSeg;
        const porcentaje =
          totalBytes > 0
            ? Math.min(99, Math.round((recibidosBytes / totalBytes) * 100))
            : 50;
        const bytesRestantes = Math.max(0, totalBytes - recibidosBytes);
        const tiempoRestanteSeg =
          totalBytes > 0 && velocidadBps > 0
            ? Math.ceil(bytesRestantes / velocidadBps)
            : null;

        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send("progreso-carga", {
            fileName,
            senderName: nombreDispositivo,
            senderIp: clientIp,
            porcentaje,
            recibidos: recibidosBytes,
            total: totalBytes,
            velocidadBps,
            tiempoRestanteSeg,
            tiempoTranscurridoSeg: Math.round(transcurridoSeg),
            completado: false,
          });
        }
      }
    });

    req.on("aborted", () => abortarPorDesconexion(MENSAJE_ERROR_RED));
    req.on("error", () => abortarPorDesconexion(MENSAJE_ERROR_RED));
    req.socket.on("close", () => {
      if (totalBytes > 0 && recibidosBytes < totalBytes) {
        abortarPorDesconexion(MENSAJE_ERROR_RED);
      }
    });

    req.pipe(writeStream);

    writeStream.on("finish", () => {
      clearTimeout(watchdogTimer);
      if (transferenciaFallida) return;

      if (totalBytes > 0 && recibidosBytes < totalBytes) {
        abortarPorDesconexion(MENSAJE_ERROR_RED);
        return;
      }

      const duracionTotalSeg = Math.max(
        0.1,
        (Date.now() - inicioMs) / 1000
      );
      const velocidadFinalBps = recibidosBytes / duracionTotalSeg;

      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("progreso-carga", {
          fileName,
          senderName: nombreDispositivo,
          senderIp: clientIp,
          porcentaje: 100,
          recibidos: recibidosBytes,
          total: totalBytes || recibidosBytes,
          velocidadBps: velocidadFinalBps,
          tiempoRestanteSeg: 0,
          tiempoTranscurridoSeg: Math.round(duracionTotalSeg),
          completado: true,
        });
      }

      historialRecepcion.unshift({
        archivo: fileName,
        ip: clientIp,
        dispositivo: nombreDispositivo,
        pesoBytes: recibidosBytes,
        duracionSeg: Math.max(1, Math.round(duracionTotalSeg)),
        fecha: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
      guardarDatosPersistentes();

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, fileName }));
    });

    writeStream.on("error", () => abortarPorDesconexion(MENSAJE_ERROR_RED));
    return;
  }

  if (req.url === "/preparar-archivo" && req.method === "POST") {
    const rawName = req.headers["x-file-name"] || "archivo.bin";
    const fileName = decodeURIComponent(rawName);
    const chunks = [];

    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      archivoListoParaDescargar = {
        fileName,
        buffer: Buffer.concat(chunks),
      };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    return;
  }

  if (req.url === "/descargar" && req.method === "GET") {
    const rawSender = req.headers["x-sender-name"] || "";
    const senderName = rawSender ? decodeURIComponent(rawSender) : "";
    registrarActividadDispositivo(clientIp, senderName);

    if (!archivoListoParaDescargar) {
      res.writeHead(404);
      res.end("No hay archivo preparado");
      return;
    }

    res.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "x-file-name": encodeURIComponent(archivoListoParaDescargar.fileName),
      "Content-Length": archivoListoParaDescargar.buffer.length,
    });
    res.end(archivoListoParaDescargar.buffer);
    return;
  }

  res.writeHead(404);
  res.end("Not Found");
});

ipcMain.handle("responder-solicitud", async (event, { requestId, accepted }) => {
  const pendiente = solicitudesPendientes.get(requestId);
  if (!pendiente) return false;

  clearTimeout(pendiente.timer);
  solicitudesPendientes.delete(requestId);

  if (accepted) {
    pendiente.res.writeHead(200, { "Content-Type": "application/json" });
    pendiente.res.end(JSON.stringify({ accepted: true }));
  } else {
    pendiente.res.writeHead(403, { "Content-Type": "application/json" });
    pendiente.res.end(JSON.stringify({ accepted: false }));
  }
  return true;
});

ipcMain.handle("abrir-carpeta-recibidos", async (event, nombreArchivo) => {
  if (nombreArchivo) {
    const rutaArchivo = path.join(CARPETA_RECIBIDOS, nombreArchivo);
    if (fs.existsSync(rutaArchivo)) {
      shell.showItemInFolder(rutaArchivo);
      return true;
    }
  }
  await shell.openPath(CARPETA_RECIBIDOS);
  return true;
});

app.whenReady().then(() => {
  cargarDatosPersistentes();
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Servidor LocalSend escuchando en http://0.0.0.0:${PORT}`);
  });
  createWindow();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});