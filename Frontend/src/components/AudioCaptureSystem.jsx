import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Box,
  Typography,
  LinearProgress,
  Alert,
  Chip,
  IconButton,
  Tooltip,
  Button
} from '@mui/material';
import {
  Mic as MicIcon,
  MicOff as MicOffIcon,
  VolumeUp as VolumeUpIcon,
  Stop as StopIcon,
  PlayArrow as PlayIcon
} from '@mui/icons-material';

const AudioCaptureSystem = ({ 
  onAudioStreamsReady, 
  onVoiceLevelsUpdate,
  selectedTab = null,
  isActive = false,
  onStart,
  onStop
}) => {
  const [micStream, setMicStream] = useState(null);
  const [systemStream, setSystemStream] = useState(null);
  const [micLevel, setMicLevel] = useState(0);
  const [systemLevel, setSystemLevel] = useState(0);
  const [isMicSpeaking, setIsMicSpeaking] = useState(false);
  const [isSystemSpeaking, setIsSystemSpeaking] = useState(false);
  const [error, setError] = useState(null);
  const [status, setStatus] = useState('idle'); // idle, capturing, error

  const micAnalyserRef = useRef(null);
  const systemAnalyserRef = useRef(null);
  const micAudioContextRef = useRef(null);
  const systemAudioContextRef = useRef(null);
  const micAnimationRef = useRef(null);
  const systemAnimationRef = useRef(null);

  // Voice level monitoring thresholds
  const SPEECH_THRESHOLD = 0.1; // 10% threshold for speech detection
  const SILENCE_THRESHOLD = 0.05; // 5% threshold for silence detection

  const startVoiceMonitoring = useCallback(() => {
    console.log("[VOICE_MONITOR] Monitoring started - USER: mic | SYSTEM: tab audio");
    
    const monitorMic = () => {
      if (!micAnalyserRef.current) return;
      
      const dataArray = new Uint8Array(micAnalyserRef.current.frequencyBinCount);
      micAnalyserRef.current.getByteFrequencyData(dataArray);
      
      // Calculate RMS (Root Mean Square) for more accurate level detection
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) {
        sum += dataArray[i] * dataArray[i];
      }
      const rms = Math.sqrt(sum / dataArray.length);
      const level = Math.min((rms / 255) * 100, 100);
      
      setMicLevel(level);
      
      // Detect speech start/stop
      const wasSpeaking = isMicSpeaking;
      const isSpeaking = level > SPEECH_THRESHOLD;
      
      if (isSpeaking && !wasSpeaking) {
        console.log("[VOICE_MONITOR] USER speaking started");
        setIsMicSpeaking(true);
      } else if (!isSpeaking && wasSpeaking) {
        console.log("[VOICE_MONITOR] USER speaking stopped");
        setIsMicSpeaking(false);
      }
      
      // Update parent component
      onVoiceLevelsUpdate?.({ user: level, system: systemLevel }, { user: isSpeaking, system: isSystemSpeaking });
      
      micAnimationRef.current = requestAnimationFrame(monitorMic);
    };

    const monitorSystem = () => {
      if (!systemAnalyserRef.current) return;
      
      const dataArray = new Uint8Array(systemAnalyserRef.current.frequencyBinCount);
      systemAnalyserRef.current.getByteFrequencyData(dataArray);
      
      // Calculate RMS for system audio
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) {
        sum += dataArray[i] * dataArray[i];
      }
      const rms = Math.sqrt(sum / dataArray.length);
      const level = Math.min((rms / 255) * 100, 100);
      
      setSystemLevel(level);
      
      // Detect speech start/stop for system audio
      const wasSpeaking = isSystemSpeaking;
      const isSpeaking = level > SPEECH_THRESHOLD;
      
      if (isSpeaking && !wasSpeaking) {
        console.log("[VOICE_MONITOR] SYSTEM speaking started");
        setIsSystemSpeaking(true);
      } else if (!isSpeaking && wasSpeaking) {
        console.log("[VOICE_MONITOR] SYSTEM speaking stopped");
        setIsSystemSpeaking(false);
      }
      
      // Update parent component
      onVoiceLevelsUpdate?.({ user: micLevel, system: level }, { user: isMicSpeaking, system: isSpeaking });
      
      systemAnimationRef.current = requestAnimationFrame(monitorSystem);
    };

    // Start monitoring
    monitorMic();
    monitorSystem();
  }, [isMicSpeaking, isSystemSpeaking, micLevel, systemLevel, onVoiceLevelsUpdate]);

  const stopVoiceMonitoring = useCallback(() => {
    if (micAnimationRef.current) {
      cancelAnimationFrame(micAnimationRef.current);
      micAnimationRef.current = null;
    }
    if (systemAnimationRef.current) {
      cancelAnimationFrame(systemAnimationRef.current);
      systemAnimationRef.current = null;
    }
    console.log("[VOICE_MONITOR] Monitoring stopped");
  }, []);

  const captureMicrophone = async () => {
    try {
      console.log("[SCRUM] Starting microphone capture...");
      
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          sampleRate: 44100,
          channelCount: 1,
          latency: 0.01
        },
        video: false
      });

      console.log("[SCRUM] Microphone captured successfully:", {
        id: stream.id,
        tracks: stream.getAudioTracks().length,
        trackLabels: stream.getAudioTracks().map(track => track.label)
      });

      // Set up audio analysis for microphone
      const audioContext = new (window.AudioContext || window.webkitAudioContext)({
        sampleRate: 44100,
        latencyHint: 'interactive'
      });
      
      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.8;
      analyser.minDecibels = -90;
      analyser.maxDecibels = -10;
      
      source.connect(analyser);
      
      micAudioContextRef.current = audioContext;
      micAnalyserRef.current = analyser;
      setMicStream(stream);
      
      return stream;
    } catch (error) {
      console.error("[SCRUM] Microphone capture failed:", error);
      if (error.name === 'NotAllowedError') {
        throw new Error('Microphone access denied. Please allow microphone permissions.');
      }
      throw new Error(`Failed to capture microphone: ${error.message}`);
    }
  };

  const captureSystemAudio = async () => {
    try {
      console.log("[SCRUM] Starting system audio capture...");
      
      // Method 1: Try Display Media API (most reliable for tab audio)
      try {
        console.log("[SCRUM] Attempting Display Media API...");
        const stream = await navigator.mediaDevices.getDisplayMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            sampleRate: 44100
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

        console.log("[SCRUM] Display Media capture successful:", {
          id: stream.id,
          audioTracks: audioTracks.length,
          trackLabels: audioTracks.map(track => track.label)
        });

        // Set up audio analysis for system audio
        const audioContext = new (window.AudioContext || window.webkitAudioContext)({
          sampleRate: 44100,
          latencyHint: 'interactive'
        });
        
        const source = audioContext.createMediaStreamSource(stream);
        const analyser = audioContext.createAnalyser();
        
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.8;
        analyser.minDecibels = -90;
        analyser.maxDecibels = -10;
        
        source.connect(analyser);
        
        systemAudioContextRef.current = audioContext;
        systemAnalyserRef.current = analyser;
        setSystemStream(stream);
        
        return stream;
      } catch (displayError) {
        console.warn("[SCRUM] Display Media capture failed:", displayError);
        throw displayError;
      }
    } catch (error) {
      console.error("[SCRUM] System audio capture failed:", error);
      // Don't throw - continue with microphone only
      console.warn("[SCRUM] Continuing with microphone audio only");
      return null;
    }
  };

  const startCapture = async () => {
    try {
      setStatus('capturing');
      setError(null);
      
      console.log("[SCRUM] Starting audio capture for selected tab...");
      
      // Capture microphone
      const micStream = await captureMicrophone();
      
      // Capture system audio
      const sysStream = await captureSystemAudio();
      
      // Notify parent component
      onAudioStreamsReady?.({
        micStream,
        systemStream: sysStream,
        tab: selectedTab
      });
      
      // Start voice monitoring
      startVoiceMonitoring();
      
      console.log("[SCRUM] Audio capture setup complete");
      onStart?.();
      
    } catch (error) {
      console.error("[SCRUM] Audio capture failed:", error);
      setError(error.message);
      setStatus('error');
    }
  };

  const stopCapture = () => {
    console.log("[SCRUM] Stopping audio capture");
    
    // Stop voice monitoring
    stopVoiceMonitoring();
    
    // Stop microphone stream
    if (micStream) {
      micStream.getTracks().forEach(track => track.stop());
      setMicStream(null);
    }
    
    // Stop system stream
    if (systemStream) {
      systemStream.getTracks().forEach(track => track.stop());
      setSystemStream(null);
    }
    
    // Close audio contexts
    if (micAudioContextRef.current) {
      micAudioContextRef.current.close();
      micAudioContextRef.current = null;
    }
    
    if (systemAudioContextRef.current) {
      systemAudioContextRef.current.close();
      systemAudioContextRef.current = null;
    }
    
    // Reset state
    setMicLevel(0);
    setSystemLevel(0);
    setIsMicSpeaking(false);
    setIsSystemSpeaking(false);
    setStatus('idle');
    setError(null);
    
    onStop?.();
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopCapture();
    };
  }, []);

  // Auto-start when active
  useEffect(() => {
    if (isActive && status === 'idle') {
      startCapture();
    } else if (!isActive && status === 'capturing') {
      stopCapture();
    }
  }, [isActive]);

  const getStatusColor = () => {
    switch (status) {
      case 'capturing': return 'success';
      case 'error': return 'error';
      default: return 'default';
    }
  };

  const getStatusText = () => {
    if (error) return `Error: ${error}`;
    if (status === 'capturing') return 'Capturing audio...';
    if (selectedTab) return `Ready to capture from: ${selectedTab.title}`;
    return 'Select a tab to start capture';
  };

  return (
    <Box sx={{ p: 2, border: '1px solid', borderColor: 'divider', borderRadius: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
        <Typography variant="h6" sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <MicIcon color="primary" />
          Audio Capture System
        </Typography>
        
        <Box sx={{ display: 'flex', gap: 1 }}>
          {status === 'idle' && (
            <Button
              variant="outlined"
              fullWidth
              onClick={startCapture}
              startIcon={<MicIcon />}
              sx={{ 
                py: 1.5,
                borderRadius: 2,
                textTransform: 'none',
                fontSize: '1rem'
              }}
            >
              Select a tab to start capture
            </Button>
          )}
          
          {status === 'capturing' && (
            <Tooltip title="Stop Audio Capture">
              <IconButton onClick={stopCapture} color="error">
                <StopIcon />
              </IconButton>
            </Tooltip>
          )}
        </Box>
      </Box>

      {/* Status */}
      <Box sx={{ mb: 2 }}>
        <Chip 
          label={getStatusText()} 
          color={getStatusColor()} 
          variant={status === 'capturing' ? 'filled' : 'outlined'}
          sx={{ mb: 1 }}
        />
        
        {selectedTab && (
          <Typography variant="body2" color="text.secondary">
            Selected: {selectedTab.title}
          </Typography>
        )}
      </Box>

      {/* Error Display */}
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {/* Voice Level Monitoring */}
      {status === 'capturing' && (
        <Box sx={{ mb: 2 }}>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>
            Voice Activity Monitoring
          </Typography>
          
          {/* Microphone Level */}
          <Box sx={{ mb: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
              <MicIcon fontSize="small" color={isMicSpeaking ? 'primary' : 'disabled'} />
              <Typography variant="body2">USER (Microphone)</Typography>
              <Chip 
                label={`${Math.round(micLevel)}%`} 
                size="small" 
                color={isMicSpeaking ? 'primary' : 'default'}
                variant={isMicSpeaking ? 'filled' : 'outlined'}
              />
            </Box>
            <LinearProgress 
              variant="determinate" 
              value={micLevel} 
              color={isMicSpeaking ? 'primary' : 'default'}
              sx={{ height: 6, borderRadius: 3 }}
            />
          </Box>
          
          {/* System Audio Level */}
          <Box sx={{ mb: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
              <VolumeUpIcon fontSize="small" color={isSystemSpeaking ? 'secondary' : 'disabled'} />
              <Typography variant="body2">SYSTEM (Tab Audio)</Typography>
              <Chip 
                label={`${Math.round(systemLevel)}%`} 
                size="small" 
                color={isSystemSpeaking ? 'secondary' : 'default'}
                variant={isSystemSpeaking ? 'filled' : 'outlined'}
              />
            </Box>
            <LinearProgress 
              variant="determinate" 
              value={systemLevel} 
              color={isSystemSpeaking ? 'secondary' : 'default'}
              sx={{ height: 6, borderRadius: 3 }}
            />
          </Box>
        </Box>
      )}

      {/* Instructions */}
      {status === 'idle' && (
        <Typography variant="body2" color="text.secondary">
          Click "Select a tab to start capture" to choose which tab's audio you want to capture along with your microphone.
        </Typography>
      )}
    </Box>
  );
};

export default AudioCaptureSystem;
