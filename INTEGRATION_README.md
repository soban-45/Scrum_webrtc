# Chrome Extension + Voice Assistant Integration

This integration allows the Chrome extension to capture audio from Google Meet and send it to the Voice Assistant running locally.

## Setup Instructions

### 1. Install WebSocket Server Dependencies

```bash
cd C:\Users\Soban Rengarajan\Desktop\Scrum_Webrtc
npm install
```

### 2. Start the WebSocket Bridge Server

```bash
npm start
```

This will start the WebSocket server on `ws://localhost:8080/extension-audio`

### 3. Start the Voice Assistant Frontend

```bash
cd Frontend
npm run dev
```

### 4. Load the Chrome Extension

1. Open Chrome and go to `chrome://extensions/`
2. Enable "Developer mode"
3. Click "Load unpacked" and select the `chrome-extension` folder
4. The extension should appear in your extensions list

### 5. Start the Backend Server

```bash
cd Backend
python manage.py runserver
```

## How to Test

### 1. Open Google Meet
- Go to `meet.google.com` and join a meeting
- You should see a "SCRUM" button in the meeting controls

### 2. Start the Voice Assistant
- Open the Voice Assistant in your browser (usually `http://localhost:5173`)
- Enter your email and select a project
- Click the play button to start the conversation

### 3. Start the Extension
- In the Google Meet tab, click the "SCRUM" button
- Click "Start Session" in the popup
- Grant microphone and screen sharing permissions when prompted

### 4. Verify Audio Flow
- The extension should connect to the WebSocket server
- The Voice Assistant should receive audio data from the extension
- You should see console logs indicating successful connections

## Console Logs to Look For

### WebSocket Server
```
🔌 WebSocket server starting on port 8080...
✅ Client connected: [timestamp]
🔌 Extension registered: [timestamp]
🎤 Voice Assistant registered: [timestamp]
🎵 Received audio data from extension [timestamp]
```

### Chrome Extension
```
[SCRUM] Connecting to Voice Assistant WebSocket...
[SCRUM] ✅ Connected to Voice Assistant
[SCRUM] 🎵 Starting audio capture for Voice Assistant
[SCRUM] Audio processing started successfully
```

### Voice Assistant
```
🔌 Setting up extension audio connection...
✅ Extension WebSocket connected
🔌 Extension connected, requesting audio stream
🎵 Received audio stream from extension
✅ Extension audio stream created and connected to WebRTC
```

## Troubleshooting

### WebSocket Connection Issues
- Make sure the WebSocket server is running on port 8080
- Check that no firewall is blocking the connection
- Verify the extension and Voice Assistant are both running

### Audio Not Flowing
- Check browser console for errors
- Ensure microphone permissions are granted
- Verify the extension is capturing audio (check audio levels in console)

### Extension Not Appearing
- Make sure the extension is loaded in Chrome
- Check that you're on a Google Meet page
- Refresh the page if the button doesn't appear

## Architecture

```
Google Meet Tab
      ↓
Chrome Extension (content.js)
      ↓ (WebSocket)
WebSocket Bridge Server
      ↓ (WebSocket)
Voice Assistant (VoiceAssistant.jsx)
      ↓ (WebRTC)
Backend Server
```

The Chrome extension captures audio from Google Meet and sends it via WebSocket to the bridge server, which forwards it to the Voice Assistant. The Voice Assistant processes the audio and sends it to the backend via WebRTC for AI processing.
