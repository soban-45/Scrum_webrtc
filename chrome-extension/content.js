// Simple Scrum Chrome Extension with Audio Capture
console.log("[SCRUM] Content script loaded ✅");

let isSessionActive = false;
let popup = null;
let activeMediaStream = null;

// Audio capture components
let micStream = null;
let systemStream = null;
let audioContext = null;
let micAnalyzer = null;
let systemAnalyzer = null;
let audioLevelInterval = null;

// WebSocket connection to Voice Assistant
let websocket = null;
let audioProcessor = null;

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

// WebSocket connection functions
function connectToVoiceAssistant() {
  try {
    console.log("[SCRUM] Connecting to Voice Assistant WebSocket...");
    
    websocket = new WebSocket('ws://localhost:8080/extension-audio');
    
    websocket.onopen = () => {
      console.log("[SCRUM] ✅ Connected to Voice Assistant");
      // Register as extension
      websocket.send(JSON.stringify({
        type: 'register_extension'
      }));
    };
    
    websocket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        
        if (data.type === 'voiceassistant_connected') {
          console.log("[SCRUM] 🎤 Voice Assistant is ready");
        }
        
        else if (data.type === 'start_audio_capture') {
          console.log("[SCRUM] 🎵 Starting audio capture for Voice Assistant");
          startAudioCapture();
        }
        
        else if (data.type === 'stop_audio_capture') {
          console.log("[SCRUM] 🛑 Stopping audio capture");
          stopAudioCapture();
        }
        
      } catch (error) {
        console.error("[SCRUM] Error processing WebSocket message:", error);
      }
    };
    
    websocket.onerror = (error) => {
      console.error("[SCRUM] WebSocket error:", error);
    };
    
    websocket.onclose = () => {
      console.log("[SCRUM] WebSocket connection closed");
      websocket = null;
    };
    
  } catch (error) {
    console.error("[SCRUM] Failed to connect to Voice Assistant:", error);
  }
}

function disconnectFromVoiceAssistant() {
  if (websocket) {
    websocket.close();
    websocket = null;
    console.log("[SCRUM] Disconnected from Voice Assistant");
  }
}

// Audio capture functions
async function startAudioCapture() {
  try {
    console.log("[SCRUM] Starting audio capture...");
    
    // Initialize audio context
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    console.log("[SCRUM] Audio context initialized:", {
      sampleRate: audioContext.sampleRate,
      state: audioContext.state
    });

    // Capture microphone
    await captureMicrophone();
    
    // Capture system audio with multiple methods
    await captureSystemAudio();

    // Start audio level monitoring (console only)
    startAudioLevelMonitoring();
    
    // Start audio processing for Voice Assistant
    startAudioProcessing();
    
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

    // Setup microphone audio analyzer
    setupMicrophoneAnalyzer();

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
      setupSystemAudioAnalyzer();
      return;
    }

    // Method 2: Try Chrome Tab Capture API
    try {
      console.log("[SCRUM] Attempting Chrome Tab Capture API...");
      systemStream = await captureWithTabCaptureAPI();
      console.log("[SCRUM] Chrome Tab Capture successful");
      setupSystemAudioAnalyzer();
      return;
    } catch (tabError) {
      console.warn("[SCRUM] Chrome Tab Capture failed:", tabError);
    }

    // Method 3: Try Display Media API
    try {
      console.log("[SCRUM] Attempting Display Media API...");
      systemStream = await captureWithDisplayMedia();
      console.log("[SCRUM] Display Media capture successful");
      setupSystemAudioAnalyzer();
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

function setupMicrophoneAnalyzer() {
  if (audioContext && micStream) {
    micAnalyzer = audioContext.createAnalyser();
    micAnalyzer.fftSize = 256;
    const micSource = audioContext.createMediaStreamSource(micStream);
    micSource.connect(micAnalyzer);
    console.log("[SCRUM] Microphone analyzer setup complete");
  }
}

function setupSystemAudioAnalyzer() {
  if (audioContext && systemStream) {
    try {
      systemAnalyzer = audioContext.createAnalyser();
      systemAnalyzer.fftSize = 256;
      const systemSource = audioContext.createMediaStreamSource(systemStream);
      systemSource.connect(systemAnalyzer);
      console.log("[SCRUM] System audio analyzer setup complete");
    } catch (error) {
      console.warn("[SCRUM] System audio analyzer setup failed:", error);
    }
  }
}

function startAudioLevelMonitoring() {
  if (audioLevelInterval) {
    clearInterval(audioLevelInterval);
  }

  audioLevelInterval = setInterval(() => {
    const levels = getAudioLevels();
    
    // Console logging for debugging
    if (levels.mic > 0.1 || levels.system > 0.1) {
      console.log("[SCRUM] Audio Levels - Mic:", (levels.mic * 100).toFixed(1) + "%, System:", (levels.system * 100).toFixed(1) + "%");
    }
  }, 200); // Update every 200ms for console logging
}

function getAudioLevels() {
  const levels = { mic: 0, system: 0 };

  // Get microphone level
  if (micAnalyzer) {
    const micData = new Uint8Array(micAnalyzer.frequencyBinCount);
    micAnalyzer.getByteFrequencyData(micData);
    levels.mic = Math.max(...micData) / 255;
  }

  // Get system audio level
  if (systemAnalyzer) {
    const systemData = new Uint8Array(systemAnalyzer.frequencyBinCount);
    systemAnalyzer.getByteFrequencyData(systemData);
    levels.system = Math.max(...systemData) / 255;
  }

  return levels;
}

function startAudioProcessing() {
  if (!audioContext || !websocket) {
    console.warn("[SCRUM] Cannot start audio processing - missing audio context or WebSocket");
    return;
  }

  try {
    console.log("[SCRUM] Starting audio processing for Voice Assistant...");
    
    // Use the modern approach with MediaRecorder for better compatibility
    let combinedStream = null;
    
    // Create a combined stream from microphone and system audio
    if (micStream && systemStream) {
      // Combine both streams
      const micTracks = micStream.getAudioTracks();
      const systemTracks = systemStream.getAudioTracks();
      combinedStream = new MediaStream([...micTracks, ...systemTracks]);
    } else if (micStream) {
      combinedStream = micStream;
    } else if (systemStream) {
      combinedStream = systemStream;
    }
    
    if (!combinedStream) {
      console.error("[SCRUM] No audio streams available for processing");
      return;
    }
    
    // Use MediaRecorder for audio capture (more reliable than ScriptProcessor)
    const mediaRecorder = new MediaRecorder(combinedStream, {
      mimeType: 'audio/webm;codecs=opus',
      audioBitsPerSecond: 128000
    });
    
    let audioChunks = [];
    
    mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        audioChunks.push(event.data);
        
        // Convert blob to array buffer and send
        const reader = new FileReader();
        reader.onload = () => {
          if (websocket && websocket.readyState === WebSocket.OPEN) {
            const arrayBuffer = reader.result;
            const uint8Array = new Uint8Array(arrayBuffer);
            
            websocket.send(JSON.stringify({
              type: 'audio_data',
              audioData: Array.from(uint8Array),
              timestamp: Date.now(),
              sampleRate: audioContext.sampleRate,
              mimeType: 'audio/webm;codecs=opus'
            }));
          }
        };
        reader.readAsArrayBuffer(event.data);
      }
    };
    
    mediaRecorder.onerror = (error) => {
      console.error("[SCRUM] MediaRecorder error:", error);
    };
    
    // Start recording with small time slices for real-time streaming
    mediaRecorder.start(100); // Record in 100ms chunks
    
    // Store the media recorder for cleanup
    audioProcessor = mediaRecorder;
    
    console.log("[SCRUM] Audio processing started successfully with MediaRecorder");
    
  } catch (error) {
    console.error("[SCRUM] Error starting audio processing:", error);
    
    // Fallback to the old method if MediaRecorder fails
    console.log("[SCRUM] Falling back to ScriptProcessor method...");
    startAudioProcessingFallback();
  }
}

function startAudioProcessingFallback() {
  try {
    console.log("[SCRUM] Starting fallback audio processing...");
    
    // Create a processor node to capture audio data (deprecated but functional)
    const bufferSize = 4096;
    audioProcessor = audioContext.createScriptProcessor(bufferSize, 1, 1);
    
    // Connect microphone to processor
    if (micStream) {
      const micSource = audioContext.createMediaStreamSource(micStream);
      micSource.connect(audioProcessor);
    }
    
    // Connect system audio to processor
    if (systemStream) {
      const systemSource = audioContext.createMediaStreamSource(systemStream);
      systemSource.connect(audioProcessor);
    }
    
    // Process audio data
    audioProcessor.onaudioprocess = (event) => {
      if (!websocket || websocket.readyState !== WebSocket.OPEN) {
        return;
      }
      
      try {
        const inputBuffer = event.inputBuffer;
        const inputData = inputBuffer.getChannelData(0);
        
        // Convert Float32Array to ArrayBuffer for transmission
        const audioData = new Float32Array(inputData);
        const arrayBuffer = audioData.buffer.slice(audioData.byteOffset, audioData.byteOffset + audioData.byteLength);
        
        // Send audio data to Voice Assistant
        websocket.send(JSON.stringify({
          type: 'audio_data',
          audioData: Array.from(new Uint8Array(arrayBuffer)),
          timestamp: Date.now(),
          sampleRate: audioContext.sampleRate
        }));
        
      } catch (error) {
        console.error("[SCRUM] Error processing audio data:", error);
      }
    };
    
    console.log("[SCRUM] Fallback audio processing started successfully");
    
  } catch (error) {
    console.error("[SCRUM] Error starting fallback audio processing:", error);
  }
}

function stopAudioProcessing() {
  if (audioProcessor) {
    if (audioProcessor.stop) {
      // MediaRecorder
      audioProcessor.stop();
    } else {
      // ScriptProcessor
      audioProcessor.disconnect();
    }
    audioProcessor = null;
    console.log("[SCRUM] Audio processing stopped");
  }
}

async function stopAudioCapture() {
  try {
    console.log("[SCRUM] Stopping audio capture...");
    
    // Stop audio processing
    stopAudioProcessing();
    
    // Stop audio level monitoring
    if (audioLevelInterval) {
      clearInterval(audioLevelInterval);
      audioLevelInterval = null;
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
    
    // Clean up analyzers
    micAnalyzer = null;
    systemAnalyzer = null;

    // Close audio context
    if (audioContext) {
      await audioContext.close();
      audioContext = null;
      console.log("[SCRUM] Audio context closed");
    }

    console.log("[SCRUM] Audio capture stopped successfully");

  } catch (error) {
    console.error("[SCRUM] Error stopping audio capture:", error);
  }
}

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

      // Connect to Voice Assistant
      connectToVoiceAssistant();

      // Start audio capture after getting the media stream
      await startAudioCapture();

      isSessionActive = true;
      console.log("[SCRUM] Session started and capturing tab with audio monitoring");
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

    // Disconnect from Voice Assistant
    disconnectFromVoiceAssistant();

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

// Debug functions for console testing
window.getScrumAudioLevels = () => {
  const levels = getAudioLevels();
  console.log("[SCRUM] Current Audio Levels:", {
    microphone: (levels.mic * 100).toFixed(1) + "%",
    system: (levels.system * 100).toFixed(1) + "%",
    isSessionActive,
    hasMicStream: !!micStream,
    hasSystemStream: !!systemStream,
    hasAudioContext: !!audioContext
  });
  return levels;
};

window.getScrumSessionInfo = () => {
  console.log("[SCRUM] Session Info:", {
    isSessionActive,
    hasActiveMediaStream: !!activeMediaStream,
    hasMicStream: !!micStream,
    hasSystemStream: !!systemStream,
    hasAudioContext: !!audioContext,
    audioContextState: audioContext?.state,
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