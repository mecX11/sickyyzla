const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: '*' }
});

const PORT = process.env.PORT || 3000;

// Servir arquivos estáticos
app.use(express.static(path.join(__dirname, '../public')));

// Rota principal
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '../public/index.html'));
});

// Rota para listar salas
app.get('/api/rooms', (req, res) => {
    const roomList = [];
    for (const [id, room] of rooms) {
        roomList.push({
            id: id,
            streamer: room.streamer,
            viewers: room.viewers.size,
            fps: room.fps || 60
        });
    }
    res.json({ rooms: roomList });
});

// ============================================================
//  ESTADO DAS SALAS
// ============================================================
const rooms = new Map();

function generateRoomId() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let id = '';
    for (let i = 0; i < 8; i++) {
        id += chars[Math.floor(Math.random() * chars.length)];
    }
    return id;
}

// ============================================================
//  SOCKET.IO
// ============================================================
io.on('connection', (socket) => {
    console.log(`🔌 Conectado: ${socket.id}`);

    // Criar sala (streamer)
    socket.on('create-room', (data, callback) => {
        const { password, streamerName, fps } = data;
        const roomId = generateRoomId();

        const room = {
            id: roomId,
            password: password || '',
            streamer: streamerName,
            streamerSocket: socket.id,
            viewers: new Map(),
            fps: fps || 60,
            messages: []
        };

        rooms.set(roomId, room);
        socket.join(roomId);
        socket.data.roomId = roomId;
        socket.data.isStreamer = true;

        console.log(`📺 Sala criada: ${roomId} por ${streamerName}`);

        callback({ success: true, roomId });
    });

    // Entrar na sala (espectador)
    socket.on('join-room', (data, callback) => {
        const { roomId, password, viewerName } = data;

        const room = rooms.get(roomId);
        if (!room) {
            return callback({ success: false, message: 'Sala não encontrada' });
        }

        if (room.password && room.password !== password) {
            return callback({ success: false, message: 'Senha incorreta' });
        }

        socket.join(roomId);
        socket.data.roomId = roomId;
        socket.data.isStreamer = false;
        socket.data.viewerName = viewerName || 'Espectador';

        room.viewers.set(socket.id, { name: viewerName || 'Espectador' });

        // Notificar streamer
        if (room.streamerSocket) {
            io.to(room.streamerSocket).emit('viewer-joined', {
                totalViewers: room.viewers.size,
            });
        }

        console.log(`👤 ${viewerName || 'Espectador'} entrou na sala ${roomId}`);

        callback({
            success: true,
            streamerName: room.streamer,
            totalViewers: room.viewers.size,
        });
    });

    // WebRTC - Oferta
    socket.on('offer', (data) => {
        const { roomId, sdp } = data;
        socket.to(roomId).emit('offer', { from: socket.id, sdp });
    });

    // WebRTC - Resposta
    socket.on('answer', (data) => {
        const { to, sdp } = data;
        io.to(to).emit('answer', { from: socket.id, sdp });
    });

    // WebRTC - ICE Candidate
    socket.on('ice-candidate', (data) => {
        const { to, candidate } = data;
        io.to(to).emit('ice-candidate', { from: socket.id, candidate });
    });

    // Chat
    socket.on('chat-message', (data) => {
        const { roomId, name, message } = data;
        const room = rooms.get(roomId);
        if (room) {
            room.messages.push({ name, message, time: Date.now() });
            io.to(roomId).emit('chat-message', { name, message });
        }
    });

    // Encerrar transmissão
    socket.on('stop-stream', (data) => {
        const { roomId } = data;
        const room = rooms.get(roomId);
        if (room) {
            io.to(roomId).emit('stream-ended');
            rooms.delete(roomId);
            console.log(`⏹️ Transmissão encerrada: ${roomId}`);
        }
    });

    // Desconexão
    socket.on('disconnect', () => {
        const roomId = socket.data.roomId;
        if (!roomId) return;

        const room = rooms.get(roomId);
        if (!room) return;

        if (socket.data.isStreamer) {
            io.to(roomId).emit('stream-ended');
            rooms.delete(roomId);
            console.log(`⏹️ Sala encerrada: ${roomId}`);
        } else {
            room.viewers.delete(socket.id);
            if (room.streamerSocket) {
                io.to(room.streamerSocket).emit('viewer-left', {
                    totalViewers: room.viewers.size,
                });
            }
        }
    });
});

server.listen(PORT, () => {
    console.log(`
    ╔══════════════════════════════════════════════════╗
    ║                                                  ║
    ║   🎮 SickyZL Server                             ║
    ║   http://localhost:${PORT}                        ║
    ║                                                  ║
    ╚══════════════════════════════════════════════════╝
    `);
});