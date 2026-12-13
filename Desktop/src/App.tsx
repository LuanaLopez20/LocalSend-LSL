import { useState, useEffect } from "react";

interface Disp {
  name: string;
  ip: string;
  conectado?: boolean;
}
interface Historial {
  archivo: string;
  ip: string;
  dispositivo: string;
  fecha: string;
  pesoBytes?: number;
  duracionSeg?: number;
}
interface SolicitudEntrante {
  requestId: string;
  senderName: string;
  senderIp: string;
  fileName: string;
  fileSize: number;
}
interface ProgresoTransferencia {
  fileName: string;
  senderName?: string;
  senderIp?: string;
  porcentaje: number;
  recibidos?: number;
  total?: number;
  velocidadBps?: number;
  tiempoRestanteSeg?: number | null;
  tiempoTranscurridoSeg?: number;
  completado: boolean;
  tipo?: "recepcion" | "preparacion";
}

declare global {
  interface Window {
    electronAPI?: {
      onIncomingRequest?: (
        cb: (data: SolicitudEntrante) => void
      ) => () => void;
      onUploadProgress?: (
        cb: (data: ProgresoTransferencia) => void
      ) => () => void;
      onTransferError?: (
        cb: (data: { fileName: string; mensaje: string }) => void
      ) => () => void;
      responderSolicitud?: (
        requestId: string,
        accepted: boolean
      ) => Promise<boolean>;
      abrirCarpetaRecibidos?: (nombreArchivo?: string) => Promise<boolean>;
    };
  }
}

export default function App() {
  const [vistaActiva, setVistaActiva] = useState<
    "todo" | "enviar" | "dispositivos" | "historial"
  >("todo");
  const [status, setStatus] = useState("Conexión estable con la red local");
  const [miIp, setMiIp] = useState("Detectando...");
  const [hostname, setHostname] = useState("DESKTOP-PC");
  const [carpetaDescargas, setCarpetaDescargas] = useState(
    "~/Downloads/archivos recibidos"
  );

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [arrastrando, setArrastrando] = useState(false);

  const [dispositivosRed, setDispositivosRed] = useState<Disp[]>([]);
  const [dispositivosGuardados, setDispositivosGuardados] = useState<Disp[]>([]);
  const [historial, setHistorial] = useState<Historial[]>([]);

  const [ipManual, setIpManual] = useState("");
  const [aliasManual, setAliasManual] = useState("");
  const [editandoIp, setEditandoIp] = useState<string | null>(null);
  const [nuevoAlias, setNuevoAlias] = useState("");

  const [solicitudEntrante, setSolicitudEntrante] =
    useState<SolicitudEntrante | null>(null);
  const [progreso, setProgreso] = useState<ProgresoTransferencia | null>(null);
  const [errorRed, setErrorRed] = useState<string | null>(null);

  const cargarDatos = async () => {
    try {
      const resDisp = await fetch("http://localhost:4000/dispositivos");
      if (resDisp.ok) {
        const data = await resDisp.json();
        if (data.miIp) setMiIp(data.miIp);
        if (data.hostname) setHostname(data.hostname);
        if (data.carpetaDescargas) setCarpetaDescargas(data.carpetaDescargas);
        setDispositivosRed(data.enRed || []);
        setDispositivosGuardados(data.guardados || []);
      }
      const resHist = await fetch("http://localhost:4000/historial");
      if (resHist.ok) {
        setHistorial(await resHist.json());
      }
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    cargarDatos();
    const interval = setInterval(cargarDatos, 2000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const handleOffline = () => {
      const msg =
        "No se ha podido terminar de recibir el archivo por pérdida de conexión.";
      setProgreso(null);
      setErrorRed(msg);
      setStatus("Sin conexión Wi-Fi");
    };
    const handleOnline = () => {
      setStatus("Conexión estable con la red local");
      cargarDatos();
    };
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  useEffect(() => {
    if (!window.electronAPI?.onIncomingRequest) return;
    const unsubscribe = window.electronAPI.onIncomingRequest((data) => {
      setErrorRed(null);
      setSolicitudEntrante(data);
      setStatus(`Solicitud entrante de ${data.senderName}`);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!window.electronAPI?.onUploadProgress) return;
    let respaldoTimer: ReturnType<typeof setTimeout> | null = null;

    const unsubscribe = window.electronAPI.onUploadProgress((data) => {
      if (respaldoTimer) clearTimeout(respaldoTimer);
      setErrorRed(null);

      setProgreso((prev) => ({
        ...data,
        total: data.total || prev?.total || 0,
        tipo: "recepcion",
      }));

      if (data.completado) {
        setStatus(`Archivo recibido: ${data.fileName}`);
        cargarDatos();
      } else {
        setStatus(`Recibiendo ${data.fileName} (${data.porcentaje}%)`);
        respaldoTimer = setTimeout(() => {
          const msg =
            "No se ha podido terminar de recibir el archivo por pérdida de conexión.";
          setProgreso(null);
          setErrorRed(msg);
          setStatus("Error: pérdida de conexión");
        }, 6500);
      }
    });

    return () => {
      if (respaldoTimer) clearTimeout(respaldoTimer);
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!window.electronAPI?.onTransferError) return;
    const unsubscribe = window.electronAPI.onTransferError((data) => {
      setProgreso(null);
      setErrorRed(data.mensaje);
      setStatus("Error: pérdida de conexión");
    });
    return unsubscribe;
  }, []);

  const manejarDecision = async (aceptar: boolean) => {
    if (!solicitudEntrante || !window.electronAPI?.responderSolicitud) return;
    const req = solicitudEntrante;
    setSolicitudEntrante(null);
    setErrorRed(null);

    await window.electronAPI.responderSolicitud(req.requestId, aceptar);
    if (aceptar) {
      setProgreso({
        fileName: req.fileName,
        senderName: req.senderName,
        senderIp: req.senderIp,
        porcentaje: 0,
        recibidos: 0,
        total: req.fileSize,
        velocidadBps: 0,
        tiempoRestanteSeg: null,
        tiempoTranscurridoSeg: 0,
        completado: false,
        tipo: "recepcion",
      });
      setStatus(`Recibiendo "${req.fileName}" desde ${req.senderName}`);
    } else {
      setStatus(`Transmisión rechazada (${req.senderName})`);
    }
  };

  const formatearBytes = (bytes?: number) => {
    if (bytes === undefined || bytes === null || bytes === 0) return "0 B";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024)
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  };

  const formatearTiempo = (segundos?: number | null) => {
    if (segundos === undefined || segundos === null) return "Calculando...";
    if (segundos <= 0) return "0 s";
    if (segundos < 60) return `${segundos} s`;
    const mins = Math.floor(segundos / 60);
    const segs = segundos % 60;
    return `${mins} m ${segs} s`;
  };

  const guardarAlias = async (ip: string, alias: string) => {
    if (!ip.trim()) return;
    const nombreFinal = alias.trim() || `Dispositivo (${ip.trim()})`;
    try {
      const res = await fetch("http://localhost:4000/guardar-alias", {
        method: "POST",
        body: JSON.stringify({ ip: ip.trim(), alias: nombreFinal }),
        headers: { "Content-Type": "application/json" },
      });
      if (res.ok) {
        setEditandoIp(null);
        setNuevoAlias("");
        setIpManual("");
        setAliasManual("");
        setStatus(`Dispositivo registrado: ${nombreFinal}`);
        cargarDatos();
      }
    } catch {
      setStatus("Error al guardar dispositivo");
    }
  };

  const eliminarGuardado = async (ip: string) => {
    try {
      await fetch("http://localhost:4000/eliminar-guardado", {
        method: "POST",
        body: JSON.stringify({ ip }),
        headers: { "Content-Type": "application/json" },
      });
      cargarDatos();
    } catch (e) {
      console.error(e);
    }
  };

  const seleccionarArchivo = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setSelectedFile(file);
      setErrorRed(null);
      setStatus(`Archivo listo: ${file.name} (${formatearBytes(file.size)})`);
    }
  };

  const manejarDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setArrastrando(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      setSelectedFile(file);
      setErrorRed(null);
      setStatus(`Archivo listo: ${file.name} (${formatearBytes(file.size)})`);
    }
  };

  const prepararArchivo = () => {
    if (!selectedFile) return;
    const inicioMs = Date.now();
    setErrorRed(null);
    setStatus("Preparando archivo en red...");
    setProgreso({
      fileName: selectedFile.name,
      porcentaje: 0,
      recibidos: 0,
      total: selectedFile.size,
      velocidadBps: 0,
      tiempoRestanteSeg: null,
      tiempoTranscurridoSeg: 0,
      completado: false,
      tipo: "preparacion",
    });

    const xhr = new XMLHttpRequest();
    xhr.open("POST", "http://localhost:4000/preparar-archivo", true);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.setRequestHeader("x-file-name", encodeURIComponent(selectedFile.name));

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const transcurridoSeg = Math.max(0.1, (Date.now() - inicioMs) / 1000);
        const velocidadBps = event.loaded / transcurridoSeg;
        const restantes = Math.max(0, event.total - event.loaded);
        const eta = velocidadBps > 0 ? Math.ceil(restantes / velocidadBps) : null;
        const pct = Math.round((event.loaded / event.total) * 100);

        setProgreso({
          fileName: selectedFile.name,
          porcentaje: pct,
          recibidos: event.loaded,
          total: event.total,
          velocidadBps,
          tiempoRestanteSeg: eta,
          tiempoTranscurridoSeg: Math.round(transcurridoSeg),
          completado: pct === 100,
          tipo: "preparacion",
        });
      }
    };

    xhr.onload = () => {
      if (xhr.status === 200) {
        const duracionSeg = Math.max(
          1,
          Math.round((Date.now() - inicioMs) / 1000)
        );
        setProgreso({
          fileName: selectedFile.name,
          porcentaje: 100,
          recibidos: selectedFile.size,
          total: selectedFile.size,
          velocidadBps: selectedFile.size / duracionSeg,
          tiempoRestanteSeg: 0,
          tiempoTranscurridoSeg: duracionSeg,
          completado: true,
          tipo: "preparacion",
        });
        setStatus("Archivo habilitado para descarga desde el celular");
      } else {
        setProgreso(null);
        setErrorRed(
          "No se ha podido terminar de recibir el archivo por pérdida de conexión."
        );
      }
    };

    xhr.onerror = () => {
      setProgreso(null);
      setErrorRed(
        "No se ha podido terminar de recibir el archivo por pérdida de conexión."
      );
    };
    xhr.send(selectedFile);
  };

  const abrirCarpeta = (archivo?: string) => {
    if (window.electronAPI?.abrirCarpetaRecibidos) {
      window.electronAPI.abrirCarpetaRecibidos(archivo);
    }
  };

  const todosLosDispositivos = [...dispositivosRed, ...dispositivosGuardados];

  return (
    <div style={styles.appShell}>
      {/* MODAL DE SOLICITUD ENTRANTE */}
      {solicitudEntrante && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalBox}>
            <div style={styles.modalBadge}>SOLICITUD DE TRANSFERENCIA</div>
            <h2 style={styles.modalTitle}>
              <span style={{ color: "#34d399" }}>
                {solicitudEntrante.senderName}
              </span>{" "}
              quiere enviarte un archivo
            </h2>
            <div style={styles.modalFileBox}>
              <div style={styles.modalFileName}>
                {solicitudEntrante.fileName}
              </div>
              <div style={styles.modalFileMeta}>
                Origen: {solicitudEntrante.senderIp}
                {solicitudEntrante.fileSize > 0
                  ? ` • Tamaño: ${formatearBytes(solicitudEntrante.fileSize)}`
                  : ""}
              </div>
            </div>
            <div style={styles.modalActions}>
              <button
                style={styles.btnModalReject}
                onClick={() => manejarDecision(false)}
              >
                Rechazar
              </button>
              <button
                style={styles.btnModalAccept}
                onClick={() => manejarDecision(true)}
              >
                Aceptar archivo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE PÉRDIDA DE CONEXIÓN */}
      {errorRed && (
        <div style={styles.modalOverlay}>
          <div
            style={{
              ...styles.modalBox,
              borderColor: "#f87171",
              boxShadow: "0 20px 45px rgba(248, 113, 113, 0.25)",
            }}
          >
            <div style={{ ...styles.modalBadge, color: "#f87171" }}>
              CONEXIÓN PERDIDA
            </div>
            <h2 style={styles.modalTitle}>Transferencia interrumpida</h2>
            <div
              style={{
                ...styles.modalFileBox,
                borderColor: "#7f1d1d",
                backgroundColor: "#1f0d10",
              }}
            >
              <div
                style={{
                  color: "#fecaca",
                  fontSize: "13px",
                  lineHeight: "20px",
                }}
              >
                {errorRed}
              </div>
            </div>
            <div style={styles.modalActions}>
              <button
                style={styles.btnModalReject}
                onClick={() => setErrorRed(null)}
              >
                Aceptar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* HEADER SUPERIOR */}
      <header style={styles.topHeader}>
        <div style={styles.brandRow}>
          <div style={styles.logoCircle}>
            <div style={styles.logoInnerDot} />
          </div>
          <span style={styles.brandTitle}>
            LocalSend<span style={{ color: "#34d399" }}>_LSL</span>
          </span>
        </div>

        <div style={styles.nodePill}>
          <span style={styles.greenDot} />
          <span style={{ color: "#34d399", fontWeight: 700 }}>NODO ACTIVO</span>
          <span style={styles.pillSeparator}>•</span>
          <span>{hostname}</span>
          <span style={styles.pillSeparator}>•</span>
          <span style={{ color: "#e2e8f0" }}>IP: {miIp}:4000</span>
        </div>
      </header>

      {/* BARRA DE NAVEGACIÓN / VISTAS */}
      <nav style={styles.navBar}>
        <button
          style={{
            ...styles.navTab,
            ...(vistaActiva === "todo" ? styles.navTabActive : {}),
          }}
          onClick={() => setVistaActiva("todo")}
        >
          Panel General
        </button>
        <button
          style={{
            ...styles.navTab,
            ...(vistaActiva === "enviar" ? styles.navTabActive : {}),
          }}
          onClick={() => setVistaActiva("enviar")}
        >
          Enviar
        </button>
        <button
          style={{
            ...styles.navTab,
            ...(vistaActiva === "dispositivos" ? styles.navTabActive : {}),
          }}
          onClick={() => setVistaActiva("dispositivos")}
        >
          Dispositivos{" "}
          <span
            style={{
              ...styles.countBadge,
              backgroundColor:
                dispositivosRed.length > 0 ? "#14533e" : "#263340",
              color: dispositivosRed.length > 0 ? "#6ee7b7" : "#cbd5e1",
            }}
          >
            {dispositivosRed.length} online
          </span>
        </button>
        <button
          style={{
            ...styles.navTab,
            ...(vistaActiva === "historial" ? styles.navTabActive : {}),
          }}
          onClick={() => setVistaActiva("historial")}
        >
          Historial <span style={styles.countBadge}>{historial.length}</span>
        </button>
      </nav>

      {/* CONTENIDO PRINCIPAL */}
      <main style={styles.mainScroll}>
        {/* TARJETA DE TRANSFERENCIA ACTIVA / COMPLETADA */}
        {progreso && (
          <section style={styles.transferCard}>
            <div style={styles.transferTopBanner}>
              <span>
                {progreso.completado
                  ? "✓ TRANSFERENCIA COMPLETADA"
                  : progreso.tipo === "preparacion"
                  ? "▲ PREPARANDO PAQUETE DE SALIDA"
                  : "▼ RECIBIENDO ARCHIVO"}{" "}
                {progreso.senderName && (
                  <span style={{ color: "#a7f3d0", fontWeight: 400 }}>
                    • Desde: {progreso.senderName} ({progreso.senderIp})
                  </span>
                )}
              </span>
              {progreso.completado && (
                <button
                  style={styles.closeTransferBtn}
                  onClick={() => setProgreso(null)}
                >
                  Cerrar
                </button>
              )}
            </div>

            <div style={styles.transferBody}>
              <div style={styles.transferFileRow}>
                <div style={styles.fileIconBox}>FILE</div>
                <div>
                  <div style={styles.transferFileName}>{progreso.fileName}</div>
                  <div style={styles.transferFileSub}>
                    {progreso.porcentaje}% •{" "}
                    {formatearBytes(progreso.recibidos)}
                    {progreso.total
                      ? ` / ${formatearBytes(progreso.total)}`
                      : ""}
                  </div>
                </div>
              </div>

              <div style={styles.progressWrapper}>
                <div style={styles.progressTrack}>
                  <div
                    style={{
                      ...styles.progressFill,
                      width: `${progreso.porcentaje}%`,
                    }}
                  />
                </div>
                <div
                  style={{
                    ...styles.progressFloatingPill,
                    left: `calc(${Math.min(
                      96,
                      Math.max(4, progreso.porcentaje)
                    )}% - 22px)`,
                  }}
                >
                  {progreso.porcentaje}%
                </div>
              </div>

              <div style={styles.transferMetricsRow}>
                <span>
                  Velocidad:{" "}
                  <strong style={{ color: "#e2e8f0" }}>
                    {progreso.velocidadBps
                      ? `${formatearBytes(progreso.velocidadBps)}/s`
                      : "--"}
                  </strong>
                </span>
                <span>•</span>
                <span>
                  {progreso.completado ? (
                    <>
                      Tiempo total:{" "}
                      <strong style={{ color: "#e2e8f0" }}>
                        {formatearTiempo(progreso.tiempoTranscurridoSeg)}
                      </strong>
                    </>
                  ) : (
                    <>
                      Tiempo restante:{" "}
                      <strong style={{ color: "#e2e8f0" }}>
                        {formatearTiempo(progreso.tiempoRestanteSeg)}
                      </strong>
                    </>
                  )}
                </span>
                <span>•</span>
                <span>
                  Transcurrido:{" "}
                  <strong style={{ color: "#e2e8f0" }}>
                    {formatearTiempo(progreso.tiempoTranscurridoSeg)}
                  </strong>
                </span>
              </div>
            </div>
          </section>
        )}

        {/* GRILLA DE 2 COLUMNAS: PREPARAR ENVÍO + DISPOSITIVOS */}
        {(vistaActiva === "todo" ||
          vistaActiva === "enviar" ||
          vistaActiva === "dispositivos") && (
          <div
            style={{
              ...styles.twoColumnGrid,
              gridTemplateColumns: vistaActiva === "todo" ? "1fr 1fr" : "1fr",
            }}
          >
            {/* COLUMNA IZQUIERDA: PREPARAR ENVÍO DESDE PC */}
            {(vistaActiva === "todo" || vistaActiva === "enviar") && (
              <section style={styles.panelCard}>
                <h2 style={styles.panelTitle}>// PREPARAR ENVÍO DESDE PC</h2>

                <label
                  style={{
                    ...styles.dropZone,
                    ...(arrastrando ? styles.dropZoneActive : {}),
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setArrastrando(true);
                  }}
                  onDragLeave={() => setArrastrando(false)}
                  onDrop={manejarDrop}
                >
                  <div style={styles.dropIcon}>⇧</div>
                  <div style={styles.dropMainText}>
                    Arrastra y suelta archivos aquí
                  </div>
                  <div style={styles.dropSubText}>
                    o haz clic para explorar en tu PC
                  </div>
                  <input
                    type="file"
                    style={{ display: "none" }}
                    onChange={seleccionarArchivo}
                  />
                </label>

                {selectedFile && (
                  <div style={styles.selectedFilePill}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "10px",
                        overflow: "hidden",
                      }}
                    >
                      <span style={styles.smallDocIcon}>DOC</span>
                      <div style={{ overflow: "hidden" }}>
                        <div style={styles.selectedFileName}>
                          {selectedFile.name}
                        </div>
                        <div style={styles.selectedFileSize}>
                          {formatearBytes(selectedFile.size)}
                        </div>
                      </div>
                    </div>
                    <button
                      style={styles.trashBtn}
                      onClick={() => setSelectedFile(null)}
                      title="Quitar archivo"
                    >
                      ✕
                    </button>
                  </div>
                )}

                <button
                  style={{
                    ...styles.primaryActionBtn,
                    ...(!selectedFile ? styles.primaryActionBtnDisabled : {}),
                  }}
                  onClick={prepararArchivo}
                  disabled={!selectedFile}
                >
                  [ HABILITAR DESCARGA EN RED ]
                </button>
              </section>
            )}

            {/* COLUMNA DERECHA: DISPOSITIVOS CONECTADOS EN TIEMPO REAL */}
            {(vistaActiva === "todo" || vistaActiva === "dispositivos") && (
              <section style={styles.panelCard}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "14px",
                  }}
                >
                  <h2 style={{ ...styles.panelTitle, margin: 0 }}>
                    // DISPOSITIVOS CONECTADOS
                  </h2>
                  <span
                    style={{
                      fontSize: "11px",
                      color:
                        dispositivosRed.length > 0 ? "#34d399" : "#64748b",
                      fontWeight: 600,
                    }}
                  >
                    {dispositivosRed.length > 0
                      ? `${dispositivosRed.length} activo${
                          dispositivosRed.length > 1 ? "s" : ""
                        } ahora`
                      : "Esperando conexión móvil..."}
                  </span>
                </div>

                <div style={styles.deviceList}>
                  {todosLosDispositivos.length === 0 ? (
                    <div style={styles.emptyBox}>
                      Abrí la app en tu celular conectado al mismo Wi-Fi y va a
                      aparecer acá automáticamente.
                    </div>
                  ) : (
                    todosLosDispositivos.map((disp) => (
                      <div
                        key={disp.ip}
                        style={{
                          ...styles.deviceRow,
                          borderColor: disp.conectado ? "#1f4e3d" : "#22303e",
                        }}
                      >
                        {editandoIp === disp.ip ? (
                          <div
                            style={{
                              display: "flex",
                              gap: "6px",
                              width: "100%",
                            }}
                          >
                            <input
                              style={styles.darkInput}
                              value={nuevoAlias}
                              onChange={(e) => setNuevoAlias(e.target.value)}
                              placeholder="Nuevo nombre"
                            />
                            <button
                              style={styles.smallEmeraldBtn}
                              onClick={() => guardarAlias(disp.ip, nuevoAlias)}
                            >
                              Guardar
                            </button>
                            <button
                              style={styles.smallGhostBtn}
                              onClick={() => setEditandoIp(null)}
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <>
                            <div style={styles.deviceLeft}>
                              <div style={styles.phoneIcon}>📱</div>
                              <div>
                                <div style={styles.deviceName}>{disp.name}</div>
                                <div style={styles.deviceIp}>IP: {disp.ip}</div>
                              </div>
                            </div>

                            <div style={styles.deviceActions}>
                              {disp.conectado ? (
                                <span style={styles.statusTag}>
                                  <span style={styles.greenDotSmall} /> ENLAZADO
                                </span>
                              ) : (
                                <span style={styles.offlineTag}>
                                  DESCONECTADO
                                </span>
                              )}
                              <button
                                style={styles.smallGhostBtn}
                                onClick={() => {
                                  setEditandoIp(disp.ip);
                                  setNuevoAlias(disp.name);
                                }}
                              >
                                Editar alias
                              </button>
                              <button
                                style={styles.smallDangerBtn}
                                onClick={() => eliminarGuardado(disp.ip)}
                              >
                                Quitar
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    ))
                  )}
                </div>

                {/* REGISTRO MANUAL POR IP */}
                <div style={styles.directIpRow}>
                  <input
                    style={{ ...styles.darkInput, flex: 1 }}
                    placeholder="IP manual (Ej: 192.168.0.45)"
                    value={ipManual}
                    onChange={(e) => setIpManual(e.target.value)}
                  />
                  <input
                    style={{ ...styles.darkInput, flex: 1 }}
                    placeholder="Alias (Ej: iPhone de Luana)"
                    value={aliasManual}
                    onChange={(e) => setAliasManual(e.target.value)}
                  />
                  <button
                    style={styles.connectBtn}
                    onClick={() => guardarAlias(ipManual, aliasManual)}
                  >
                    [ GUARDAR ]
                  </button>
                </div>
              </section>
            )}
          </div>
        )}

        {/* TABLA INFERIOR: ÚLTIMAS TRANSFERENCIAS RECIBIDAS */}
        {(vistaActiva === "todo" || vistaActiva === "historial") && (
          <section style={styles.panelCard}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "12px",
              }}
            >
              <h2 style={{ ...styles.panelTitle, margin: 0 }}>
                // ÚLTIMAS TRANSFERENCIAS RECIBIDAS
              </h2>
              <button
                style={styles.smallGhostBtn}
                onClick={() => abrirCarpeta()}
              >
                📁 Abrir carpeta destino
              </button>
            </div>

            {historial.length === 0 ? (
              <div style={styles.emptyBox}>
                Todavía no recibiste ningún archivo en esta sesión.
              </div>
            ) : (
              <div style={styles.tableWrapper}>
                <table style={styles.table}>
                  <thead>
                    <tr style={styles.tableHeadRow}>
                      <th style={styles.th}>Archivo</th>
                      <th style={styles.th}>Origen</th>
                      <th style={styles.th}>Peso</th>
                      <th style={styles.th}>Duración</th>
                      <th style={styles.th}>Hora</th>
                      <th style={{ ...styles.th, textAlign: "right" }}>
                        Acción
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {historial.map((item, idx) => (
                      <tr key={idx} style={styles.tableRow}>
                        <td style={styles.tdFile}>{item.archivo}</td>
                        <td style={styles.td}>{item.dispositivo}</td>
                        <td style={styles.td}>
                          {item.pesoBytes
                            ? formatearBytes(item.pesoBytes)
                            : "--"}
                        </td>
                        <td style={styles.td}>
                          {item.duracionSeg
                            ? formatearTiempo(item.duracionSeg)
                            : "--"}
                        </td>
                        <td style={styles.td}>{item.fecha}</td>
                        <td style={{ ...styles.td, textAlign: "right" }}>
                          <button
                            style={styles.openFolderBtn}
                            onClick={() => abrirCarpeta(item.archivo)}
                          >
                            📁 Abrir Carpeta
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>

      {/* BARRA DE ESTADO INFERIOR */}
      <footer style={styles.bottomFooter}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <span
            style={{
              ...styles.greenDot,
              backgroundColor: errorRed ? "#f87171" : "#34d399",
              boxShadow: errorRed ? "0 0 8px #f87171" : "0 0 8px #34d399",
            }}
          />
          <span>
            SYS_STATUS:{" "}
            <strong style={{ color: errorRed ? "#fca5a5" : "#cbd5e1" }}>
              {status}
            </strong>{" "}
            • Puerto: 4000
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <span style={{ color: "#64748b" }}>
            Descargas en:{" "}
            <span style={{ color: "#94a3b8" }}>{carpetaDescargas}</span>
          </span>
          <button style={styles.footerLinkBtn} onClick={() => abrirCarpeta()}>
            [ Abrir ]
          </button>
        </div>
      </footer>
    </div>
  );
}

const styles = {
  appShell: {
    backgroundColor: "#0b1116",
    color: "#e2e8f0",
    fontFamily: "'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif",
    minHeight: "100vh",
    display: "flex",
    flexDirection: "column" as const,
    paddingBottom: "46px",
  },
  topHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "16px 24px",
    borderBottom: "1px solid #1e293b",
    backgroundColor: "#0e151c",
  },
  brandRow: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
  },
  logoCircle: {
    width: "26px",
    height: "26px",
    borderRadius: "50%",
    backgroundColor: "rgba(52, 211, 153, 0.15)",
    border: "1.5px solid #34d399",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  logoInnerDot: {
    width: "10px",
    height: "10px",
    borderRadius: "50%",
    backgroundColor: "#34d399",
  },
  brandTitle: {
    fontSize: "19px",
    fontWeight: 700,
    letterSpacing: "-0.3px",
    color: "#f8fafc",
  },
  nodePill: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    backgroundColor: "#131c24",
    border: "1px solid #1e293b",
    padding: "6px 14px",
    borderRadius: "8px",
    fontSize: "12px",
    color: "#94a3b8",
  },
  pillSeparator: { color: "#334155" },
  greenDot: {
    width: "8px",
    height: "8px",
    borderRadius: "50%",
    backgroundColor: "#34d399",
    boxShadow: "0 0 8px #34d399",
    display: "inline-block",
  },
  greenDotSmall: {
    width: "6px",
    height: "6px",
    borderRadius: "50%",
    backgroundColor: "#34d399",
    display: "inline-block",
    marginRight: "5px",
  },

  navBar: {
    display: "flex",
    gap: "8px",
    padding: "12px 24px 0 24px",
  },
  navTab: {
    backgroundColor: "transparent",
    color: "#94a3b8",
    border: "1px solid transparent",
    borderRadius: "8px",
    padding: "7px 14px",
    fontSize: "13px",
    fontWeight: 500,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    gap: "6px",
  },
  navTabActive: {
    backgroundColor: "#17222c",
    color: "#f8fafc",
    border: "1px solid #293847",
  },
  countBadge: {
    backgroundColor: "#263340",
    color: "#cbd5e1",
    fontSize: "11px",
    padding: "1px 7px",
    borderRadius: "99px",
  },

  mainScroll: {
    padding: "16px 24px",
    display: "flex",
    flexDirection: "column" as const,
    gap: "16px",
    maxWidth: "1200px",
    width: "100%",
    margin: "0 auto",
    boxSizing: "border-box" as const,
  },

  transferCard: {
    backgroundColor: "#111921",
    border: "1px solid #1f4e3d",
    borderRadius: "10px",
    overflow: "hidden" as const,
    boxShadow: "0 8px 24px rgba(0, 0, 0, 0.25)",
  },
  transferTopBanner: {
    backgroundColor: "#143d30",
    color: "#34d399",
    fontSize: "12px",
    fontWeight: 700,
    padding: "8px 16px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  },
  closeTransferBtn: {
    backgroundColor: "rgba(0,0,0,0.25)",
    border: "1px solid #34d399",
    color: "#a7f3d0",
    fontSize: "11px",
    padding: "2px 10px",
    borderRadius: "6px",
    cursor: "pointer",
  },
  transferBody: {
    padding: "16px",
  },
  transferFileRow: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    marginBottom: "14px",
  },
  fileIconBox: {
    width: "36px",
    height: "36px",
    borderRadius: "8px",
    backgroundColor: "#1a2530",
    border: "1px solid #2d3e4f",
    color: "#94a3b8",
    fontSize: "10px",
    fontWeight: 700,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  transferFileName: {
    color: "#f8fafc",
    fontSize: "14px",
    fontWeight: 600,
  },
  transferFileSub: {
    color: "#94a3b8",
    fontSize: "12px",
    marginTop: "2px",
  },
  progressWrapper: {
    position: "relative" as const,
    marginBottom: "12px",
    padding: "4px 0",
  },
  progressTrack: {
    width: "100%",
    height: "8px",
    backgroundColor: "#1e293b",
    borderRadius: "99px",
    overflow: "hidden" as const,
  },
  progressFill: {
    height: "100%",
    background: "linear-gradient(90deg, #10b981 0%, #34d399 100%)",
    borderRadius: "99px",
    transition: "width 0.15s ease-out",
  },
  progressFloatingPill: {
    position: "absolute" as const,
    top: "-3px",
    backgroundColor: "#133a2e",
    border: "1px solid #34d399",
    color: "#6ee7b7",
    fontSize: "11px",
    fontWeight: 700,
    padding: "1px 8px",
    borderRadius: "99px",
    transition: "left 0.15s ease-out",
  },
  transferMetricsRow: {
    display: "flex",
    gap: "10px",
    fontSize: "12px",
    color: "#94a3b8",
    flexWrap: "wrap" as const,
  },

  twoColumnGrid: {
    display: "grid",
    gap: "16px",
  },
  panelCard: {
    backgroundColor: "#111921",
    border: "1px solid #1e293b",
    borderRadius: "10px",
    padding: "18px",
    display: "flex",
    flexDirection: "column" as const,
  },
  panelTitle: {
    fontSize: "12px",
    fontWeight: 700,
    letterSpacing: "0.8px",
    color: "#cbd5e1",
    margin: "0 0 14px 0",
  },

  dropZone: {
    border: "1.5px dashed #2e4052",
    backgroundColor: "#141e27",
    borderRadius: "8px",
    padding: "24px 16px",
    textAlign: "center" as const,
    cursor: "pointer",
    marginBottom: "12px",
    transition: "all 0.15s ease",
  },
  dropZoneActive: {
    borderColor: "#34d399",
    backgroundColor: "#142b26",
  },
  dropIcon: {
    fontSize: "22px",
    color: "#64748b",
    marginBottom: "6px",
  },
  dropMainText: {
    fontSize: "13px",
    fontWeight: 600,
    color: "#e2e8f0",
  },
  dropSubText: {
    fontSize: "11px",
    color: "#64748b",
    marginTop: "2px",
  },
  selectedFilePill: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#16202a",
    border: "1px solid #263544",
    borderRadius: "8px",
    padding: "10px 12px",
    marginBottom: "12px",
  },
  smallDocIcon: {
    backgroundColor: "#1e2d3b",
    color: "#94a3b8",
    fontSize: "10px",
    fontWeight: 700,
    padding: "6px 7px",
    borderRadius: "6px",
  },
  selectedFileName: {
    fontSize: "13px",
    fontWeight: 600,
    color: "#f1f5f9",
    whiteSpace: "nowrap" as const,
    overflow: "hidden" as const,
    textOverflow: "ellipsis" as const,
  },
  selectedFileSize: {
    fontSize: "11px",
    color: "#64748b",
  },
  trashBtn: {
    backgroundColor: "#1e293b",
    border: "1px solid #334155",
    color: "#94a3b8",
    borderRadius: "6px",
    width: "28px",
    height: "28px",
    cursor: "pointer",
  },
  primaryActionBtn: {
    width: "100%",
    backgroundColor: "#14533e",
    border: "1px solid #34d399",
    color: "#6ee7b7",
    fontWeight: 700,
    fontSize: "12px",
    letterSpacing: "0.6px",
    padding: "11px",
    borderRadius: "8px",
    cursor: "pointer",
    marginTop: "auto",
  },
  primaryActionBtnDisabled: {
    backgroundColor: "#151f28",
    borderColor: "#23303d",
    color: "#475569",
    cursor: "not-allowed",
  },

  deviceList: {
    display: "flex",
    flexDirection: "column" as const,
    gap: "8px",
    marginBottom: "14px",
    flex: 1,
  },
  emptyBox: {
    backgroundColor: "#141e27",
    border: "1px dashed #253342",
    borderRadius: "8px",
    padding: "18px",
    textAlign: "center" as const,
    color: "#64748b",
    fontSize: "12px",
  },
  deviceRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#151f29",
    border: "1px solid #22303e",
    borderRadius: "8px",
    padding: "10px 12px",
    gap: "8px",
  },
  deviceLeft: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
  },
  phoneIcon: {
    fontSize: "16px",
    opacity: 0.85,
  },
  deviceName: {
    fontSize: "13px",
    fontWeight: 600,
    color: "#f1f5f9",
  },
  deviceIp: {
    fontSize: "11px",
    color: "#64748b",
  },
  deviceActions: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    flexWrap: "wrap" as const,
  },
  statusTag: {
    backgroundColor: "rgba(52, 211, 153, 0.12)",
    border: "1px solid rgba(52, 211, 153, 0.35)",
    color: "#34d399",
    fontSize: "10px",
    fontWeight: 700,
    padding: "3px 8px",
    borderRadius: "99px",
    display: "flex",
    alignItems: "center",
  },
  offlineTag: {
    backgroundColor: "#1e293b",
    border: "1px solid #334155",
    color: "#94a3b8",
    fontSize: "10px",
    fontWeight: 600,
    padding: "3px 8px",
    borderRadius: "99px",
  },
  smallGhostBtn: {
    backgroundColor: "#1c2834",
    border: "1px solid #2d3e4f",
    color: "#cbd5e1",
    fontSize: "11px",
    padding: "4px 9px",
    borderRadius: "6px",
    cursor: "pointer",
  },
  smallDangerBtn: {
    backgroundColor: "#26171a",
    border: "1px solid #5c262d",
    color: "#fca5a5",
    fontSize: "11px",
    padding: "4px 9px",
    borderRadius: "6px",
    cursor: "pointer",
  },
  smallEmeraldBtn: {
    backgroundColor: "#14533e",
    border: "1px solid #34d399",
    color: "#6ee7b7",
    fontSize: "11px",
    padding: "4px 10px",
    borderRadius: "6px",
    cursor: "pointer",
  },
  directIpRow: {
    display: "flex",
    gap: "8px",
    marginTop: "auto",
  },
  darkInput: {
    backgroundColor: "#0d1319",
    border: "1px solid #253342",
    borderRadius: "7px",
    padding: "8px 10px",
    color: "#f1f5f9",
    fontSize: "12px",
    outline: "none",
  },
  connectBtn: {
    backgroundColor: "#163b33",
    border: "1px solid #34d399",
    color: "#6ee7b7",
    fontWeight: 700,
    fontSize: "11px",
    padding: "0 12px",
    borderRadius: "7px",
    cursor: "pointer",
    whiteSpace: "nowrap" as const,
  },

  tableWrapper: {
    overflowX: "auto" as const,
  },
  table: {
    width: "100%",
    borderCollapse: "collapse" as const,
    fontSize: "12.5px",
  },
  tableHeadRow: {
    borderBottom: "1px solid #1e293b",
    color: "#64748b",
    textAlign: "left" as const,
  },
  th: {
    padding: "8px 10px",
    fontWeight: 600,
    fontSize: "11.5px",
  },
  tableRow: {
    borderBottom: "1px solid #17212b",
  },
  tdFile: {
    padding: "10px",
    color: "#f1f5f9",
    fontWeight: 600,
  },
  td: {
    padding: "10px",
    color: "#94a3b8",
  },
  openFolderBtn: {
    backgroundColor: "#192430",
    border: "1px solid #2c3d4f",
    color: "#cbd5e1",
    fontSize: "11px",
    padding: "4px 10px",
    borderRadius: "6px",
    cursor: "pointer",
  },

  bottomFooter: {
    position: "fixed" as const,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "#0e151c",
    borderTop: "1px solid #1e293b",
    padding: "10px 24px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    fontSize: "12px",
    color: "#94a3b8",
  },
  footerLinkBtn: {
    backgroundColor: "transparent",
    border: "none",
    color: "#34d399",
    fontWeight: 600,
    fontSize: "12px",
    cursor: "pointer",
  },

  modalOverlay: {
    position: "fixed" as const,
    inset: 0,
    backgroundColor: "rgba(5, 9, 13, 0.82)",
    backdropFilter: "blur(4px)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 9999,
    padding: "20px",
  },
  modalBox: {
    backgroundColor: "#111921",
    border: "1.5px solid #34d399",
    boxShadow: "0 20px 45px rgba(0, 0, 0, 0.6)",
    borderRadius: "12px",
    padding: "24px",
    width: "100%",
    maxWidth: "430px",
  },
  modalBadge: {
    color: "#34d399",
    fontSize: "11px",
    fontWeight: 700,
    letterSpacing: "1px",
    marginBottom: "8px",
  },
  modalTitle: {
    color: "#f8fafc",
    fontSize: "18px",
    margin: "0 0 14px 0",
  },
  modalFileBox: {
    backgroundColor: "#0b1116",
    border: "1px solid #1e293b",
    borderRadius: "8px",
    padding: "12px",
    marginBottom: "18px",
  },
  modalFileName: {
    color: "#34d399",
    fontSize: "13px",
    fontWeight: 600,
    wordBreak: "break-all" as const,
  },
  modalFileMeta: {
    color: "#94a3b8",
    fontSize: "12px",
    marginTop: "4px",
  },
  modalActions: {
    display: "flex",
    gap: "10px",
  },
  btnModalReject: {
    flex: 1,
    padding: "10px",
    backgroundColor: "#261417",
    color: "#fca5a5",
    border: "1px solid #f87171",
    borderRadius: "8px",
    fontWeight: 600,
    fontSize: "13px",
    cursor: "pointer",
  },
  btnModalAccept: {
    flex: 1,
    padding: "10px",
    backgroundColor: "#14533e",
    color: "#6ee7b7",
    border: "1px solid #34d399",
    borderRadius: "8px",
    fontWeight: 600,
    fontSize: "13px",
    cursor: "pointer",
  },
};