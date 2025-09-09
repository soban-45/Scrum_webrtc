
console.log("[AI SCRUM] Background service worker loaded ✅");

let peerConnection = null;
let dataChannel = null;
let isConnected = false;
let bridgePc = null;
let bridgeSessionId = null;
let aiRemoteTrack = null;
const BACKEND_BASE = "http://127.0.0.1:8000";

// Listen for messages from content.js
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log("[AI SCRUM] Message received:", message);

  if (message.action === "startBot") {
    console.log("[AI SCRUM] Starting bot for Meet URL:", message.meetUrl);

    (async () => {
      try {
        // 1) Create a bridge session to connect extension → bot
        const createRes = await fetch(`${BACKEND_BASE}/bridge/create-session/`, {
          method: "POST",
        });
        const createData = await createRes.json();
        bridgeSessionId = createData.session_id;
        console.log("[Bridge] Created session:", bridgeSessionId);

        // 2) Start the bot with session_id so it can pull offer/answer
        const startRes = await fetch(`${BACKEND_BASE}/start-bot/`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ meet_url: message.meetUrl, session_id: bridgeSessionId })
        });
        const data = await startRes.json();
        console.log("[AI SCRUM] Backend response ✅:", data);
        sendResponse({ success: true, data });
      } catch (error) {
        console.error("[AI SCRUM] Backend error ❌:", error);
        sendResponse({ success: false, error: error?.message || String(error) });
      }
    })();

    // Important: return true to keep sendResponse alive
    return true;
  }

  if (message.action === "connectWebRTC") {
    console.log("[AI SCRUM] Forwarding WebRTC connect to content script...");
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (!tabs[0]) {
        sendResponse({ success: false, error: "No active tab found" });
        return;
      }
      chrome.tabs.sendMessage(tabs[0].id, { action: "connectWebRTC" }, (resp) => {
        if (chrome.runtime.lastError) {
          console.warn("[AI SCRUM] Could not message content:", chrome.runtime.lastError.message);
          sendResponse({ success: false, error: chrome.runtime.lastError.message });
          return;
        }
        sendResponse(resp || { success: true, message: "WebRTC connect forwarded" });
      });
    });
    return true;
  }

  if (message.action === "aiAudioReadyForBridge") {
    console.log("[Bridge] Content reports AI audio ready; attempting bridge start");
    maybeStartBridgeSender();
    sendResponse && sendResponse({ ok: true });
    return true;
  }

  if (message.action === "getBridgeSessionId") {
    sendResponse({ sessionId: bridgeSessionId || null });
    return true;
  }

  // Bridge network helpers for content script (avoid mixed-content/CSP issues)
  if (message.action === "bridgePostOffer") {
    (async () => {
      try {
        const res = await fetch(`${BACKEND_BASE}/bridge/offer/`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ session_id: message.sessionId, sdp: message.sdp })
        });
        const data = await res.json().catch(() => ({}));
        sendResponse({ ok: res.ok, status: res.status, data });
      } catch (e) {
        sendResponse({ ok: false, error: e?.message || String(e) });
      }
    })();
    return true;
  }

  if (message.action === "bridgeGetAnswer") {
    (async () => {
      try {
        const res = await fetch(`${BACKEND_BASE}/bridge/answer/?session_id=${encodeURIComponent(message.sessionId)}`);
        const data = await res.json().catch(() => ({}));
        sendResponse({ ok: res.ok, status: res.status, data });
      } catch (e) {
        sendResponse({ ok: false, error: e?.message || String(e) });
      }
    })();
    return true;
  }

  if (message.action === "stopBot") {
    console.log("[AI SCRUM] Stopping bot...");
    if (peerConnection) {
      peerConnection.close();
      peerConnection = null;
      dataChannel = null;
      isConnected = false;
    }
    sendResponse({ success: true, message: "Bot stopped" });
  }
});

async function connectToAIBot() {
  try {
    console.log("[WebRTC] Setting up peer connection...");
    
    // Create peer connection
    peerConnection = new RTCPeerConnection({
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
        { urls: "stun:stun2.l.google.com:19302" },
      ],
      iceCandidatePoolSize: 10,
    });

    // Log ICE candidates
    peerConnection.onicecandidate = (event) => {
      console.log("[ICE] onicecandidate:", event.candidate);
    };

    // Create data channel for communication with AI
    dataChannel = peerConnection.createDataChannel("oai-events", {
      ordered: true,
      protocol: "json",
    });

    setupDataChannel();

    // Get user media (microphone)
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        sampleRate: 48000,
        channelCount: 1,
        latency: 0.01,
      },
    });

    // Add audio track to WebRTC
    const [track] = stream.getAudioTracks();
    peerConnection.addTrack(track, stream);

    // Handle remote audio stream (AI responses)
    peerConnection.ontrack = (event) => {
      console.log("[WebRTC] Received remote audio track");
      // Save track for bridge sender
      try {
        aiRemoteTrack = event.track;
        maybeStartBridgeSender();
      } catch (e) {
        console.warn("[Bridge] Failed to cache remote track:", e);
      }
      // We'll handle audio playback in the content script
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        chrome.tabs.sendMessage(tabs[0].id, {
          action: "audioReceived",
          stream: event.streams[0]
        });
      });
    };

    // Create offer
    const offer = await peerConnection.createOffer({
      offerToReceiveAudio: true,
      offerToReceiveVideo: false,
    });

    await peerConnection.setLocalDescription(offer);

    // Send to backend
    const response = await fetch("http://127.0.0.1:8000/webrtc-signal/", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sdp: peerConnection.localDescription.sdp,
        session_params: {
          model: "gpt-4o-realtime-preview-2024-12-17",
        },
      }),
    });

    if (!response.ok) {
      throw new Error(`Backend error: ${response.status}`);
    }

    const data = await response.json();

    // Set remote description
    await peerConnection.setRemoteDescription({
      type: "answer",
      sdp: data.sdp,
    });

    console.log("[WebRTC] Connection established successfully!");
    isConnected = true;

  } catch (error) {
    console.error("[WebRTC] Connection failed:", error);
    throw error;
  }
}

function setupDataChannel() {
  dataChannel.addEventListener("open", () => {
    console.log("🔌 Data channel opened - Configuring AI session");

    // Configure AI session
    const sessionUpdate = {
      type: "session.update",
      session: {
        voice: "alloy",
        instructions: "You are a friendly AI assistant helping with Google Meet standup meetings. When the session starts, say 'Hello! I'm your AI Scrum Master. I'm now connected and ready to help facilitate your standup meeting. Please let me know when you'd like to begin!'",
        turn_detection: {
          type: "server_vad",
          threshold: 0.6,
          prefix_padding_ms: 500,
          silence_duration_ms: 3000,
        },
        input_audio_transcription: {
          model: "whisper-1",
          language: "en",
        },
      },
    };

    console.log("📤 Sending session update with AI instructions");
    sendData(sessionUpdate);

    // Auto-start welcome message
    setTimeout(() => {
      console.log("🚀 Auto-starting AI welcome message");
      const welcomeMessage = {
        type: "response.create",
        response: {
          modalities: ["audio", "text"],
          instructions: "Say exactly: 'Hello! I'm your AI Scrum Master. I'm now connected and ready to help facilitate your standup meeting. Please let me know when you'd like to begin!'",
        },
      };
      sendData(welcomeMessage);
    }, 1000);
  });

  dataChannel.addEventListener("message", (event) => {
    try {
      const data = JSON.parse(event.data);
      handleServerEvent(data);
    } catch (error) {
      console.error("Error parsing data channel message:", error);
    }
  });

  dataChannel.addEventListener("error", (error) => {
    console.error("Data channel error:", error);
  });
}

function sendData(data) {
  if (dataChannel && dataChannel.readyState === "open") {
    dataChannel.send(JSON.stringify(data));
  } else {
    console.warn("Data channel not ready");
  }
}

function handleServerEvent(event) {
  console.log("[EVENT] type:", event.type, "payload:", JSON.stringify(event));

  // Send events to content script for handling
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]) {
      chrome.tabs.sendMessage(tabs[0].id, {
        action: "aiEvent",
        event: event
      });
    }
  });
}

// -----------------------
// Bridge (Extension → Bot)
// -----------------------
async function maybeStartBridgeSender() {
  if (!aiRemoteTrack || !bridgeSessionId || bridgePc) {
    return;
  }

  try {
    console.log("[Bridge] Starting local peer connection to stream AI audio to bot mic");
    bridgePc = new RTCPeerConnection({
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
        { urls: "stun:stun2.l.google.com:19302" },
      ],
      iceCandidatePoolSize: 10,
    });

    // Create a MediaStream from the AI remote track and add it as outgoing audio
    const outboundStream = new MediaStream([aiRemoteTrack]);
    const [outTrack] = outboundStream.getAudioTracks();
    bridgePc.addTrack(outTrack, outboundStream);

    // Create offer and push to backend bridge
    const offer = await bridgePc.createOffer({ offerToReceiveAudio: false, offerToReceiveVideo: false });
    await bridgePc.setLocalDescription(offer);

    await fetch(`${BACKEND_BASE}/bridge/offer/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: bridgeSessionId, sdp: offer.sdp })
    });

    // Poll for answer
    const waitAnswer = async () => {
      for (let i = 0; i < 120; i++) { // up to ~60s
        const res = await fetch(`${BACKEND_BASE}/bridge/answer/?session_id=${encodeURIComponent(bridgeSessionId)}`);
        const data = await res.json();
        if (data && data.sdp) {
          await bridgePc.setRemoteDescription({ type: "answer", sdp: data.sdp });
          console.log("[Bridge] Bot answer set; AI audio is now streaming to bot mic");
          return true;
        }
        await new Promise(r => setTimeout(r, 500));
      }
      console.warn("[Bridge] Timed out waiting for bot answer");
      return false;
    };

    await waitAnswer();
  } catch (err) {
    console.error("[Bridge] Failed to start bridge sender:", err);
  }
}
