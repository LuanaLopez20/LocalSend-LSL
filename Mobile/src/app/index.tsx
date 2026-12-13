import { useState, useEffect, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  StatusBar,
  TextInput,
} from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as Network from "expo-network";
import * as Device from "expo-device";

interface Dispositivo {
  name: string;
  ip: string;
  port: number;
}

interface InfoProgresoMovil {
  porcentaje: number;
  etiqueta: string;
  enviadosBytes: number;
  totalBytes: number;
  tiempoRestanteSeg: number | null;
  completado: boolean;
}

const MENSAJE_ERROR_RED =
  "No se ha podido terminar de recibir el archivo por pérdida de conexión.";

export default function HomeScreen() {
  const [pestanaActiva, setPestanaActiva] = useState<"enviar" | "recibir">(
    "enviar"
  );
  const [status, setStatus] = useState("Desconectado");
  const [miIp, setMiIp] = useState("Detectando...");
  const [subredActual, setSubredActual] = useState("192.168.0.");
  const [dispositivos, setDispositivos] = useState<Dispositivo[]>([]);
  const [pcSeleccionada, setPcSeleccionada] = useState<Dispositivo | null>(
    null
  );
  const [fileName, setFileName] = useState("");
  const [selectedFile, setSelectedFile] = useState<any>(null);
  const [ipManual, setIpManual] = useState("192.168.0.33");
  const [progreso, setProgreso] = useState<InfoProgresoMovil | null>(null);
  const [errorConexion, setErrorConexion] = useState<string | null>(null);

  const maxPorcentajeRef = useRef(0);
  const maxBytesRef = useRef(0);

  useEffect(() => {
    buscarPCAutomaticamente();
  }, []);

  // Enviar latido (heartbeat) cada 4 segundos mientras esté enlazado a la PC
  useEffect(() => {
    if (!pcSeleccionada) return;
    const nombreCelu = Device.deviceName || Device.modelName || "iPhone";

    const enviarLatido = () => {
      fetch(`http://${pcSeleccionada.ip}:${pcSeleccionada.port}/heartbeat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceName: nombreCelu }),
      }).catch(() => {});
    };

    enviarLatido();
    const timer = setInterval(enviarLatido, 4000);
    return () => clearInterval(timer);
  }, [pcSeleccionada]);

  function formatearBytes(bytes: number) {
    if (!bytes || bytes <= 0) return "0 B";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatearTiempo(seg: number | null) {
    if (seg === null) return "Calculando...";
    if (seg <= 0) return "0s";
    if (seg < 60) return `${seg}s`;
    return `${Math.floor(seg / 60)}m ${seg % 60}s`;
  }

  async function buscarPCAutomaticamente() {
    try {
      setErrorConexion(null);
      setStatus("Detectando red local...");
      setDispositivos([]);

      const ipCelu = await Network.getIpAddressAsync();
      setMiIp(ipCelu || "Desconocida");

      const partes = ipCelu ? ipCelu.split(".") : [];
      const segmento =
        partes.length === 4
          ? `${partes[0]}.${partes[1]}.${partes[2]}.`
          : "192.168.0.";
      setSubredActual(segmento);
      setStatus(`Escaneando ${segmento}X...`);

      const nombreCelu = Device.deviceName || Device.modelName || "iPhone";
      let encontrada = false;
      const encontrados: Dispositivo[] = [];
      const promesasEscaneo = [];

      for (let i = 1; i < 255; i++) {
        const ipPrueba = `${segmento}${i}`;
        if (ipPrueba === ipCelu) continue;

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 1500);

        promesasEscaneo.push(
          fetch(`http://${ipPrueba}:4000/ping`, {
            method: "GET",
            headers: { "x-sender-name": encodeURIComponent(nombreCelu) },
            signal: controller.signal,
          })
            .then(async (res) => {
              clearTimeout(timeoutId);
              if (res.ok) {
                const data = await res.json().catch(() => ({}));
                const pcData: Dispositivo = {
                  name: data.node || `PC (${ipPrueba})`,
                  ip: ipPrueba,
                  port: 4000,
                };
                encontrados.push(pcData);
                setDispositivos([...encontrados]);
                if (!encontrada) {
                  setPcSeleccionada(pcData);
                  setIpManual(ipPrueba);
                  setStatus(`Enlazado a: ${pcData.name} (${ipPrueba})`);
                  encontrada = true;
                }
              }
            })
            .catch(() => clearTimeout(timeoutId))
        );
      }

      await Promise.all(promesasEscaneo);

      if (!encontrada) {
        setStatus("Auto-scan sin resultados. Usá conexión directa.");
      }
    } catch {
      setStatus("Error en el escaneo de red.");
    }
  }

  function seleccionarPC(disp: Dispositivo) {
    setErrorConexion(null);
    setPcSeleccionada(disp);
    setStatus("Conectado con: " + disp.name);
  }

  async function conectarManualmente() {
    const ipLimpia = ipManual.trim();
    if (!ipLimpia) {
      Alert.alert("Error", "Escribe una dirección IP válida.");
      return;
    }

    const nombreCelu = Device.deviceName || Device.modelName || "iPhone";
    setErrorConexion(null);
    setStatus(`Probando conexión con ${ipLimpia}...`);
    try {
      const res = await fetch(`http://${ipLimpia}:4000/ping`, {
        headers: { "x-sender-name": encodeURIComponent(nombreCelu) },
      });
      const data = await res.json().catch(() => ({}));
      const pcData: Dispositivo = {
        name: data.node || "PC Conexión Directa",
        ip: ipLimpia,
        port: 4000,
      };
      setDispositivos((prev) =>
        prev.some((d) => d.ip === ipLimpia) ? prev : [pcData, ...prev]
      );
      setPcSeleccionada(pcData);
      setStatus(`Conectado a: ${pcData.name} (${ipLimpia})`);
    } catch {
      const pcData: Dispositivo = {
        name: "PC Forzada (Sin respuesta /ping)",
        ip: ipLimpia,
        port: 4000,
      };
      setDispositivos([pcData]);
      setPcSeleccionada(pcData);
      setStatus(`Forzado a: ${ipLimpia}`);
    }
  }

  async function descargarArchivoDePC() {
    if (!pcSeleccionada) {
      Alert.alert(
        "Atención",
        "Primero necesitas enlazar la PC en la pestaña superior."
      );
      return;
    }

    const nombreCelu = Device.deviceName || Device.modelName || "iPhone";
    setErrorConexion(null);
    maxPorcentajeRef.current = 0;
    maxBytesRef.current = 0;
    const inicioMs = Date.now();
    let canceladoPorRed = false;
    let watchdogTimer: any = null;

    const urlDescarga = `http://${pcSeleccionada.ip}:${pcSeleccionada.port}/descargar`;
    const rutaDestinoCelu = FileSystem.documentDirectory + "temp_file";

    const downloadResumable = FileSystem.createDownloadResumable(
      urlDescarga,
      rutaDestinoCelu,
      {
        headers: { "x-sender-name": encodeURIComponent(nombreCelu) },
      },
      (downloadProgress) => {
        if (canceladoPorRed) return;

        if (watchdogTimer) clearTimeout(watchdogTimer);
        watchdogTimer = setTimeout(async () => {
          canceladoPorRed = true;
          try {
            await downloadResumable.cancelAsync();
          } catch {}
          setProgreso(null);
          setErrorConexion(MENSAJE_ERROR_RED);
          setStatus("Error: pérdida de conexión.");
          Alert.alert("Conexión perdida", MENSAJE_ERROR_RED);
        }, 6000);

        const total = downloadProgress.totalBytesExpectedToWrite;
        const actual = Math.max(
          maxBytesRef.current,
          downloadProgress.totalBytesWritten
        );
        maxBytesRef.current = actual;

        if (total > 0) {
          const pctCrudo = Math.min(99, Math.round((actual / total) * 100));
          const pctEstable = Math.max(maxPorcentajeRef.current, pctCrudo);
          maxPorcentajeRef.current = pctEstable;

          const transcurridoSeg = Math.max(
            0.2,
            (Date.now() - inicioMs) / 1000
          );
          const velocidad = actual / transcurridoSeg;
          const eta =
            velocidad > 0
              ? Math.ceil(Math.max(0, total - actual) / velocidad)
              : null;

          setProgreso({
            porcentaje: pctEstable,
            etiqueta: "Descargando desde PC...",
            enviadosBytes: actual,
            totalBytes: total,
            tiempoRestanteSeg: eta,
            completado: false,
          });
        }
      }
    );

    watchdogTimer = setTimeout(async () => {
      canceladoPorRed = true;
      try {
        await downloadResumable.cancelAsync();
      } catch {}
      setProgreso(null);
      setErrorConexion(MENSAJE_ERROR_RED);
      setStatus("Error: pérdida de conexión.");
      Alert.alert("Conexión perdida", MENSAJE_ERROR_RED);
    }, 6000);

    try {
      setStatus("Descargando...");
      setProgreso({
        porcentaje: 0,
        etiqueta: "Descargando desde PC...",
        enviadosBytes: 0,
        totalBytes: 0,
        tiempoRestanteSeg: null,
        completado: false,
      });

      const resultado = await downloadResumable.downloadAsync();
      if (watchdogTimer) clearTimeout(watchdogTimer);
      if (canceladoPorRed) return;

      if (resultado && resultado.status === 200) {
        const duracionSeg = Math.max(
          1,
          Math.round((Date.now() - inicioMs) / 1000)
        );
        setProgreso((prev) => ({
          porcentaje: 100,
          etiqueta: "Descarga completada",
          enviadosBytes: prev?.totalBytes || maxBytesRef.current,
          totalBytes: prev?.totalBytes || maxBytesRef.current,
          tiempoRestanteSeg: duracionSeg,
          completado: true,
        }));
        setStatus("Archivo recibido con éxito.");

        const headerName =
          resultado.headers["x-file-name"] || resultado.headers["X-File-Name"];
        let nombreFinal = "archivo_recibido.bin";

        if (headerName) {
          nombreFinal = decodeURIComponent(headerName);
        }

        const rutaConExtension = FileSystem.documentDirectory + nombreFinal;
        await FileSystem.moveAsync({
          from: rutaDestinoCelu,
          to: rutaConExtension,
        });

        const puedeCompartir = await Sharing.isAvailableAsync();
        if (puedeCompartir) {
          await Sharing.shareAsync(rutaConExtension);
        } else {
          Alert.alert("Éxito", `Guardado como: ${nombreFinal}`);
        }
      } else {
        setProgreso(null);
        setStatus("PC sin archivos.");
        Alert.alert("Cola vacía", "Carga el archivo en la PC primero.");
      }
    } catch {
      if (watchdogTimer) clearTimeout(watchdogTimer);
      if (canceladoPorRed) return;
      setProgreso(null);
      setErrorConexion(MENSAJE_ERROR_RED);
      setStatus("Error: pérdida de conexión.");
      Alert.alert("Conexión perdida", MENSAJE_ERROR_RED);
    }
  }

  async function seleccionarArchivo() {
    const result = await DocumentPicker.getDocumentAsync({ multiple: false });
    if (result.canceled) return;

    const file = result.assets[0];
    setSelectedFile(file);
    setFileName(file.name);
    setProgreso(null);
    setErrorConexion(null);
    setStatus(`Archivo cargado (${formatearBytes(file.size || 0)}).`);
  }

  async function enviarArchivo() {
    if (!pcSeleccionada || !selectedFile) {
      Alert.alert("Error", "Falta seleccionar archivo o enlazar la PC.");
      return;
    }

    const nombreCelu = Device.deviceName || Device.modelName || "iPhone";
    const pesoFijoArchivo = selectedFile.size || 0;
    setErrorConexion(null);

    try {
      setStatus(`Esperando aprobación en ${pcSeleccionada.name}...`);
      setProgreso(null);

      const permisoRes = await fetch(
        `http://${pcSeleccionada.ip}:${pcSeleccionada.port}/request-upload`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            senderName: nombreCelu,
            fileName: selectedFile.name,
            fileSize: pesoFijoArchivo,
          }),
        }
      );

      if (!permisoRes.ok) {
        setStatus("Transferencia rechazada por la PC.");
        Alert.alert("Rechazado", `${pcSeleccionada.name} rechazó el envío.`);
        return;
      }

      maxPorcentajeRef.current = 0;
      maxBytesRef.current = 0;
      const inicioMs = Date.now();
      let canceladoPorRed = false;
      let watchdogTimer: any = null;

      setStatus("Aceptado. Transmitiendo...");
      setProgreso({
        porcentaje: 0,
        etiqueta: `Enviando "${selectedFile.name}"...`,
        enviadosBytes: 0,
        totalBytes: pesoFijoArchivo,
        tiempoRestanteSeg: null,
        completado: false,
      });

      const uploadTask = FileSystem.createUploadTask(
        `http://${pcSeleccionada.ip}:${pcSeleccionada.port}/upload`,
        selectedFile.uri,
        {
          httpMethod: "POST",
          uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
          headers: {
            "x-file-name": encodeURIComponent(selectedFile.name),
            "x-sender-name": encodeURIComponent(nombreCelu),
            "Content-Type": selectedFile.mimeType || "application/octet-stream",
          },
        },
        (data) => {
          if (canceladoPorRed) return;

          if (watchdogTimer) clearTimeout(watchdogTimer);
          watchdogTimer = setTimeout(async () => {
            canceladoPorRed = true;
            try {
              await uploadTask.cancelAsync();
            } catch {}
            setProgreso(null);
            setErrorConexion(MENSAJE_ERROR_RED);
            setStatus("Error: pérdida de conexión.");
            Alert.alert("Conexión perdida", MENSAJE_ERROR_RED);
          }, 6000);

          const totalReal =
            pesoFijoArchivo > 0
              ? pesoFijoArchivo
              : data.totalBytesExpectedToSend;

          if (totalReal > 0) {
            const bytesLimitados = Math.min(totalReal, data.totalBytesSent);
            const bytesEstables = Math.max(
              maxBytesRef.current,
              bytesLimitados
            );
            maxBytesRef.current = bytesEstables;

            const pctCrudo = Math.min(
              99,
              Math.round((bytesEstables / totalReal) * 100)
            );
            const pctEstable = Math.max(maxPorcentajeRef.current, pctCrudo);
            maxPorcentajeRef.current = pctEstable;

            const transcurridoSeg = Math.max(
              0.2,
              (Date.now() - inicioMs) / 1000
            );
            const velocidad = bytesEstables / transcurridoSeg;
            const restantes = Math.max(0, totalReal - bytesEstables);
            const eta =
              velocidad > 0 ? Math.ceil(restantes / velocidad) : null;

            setProgreso({
              porcentaje: pctEstable,
              etiqueta: `Enviando "${selectedFile.name}"...`,
              enviadosBytes: bytesEstables,
              totalBytes: totalReal,
              tiempoRestanteSeg: eta,
              completado: false,
            });
          }
        }
      );

      watchdogTimer = setTimeout(async () => {
        canceladoPorRed = true;
        try {
          await uploadTask.cancelAsync();
        } catch {}
        setProgreso(null);
        setErrorConexion(MENSAJE_ERROR_RED);
        setStatus("Error: pérdida de conexión.");
        Alert.alert("Conexión perdida", MENSAJE_ERROR_RED);
      }, 6000);

      const uploadResult = await uploadTask.uploadAsync();
      if (watchdogTimer) clearTimeout(watchdogTimer);
      if (canceladoPorRed) return;

      if (uploadResult && uploadResult.status === 200) {
        const duracionSeg = Math.max(
          1,
          Math.round((Date.now() - inicioMs) / 1000)
        );
        setProgreso({
          porcentaje: 100,
          etiqueta: "Envío completado",
          enviadosBytes: pesoFijoArchivo,
          totalBytes: pesoFijoArchivo,
          tiempoRestanteSeg: duracionSeg,
          completado: true,
        });
        setStatus("Enviado con éxito.");
        Alert.alert("Éxito", `"${selectedFile.name}" guardado en la PC.`);
      } else {
        setProgreso(null);
        setErrorConexion(MENSAJE_ERROR_RED);
        setStatus("Error: pérdida de conexión.");
        Alert.alert("Conexión perdida", MENSAJE_ERROR_RED);
      }
    } catch {
      setProgreso(null);
      setErrorConexion(MENSAJE_ERROR_RED);
      setStatus("Error: pérdida de conexión.");
      Alert.alert("Conexión perdida", MENSAJE_ERROR_RED);
    }
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0b0b0b" />

      <View style={styles.header}>
        <Text style={styles.title}>LocalSend</Text>
        <Text style={styles.subtitle}>IP de este dispositivo: {miIp}</Text>
      </View>

      <View style={styles.tabContainer}>
        <TouchableOpacity
          style={[
            styles.tabButton,
            pestanaActiva === "enviar" && styles.tabButtonActive,
          ]}
          onPress={() => setPestanaActiva("enviar")}
        >
          <Text
            style={[
              styles.tabText,
              pestanaActiva === "enviar" && styles.tabTextActive,
            ]}
          >
            MANDAR
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.tabButton,
            pestanaActiva === "recibir" && styles.tabButtonActive,
          ]}
          onPress={() => setPestanaActiva("recibir")}
        >
          <Text
            style={[
              styles.tabText,
              pestanaActiva === "recibir" && styles.tabTextActive,
            ]}
          >
            RECIBIR
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContainer}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.cardInfoConexion}>
          <Text style={styles.conexionText}>
            Enlace actual:{" "}
            {pcSeleccionada
              ? `${pcSeleccionada.name} (${pcSeleccionada.ip})`
              : "Sin enlazar dispositivo"}
          </Text>
        </View>

        {errorConexion && (
          <View style={styles.errorCard}>
            <View style={styles.errorHeader}>
              <Text style={styles.errorTitle}>Conexión perdida</Text>
              <TouchableOpacity onPress={() => setErrorConexion(null)}>
                <Text style={styles.errorClose}>Cerrar</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.errorText}>{errorConexion}</Text>
          </View>
        )}

        {progreso && (
          <View style={styles.progressCard}>
            <View style={styles.progressHeader}>
              <Text style={styles.progressLabel} numberOfLines={1}>
                {progreso.completado
                  ? `✓ ${progreso.etiqueta}`
                  : progreso.etiqueta}
              </Text>
              <Text style={styles.progressPercent}>{progreso.porcentaje}%</Text>
            </View>
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${progreso.porcentaje}%` },
                ]}
              />
            </View>
            <View style={styles.progressMetaRow}>
              <Text style={styles.progressMetaText}>
                Peso: {formatearBytes(progreso.enviadosBytes)}
                {progreso.totalBytes > 0
                  ? ` / ${formatearBytes(progreso.totalBytes)}`
                  : ""}
              </Text>
              <Text style={styles.progressMetaText}>
                {progreso.completado
                  ? `Total: ${formatearTiempo(progreso.tiempoRestanteSeg)}`
                  : `Restante: ${formatearTiempo(progreso.tiempoRestanteSeg)}`}
              </Text>
            </View>
          </View>
        )}

        {pestanaActiva === "enviar" && (
          <View>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Preparar Envío</Text>
              <Text style={styles.cardDescription}>
                Selecciona un documento, foto o video desde tu celular para
                transferir directamente a la PC.
              </Text>

              <TouchableOpacity
                style={styles.buttonSecondary}
                onPress={seleccionarArchivo}
              >
                <Text style={styles.buttonSecondaryText}>
                  Seleccionar Archivo
                </Text>
              </TouchableOpacity>

              {fileName !== "" && (
                <View style={styles.fileContainer}>
                  <Text style={styles.fileText} numberOfLines={1}>
                    Archivo: {fileName} (
                    {formatearBytes(selectedFile?.size || 0)})
                  </Text>
                </View>
              )}

              <TouchableOpacity
                style={[
                  styles.buttonPrimary,
                  (!pcSeleccionada || !selectedFile) && styles.buttonDisabled,
                ]}
                onPress={enviarArchivo}
                disabled={!pcSeleccionada || !selectedFile}
              >
                <Text style={styles.buttonText}>SUBIR A LA PC</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle}>Configurar Red</Text>
                <TouchableOpacity
                  style={styles.badgeBuscar}
                  onPress={buscarPCAutomaticamente}
                >
                  <Text style={styles.badgeText}>BÚSQUEDA RÁPIDA</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.label}>
                Equipos en subred ({subredActual}X):
              </Text>
              <View style={styles.listaContainer}>
                {dispositivos.length === 0 ? (
                  <Text style={styles.noDispositivos}>
                    Ningún host detectado en {subredActual}X (Usá conexión
                    directa)
                  </Text>
                ) : (
                  dispositivos.map((disp) => (
                    <TouchableOpacity
                      key={disp.ip}
                      style={[
                        styles.dispositivoItem,
                        pcSeleccionada?.ip === disp.ip &&
                          styles.dispositivoSeleccionado,
                      ]}
                      onPress={() => seleccionarPC(disp)}
                    >
                      <Text style={styles.dispositivoText}>{disp.name}</Text>
                      <Text style={styles.dispositivoSubtext}>{disp.ip}</Text>
                    </TouchableOpacity>
                  ))
                )}
              </View>

              <View style={styles.separator} />
              <Text style={styles.label}>Conexión Directa por IP:</Text>
              <View style={styles.inputContainer}>
                <TextInput
                  style={styles.input}
                  placeholder="Ej: 192.168.0.33"
                  placeholderTextColor="#444"
                  value={ipManual}
                  onChangeText={setIpManual}
                  keyboardType="numeric"
                />
                <TouchableOpacity
                  style={styles.buttonManual}
                  onPress={conectarManualmente}
                >
                  <Text style={styles.buttonManualText}>FORZAR</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}

        {pestanaActiva === "recibir" && (
          <View>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Descargar desde la PC</Text>
              <Text style={styles.cardDescription}>
                Si preparaste un archivo en la aplicación de Electron (PC),
                presione el botón inferior para iniciar la transferencia hacia
                el almacenamiento local.
              </Text>

              <TouchableOpacity
                style={[
                  styles.buttonPrimary,
                  !pcSeleccionada && styles.buttonDisabled,
                ]}
                onPress={descargarArchivoDePC}
                disabled={!pcSeleccionada}
              >
                <Text style={styles.buttonText}>
                  TRAER ARCHIVO AL CELULAR
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.cardInfoAyuda}>
              <Text style={styles.ayudaTitle}>
                Instrucciones de Recepción
              </Text>
              <Text style={styles.ayudaText}>
                1. En la PC, cargue el archivo correspondiente en la aplicación
                Electron.
              </Text>
              <Text style={styles.ayudaText}>
                2. Verifique el estado de la vinculación IP en el panel de
                Enviar.
              </Text>
              <Text style={styles.ayudaText}>
                3. Ejecute la descarga para procesar el almacenamiento del
                elemento.
              </Text>
            </View>
          </View>
        )}
      </ScrollView>

      <View style={styles.footerStatus}>
        <View
          style={[
            styles.statusDot,
            errorConexion
              ? styles.dotRed
              : status.includes("Éxito") ||
                status.includes("Enlazado") ||
                status.includes("Conectado")
              ? styles.dotGreen
              : styles.dotOrange,
          ]}
        />
        <Text style={styles.statusText} numberOfLines={1}>
          Estado: {status}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0b0b0b", paddingHorizontal: 16 },
  header: { marginTop: 50, marginBottom: 15, alignItems: "center" },
  title: {
    color: "#ffffff",
    fontSize: 32,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  subtitle: { color: "#666", fontSize: 13, marginTop: 4 },
  scrollContainer: { paddingBottom: 100 },

  tabContainer: {
    flexDirection: "row",
    backgroundColor: "#141414",
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#1f1f1f",
  },
  tabButton: {
    flex: 1,
    paddingVertical: 12,
    alignItems: "center",
    borderRadius: 8,
  },
  tabButtonActive: { backgroundColor: "#6a4f33" },
  tabText: {
    color: "#888",
    fontWeight: "bold",
    fontSize: 14,
    letterSpacing: 0.5,
  },
  tabTextActive: { color: "#ffffff" },

  cardInfoConexion: {
    backgroundColor: "#1c140e",
    padding: 12,
    borderRadius: 10,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#3d2d1d",
    alignItems: "center",
  },
  conexionText: { color: "#e3b88d", fontSize: 13, fontWeight: "600" },

  errorCard: {
    backgroundColor: "#240d0d",
    padding: 14,
    borderRadius: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#ff4d4d",
  },
  errorHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  errorTitle: {
    color: "#ff6666",
    fontSize: 13,
    fontWeight: "bold",
  },
  errorClose: {
    color: "#ff9999",
    fontSize: 12,
    fontWeight: "bold",
  },
  errorText: {
    color: "#ffcccc",
    fontSize: 13,
    lineHeight: 18,
  },

  progressCard: {
    backgroundColor: "#141414",
    padding: 14,
    borderRadius: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#2d4d3e",
  },
  progressHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  progressLabel: {
    color: "#00ffaa",
    fontSize: 13,
    fontWeight: "bold",
    flex: 1,
    marginRight: 8,
  },
  progressPercent: {
    color: "#ffffff",
    fontSize: 14,
    fontWeight: "900",
  },
  progressTrack: {
    height: 14,
    backgroundColor: "#0a0a0a",
    borderRadius: 7,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#222",
    padding: 2,
  },
  progressFill: {
    height: "100%",
    backgroundColor: "#00ffaa",
    borderRadius: 5,
  },
  progressMetaRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 8,
  },
  progressMetaText: {
    color: "#999",
    fontSize: 11,
    fontWeight: "600",
  },

  card: {
    backgroundColor: "#141414",
    borderRadius: 16,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: "#1f1f1f",
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  cardTitle: { color: "#ffffff", fontSize: 18, fontWeight: "bold" },
  cardDescription: {
    color: "#aaa",
    fontSize: 13,
    marginBottom: 16,
    lineHeight: 18,
  },
  label: {
    color: "#666",
    fontSize: 12,
    fontWeight: "bold",
    marginBottom: 8,
    textTransform: "uppercase",
  },

  badgeBuscar: {
    backgroundColor: "#222",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#333",
  },
  badgeText: {
    color: "#6a4f33",
    fontSize: 11,
    fontWeight: "bold",
    letterSpacing: 0.5,
  },
  buttonPrimary: {
    backgroundColor: "#6a4f33",
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  buttonSecondary: {
    backgroundColor: "#1e1e1e",
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#2d2d2d",
    marginBottom: 10,
  },
  buttonDisabled: { backgroundColor: "#1c1c1c", opacity: 0.4 },
  buttonText: {
    color: "#ffffff",
    fontWeight: "bold",
    fontSize: 15,
    letterSpacing: 0.5,
  },
  buttonSecondaryText: { color: "#ccc", fontWeight: "600", fontSize: 14 },

  listaContainer: { minHeight: 45, justifyContent: "center" },
  noDispositivos: {
    color: "#444",
    fontStyle: "italic",
    fontSize: 13,
    textAlign: "center",
    paddingVertical: 10,
  },
  dispositivoItem: {
    backgroundColor: "#1c1c1c",
    padding: 12,
    borderRadius: 10,
    marginBottom: 8,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  dispositivoSeleccionado: {
    borderColor: "#6a4f33",
    borderWidth: 1.5,
    backgroundColor: "#201710",
  },
  dispositivoText: { color: "#ffffff", fontWeight: "bold", fontSize: 14 },
  dispositivoSubtext: { color: "#6a4f33", fontSize: 12, fontWeight: "600" },

  fileContainer: {
    backgroundColor: "#1a2421",
    padding: 10,
    borderRadius: 8,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: "#23332e",
  },
  fileText: { color: "#00ffcc", fontSize: 13, fontWeight: "600" },

  separator: { height: 1, backgroundColor: "#1f1f1f", marginVertical: 14 },
  inputContainer: {
    flexDirection: "row",
    width: "100%",
    gap: 10,
    marginTop: 4,
  },
  input: {
    flex: 1,
    backgroundColor: "#1c1c1c",
    borderRadius: 8,
    paddingHorizontal: 12,
    color: "#fff",
    fontSize: 14,
    borderWidth: 1,
    borderColor: "#2d2d2d",
    height: 40,
  },
  buttonManual: {
    backgroundColor: "#222",
    paddingHorizontal: 16,
    borderRadius: 8,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#333",
  },
  buttonManualText: { color: "#6a4f33", fontWeight: "bold", fontSize: 12 },

  cardInfoAyuda: {
    backgroundColor: "#111",
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: "#222",
  },
  ayudaTitle: {
    color: "#6a4f33",
    fontWeight: "bold",
    fontSize: 14,
    marginBottom: 8,
  },
  ayudaText: {
    color: "#888",
    fontSize: 13,
    marginBottom: 4,
    lineHeight: 18,
  },

  footerStatus: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "#141414",
    paddingVertical: 14,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: 1,
    borderColor: "#1f1f1f",
  },
  statusText: {
    color: "#eee",
    fontSize: 13,
    fontWeight: "500",
    marginLeft: 10,
    flex: 1,
  },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  dotOrange: { backgroundColor: "#ff9900" },
  dotGreen: { backgroundColor: "#00ffaa" },
  dotRed: { backgroundColor: "#ff4d4d" },
});