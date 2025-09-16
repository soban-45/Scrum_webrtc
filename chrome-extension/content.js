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


async function stopAudioCapture() {
  try {
    console.log("[SCRUM] Stopping audio capture...");
    
    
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