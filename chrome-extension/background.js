// Simple Scrum Chrome Extension Background Script
console.log("[SCRUM] Background service worker loaded ✅");

// Listen for messages from content.js
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log("[SCRUM] Message received:", message);
  
  // PING handler for testing
  if (message.action === "PING") {
    console.log("[SCRUM] 🏓 PING received - extension is alive!");
    sendResponse({ success: true, message: "Scrum extension is responding!" });
    return false; // Synchronous response
  }
  
  // Start tab capture via desktop picker (tab + audio)
  if (message.action === "START_TAB_CAPTURE") {
    try {
      const sources = ["tab", "audio"];
      const targetTab = sender && sender.tab ? sender.tab : undefined;
      
      chrome.desktopCapture.chooseDesktopMedia(sources, targetTab, (streamId, options) => {
        if (!streamId) {
          console.warn("[SCRUM] User canceled tab capture picker or no streamId returned");
          sendResponse({ success: false, error: "CANCELED" });
          return;
        }
        console.log("[SCRUM] Received streamId from picker", { hasAudio: options && options.canRequestAudioTrack });
        sendResponse({ success: true, streamId, options });
      });
      return true; // async response
    } catch (err) {
      console.error("[SCRUM] Failed to start tab capture:", err);
      sendResponse({ success: false, error: String(err) });
      return false;
    }
  }

  // Handle Google Meet tab capture for audio analysis
  if (message.action === 'captureGoogleMeetTab') {
    console.log('[SCRUM] Capturing Google Meet tab audio...');
    
    // Get the sender tab (the Google Meet tab)
    const tabId = sender.tab?.id;
    const tabUrl = sender.tab?.url;
    
    if (!tabId || !tabUrl) {
      console.error('[SCRUM] No tab information available');
      sendResponse({ 
        success: false, 
        error: 'No tab information available' 
      });
      return;
    }

    // Verify it's a Google Meet tab
    if (!tabUrl.includes('meet.google.com/')) {
      console.error('[SCRUM] Not a Google Meet tab:', tabUrl);
      sendResponse({ 
        success: false, 
        error: 'Not a Google Meet tab' 
      });
      return;
    }

    console.log('[SCRUM] Capturing audio from Google Meet tab:', {
      tabId: tabId,
      url: tabUrl,
      title: sender.tab?.title
    });

    // Capture audio from the Google Meet tab
    chrome.tabCapture.capture({
      audio: true,
      video: false
    }, (stream) => {
      if (chrome.runtime.lastError) {
        console.error('[SCRUM] Tab capture failed:', chrome.runtime.lastError.message);
        sendResponse({ 
          success: false, 
          error: `Tab capture failed: ${chrome.runtime.lastError.message}` 
        });
        return;
      }

      if (!stream) {
        console.error('[SCRUM] No audio stream received');
        sendResponse({ 
          success: false, 
          error: 'No audio stream received from tab capture' 
        });
        return;
      }

      console.log('[SCRUM] Google Meet tab audio captured successfully');
      
      // Store stream reference globally for the content script to access
      if (!globalThis.tabStreams) {
        globalThis.tabStreams = new Map();
      }
      globalThis.tabStreams.set(tabId, stream);
      
      sendResponse({ 
        success: true, 
        tabId: tabId,
        message: 'Google Meet tab audio capture successful' 
      });
    });
    
    return true; // Required for async response
  }

  // Handle getting stored tab stream
  if (message.action === 'getTabStream') {
    const tabId = message.tabId || sender.tab?.id;
    
    if (!tabId || !globalThis.tabStreams || !globalThis.tabStreams.has(tabId)) {
      sendResponse({ 
        success: false, 
        error: 'No stream available for this tab' 
      });
      return;
    }

    // We can't send MediaStream through messages, but we can confirm it exists
    sendResponse({ 
      success: true, 
      hasStream: true,
      message: 'Stream is available in background script' 
    });
  }
  
  if (message.action === "STOP_TAB_CAPTURE") {
    // Clean up any stored streams
    if (globalThis.tabStreams && sender.tab?.id) {
      const stream = globalThis.tabStreams.get(sender.tab.id);
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
        globalThis.tabStreams.delete(sender.tab.id);
        console.log('[SCRUM] Cleaned up stored stream for tab:', sender.tab.id);
      }
    }
    sendResponse({ success: true });
    return false;
  }
  
  // Proxy API calls to avoid CORS issues (if needed for future features)
  if (message.action === 'proxyAPI') {
    console.log('[SCRUM] Proxying API call:', message.url);
    
    const { url, method, headers, body } = message;
    
    fetch(url, {
      method: method || 'GET',
      headers: headers || { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    })
    .then(response => {
      console.log('[SCRUM] API response status:', response.status);
      return response.json().then(data => ({ 
        ok: response.ok, 
        status: response.status, 
        data 
      }));
    })
    .then(result => {
      console.log('[SCRUM] API response success:', result.ok);
      sendResponse(result);
    })
    .catch(error => {
      console.error('[SCRUM] API request failed:', error);
      sendResponse({ 
        ok: false, 
        status: 0, 
        error: error.message 
      });
    });
    
    return true; // Required for async response
  }
  
  
  // Add any other simple message handlers here if needed
  sendResponse({ success: true, message: "Message received" });
});