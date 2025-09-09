
console.log("[AI SCRUM] Content script loaded ✅");

let remoteAudioElement = null;
let contentBridgePc = null;
let contentBridgeSessionId = null;
let contentAiRemoteTrack = null;

// Create remote audio element for AI responses
function createRemoteAudioElement() {
  if (!remoteAudioElement) {
    remoteAudioElement = document.createElement("audio");
    remoteAudioElement.autoplay = true;
    remoteAudioElement.style.display = "none";
    document.body.appendChild(remoteAudioElement);
    console.log("[AI SCRUM] Remote audio element created");
  }
}

// Listen for messages from background script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log("[AI SCRUM] Content received message:", message);

  if (message.action === "connectWebRTC") {
    startWebRTCFromContent().then(() => {
      sendResponse({ success: true });
    }).catch((e) => {
      console.error('[Content] WebRTC connection failed:', e);
      sendResponse({ success: false, error: e?.message || String(e) });
    });
    return true;
  }

  if (message.action === "audioReceived") {
    console.log("[AI SCRUM] Setting up remote audio stream");
    createRemoteAudioElement();
    if (remoteAudioElement && message.stream) {
      remoteAudioElement.srcObject = message.stream;
      // Keep local playback while also informing background to start bridge
      try {
        chrome.runtime.sendMessage({ action: "aiAudioReadyForBridge" });
      } catch (e) {
        console.warn("[AI SCRUM] Failed to notify bridge readiness:", e);
      }
    }
  }

  if (message.action === "aiEvent") {
    handleAIEvent(message.event);
  }
});

function handleAIEvent(event) {
  console.log("[AI EVENT]", event.type, event);

  // Handle different AI events
  switch (event.type) {
    case "session.created":
    case "session.updated":
      console.log("✅ AI Session configured");
      break;

    case "response.created":
      console.log("🤖 AI is starting to respond");
      break;

    case "response.done":
      console.log("✅ AI response complete");
      break;

    case "response.audio_transcript.done":
      if (event.transcript) {
        console.log("🗣️ AI said:", event.transcript);
        // You can display this in the popup or inject into Meet chat
        updatePopupWithAIResponse(event.transcript);
      }
      break;

    case "input_audio_buffer.speech_started":
      console.log("👂 User started speaking");
      break;

    case "input_audio_buffer.speech_stopped":
      console.log("🛑 User stopped speaking");
      break;

    case "conversation.item.input_audio_transcription.completed":
      if (event.transcript) {
        console.log("📝 User said:", event.transcript);
        updatePopupWithUserMessage(event.transcript);
      }
      break;
  }
}

async function startWebRTCFromContent() {
  // Request a bridge session id from background (created during startBot)
  const { sessionId } = await new Promise((resolve) => {
    chrome.runtime.sendMessage({ action: 'getBridgeSessionId' }, resolve);
  });
  contentBridgeSessionId = sessionId || null;

  const pc = new RTCPeerConnection({
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
    ],
    iceCandidatePoolSize: 10,
  });

  // Create data channel for AI control
  const dc = pc.createDataChannel('oai-events', { ordered: true, protocol: 'json' });
  dc.addEventListener('open', () => {
    // Configure session and trigger welcome
    const sessionUpdate = {
      type: 'session.update',
      session: {
        voice: 'alloy',
        turn_detection: { type: 'server_vad', threshold: 0.6, prefix_padding_ms: 500, silence_duration_ms: 3000 },
        input_audio_transcription: { model: 'whisper-1', language: 'en' },
        instructions: "You are a friendly AI assistant helping with Google Meet standup meetings. When the session starts, say 'Hello! I'm your AI Scrum Master. I'm now connected and ready to help facilitate your standup meeting. Please let me know when you'd like to begin!'",
      }
    };
    dc.send(JSON.stringify(sessionUpdate));
    setTimeout(() => {
      dc.send(JSON.stringify({
        type: 'response.create',
        response: { modalities: ['audio','text'], instructions: "Say exactly: 'Hello! I'm your AI Scrum Master. I'm now connected and ready to help facilitate your standup meeting. Please let me know when you'd like to begin!'" }
      }));
    }, 1000);
  });

  pc.ontrack = (event) => {
    createRemoteAudioElement();
    remoteAudioElement.srcObject = event.streams[0];
    // Cache the AI remote track and start the local bridge to the bot
    try {
      contentAiRemoteTrack = event.track;
      maybeStartContentBridge();
    } catch (e) {
      console.warn('[Content Bridge] Failed to cache remote track:', e);
    }
  };

  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, sampleRate: 48000, channelCount: 1, latency: 0.01 } });
  const [track] = stream.getAudioTracks();
  pc.addTrack(track, stream);

  const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: false });
  await pc.setLocalDescription(offer);

  const res = await fetch('http://127.0.0.1:8000/webrtc-signal/', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sdp: pc.localDescription.sdp, session_params: { model: 'gpt-4o-realtime-preview-2024-12-17' } })
  });
  if (!res.ok) throw new Error('Backend error: ' + res.status);
  const data = await res.json();
  await pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
}

async function maybeStartContentBridge() {
  if (!contentBridgeSessionId || !contentAiRemoteTrack || contentBridgePc) {
    return;
  }
  try {
    console.log('[Content Bridge] Starting local peer connection to stream AI audio to bot mic');
    contentBridgePc = new RTCPeerConnection({
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' },
      ],
      iceCandidatePoolSize: 10,
    });

    // Use a cloned track to avoid constraints by read-only streams
    const clonedTrack = contentAiRemoteTrack.clone();
    const outboundStream = new MediaStream([clonedTrack]);
    contentBridgePc.addTrack(clonedTrack, outboundStream);

    const offer = await contentBridgePc.createOffer({ offerToReceiveAudio: false, offerToReceiveVideo: false });
    await contentBridgePc.setLocalDescription(offer);

    // Post offer via background (avoids mixed-content/CSP)
    const postRes = await new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: 'bridgePostOffer', sessionId: contentBridgeSessionId, sdp: offer.sdp }, resolve);
    });
    if (!postRes || !postRes.ok) {
      throw new Error('Failed to post offer: ' + (postRes?.error || postRes?.status || 'unknown'));
    }

    // Poll for answer
    for (let i = 0; i < 120; i++) {
      const getRes = await new Promise((resolve) => {
        chrome.runtime.sendMessage({ action: 'bridgeGetAnswer', sessionId: contentBridgeSessionId }, resolve);
      });
      if (getRes && getRes.ok && getRes.data && getRes.data.sdp) {
        await contentBridgePc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
        console.log('[Content Bridge] Bot answer set; AI audio is now streaming to bot mic');
        return;
      }
      await new Promise(r => setTimeout(r, 500));
    }
    console.warn('[Content Bridge] Timed out waiting for bot answer');
  } catch (err) {
    console.error('[Content Bridge] Failed to start bridge sender:', err);
  }
}

function updatePopupWithAIResponse(message) {
  // Update the popup if it exists
  const popup = document.getElementById('ai-scrum-popup-card');
  if (popup) {
    // You can add a chat area to show the conversation
    console.log("AI Response:", message);
  }
}

function updatePopupWithUserMessage(message) {
  // Update the popup if it exists
  const popup = document.getElementById('ai-scrum-popup-card');
  if (popup) {
    console.log("User Message:", message);
  }
}

// Wait until Google Meet toolbar is ready
function waitForToolbar() {
  const toolbar = document.querySelector('[aria-label="Call controls"]');
  if (toolbar) {
    console.log("[AI SCRUM] Toolbar found ✅");

    // Prevent duplicate button injection
    if (!document.getElementById("ai-scrum-btn")) {
      const btn = document.createElement("button");
      btn.id = "ai-scrum-btn";
      btn.innerText = "AI SCRUM";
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
        console.log("[AI SCRUM] Button clicked 🚀");

        const meetUrl = window.location.href;
        
        // Update button to show loading state
        btn.innerText = "Starting Bot...";
        btn.disabled = true;
        
        // First, start the bot and wait for admission
        chrome.runtime.sendMessage({ action: "startBot", meetUrl }, (response) => {
          console.log("[AI SCRUM] Bot start response:", response);
          
          if (response && response.success) {
            // Bot started successfully, now show the popup
            btn.innerText = "Bot Admitted ✅";
            setTimeout(() => {
              // Use the popup function from the separate popup.js file
              if (window.AIScrumPopup && window.AIScrumPopup.showPopupCard) {
                window.AIScrumPopup.showPopupCard();
              } else {
                console.error("[AI SCRUM] Popup functionality not available");
              }
              // Reset button
              btn.innerText = "AI SCRUM";
              btn.disabled = false;
            }, 2000);
          } else {
            // Error starting bot
            btn.innerText = "Bot Failed ❌";
            setTimeout(() => {
              btn.innerText = "AI SCRUM";
              btn.disabled = false;
            }, 3000);
          }
        });
      });

      toolbar.appendChild(btn);
      console.log("[AI SCRUM] Button injected ✅");
    }
  } else {
    console.log("[AI SCRUM] Waiting for toolbar...");
    setTimeout(waitForToolbar, 2000);
  }
}

// Run after page loads
window.addEventListener("load", () => {
  console.log("[AI SCRUM] Page loaded, checking toolbar...");
  waitForToolbar();
});
