const WebSocket = require('ws');
const http = require('http');

// Create HTTP server
const server = http.createServer();

// Create WebSocket server
const wss = new WebSocket.Server({ 
  server,
  path: '/extension-audio'
});

console.log('🔌 WebSocket server starting on port 8080...');

// Store connected clients
const clients = new Map();

wss.on('connection', (ws, req) => {
  const clientId = Date.now().toString();
  console.log(`✅ Client connected: ${clientId}`);
  
  clients.set(clientId, {
    ws,
    type: null, // 'extension' or 'voiceassistant'
    lastSeen: Date.now()
  });

  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      
      if (data.type === 'register_extension') {
        console.log(`🔌 Extension registered: ${clientId}`);
        clients.get(clientId).type = 'extension';
        
        // Notify voice assistant if connected
        const voiceAssistant = Array.from(clients.values()).find(c => c.type === 'voiceassistant');
        if (voiceAssistant) {
          voiceAssistant.ws.send(JSON.stringify({
            type: 'extension_connected',
            message: 'Extension is ready to send audio'
          }));
        }
      }
      
      else if (data.type === 'register_voiceassistant') {
        console.log(`🎤 Voice Assistant registered: ${clientId}`);
        clients.get(clientId).type = 'voiceassistant';
        
        // Notify extension if connected
        const extension = Array.from(clients.values()).find(c => c.type === 'extension');
        if (extension) {
          extension.ws.send(JSON.stringify({
            type: 'voiceassistant_connected',
            message: 'Voice Assistant is ready to receive audio'
          }));
        }
      }
      
      else if (data.type === 'request_audio_stream') {
        console.log(`🎵 Voice Assistant requesting audio stream from ${clientId}`);
        const extension = Array.from(clients.values()).find(c => c.type === 'extension');
        if (extension) {
          console.log(`📤 Sending start_audio_capture to extension`);
          extension.ws.send(JSON.stringify({
            type: 'start_audio_capture'
          }));
        } else {
          console.log(`⚠️ No extension connected, sending error to Voice Assistant`);
          ws.send(JSON.stringify({
            type: 'error',
            message: 'No extension connected'
          }));
        }
      }
      
      else if (data.type === 'audio_data') {
        console.log(`🎵 Received audio data from extension ${clientId} - ${data.audioData ? data.audioData.length : 0} bytes`);
        // Forward audio data to voice assistant
        const voiceAssistant = Array.from(clients.values()).find(c => c.type === 'voiceassistant');
        if (voiceAssistant) {
          console.log(`📤 Forwarding audio data to Voice Assistant`);
          voiceAssistant.ws.send(JSON.stringify({
            type: 'audio_data',
            audioData: data.audioData,
            timestamp: data.timestamp,
            sampleRate: data.sampleRate,
            mimeType: data.mimeType
          }));
        } else {
          console.log(`⚠️ No Voice Assistant connected to forward audio data`);
        }
      }
      
      else if (data.type === 'stop_audio_capture') {
        console.log(`🛑 Stopping audio capture from ${clientId}`);
        const extension = Array.from(clients.values()).find(c => c.type === 'extension');
        if (extension) {
          extension.ws.send(JSON.stringify({
            type: 'stop_audio_capture'
          }));
        }
      }
      
      else if (data.type === 'ping') {
        console.log(`🏓 Ping received from ${clientId}`);
        ws.send(JSON.stringify({
          type: 'pong',
          timestamp: Date.now()
        }));
      }
      
      // Update last seen
      if (clients.has(clientId)) {
        clients.get(clientId).lastSeen = Date.now();
      }
      
    } catch (error) {
      console.error('Error processing message:', error);
      ws.send(JSON.stringify({
        type: 'error',
        message: 'Invalid message format'
      }));
    }
  });

  ws.on('close', (code, reason) => {
    console.log(`❌ Client disconnected: ${clientId} - Code: ${code}, Reason: ${reason}`);
    const client = clients.get(clientId);
    if (client) {
      console.log(`📊 Client type: ${client.type}, Last seen: ${new Date(client.lastSeen).toISOString()}`);
    }
    clients.delete(clientId);
  });

  ws.on('error', (error) => {
    console.error(`❌ WebSocket error for client ${clientId}:`, error);
    console.error(`Error details:`, error.message);
    clients.delete(clientId);
  });
});

// Send heartbeat to all clients every 10 seconds
setInterval(() => {
  const now = Date.now();
  for (const [clientId, client] of clients.entries()) {
    try {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(JSON.stringify({
          type: 'heartbeat',
          timestamp: now
        }));
      }
    } catch (error) {
      console.error(`❌ Error sending heartbeat to ${clientId}:`, error);
      clients.delete(clientId);
    }
  }
}, 10000);

// Cleanup inactive clients every 30 seconds
setInterval(() => {
  const now = Date.now();
  for (const [clientId, client] of clients.entries()) {
    if (now - client.lastSeen > 30000) { // 30 seconds timeout
      console.log(`🧹 Cleaning up inactive client: ${clientId}`);
      try {
        client.ws.close();
      } catch (error) {
        console.error(`Error closing client ${clientId}:`, error);
      }
      clients.delete(clientId);
    }
  }
}, 30000);

// Start server
const PORT = 8080;
server.listen(PORT, () => {
  console.log(`🚀 WebSocket server running on ws://localhost:${PORT}/extension-audio`);
  console.log('📡 Ready to bridge Chrome extension and Voice Assistant');
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n🛑 Shutting down WebSocket server...');
  wss.close(() => {
    server.close(() => {
      console.log('✅ Server closed');
      process.exit(0);
    });
  });
});
