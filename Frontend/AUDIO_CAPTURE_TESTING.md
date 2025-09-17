# Audio Capture System Testing Guide

## Overview
This document provides comprehensive testing instructions for the newly implemented audio capture system with tab selection and voice monitoring.

## Features Implemented

### 1. Tab Selection System
- **TabSelector Component**: Modal interface for selecting browser tabs
- **Tab Enumeration**: Lists all available capturable tabs
- **Visual Feedback**: Shows tab titles, URLs, and favicons
- **Current Tab Option**: Default option to capture current tab

### 2. Audio Capture System
- **Microphone Capture**: High-quality microphone input with optimized settings
- **System Audio Capture**: Tab audio capture using Display Media API
- **Dual Stream Management**: Handles both microphone and tab audio simultaneously
- **Error Handling**: Graceful fallback when audio capture fails

### 3. Voice Level Monitoring
- **Real-time Analysis**: Continuous voice activity detection
- **Dual Monitoring**: Separate monitoring for USER (mic) and SYSTEM (tab) audio
- **Visual Feedback**: Live progress bars and status indicators
- **Console Logging**: Detailed logging of voice activity

## Testing Instructions

### Prerequisites
1. **Browser Requirements**: Chrome/Edge with Display Media API support
2. **Permissions**: Microphone access must be granted
3. **Test Environment**: Have a Google Meet or similar video conferencing tab open

### Test Scenarios

#### 1. Basic Tab Selection
```
Steps:
1. Open the VoiceAssistant application
2. Click the "Start Capture" button (microphone icon)
3. Verify the tab selector modal opens
4. Check that available tabs are listed
5. Select a tab and verify it's captured
6. Verify console logs show tab selection

Expected Console Output:
[TAB_SELECTOR] Fetching available tabs...
[TAB_SELECTOR] Found 3 capturable tabs
[TAB_SELECTOR] User selected: "Google Meet - Room ABC" (tab ID: 123)
```

#### 2. Audio Capture Testing
```
Steps:
1. Start audio capture with a selected tab
2. Speak into microphone
3. Play audio in the selected tab
4. Verify both audio streams are captured
5. Check voice level monitoring

Expected Console Output:
[SCRUM] Starting audio capture for selected tab...
[SCRUM] Microphone captured successfully
[SCRUM] Display Media capture successful
[VOICE_MONITOR] Monitoring started - USER: mic | SYSTEM: tab audio
[VOICE_MONITOR] USER: 45% | SYSTEM: 0%
[VOICE_MONITOR] USER: 67% | SYSTEM: 0% - USER speaking started
[VOICE_MONITOR] USER: 23% | SYSTEM: 45% - SYSTEM speaking started
```

#### 3. Voice Activity Detection
```
Steps:
1. Start audio capture
2. Speak into microphone (should detect USER speaking)
3. Play audio in selected tab (should detect SYSTEM speaking)
4. Stop speaking/audio (should detect silence)
5. Verify visual indicators update correctly

Expected Behavior:
- Progress bars show real-time voice levels
- Status indicators change color when speaking
- Console logs show speech start/stop events
- UI shows current capture status
```

#### 4. Error Handling
```
Test Cases:
1. Deny microphone permission
2. Select tab without audio
3. Close selected tab during capture
4. Test with unsupported browser

Expected Behavior:
- Graceful error messages
- Fallback to microphone-only mode
- Proper cleanup on errors
- User-friendly error notifications
```

## Console Logging Verification

### Required Log Patterns
The system should produce these console logs during normal operation:

```
[TAB_SELECTOR] Fetching available tabs...
[TAB_SELECTOR] Found X capturable tabs
[TAB_SELECTOR] User selected: "Tab Name" (tab ID: X)
[SCRUM] Starting audio capture for selected tab...
[SCRUM] Microphone captured successfully
[SCRUM] Display Media capture successful
[SCRUM] Audio streams ready: {micStream: true, systemStream: true, tab: "Tab Name"}
[VOICE_MONITOR] Monitoring started - USER: mic | SYSTEM: tab audio
[VOICE_MONITOR] USER: X% | SYSTEM: X%
[VOICE_MONITOR] USER speaking started
[VOICE_MONITOR] SYSTEM speaking started
[VOICE_MONITOR] USER speaking stopped
[VOICE_MONITOR] SYSTEM speaking stopped
[SCRUM] Stopping audio capture
```

## UI Components Testing

### TabSelector Component
- [ ] Modal opens when "Start Capture" is clicked
- [ ] Shows list of available tabs
- [ ] Displays tab titles and URLs correctly
- [ ] Shows favicons when available
- [ ] "Current Tab" option is available
- [ ] Tab selection closes modal
- [ ] Refresh button works
- [ ] Error handling for tab enumeration

### AudioCaptureSystem Component
- [ ] Shows capture status correctly
- [ ] Start/stop buttons work
- [ ] Voice level bars update in real-time
- [ ] Status indicators change color appropriately
- [ ] Error messages display correctly
- [ ] Selected tab information shows

### VoiceAssistant Integration
- [ ] "Start Capture" button appears in control bar
- [ ] Button is disabled when capture is active
- [ ] Audio capture status shows in main UI
- [ ] Voice levels display in status area
- [ ] Components integrate seamlessly

## Performance Testing

### Memory Management
- [ ] Audio contexts are properly closed
- [ ] Streams are cleaned up on stop
- [ ] No memory leaks during extended use
- [ ] Animation frames are cancelled properly

### Audio Quality
- [ ] Microphone audio is clear
- [ ] Tab audio is captured correctly
- [ ] No audio feedback or echo
- [ ] Voice detection is responsive

## Browser Compatibility

### Supported Browsers
- [ ] Chrome 88+ (Display Media API)
- [ ] Edge 88+ (Display Media API)
- [ ] Firefox 72+ (Limited support)

### Fallback Behavior
- [ ] Graceful degradation on unsupported browsers
- [ ] Microphone-only mode when tab capture fails
- [ ] Clear error messages for unsupported features

## Troubleshooting

### Common Issues

#### "No audio tracks found"
- Ensure "Share tab audio" is enabled in browser
- Check that the selected tab has audio content
- Verify browser supports Display Media API

#### "Microphone access denied"
- Grant microphone permissions in browser
- Check browser settings for microphone access
- Ensure HTTPS connection (required for microphone)

#### "Tab enumeration failed"
- Check if running in extension context
- Verify browser supports chrome.tabs API
- Fallback to mock tabs should work

#### Voice levels not updating
- Check browser console for errors
- Verify audio contexts are created properly
- Ensure microphone permissions are granted

### Debug Mode
Enable detailed logging by opening browser console and looking for:
- `[TAB_SELECTOR]` - Tab selection logs
- `[SCRUM]` - Audio capture logs  
- `[VOICE_MONITOR]` - Voice activity logs

## Success Criteria

### Functional Requirements
- [ ] Tab selection works reliably
- [ ] Audio capture captures both mic and tab audio
- [ ] Voice monitoring provides accurate real-time feedback
- [ ] Console logs clearly show all activities
- [ ] Error handling is graceful and informative

### UI/UX Requirements
- [ ] Interface is intuitive and responsive
- [ ] Visual feedback is clear and immediate
- [ ] Status indicators are accurate
- [ ] Error messages are user-friendly

### Technical Requirements
- [ ] No memory leaks or performance issues
- [ ] Proper cleanup on component unmount
- [ ] Cross-browser compatibility
- [ ] Responsive design works on different screen sizes

## Next Steps

After successful testing:
1. Document any issues found
2. Optimize performance if needed
3. Add additional error handling if required
4. Consider adding more advanced features
5. Update user documentation

The audio capture system is now fully integrated and ready for testing!
