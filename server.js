import express from 'express';
import cors from 'cors';
import makeWASocket, { useMultiFileAuthState, DisconnectReason } from '@whiskeysockets/baileys';
import QRCode from 'qrcode';

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

let sock = null;
let qrCode = null;
let connectionStatus = 'disconnected';

async function connectToWhatsApp() {
    const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys');
    
    sock = makeWASocket({
        printQRInTerminal: false,
        auth: state,
        logger: {
            level: 'silent'
        }
    });

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect, qr } = update;
        
        if (qr) {
            qrCode = qr;
            console.log('📱 NUEVO QR CODE GENERADO - Escanea con WhatsApp');
            connectionStatus = 'qr_required';
        }

        if (connection === 'open') {
            console.log('✅ WhatsApp conectado exitosamente');
            qrCode = null;
            connectionStatus = 'connected';
        }

        if (connection === 'close') {
            const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
            console.log('❌ Conexión cerrada, reconectando...');
            connectionStatus = 'disconnected';
            
            if (shouldReconnect) {
                setTimeout(() => connectToWhatsApp(), 5000);
            }
        }
    });

    sock.ev.on('creds.update', saveCreds);
}

app.get('/qr', async (req, res) => {
    if (qrCode && connectionStatus === 'qr_required') {
        try {
            const qrImage = await QRCode.toDataURL(qrCode);
            res.json({
                success: true,
                qrCode: qrImage,
                status: 'qr_required',
                message: 'Escanea este QR con WhatsApp'
            });
        } catch (error) {
            res.status(500).json({
                success: false,
                error: 'Error generando QR code'
            });
        }
    } else {
        res.json({
            success: false,
            status: connectionStatus,
            message: 'No hay QR disponible'
        });
    }
});

app.get('/status', (req, res) => {
    res.json({
        status: connectionStatus,
        hasQr: !!qrCode,
        timestamp: new Date().toISOString(),
        service: 'whatsapp-baileys'
    });
});

app.post('/send', async (req, res) => {
    try {
        const { phone, message } = req.body;
        
        if (!phone || !message) {
            return res.status(400).json({
                success: false,
                error: 'Se requieren teléfono y mensaje'
            });
        }

        if (connectionStatus !== 'connected') {
            return res.status(503).json({
                success: false,
                error: 'WhatsApp no conectado',
                status: connectionStatus
            });
        }

        const formattedPhone = phone.replace(/[^\d]/g, '') + '@s.whatsapp.net';
        await sock.sendMessage(formattedPhone, { text: message });
        
        res.json({
            success: true,
            message: 'Mensaje enviado exitosamente',
            to: phone
        });
        
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

app.get('/health', (req, res) => {
    res.json({
        status: 'healthy',
        service: 'whatsapp-worker',
        connectionStatus: connectionStatus,
        timestamp: new Date().toISOString()
    });
});

app.listen(PORT, async () => {
    console.log(`🚀 WhatsApp Worker ejecutándose en puerto ${PORT}`);
    console.log(`📱 QR disponible en: GET /qr`);
    console.log(`📊 Estado en: GET /status`);
    
    await connectToWhatsApp();
});