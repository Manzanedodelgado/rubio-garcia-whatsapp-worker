import express from 'express';
import cors from 'cors';
import { makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, makeCacheableSignalKeyStore } from '@whiskeysockets/baileys';
import qrcode from 'qrcode-terminal';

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
        printQRInTerminal: true,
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
            console.log('📱 Escanea el QR Code:');
            qrcode.generate(qr, { small: true });
            connectionStatus = 'qr_required';
        }

        if (connection === 'open') {
            console.log('✅ WhatsApp conectado');
            qrCode = null;
            connectionStatus = 'connected';
        }

        if (connection === 'close') {
            const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
            console.log(`❌ Conexión cerrada`);
            connectionStatus = 'disconnected';
            
            if (shouldReconnect) {
                connectToWhatsApp();
            }
        }
    });

    sock.ev.on('creds.update', saveCreds);
}

app.get('/status', (req, res) => {
    res.json({
        status: connectionStatus,
        qrCode: qrCode,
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
                error: 'Phone and message required'
            });
        }

        if (connectionStatus !== 'connected') {
            return res.status(503).json({
                success: false,
                error: 'WhatsApp not connected',
                status: connectionStatus
            });
        }

        const formattedPhone = phone.replace(/[^\d]/g, '') + '@s.whatsapp.net';
        await sock.sendMessage(formattedPhone, { text: message });
        
        res.json({
            success: true,
            message: 'Mensaje enviado',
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
        connectionStatus: connectionStatus
    });
});

app.listen(PORT, async () => {
    console.log(`🚀 WhatsApp Worker on port ${PORT}`);
    await connectToWhatsApp();
});