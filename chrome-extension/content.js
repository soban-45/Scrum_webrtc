// Simple Scrum Chrome Extension with Audio Capture
console.log("[SCRUM] Content script loaded ✅");

let isSessionActive = false;
let popup = null;
let activeMediaStream = null;

// Audio capture components
let micStream = null;
let systemStream = null;

// WebRTC Bridge for sharing audio with web app
let webAppPeerConnection = null;
let webAppSessionId = null;
let isConnectedToWebApp = false;

// Realtime transcription (WebRTC → OpenAI) state
const BACKEND_URL = (typeof window !== 'undefined' && window.localStorage && localStorage.getItem('SCRUM_BACKEND_URL')) || 'http://localhost:8000';
let micRTC = null;    // { pc, dc, stop }
let systemRTC = null; // { pc, dc, stop }
let micButtonRef = null; // Google Meet mic button reference
let micSyncObserver = null;
let micSyncInterval = null;
let lastMicMutedState = null;

// Create and show the popup card
function showPopupCard() {
  // Remove existing popup if any
  const existingPopup = document.getElementById('scrum-popup-card');
  if (existingPopup) {
    existingPopup.remove();
  }

  popup = document.createElement('div');
  popup.id = 'scrum-popup-card';
  popup.className = 'scrum-popup';
  popup.innerHTML = createPopupHTML();

  document.body.appendChild(popup);

  // Make popup draggable
  makeDraggable(popup);

  // Add event listeners
  setupPopupEventListeners(popup);
}

function createPopupHTML() {
  return `
    <div class="scrum-popup-header" id="popup-header">
      <div class="scrum-popup-title">SCRUM</div>
      <div class="popup-controls">
        <button class="scrum-control-btn" id="minimize-btn" title="Minimize">−</button>
        <button class="scrum-close" id="close-btn" title="Close">×</button>
      </div>
      <!-- Minimized state buttons (hidden by default) -->
      <div class="minimized-controls" style="display: none;">
        <button class="minimized-btn start-btn" id="minimized-start-btn" title="Start Session" ${isSessionActive ? 'disabled' : ''}>▶</button>
        <button class="minimized-btn stop-btn" id="minimized-stop-btn" title="Stop Session" ${!isSessionActive ? 'disabled' : ''}>⏹</button>
        <button class="minimized-btn expand-btn" id="expand-btn" title="Expand">□</button>
      </div>
    </div>
    <div class="scrum-popup-content" id="popup-content">
      <!-- Action Buttons -->
      <div class="scrum-popup-buttons">
        <div class="session-controls">
          <button class="scrum-popup-btn start-btn" id="start-session-btn" ${isSessionActive ? 'disabled' : ''}>
            <span>▶</span> Start Session
          </button>
          <button class="scrum-popup-btn stop-btn" id="stop-session-btn" ${!isSessionActive ? 'disabled' : ''}>
            <span>⏹</span> Stop Session
          </button>
        </div>
      </div>
    </div>
  `;
}

// Audio capture functions
async function startAudioCapture() {
  try {
    console.log("[SCRUM] Starting audio capture...");
    
    // Capture microphone
    await captureMicrophone();
    
    // Capture system audio with multiple methods
    await captureSystemAudio();

    // Start realtime transcription for mic (you) and system (others)
    await startRealtimeTranscribers();

    // Start syncing Meet mic mute state → browser mic track
    startMeetMicSync();

    // Connect to web app and share audio
    try {
      // Combine audio streams first
      const streamsToShare = [];
      if (micStream) streamsToShare.push(micStream);
      if (systemStream) streamsToShare.push(systemStream);
      
      let combinedStream = null;
      if (streamsToShare.length > 0) {
        // Create a combined stream with all available audio tracks
        combinedStream = new MediaStream();
        streamsToShare.forEach(stream => {
          stream.getAudioTracks().forEach(track => {
            // CRITICAL: Ensure track is not muted before adding
            if (track.muted) {
              console.log(`[BRIDGE] 🔇 Track ${track.label} is muted - attempting to unmute`);
              track.enabled = true;
              // Try to force unmute by recreating the track
              try {
                const newTrack = track.clone();
                newTrack.enabled = true;
                combinedStream.addTrack(newTrack);
                console.log(`[BRIDGE] ✅ Added unmuted clone of track: ${track.label}`);
              } catch (error) {
                console.warn(`[BRIDGE] ⚠️ Could not clone track, using original:`, error);
                combinedStream.addTrack(track);
              }
            } else {
              combinedStream.addTrack(track);
              console.log(`[BRIDGE] ✅ Added unmuted track: ${track.label}`);
            }
          });
        });
        console.log(`[BRIDGE] Created combined audio stream (${combinedStream.getAudioTracks().length} tracks)`);
        
        // Debug: Log the state of all tracks in the combined stream
        combinedStream.getAudioTracks().forEach((track, index) => {
          console.log(`[BRIDGE] Track ${index}: ${track.label} - enabled: ${track.enabled}, muted: ${track.muted}, readyState: ${track.readyState}`);
        });
      } else {
        console.warn("[BRIDGE] No audio streams available to share");
      }
      
      // Connect to web app with the combined audio stream
      await webAppBridge.connectToWebApp(combinedStream);
      
      if (combinedStream) {
        console.log(`[BRIDGE] ✅ Connected to web app with ${combinedStream.getAudioTracks().length} audio track(s)`);
      }
    } catch (error) {
      console.warn("[BRIDGE] Failed to connect to web app:", error);
      // Continue without web app connection
    }

    console.log("[SCRUM] Audio capture started successfully");
    
  } catch (error) {
    console.error("[SCRUM] Error starting audio capture:", error);
    throw error;
  }
}

async function captureMicrophone() {
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        sampleRate: 44100
      },
      video: false
    });

    console.log("[SCRUM] Microphone captured successfully:", {
      id: micStream.id,
      tracks: micStream.getAudioTracks().length,
      trackLabels: micStream.getAudioTracks().map(track => track.label)
    });

  } catch (error) {
    if (error.name === 'NotAllowedError') {
      throw new Error('Microphone access denied. Please allow microphone permissions.');
    }
    throw new Error(`Failed to capture microphone: ${error.message}`);
  }
}

async function captureSystemAudio() {
  try {
    console.log("[SCRUM] Starting system audio capture...");
    
    // Method 1: Use existing activeMediaStream from tab capture
    if (activeMediaStream) {
      console.log("[SCRUM] Using existing tab capture stream for system audio");
      systemStream = activeMediaStream;
      return;
    }

    // Method 2: Try Chrome Tab Capture API
    try {
      console.log("[SCRUM] Attempting Chrome Tab Capture API...");
      systemStream = await captureWithTabCaptureAPI();
      console.log("[SCRUM] Chrome Tab Capture successful");
      return;
    } catch (tabError) {
      console.warn("[SCRUM] Chrome Tab Capture failed:", tabError);
    }

    // Method 3: Try Display Media API
    try {
      console.log("[SCRUM] Attempting Display Media API...");
      systemStream = await captureWithDisplayMedia();
      console.log("[SCRUM] Display Media capture successful");
      return;
    } catch (displayError) {
      console.warn("[SCRUM] Display Media capture failed:", displayError);
    }

    throw new Error("All system audio capture methods failed");

  } catch (error) {
    console.error("[SCRUM] System audio capture failed:", error);
    // Don't throw - continue with microphone only
    console.warn("[SCRUM] Continuing with microphone audio only");
  }
}

async function captureWithTabCaptureAPI() {
  // Verify we're in Google Meet
  const currentUrl = window.location.href;
  if (!currentUrl.includes('meet.google.com/')) {
    throw new Error('Not in a Google Meet tab');
  }

  return new Promise((resolve, reject) => {
    if (typeof chrome === 'undefined' || !chrome.runtime) {
      reject(new Error('Chrome runtime API not available'));
      return;
    }

    const timeout = setTimeout(() => {
      reject(new Error('Tab capture timeout'));
    }, 5000);

    chrome.runtime.sendMessage({ action: 'captureGoogleMeetTab' }, (response) => {
      clearTimeout(timeout);
      
      if (chrome.runtime.lastError) {
        reject(new Error(`Tab capture failed: ${chrome.runtime.lastError.message}`));
        return;
      }

      if (!response || !response.success) {
        reject(new Error(response?.error || 'Tab capture failed'));
        return;
      }

      // The actual stream creation would happen in the background script
      // For this implementation, we'll create a mock stream
      resolve(new MediaStream());
    });
  });
}

async function captureWithDisplayMedia() {
  console.log("[SCRUM] Requesting display media capture...");
  
  const stream = await navigator.mediaDevices.getDisplayMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false
    },
    video: { 
      width: { ideal: 1 }, 
      height: { ideal: 1 }
    }
  });

  // Remove video tracks, keep only audio
  stream.getVideoTracks().forEach(track => {
    track.stop();
    stream.removeTrack(track);
  });

  // Verify we have audio tracks
  const audioTracks = stream.getAudioTracks();
  if (audioTracks.length === 0) {
    throw new Error('No audio tracks found. Please ensure "Share tab audio" is enabled.');
  }

  console.log("[SCRUM] Display media processed:", {
    id: stream.id,
    audioTracks: audioTracks.length,
    trackLabels: audioTracks.map(track => track.label)
  });

  return stream;
}

async function stopAudioCapture() {
  try {
    console.log("[SCRUM] Stopping audio capture...");
    
    // Stop realtime transcription
    try {
      await stopRealtimeTranscribers();
    } catch (e) {
      console.warn("[SCRUM] Realtime transcribers stop failed:", e);
    }

    // Stop Meet mic sync
    stopMeetMicSync();

    // Disconnect from web app
    try {
      webAppBridge.disconnect();
      console.log("[BRIDGE] Disconnected from web app");
    } catch (error) {
      console.warn("[BRIDGE] Error disconnecting from web app:", error);
    }

    // Stop microphone stream
    if (micStream) {
      micStream.getTracks().forEach(track => {
        track.stop();
      });
      micStream = null;
      console.log("[SCRUM] Microphone stream stopped");
    }

    // Stop system stream (if different from activeMediaStream)
    if (systemStream && systemStream !== activeMediaStream) {
      systemStream.getTracks().forEach(track => {
        track.stop();
      });
      console.log("[SCRUM] System audio stream stopped");
    }
    systemStream = null;
    
    console.log("[SCRUM] Audio capture stopped successfully");

  } catch (error) {
    console.error("[SCRUM] Error stopping audio capture:", error);
  }
}

// ---------------------------
// Realtime transcription logic
// ---------------------------

async function startRealtimeTranscribers() {
  // Mic → "you"
  if (micStream && !micRTC) {
    try {
      micRTC = await createRealtimeTranscriber(micStream, 'you');
    } catch (e) {
      console.warn('[SCRUM] Failed to start mic transcriber:', e);
    }
  }

  // System/tab → "others"
  if (systemStream && !systemRTC) {
    try {
      systemRTC = await createRealtimeTranscriber(systemStream, 'others');
    } catch (e) {
      console.warn('[SCRUM] Failed to start system transcriber:', e);
    }
  }
}

async function stopRealtimeTranscribers() {
  if (micRTC && typeof micRTC.stop === 'function') {
    try { await micRTC.stop(); } catch (_) {}
  }
  micRTC = null;

  if (systemRTC && typeof systemRTC.stop === 'function') {
    try { await systemRTC.stop(); } catch (_) {}
  }
  systemRTC = null;
}

async function createRealtimeTranscriber(stream, label) {
  console.log(`[SCRUM][${label}] Starting realtime transcriber...`);

  const pc = new RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
  });

  // Optional: attach remote audio (muted) if model sends any audio back
  pc.ontrack = (event) => {
    try {
      const remoteAudio = document.getElementById(`scrum-remote-audio-${label}`) || (() => {
        const el = document.createElement('audio');
        el.id = `scrum-remote-audio-${label}`;
        el.autoplay = true;
        el.muted = true;
        el.style.display = 'none';
        document.body.appendChild(el);
        return el;
      })();
      remoteAudio.srcObject = event.streams[0];
    } catch (e) {
      console.warn(`[SCRUM][${label}] Failed to attach remote audio:`, e);
    }
  };

  const dc = pc.createDataChannel('oai-events', { ordered: true, protocol: 'json' });

  function sendData(msg) {
    try {
      if (dc.readyState === 'open') {
        dc.send(JSON.stringify(msg));
      }
    } catch (e) {
      console.warn(`[SCRUM][${label}] Failed to send data on DC:`, e);
    }
  }

  dc.addEventListener('open', () => {
    console.log(`[SCRUM][${label}] Data channel opened - sending session.update`);
    const sessionUpdate = {
      type: 'session.update',
      session: {
        turn_detection: {
          type: 'server_vad',
          threshold: 0.6,
          prefix_padding_ms: 500,
          silence_duration_ms: 2000
        },
        input_audio_transcription: {
          model: 'whisper-1',
          language: 'en'
        }
      }
    };
    sendData(sessionUpdate);
  });

  dc.addEventListener('message', (event) => {
    try {
      const data = JSON.parse(event.data);
      handleRealtimeEventForLabel(data, label);
    } catch (e) {
      // Non-JSON messages can be ignored
    }
  });

  // Add the audio track to peer connection
  const [audioTrack] = stream.getAudioTracks();
  if (audioTrack) {
    pc.addTrack(audioTrack, stream);
  } else {
    console.warn(`[SCRUM][${label}] No audio track to add`);
  }

  // Offer/answer via backend signaling
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);

  const resp = await fetch(`${BACKEND_URL}/webrtc-signal/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sdp: pc.localDescription.sdp,
      session_params: {
        model: 'gpt-4o-realtime-preview-2024-12-17'
      }
    })
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Signaling failed (${resp.status}): ${text}`);
  }

  const { sdp } = await resp.json();
  await pc.setRemoteDescription({ type: 'answer', sdp });

  async function stop() {
    try { dc.close(); } catch (_) {}
    try { pc.getSenders().forEach(s => { try { s.track && s.track.stop(); } catch (_) {} }); } catch (_) {}
    try { pc.close(); } catch (_) {}
    console.log(`[SCRUM][${label}] Realtime transcriber stopped`);
  }

  console.log(`[SCRUM][${label}] Realtime transcriber running`);
  return { pc, dc, stop };
}

function handleRealtimeEventForLabel(event, label) {
  // Live deltas of user input transcription
  if (event.type === 'conversation.item.input_audio_transcription.delta') {
    if (event.delta) {
      console.log(`[SCRUM][${label}]`, 'Δ', event.delta);
    }
    return;
  }

  // Final transcript for a segment
  if (event.type === 'conversation.item.input_audio_transcription.completed') {
    const text = (event.transcript || '').trim();
    if (text) {
      console.log(`[SCRUM][${label}]`, '✓', text);
    }
    return;
  }
}

// ---------------------------
// Google Meet mic mute sync
// ---------------------------

function startMeetMicSync() {
  try {
    // Try to find the mic button by aria-label variations
    micButtonRef = findMeetMicButton();
    lastMicMutedState = null; // reset

    // Observe changes in attributes which may signal mute/unmute
    if (micButtonRef && typeof MutationObserver !== 'undefined') {
      micSyncObserver = new MutationObserver(() => syncMicStateFromMeet());
      micSyncObserver.observe(micButtonRef, { attributes: true, attributeFilter: ['aria-label', 'data-is-muted', 'data-tooltip'] });
    }

    // Polling fallback: sometimes Meet updates are elsewhere; scan periodically
    if (!micSyncInterval) {
      micSyncInterval = setInterval(() => {
        if (!isSessionActive) return; // only while active
        if (!micButtonRef) micButtonRef = findMeetMicButton();
        syncMicStateFromMeet();
      }, 800);
    }

    // Initial sync
    syncMicStateFromMeet();
  } catch (e) {
    console.warn('[SCRUM] Failed to start Meet mic sync:', e);
  }
}

function stopMeetMicSync() {
  try { if (micSyncInterval) clearInterval(micSyncInterval); } catch (_) {}
  micSyncInterval = null;
  try { micSyncObserver && micSyncObserver.disconnect(); } catch (_) {}
  micSyncObserver = null;
  micButtonRef = null;
  lastMicMutedState = null;
}

function findMeetMicButton() {
  // Meet has buttons with aria-label like "Turn off microphone (Ctrl + D)" or "Turn on microphone..."
  // We look for a button with a microphone role/icon or tooltip
  const candidates = [
    ...document.querySelectorAll('button[aria-label*="microphone" i]'),
    ...document.querySelectorAll('button[data-tooltip*="microphone" i]'),
    ...document.querySelectorAll('button[aria-label*="mic" i]')
  ];
  // Prefer the one in the call controls toolbar
  const toolbar = document.querySelector('[aria-label="Call controls"]');
  if (toolbar) {
    const inToolbar = candidates.filter(btn => toolbar.contains(btn));
    if (inToolbar.length) return inToolbar[0];
  }
  return candidates[0] || null;
}

function isMeetMicMutedFromLabel(label) {
  if (!label) return null;
  const s = label.toLowerCase();
  // When mic is currently ON, label often offers the action "Turn off microphone"
  // When mic is currently OFF, label often offers "Turn on microphone"
  if (s.includes('turn on microphone')) return true;   // currently muted
  if (s.includes('turn off microphone')) return false; // currently unmuted
  if (s.includes('muted')) return true;
  if (s.includes('unmuted')) return false;
  return null; // unknown
}

function readMeetMicMutedState() {
  if (!micButtonRef) return null;
  const aria = micButtonRef.getAttribute('aria-label') || '';
  const dataIsMuted = micButtonRef.getAttribute('data-is-muted');
  const tooltip = micButtonRef.getAttribute('data-tooltip') || '';

  // Prefer aria-label heuristic
  const fromAria = isMeetMicMutedFromLabel(aria);
  if (fromAria !== null) return fromAria;

  // Fallback to data attributes / tooltip hints
  if (typeof dataIsMuted === 'string') {
    if (dataIsMuted === 'true') return true;
    if (dataIsMuted === 'false') return false;
  }
  const fromTip = isMeetMicMutedFromLabel(tooltip);
  if (fromTip !== null) return fromTip;

  return null;
}

function syncMicStateFromMeet() {
  if (!isSessionActive) return;
  const muted = readMeetMicMutedState();
  if (muted === null) return; // unknown
  if (muted === lastMicMutedState) return; // no change
  lastMicMutedState = muted;

  // Toggle our mic track enabled flag
  if (micStream) {
    const tracks = micStream.getAudioTracks();
    for (const t of tracks) {
      t.enabled = !muted;
    }
  }

  // Also toggle any sender track on active PC (micRTC)
  if (micRTC && micRTC.pc) {
    const senders = micRTC.pc.getSenders ? micRTC.pc.getSenders() : [];
    for (const s of senders) {
      if (s.track && s.track.kind === 'audio') {
        s.track.enabled = !muted;
      }
    }
  }

  console.log('[SCRUM] Synced mic', muted ? 'muted' : 'unmuted', 'from Google Meet');
}

// ---------------------------
// WebRTC Bridge for Web App Communication
// ---------------------------

class WebAppAudioBridge {
  constructor() {
    this.peerConnection = null;
    this.sessionId = null;
    this.isConnected = false;
    this.dataChannel = null;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 3;
  }

  async connectToWebApp(audioStream = null) {
    try {
      console.log('[BRIDGE] Connecting to web app...');
      
      // Create peer connection
      this.peerConnection = new RTCPeerConnection({
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' }
        ]
      });

      // Set up event handlers
      this.setupPeerConnectionHandlers();

      // Create data channel for communication
      this.dataChannel = this.peerConnection.createDataChannel('extension-webapp', {
        ordered: true
      });

      
      
      this.dataChannel.onopen = () => {
        console.log('[BRIDGE] Data channel opened');
        this.isConnected = true;
        this.sendStatus('connected');
      };

      this.dataChannel.onclose = () => {
        console.log('[BRIDGE] Data channel closed');
        this.isConnected = false;
      };

      // Add audio tracks BEFORE creating offer if available
      if (audioStream) {
        const audioTracks = audioStream.getAudioTracks();
        audioTracks.forEach(track => {
          console.log(`[BRIDGE] Adding audio track to offer: ${track.label}`);
          this.peerConnection.addTrack(track, audioStream);
        });
      }
      
      // Create offer
      const offer = await this.peerConnection.createOffer({
        offerToReceiveAudio: false, // We're sending audio, not receiving
        offerToReceiveVideo: false
      });
      await this.peerConnection.setLocalDescription(offer);

      // Send offer to backend
      const response = await this.sendSignalingMessage({
        sdp: offer.sdp,
        type: 'offer',
        source: 'extension'
      });

      if (response.success) {
        this.sessionId = response.session_id;
        console.log(`[BRIDGE] Offer sent, session ID: ${this.sessionId}`);
        console.log(`[BRIDGE] 📋 Extension is ready! Web app can connect using session: ${this.sessionId}`);
        
        // Wait for web app to respond with answer (non-blocking)
        this.waitForWebAppAnswer().catch(error => {
          console.log('[BRIDGE] Web app connection will be attempted when web app starts');
        });
      } else {
        throw new Error('Failed to send offer: ' + response.error);
      }

    } catch (error) {
      console.error('[BRIDGE] Failed to connect to web app:', error);
      throw error;
    }
  }

  setupPeerConnectionHandlers() {
    this.peerConnection.onicecandidate = (event) => {
      if (event.candidate) {
        console.log('[BRIDGE] ICE candidate generated');
        // In a full implementation, you'd exchange ICE candidates
        // For simplicity, we're relying on STUN servers
      }
    };

    this.peerConnection.onconnectionstatechange = () => {
      console.log('[BRIDGE] Connection state:', this.peerConnection.connectionState);
      
      if (this.peerConnection.connectionState === 'connected') {
        this.isConnected = true;
        this.reconnectAttempts = 0;
        console.log('[BRIDGE] ✅ Successfully connected to web app');
      } else if (this.peerConnection.connectionState === 'disconnected' || 
                 this.peerConnection.connectionState === 'failed') {
        this.isConnected = false;
        this.handleDisconnection();
      }
    };

    this.peerConnection.ontrack = (event) => {
      console.log('[BRIDGE] Received track from web app:', event.track.kind);
    };
  }

  async waitForWebAppAnswer() {
    const maxWaitTime = 30000; // 30 seconds - give more time
    const pollInterval = 1000; // 1 second - less aggressive polling
    let waited = 0;

    console.log('[BRIDGE] Waiting for web app to connect and respond...');

    while (waited < maxWaitTime) {
      try {
        const response = await chrome.runtime.sendMessage({
          action: 'proxyAPI',
          url: `${BACKEND_URL}/get-webrtc-session/?session_id=${this.sessionId}&source=extension`,
          method: 'GET'
        });

        if (response.ok && response.data.success) {
          // Got the answer from web app
          await this.peerConnection.setRemoteDescription({
            type: 'answer',
            sdp: response.data.sdp
          });
          
          console.log('[BRIDGE] ✅ Received answer from web app, connection established');
          return;
        }
      } catch (error) {
        // Only log every 5 seconds to avoid spam
        if (waited % 5000 === 0) {
          console.log(`[BRIDGE] Still waiting for web app answer... (${waited/1000}s elapsed)`);
        }
      }

      await new Promise(resolve => setTimeout(resolve, pollInterval));
      waited += pollInterval;
    }

    console.warn('[BRIDGE] No web app response after 30 seconds. The extension offer is available for when the web app starts.');
    // Don't throw error - just log warning and continue
    // The web app can still connect later and pick up the offer
  }

  async sendSignalingMessage(data) {
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'proxyAPI',
        url: `${BACKEND_URL}/extension-webrtc-bridge/`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: data
      });

      if (response.ok) {
        return response.data;
      } else {
        throw new Error(response.error || 'Signaling failed');
      }
    } catch (error) {
      console.error('[BRIDGE] Signaling error:', error);
      throw error;
    }
  }

  async shareAudioStream(stream) {
    if (!this.peerConnection || !stream) {
      console.warn('[BRIDGE] Cannot share audio: no peer connection or stream');
      return;
    }

    try {
      // This method is now mainly for updating audio tracks after initial connection
      console.log('[BRIDGE] Updating audio tracks...');
      
      // Remove existing audio tracks
      const senders = this.peerConnection.getSenders();
      senders.forEach(sender => {
        if (sender.track && sender.track.kind === 'audio') {
          this.peerConnection.removeTrack(sender);
        }
      });

      // Add new audio tracks
      const audioTracks = stream.getAudioTracks();
      audioTracks.forEach(track => {
        console.log(`[BRIDGE] Adding updated audio track: ${track.label}`);
        this.peerConnection.addTrack(track, stream);
      });

      // Notify web app about the stream update
      this.sendStatus('streaming', {
        trackCount: audioTracks.length,
        trackLabels: audioTracks.map(t => t.label)
      });

      console.log(`[BRIDGE] ✅ Updated ${audioTracks.length} audio track(s)`);
    } catch (error) {
      console.error('[BRIDGE] Failed to update audio stream:', error);
    }
  }

  async sendStatus(status, audioInfo = {}) {
    if (!this.sessionId) return;

    try {
      await chrome.runtime.sendMessage({
        action: 'proxyAPI',
        url: `${BACKEND_URL}/extension-audio-status/`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: {
          session_id: this.sessionId,
          status: status,
          audio_info: audioInfo
        }
      });
    } catch (error) {
      console.warn('[BRIDGE] Failed to send status:', error);
    }
  }

  handleDisconnection() {
    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++;
      console.log(`[BRIDGE] Attempting to reconnect (${this.reconnectAttempts}/${this.maxReconnectAttempts})...`);
      
      setTimeout(() => {
        this.connectToWebApp().catch(error => {
          console.error('[BRIDGE] Reconnection failed:', error);
        });
      }, 2000 * this.reconnectAttempts); // Exponential backoff
    } else {
      console.error('[BRIDGE] Max reconnection attempts reached');
    }
  }

  disconnect() {
    if (this.dataChannel) {
      this.dataChannel.close();
      this.dataChannel = null;
    }

    if (this.peerConnection) {
      this.peerConnection.close();
      this.peerConnection = null;
    }

    this.isConnected = false;
    this.sessionId = null;
    console.log('[BRIDGE] Disconnected from web app');
  }
}

// Global instance
const webAppBridge = new WebAppAudioBridge();
// Make popup draggable
function makeDraggable(popup) {
  const header = popup.querySelector('#popup-header');
  let isDragging = false;
  let currentX = 0;
  let currentY = 0;
  let initialX = 0;
  let initialY = 0;
  let xOffset = 0;
  let yOffset = 0;

  header.addEventListener('mousedown', dragStart);
  document.addEventListener('mousemove', dragMove);
  document.addEventListener('mouseup', dragEnd);

  function dragStart(e) {
    if (e.target.closest('.popup-controls')) return; // Don't drag when clicking controls

    initialX = e.clientX - xOffset;
    initialY = e.clientY - yOffset;

    if (e.target === header || header.contains(e.target)) {
      isDragging = true;
      header.style.cursor = 'grabbing';
      popup.style.transition = 'none'; // Disable transition during drag
    }
  }

  function dragMove(e) {
    if (isDragging) {
      e.preventDefault();
      currentX = e.clientX - initialX;
      currentY = e.clientY - initialY;

      xOffset = currentX;
      yOffset = currentY;

      popup.style.transform = `translate(${currentX}px, ${currentY}px)`;
      popup.style.position = 'fixed'; // Ensure position is fixed for transform
    }
  }

  function dragEnd() {
    if (isDragging) {
      initialX = currentX;
      initialY = currentY;
      isDragging = false;
      header.style.cursor = 'grab';
      popup.style.transition = 'transform 0.2s ease-out'; // Re-enable transition
    }
  }
}

// Refresh popup UI
function refreshPopup() {
  if (popup) {
    popup.innerHTML = createPopupHTML();
    makeDraggable(popup);
    setupPopupEventListeners(popup);
  }
}

// Setup popup event listeners
function setupPopupEventListeners(popup) {
  const closeBtn = popup.querySelector('#close-btn');
  const minimizeBtn = popup.querySelector('#minimize-btn');
  const startBtn = popup.querySelector('#start-session-btn');
  const stopBtn = popup.querySelector('#stop-session-btn');

  let isMinimized = false;

  // Close button
  closeBtn.addEventListener('click', () => {
    popup.remove();
  });

  // Minimize/Maximize button
  minimizeBtn.addEventListener('click', () => {
    if (isMinimized) {
      // Expand
      popup.classList.remove('minimized');
      minimizeBtn.innerHTML = '−';
      minimizeBtn.title = 'Minimize';
      popup.querySelector('.popup-controls').style.display = 'flex';
      popup.querySelector('.minimized-controls').style.display = 'none';
      isMinimized = false;
    } else {
      // Minimize
      popup.classList.add('minimized');
      minimizeBtn.innerHTML = '□';
      minimizeBtn.title = 'Expand';
      popup.querySelector('.popup-controls').style.display = 'none';
      popup.querySelector('.minimized-controls').style.display = 'flex';
      isMinimized = true;
    }
  });

  // Start session
  startBtn.addEventListener('click', async () => {
    if (isSessionActive) {
      alert("Session is already active.");
      return;
    }
    try {
      // Ask background to open the tab picker and return a streamId
      const { success, streamId, error } = await chrome.runtime.sendMessage({ action: "START_TAB_CAPTURE" });
      if (!success || !streamId) {
        console.warn("[SCRUM] Failed to get streamId:", error);
        alert("Capture was canceled or failed.");
        return;
      }

      // Create a MediaStream using the special Chrome constraint for desktop capture
      const constraints = {
        audio: {
          mandatory: {
            chromeMediaSource: "desktop",
            chromeMediaSourceId: streamId
          }
        },
        video: {
          mandatory: {
            chromeMediaSource: "desktop",
            chromeMediaSourceId: streamId
          }
        }
      };

      activeMediaStream = await navigator.mediaDevices.getUserMedia(constraints);

      // Start audio capture after getting the media stream
      await startAudioCapture();

      isSessionActive = true;
      console.log("[SCRUM] Session started and capturing tab audio");
      refreshPopup();
      
    } catch (err) {
      console.error("[SCRUM] Error starting capture:", err);
      alert("Failed to start capture: " + err);
    }
  });

  // Stop session
  stopBtn.addEventListener('click', async () => {
    if (!isSessionActive) {
      alert("No active session to stop.");
      return;
    }

    try { 
      await chrome.runtime.sendMessage({ action: "STOP_TAB_CAPTURE" }); 
    } catch (e) {
      console.warn("[SCRUM] Background message failed:", e);
    }

    // Stop audio capture
    try {
      await stopAudioCapture();
    } catch (e) {
      console.warn("[SCRUM] Audio capture stop failed:", e);
    }

    // Clean up media stream
    try {
      if (activeMediaStream) {
        activeMediaStream.getTracks().forEach(t => t.stop());
      }
    } catch (e) {
      console.warn("[SCRUM] Media stream cleanup failed:", e);
    }
    activeMediaStream = null;

    isSessionActive = false;
    console.log("[SCRUM] Session stopped and capture cleaned up");
    refreshPopup();
  });

  // Setup minimized state buttons
  const minimizedStartBtn = popup.querySelector('#minimized-start-btn');
  const minimizedStopBtn = popup.querySelector('#minimized-stop-btn');
  const expandBtn = popup.querySelector('#expand-btn');

  if (minimizedStartBtn) {
    minimizedStartBtn.addEventListener('click', () => {
      startBtn.click(); // Reuse main start button logic
    });
  }

  if (minimizedStopBtn) {
    minimizedStopBtn.addEventListener('click', () => {
      stopBtn.click(); // Reuse main stop button logic
    });
  }

  if (expandBtn) {
    expandBtn.addEventListener('click', () => {
      popup.classList.remove('minimized');
      minimizeBtn.innerHTML = '−';
      minimizeBtn.title = 'Minimize';
      popup.querySelector('.popup-controls').style.display = 'flex';
      popup.querySelector('.minimized-controls').style.display = 'none';
      isMinimized = false;
    });
  }
}

// Wait until Google Meet toolbar is ready
function waitForToolbar() {
  const toolbar = document.querySelector('[aria-label="Call controls"]');
  if (toolbar) {
    // Prevent duplicate button injection
    if (!document.getElementById("scrum-btn")) {
      const btn = document.createElement("button");
      btn.id = "scrum-btn";
      btn.innerText = "SCRUM";
      btn.style.cssText = `
        background: #1a73e8;
        color: white;
        border: none;
        padding: 6px 12px;
        margin-left: 10px;
        border-radius: 8px;
        font-size: 14px;
        cursor: pointer;
      `;

      btn.addEventListener("click", () => {
        showPopupCard();
      });

      toolbar.appendChild(btn);
    }
  } else {
    setTimeout(waitForToolbar, 2000);
  }
}

// Load external CSS file for popup styles
function loadPopupStyles() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.type = 'text/css';
  link.href = chrome.runtime.getURL('content.css');
  (document.head || document.documentElement).appendChild(link);
}

window.getScrumSessionInfo = () => {
  console.log("[SCRUM] Session Info:", {
    isSessionActive,
    hasActiveMediaStream: !!activeMediaStream,
    hasMicStream: !!micStream,
    hasSystemStream: !!systemStream,
    micStreamTracks: micStream?.getAudioTracks().length || 0,
    systemStreamTracks: systemStream?.getAudioTracks().length || 0
  });
};

// Initialize popup styles when the script loads
loadPopupStyles();

// Run after page loads
window.addEventListener("load", () => {
  waitForToolbar();
});