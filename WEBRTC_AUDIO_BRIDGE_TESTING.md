# WebRTC Audio Bridge Testing Guide

## Overview
This implementation creates a WebRTC peer-to-peer connection between your Chrome extension and React web app, allowing real-time audio sharing from Google Meet to your standup assistant.

## Architecture
```
Chrome Extension (Google Meet) 
    ↓ WebRTC P2P
Django Backend (Signaling Server)
    ↓ WebRTC P2P  
React Web App (Standup Assistant)
```

## Testing Steps

### 1. Start the Backend Server
```bash
cd Backend
python manage.py runserver
```
The server should start on `http://localhost:8000`

### 2. Start the Frontend Development Server
```bash
cd Frontend
npm run dev
```
The frontend should start on `http://localhost:5173` (or `http://localhost:3000`)

### 3. Load the Chrome Extension
1. Open Chrome and go to `chrome://extensions/`
2. Enable "Developer mode" (top right toggle)
3. Click "Load unpacked" and select the `chrome-extension` folder
4. Note the extension ID that appears

### 4. Test the Audio Bridge

#### Flexible Testing - Either Order Works!

**Option A: Extension First (Recommended)**
1. Join or start a Google Meet session
2. Click the "SCRUM" button in Meet controls
3. Click "Start Session" in the extension popup
4. Extension creates offer and waits (up to 30 seconds)
5. Open web app at `http://localhost:5173`
6. Enter email, select project, click "Start Session"
7. Web app finds the waiting extension offer and connects

**Option B: Web App First**
1. Open web app at `http://localhost:5173` 
2. Enter email, select project
3. Web app starts polling for extension offers
4. Go to Google Meet, start extension session
5. Web app automatically detects and connects to extension

#### Step 3: Verify Connection
1. Check the Chrome extension console (F12 in Meet tab):
   - Look for `[BRIDGE] Connecting to web app...`
   - Look for `[BRIDGE] ✅ Successfully connected to web app`
   - Look for `[BRIDGE] ✅ Sharing X audio track(s) with web app`

2. Check the web app console (F12 in web app tab):
   - Look for `[EXTENSION BRIDGE] Found extension offer from session: XXX`
   - Look for `[EXTENSION BRIDGE] ✅ Connected to Chrome extension`
   - Look for `[EXTENSION BRIDGE] ✅ Extension audio stream received`

3. Check the web app UI:
   - The status should change to "Chrome Extension: Connected" with a green dot

#### Step 4: Test Audio Sharing
1. In Google Meet, speak or play audio
2. The extension should capture and share this audio with the web app
3. Check console logs for audio streaming activity

### 5. Troubleshooting

#### CORS Errors
If you see CORS errors:
1. Make sure Django settings include the extension CORS configuration
2. Check that the backend is running on `http://localhost:8000`
3. Verify the extension uses the background script proxy for API calls

#### Connection Issues
If the WebRTC connection fails:
1. Check that both applications can reach the backend
2. Verify STUN servers are accessible
3. Look for ICE candidate exchange in console logs

#### No Extension Connection
If the web app shows "Extension Required":
1. Ensure Chrome extension is loaded and active
2. Start the extension session in Google Meet FIRST
3. Check extension console for connection logs
4. Verify backend is running on localhost:8000

#### Audio Not Sharing
If audio isn't being shared:
1. Check microphone permissions in Google Meet
2. Verify the extension captured audio streams
3. Look for audio tracks being added to WebRTC offer
4. Check that web app receives ontrack events

### 6. Expected Console Output

#### Chrome Extension Console (Google Meet tab):
```
[SCRUM] Content script loaded ✅
[SCRUM] Audio capture started successfully
[BRIDGE] Created combined audio stream (2 tracks)
[BRIDGE] Connecting to web app...
[BRIDGE] Adding audio track to offer: Microphone (Built-in Audio)
[BRIDGE] Adding audio track to offer: Chrome Tab
[BRIDGE] Offer sent, session ID: abc123
[BRIDGE] 📋 Extension is ready! Web app can connect using session: abc123
[BRIDGE] Waiting for web app to connect and respond...
[BRIDGE] ✅ Received answer from web app, connection established
```

#### Web App Console:
```
⏳ Waiting for Chrome extension connection...
[EXTENSION BRIDGE] Starting to listen for Chrome extension...
[EXTENSION BRIDGE] Found extension offer from session: abc123
[EXTENSION BRIDGE] Handling extension offer...
[EXTENSION BRIDGE] Answer sent to extension
[EXTENSION BRIDGE] ✅ Connected to Chrome extension
[EXTENSION BRIDGE] Received audio track from extension: audio
[EXTENSION BRIDGE] ✅ Extension audio stream received
✅ Extension connected! Using extension audio for session.
🔗 Using Chrome extension audio stream from Google Meet
```

#### Django Backend Console:
```
INFO WebRTC Bridge - Received offer from extension, session: abc123
INFO WebRTC Bridge - Received answer from webapp, session: abc123
INFO Extension audio status: streaming for session abc123
```

### 7. API Endpoints Added

The implementation adds these new endpoints to your Django backend:

- `POST /extension-webrtc-bridge/` - WebRTC signaling between extension and web app
- `GET /get-webrtc-session/` - Retrieve signaling data
- `POST /extension-audio-status/` - Audio stream status updates

### 8. Key Features

#### Chrome Extension:
- Automatically connects to web app when session starts
- Shares both microphone and system audio from Google Meet
- Handles reconnection attempts
- Uses background script proxy to avoid CORS

#### Web App:
- **REQUIRES Chrome extension connection** - no local microphone fallback
- Receives real-time audio streams via WebRTC from Google Meet
- Shows clear connection status and requirements
- Fails gracefully with helpful error messages if extension not connected
- Start button disabled until extension connects

#### Backend:
- Acts as WebRTC signaling server
- Handles CORS for Chrome extensions
- Stores session data temporarily
- Provides audio status tracking

### 9. Important Changes

#### No Local Microphone Fallback
The web app now **ONLY** works with audio from the Chrome extension. If the extension is not connected:
- Start button is disabled
- Clear error messages guide users to start extension first
- No local microphone access is attempted
- Session cannot start without extension audio

### 10. Debugging Tips

1. **Use Chrome DevTools Network tab** to see API calls
2. **Check WebRTC internals** at `chrome://webrtc-internals/`
3. **Monitor audio streams** using Web Audio API visualizers
4. **Test with simple audio** (system sounds) before complex scenarios

### 11. Next Steps

After successful testing, you can:
- Process the received audio stream in your web app
- Send it to your existing OpenAI integration
- Add audio visualization components
- Implement audio recording/playback features
- Add error handling and user notifications

## Security Notes

- This implementation uses STUN servers for NAT traversal
- Audio streams are peer-to-peer (not routed through backend)
- Consider adding authentication for production use
- The backend stores session data in memory (use Redis for production)
