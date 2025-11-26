import express from 'express';
import cors from 'cors';
import { makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, makeCacheableSignalKeyStore } from '@whiskeysockets/baileys';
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
    const { version } = await fetchLatestBaileysVersion();
    
    sock = makeWASocket({
        version,
        auth: {
            creds: state.creds,
            keys: makeCacheableSignalKeyStore(state.keys, () => {})
        },
        generateHighQualityLinkPreview: true,
        markOnlineOnConnect: true
    });

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect, qr } = update;
        
        if (qr) {
            qrCode = qr;
            console.log('📱 NUEVO QR CODE GENERADO');
            connectionStatus = 'qr_required';
            
            // Generar URL del QR para mostrar en frontend
            QRCode.toDataURL(qr).then(url => {
                console.log('🔗 QR Code URL generada para frontend');
            });
        }

        if (connection === 'open') {
            console.log('✅ WhatsApp conectado exitosamente');
            qrCode = null;
            connectionStatus = 'connected';
        }

        if (connection === 'close') {
            const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
            console.log(`❌ Conexión cerrada, reconectando...`);
            connectionStatus = 'disconnected';
            
            if (shouldReconnect) {
                setTimeout(() => connectToWhatsApp(), 5000);
            }
        }
    });

    sock.ev.on('creds.update', saveCreds);
}

// NUEVO ENDPOINT PARA OBTENER QR
app.get('/qr', async (req, res) => {
    if (qrCode && connectionStatus === 'qr_required') {
        try {
            const qrUrl = await QRCode.toDataURL(qrCode);
            res.json({
                success: true,
                qrCode: qrUrl,
                status: 'qr_required'
            });
        } catch (error) {
            res.status(500).json({
                success: false,
                error: 'Error generating QR code'
            });
        }
    } else {
        res.json({
            success: false,
            status: connectionStatus,
            message: 'No QR code available'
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

// ... (resto de endpoints igual)

app.listen(PORT, async () => {
    console.log(`🚀 WhatsApp Worker on port ${PORT}`);
    console.log(`📱 QR disponible en: GET /qr`);
    await connectToWhatsApp();
});