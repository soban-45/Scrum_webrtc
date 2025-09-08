# AI Scrum Audio Streaming Setup

This document explains how to use the new audio streaming functionality that allows ALL Google Meet participants to hear the AI voice mixed with your microphone audio.

## 🎯 What This Feature Does

- **Intercepts Google Meet's microphone access** before it initializes
- **Mixes your microphone audio with AI-generated audio** in real-time
- **Streams the combined audio to ALL participants** in the Google Meet session
- **Provides volume controls** to balance your voice and AI voice levels
- **Works seamlessly** with your existing AI Scrum integration

## 🚀 How to Use

### 1. Load the Extension
1. Make sure your Chrome extension is loaded with the updated code
2. Navigate to a Google Meet URL (the audio mixer will initialize automatically)
3. You should see console messages indicating the audio mixer is loading

### 2. Start a Meeting
1. Join or start a Google Meet session
2. **IMPORTANT**: Allow microphone access when prompted (this is now intercepted by our audio mixer)
3. Click the "AI SCRUM" button in the Google Meet toolbar to open the control panel

### 3. Configure Audio Streaming
1. In the AI Scrum popup, you'll see a new "🎵 Audio Streaming" section
2. The status will show "Preparing audio mixer..." initially
3. Once ready, it will show "Ready to stream AI audio"
4. When AI is speaking, it will show "AI audio streaming to all participants"

### 4. Adjust Volume Levels
- **Your Voice**: Use the top slider to control your microphone volume (default: 80%)
- **AI Voice**: Use the bottom slider to control AI audio volume (default: 60%)
- Changes are applied immediately and affect what participants hear

### 5. Start AI Session
1. Enter your email and select a project as usual
2. Click "Start Session" 
3. The AI will begin speaking, and ALL participants will hear both:
   - Your microphone audio
   - The AI voice responses

## 🔧 Technical Details

### Audio Processing Pipeline
```
Your Microphone → Web Audio Mixer ← AI Audio
                      ↓
               Combined Stream
                      ↓
              Google Meet → All Participants
```

### Key Components
- **`audio-mixer.js`**: Injected script that overrides `getUserMedia`
- **Audio Mixer**: Web Audio API-based real-time audio mixing
- **Volume Controls**: Independent gain control for mic and AI audio
- **Stream Management**: Provides mixed stream to Google Meet

### Audio Quality Features
- **Dynamic Range Compression**: Ensures consistent audio levels
- **Noise Suppression**: Reduces background noise
- **Echo Cancellation**: Prevents feedback loops
- **High-Quality Processing**: 48kHz sample rate with low latency

## 🐛 Troubleshooting

### Check Audio Mixer Status
Open browser console and run:
```javascript
testAudioMixer()
```

This will show:
- Whether the audio mixer is available
- Current initialization status
- Mixing state (enabled/disabled)

### Test Volume Controls
```javascript
testAudioMixerVolumes(0.9, 0.7) // Set mic to 90%, AI to 70%
```

### Test AI Audio Connection
```javascript
testAIAudioConnection()
```

### Common Issues

#### "Audio mixer not available"
- **Cause**: The audio mixer script didn't inject properly
- **Solution**: Refresh the Google Meet page and try again
- **Check**: Look for `[AI-Scrum-Mixer]` messages in console

#### "Audio mixer initializing..." (stuck)
- **Cause**: Web Audio API couldn't initialize
- **Solution**: Make sure you granted microphone permissions
- **Check**: Try clicking in the page to trigger user interaction

#### Participants can't hear AI audio
- **Cause**: Mixing might not be enabled
- **Solution**: Check the status shows "AI audio streaming to all participants" when AI speaks
- **Debug**: Run `testAudioMixer()` to check state

#### Audio quality issues
- **Cause**: Volume levels might be too high causing distortion
- **Solution**: Reduce AI volume to 40-50% and mic volume to 70-80%
- **Check**: Listen to your own audio in Meet's settings

## 🎛️ Advanced Configuration

### Custom Volume Levels
You can set custom volume levels programmatically:
```javascript
// Set microphone to 75% and AI to 50%
testAudioMixerVolumes(0.75, 0.50)
```

### Monitor Mixing Status
The popup shows real-time status:
- ⏳ "Preparing audio mixer..." - Initializing
- 🎤 "Ready to stream AI audio" - Ready but not mixing
- 🔊 "AI audio streaming to all participants" - Active mixing

### Debug Mode
Enable verbose logging by opening browser console. Look for:
- `[AI-Scrum-Mixer]` - Audio mixer messages
- `[AI-Scrum]` - General extension messages

## 📋 Requirements

### Browser Support
- Chrome 88+ (required for Web Audio API features)
- Chromium-based browsers (Edge, Brave, etc.)

### Permissions
- Microphone access (automatically requested)
- Google Meet host permissions (already configured)

### Network
- Stable internet connection for real-time audio processing
- Low latency connection recommended for best experience

## 🔒 Privacy & Security

- **Local Processing**: All audio mixing happens locally in your browser
- **No External Servers**: Audio is not sent to any external services for mixing
- **Same Privacy**: Maintains the same privacy level as your original setup
- **Encrypted Transport**: Audio is transmitted through Google Meet's encrypted channels

## 🎯 Success Indicators

You'll know it's working when:
1. ✅ Console shows "Audio mixer script injected successfully"
2. ✅ Popup shows "Ready to stream AI audio" status
3. ✅ Volume controls are visible and responsive
4. ✅ When AI speaks, status changes to "AI audio streaming to all participants"
5. ✅ **Other participants can hear the AI voice** during the meeting

## 🆘 Support

If you encounter issues:
1. Check browser console for error messages
2. Run the debugging functions listed above
3. Ensure you're using Chrome 88+ or compatible browser
4. Try refreshing the Google Meet page and reloading the extension

The audio streaming feature seamlessly integrates with your existing AI Scrum functionality while adding the powerful capability to share AI responses with all meeting participants in real-time.
