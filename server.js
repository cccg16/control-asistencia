const express = require('express');
const { google } = require('googleapis');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

// Carpeta de fotos
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir);
}

// Configuración de guardado de fotos
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, 'uploads/');
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const ext = path.extname(file.originalname);
    cb(null, 'evidencia-' + uniqueSuffix + ext);
  }
});
const upload = multer({ storage: storage });

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// Autenticación con Google Cloud
const SCOPES = ['https://www.googleapis.com/auth/calendar.readonly'];
let auth;
if (fs.existsSync(path.join(__dirname, 'credentials.json'))) {
  auth = new google.auth.GoogleAuth({
    keyFile: path.join(__dirname, 'credentials.json'),
    scopes: SCOPES,
  });
}

// Guardado temporal de asistencias comprobadas
const registroAsistencia = {};

// 1. ENDPOINT: Obtener eventos de hoy y evaluar regla de 30 min
app.get('/api/eventos', async (req, res) => {
  try {
    if (!auth) {
      return res.status(500).json({ error: 'Falta credentials.json' });
    }
    const calendar = google.calendar({ version: 'v3', auth });
    const ahora = new Date();
    const inicioDia = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate(), 0, 0, 0).toISOString();
    const finDia = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate(), 23, 59, 59).toISOString();

    const response = await calendar.events.list({
      calendarId: 'primary',
      timeMin: inicioDia,
      timeMax: finDia,
      singleEvents: true,
      orderBy: 'startTime',
    });

    const eventos = response.data.items.map(evento => {
      const inicio = new Date(evento.start.dateTime || evento.start.date);
      const limite = new Date(inicio.getTime() + 30 * 60000);
      const id = evento.id;
      const estadoActual = registroAsistencia[id] || { comprobado: false, imagen: null };

      return {
        id: id,
        titulo: evento.summary || 'Clase',
        horaInicio: inicio.toISOString(),
        horaLimite: limite.toISOString(),
        comprobado: estadoActual.comprobado,
        imagen: estadoActual.imagen
      };
    });

    res.json(eventos);
  } catch (error) {
    console.error('Error Google Calendar:', error);
    res.status(500).json({ error: 'Error al consultar Google Calendar' });
  }
});

// 2. ENDPOINT: Subir captura desde el celular
app.post('/api/marcar-asistencia', upload.single('evidencia'), (req, res) => {
  const { eventoId } = req.body;
  if (!eventoId || !req.file) {
    return res.status(400).json({ error: 'Imagen o evento faltante' });
  }

  registroAsistencia[eventoId] = {
    comprobado: true,
    imagen: req.file.filename,
    fechaRegistro: new Date().toISOString()
  };

  res.json({ mensaje: '¡Asistencia confirmada! Alarma cancelada.' });
});

// 3. ENDPOINT: Consultar estado para MacroDroid
app.get('/api/estado-alarma', async (req, res) => {
  try {
    if (!auth) return res.json({ activarAlarma: false });
    const calendar = google.calendar({ version: 'v3', auth });
    const ahora = new Date();
    const inicioDia = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate(), 0, 0, 0).toISOString();
    const finDia = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate(), 23, 59, 59).toISOString();

    const response = await calendar.events.list({
      calendarId: 'primary',
      timeMin: inicioDia,
      timeMax: finDia,
      singleEvents: true,
      orderBy: 'startTime',
    });

    let sonarAlarma = false;
    response.data.items.forEach(evento => {
      const inicio = new Date(evento.start.dateTime || evento.start.date);
      const limite = new Date(inicio.getTime() + 30 * 60000);
      const id = evento.id;
      const comprobado = registroAsistencia[id]?.comprobado;

      if (ahora >= limite && !comprobado) {
        sonarAlarma = true;
      }
    });

    res.json({ activarAlarma: sonarAlarma });
  } catch (error) {
    res.json({ activarAlarma: false });
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Servidor ejecutándose en puerto ${PORT}`);
});