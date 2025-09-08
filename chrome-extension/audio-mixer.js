// Audio Mixer - Injected into page context to override getUserMedia
// This script runs before Google Meet loads to intercept microphone access

(function() {
    'use strict';

    // Global state for audio mixing
    window.AIScrumAudioMixer = {
        originalGetUserMedia: null,
        audioContext: null,
        mixerDestination: null,
        microphoneSource: null,
        aiAudioSource: null,
        mixedStream: null,
        aiAudioElement: null,
        isInitialized: false,
        isMixingEnabled: false,
        microphoneGain: null,
        aiAudioGain: null,
        activeStreams: new Set(),
        
        // Volume controls
        microphoneVolume: 0.8, // Slightly reduced to make room for AI
        aiAudioVolume: 0.6,    // AI audio volume
        
        // Audio processing nodes
        micCompressor: null,
        aiCompressor: null,
        masterGain: null,
        
        log: function(message, ...args) {
            console.log('[AI-Scrum-Mixer]', message, ...args);
        },
        
        error: function(message, ...args) {
            console.error('[AI-Scrum-Mixer]', message, ...args);
        }
    };

    const mixer = window.AIScrumAudioMixer;

    // Initialize the audio mixer
    async function initializeAudioMixer() {
        if (mixer.isInitialized) {
            return true;
        }

        try {
            mixer.log('Initializing audio mixer...');
            
            // Create audio context with optimal settings
            mixer.audioContext = new (window.AudioContext || window.webkitAudioContext)({
                sampleRate: 48000,
                latencyHint: 'interactive'
            });

            // Create destination for mixed audio
            mixer.mixerDestination = mixer.audioContext.createMediaStreamDestination();
            
            // Create gain nodes for volume control
            mixer.microphoneGain = mixer.audioContext.createGain();
            mixer.aiAudioGain = mixer.audioContext.createGain();
            mixer.masterGain = mixer.audioContext.createGain();
            
            // Create compressors for better audio quality
            mixer.micCompressor = mixer.audioContext.createDynamicsCompressor();
            mixer.aiCompressor = mixer.audioContext.createDynamicsCompressor();
            
            // Configure microphone compressor
            mixer.micCompressor.threshold.setValueAtTime(-24, mixer.audioContext.currentTime);
            mixer.micCompressor.knee.setValueAtTime(30, mixer.audioContext.currentTime);
            mixer.micCompressor.ratio.setValueAtTime(6, mixer.audioContext.currentTime);
            mixer.micCompressor.attack.setValueAtTime(0.003, mixer.audioContext.currentTime);
            mixer.micCompressor.release.setValueAtTime(0.25, mixer.audioContext.currentTime);
            
            // Configure AI audio compressor
            mixer.aiCompressor.threshold.setValueAtTime(-18, mixer.audioContext.currentTime);
            mixer.aiCompressor.knee.setValueAtTime(40, mixer.audioContext.currentTime);
            mixer.aiCompressor.ratio.setValueAtTime(4, mixer.audioContext.currentTime);
            mixer.aiCompressor.attack.setValueAtTime(0.003, mixer.audioContext.currentTime);
            mixer.aiCompressor.release.setValueAtTime(0.25, mixer.audioContext.currentTime);
            
            // Set initial volumes
            mixer.microphoneGain.gain.setValueAtTime(mixer.microphoneVolume, mixer.audioContext.currentTime);
            mixer.aiAudioGain.gain.setValueAtTime(mixer.aiAudioVolume, mixer.audioContext.currentTime);
            mixer.masterGain.gain.setValueAtTime(1.0, mixer.audioContext.currentTime);
            
            // Connect microphone processing chain: micGain -> micCompressor -> masterGain -> destination
            mixer.microphoneGain.connect(mixer.micCompressor);
            mixer.micCompressor.connect(mixer.masterGain);
            
            // Connect AI audio processing chain: aiGain -> aiCompressor -> masterGain -> destination
            mixer.aiAudioGain.connect(mixer.aiCompressor);
            mixer.aiCompressor.connect(mixer.masterGain);
            
            // Connect master gain to destination
            mixer.masterGain.connect(mixer.mixerDestination);
            
            // Create AI audio element for receiving AI audio
            mixer.aiAudioElement = document.createElement('audio');
            mixer.aiAudioElement.autoplay = true;
            mixer.aiAudioElement.style.display = 'none';
            mixer.aiAudioElement.volume = 0; // We'll control volume through Web Audio API
            document.body.appendChild(mixer.aiAudioElement);
            
            mixer.isInitialized = true;
            mixer.log('Audio mixer initialized successfully');
            return true;
            
        } catch (error) {
            mixer.error('Failed to initialize audio mixer:', error);
            return false;
        }
    }

    // Add microphone stream to mixer
    function addMicrophoneToMixer(stream) {
        try {
            if (!mixer.isInitialized) {
                mixer.error('Mixer not initialized when adding microphone');
                return false;
            }

            // Check if stream has audio tracks
            const audioTracks = stream.getAudioTracks();
            if (!audioTracks || audioTracks.length === 0) {
                mixer.log('Stream has no audio tracks, skipping mixer integration');
                return false;
            }

            // Only create new source if we don't already have one
            if (mixer.microphoneSource) {
                mixer.log('Microphone source already exists, skipping');
                return true;
            }

            // Create source from microphone stream
            mixer.microphoneSource = mixer.audioContext.createMediaStreamSource(stream);
            
            // Connect to processing chain
            mixer.microphoneSource.connect(mixer.microphoneGain);
            
            mixer.log('Microphone added to mixer');
            return true;
            
        } catch (error) {
            mixer.error('Failed to add microphone to mixer:', error);
            return false;
        }
    }

    // Add AI audio to mixer
    function addAIAudioToMixer(audioElement) {
        try {
            if (!mixer.isInitialized) {
                mixer.error('Mixer not initialized when adding AI audio');
                return false;
            }

            if (!audioElement || !audioElement.srcObject) {
                mixer.error('Invalid audio element provided to mixer');
                return false;
            }

            // Create source from AI audio element
            mixer.aiAudioSource = mixer.audioContext.createMediaElementSource(audioElement);
            
            // Connect to processing chain
            mixer.aiAudioSource.connect(mixer.aiAudioGain);
            
            mixer.log('AI audio added to mixer');
            return true;
            
        } catch (error) {
            mixer.error('Failed to add AI audio to mixer:', error);
            return false;
        }
    }

    // Get the mixed audio stream
    function getMixedStream() {
        if (!mixer.isInitialized || !mixer.mixerDestination) {
            mixer.error('Cannot get mixed stream - mixer not initialized');
            return null;
        }
        
        mixer.mixedStream = mixer.mixerDestination.stream;
        mixer.log('Mixed stream created with', mixer.mixedStream.getAudioTracks().length, 'audio tracks');
        return mixer.mixedStream;
    }

    // Enable/disable mixing
    function setMixingEnabled(enabled) {
        if (!mixer.isInitialized) {
            mixer.log('Cannot set mixing state - mixer not initialized');
            return;
        }
        
        mixer.isMixingEnabled = enabled;
        
        if (enabled) {
            mixer.microphoneGain.gain.setValueAtTime(mixer.microphoneVolume, mixer.audioContext.currentTime);
            mixer.aiAudioGain.gain.setValueAtTime(mixer.aiAudioVolume, mixer.audioContext.currentTime);
            mixer.log('Audio mixing enabled');
        } else {
            // When disabled, only pass through microphone
            mixer.microphoneGain.gain.setValueAtTime(1.0, mixer.audioContext.currentTime);
            mixer.aiAudioGain.gain.setValueAtTime(0.0, mixer.audioContext.currentTime);
            mixer.log('Audio mixing disabled - microphone only');
        }
    }

    // Set volume levels
    function setVolumes(micVolume, aiVolume) {
        if (!mixer.isInitialized) {
            return;
        }
        
        mixer.microphoneVolume = Math.max(0, Math.min(1, micVolume));
        mixer.aiAudioVolume = Math.max(0, Math.min(1, aiVolume));
        
        if (mixer.isMixingEnabled) {
            mixer.microphoneGain.gain.setValueAtTime(mixer.microphoneVolume, mixer.audioContext.currentTime);
            mixer.aiAudioGain.gain.setValueAtTime(mixer.aiAudioVolume, mixer.audioContext.currentTime);
        }
        
        mixer.log('Volumes updated - Mic:', mixer.microphoneVolume, 'AI:', mixer.aiAudioVolume);
    }

    // Override getUserMedia to intercept microphone requests
    function overrideGetUserMedia() {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            mixer.error('getUserMedia not available');
            return false;
        }

        // Store original getUserMedia
        mixer.originalGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        
        // Override getUserMedia
        navigator.mediaDevices.getUserMedia = async function(constraints) {
            mixer.log('getUserMedia intercepted with constraints:', constraints);
            
            try {
                // Get the original stream
                const originalStream = await mixer.originalGetUserMedia(constraints);
                
                // Check if this request has audio
                const hasAudio = constraints && constraints.audio;
                const streamHasAudio = originalStream.getAudioTracks().length > 0;
                
                mixer.log('Stream analysis:', {
                    constraintsHaveAudio: hasAudio,
                    streamHasAudio: streamHasAudio,
                    audioTracks: originalStream.getAudioTracks().length,
                    videoTracks: originalStream.getVideoTracks().length
                });
                
                if (!hasAudio || !streamHasAudio) {
                    mixer.log('Request has no audio, returning original stream');
                    return originalStream;
                }
                
                mixer.log('Original microphone stream obtained');
                
                // Initialize mixer if not already done
                if (!mixer.isInitialized) {
                    const initialized = await initializeAudioMixer();
                    if (!initialized) {
                        mixer.error('Failed to initialize mixer, returning original stream');
                        return originalStream;
                    }
                }
                
                // Add microphone to mixer (will check for duplicates internally)
                const micAdded = addMicrophoneToMixer(originalStream);
                if (!micAdded) {
                    // If we couldn't add to mixer, still return original stream
                    mixer.log('Could not add microphone to mixer, returning original stream');
                    return originalStream;
                }
                
                // Get mixed stream
                const mixedStream = getMixedStream();
                if (!mixedStream) {
                    mixer.error('Failed to get mixed stream, returning original stream');
                    return originalStream;
                }
                
                // Store reference to original stream
                mixer.activeStreams.add(originalStream);
                
                // Initially disable mixing (only microphone) until AI audio is available
                setMixingEnabled(false);
                
                mixer.log('Returning mixed stream to Google Meet');
                return mixedStream;
                
            } catch (error) {
                mixer.error('Error in getUserMedia override:', error);
                // Fallback to original getUserMedia
                return mixer.originalGetUserMedia(constraints);
            }
        };
        
        mixer.log('getUserMedia override installed successfully');
        return true;
    }

    // Expose API for content script communication
    window.AIScrumAudioMixer.api = {
        initialize: initializeAudioMixer,
        addAIAudio: addAIAudioToMixer,
        setMixingEnabled: setMixingEnabled,
        setVolumes: setVolumes,
        getMixedStream: getMixedStream,
        
        // Connect AI audio element
        connectAIAudio: function(audioElement) {
            mixer.log('Connecting AI audio element to mixer');
            
            if (!audioElement) {
                mixer.error('No audio element provided');
                return false;
            }
            
            // Store reference
            mixer.aiAudioElement = audioElement;
            
            // Set up event listeners
            audioElement.addEventListener('loadstart', () => {
                mixer.log('AI audio loading started');
                if (mixer.aiAudioSource) {
                    // Reconnect source if needed
                    try {
                        mixer.aiAudioSource.disconnect();
                        mixer.aiAudioSource = mixer.audioContext.createMediaElementSource(audioElement);
                        mixer.aiAudioSource.connect(mixer.aiAudioGain);
                    } catch (e) {
                        mixer.error('Error reconnecting AI audio source:', e);
                    }
                } else {
                    addAIAudioToMixer(audioElement);
                }
            });
            
            audioElement.addEventListener('play', () => {
                mixer.log('AI audio started playing - enabling mixing');
                setMixingEnabled(true);
            });
            
            audioElement.addEventListener('ended', () => {
                mixer.log('AI audio ended - disabling mixing');
                setMixingEnabled(false);
            });
            
            audioElement.addEventListener('pause', () => {
                mixer.log('AI audio paused - disabling mixing');
                setMixingEnabled(false);
            });
            
            return true;
        },
        
        // Get current state
        getState: function() {
            return {
                isInitialized: mixer.isInitialized,
                isMixingEnabled: mixer.isMixingEnabled,
                microphoneVolume: mixer.microphoneVolume,
                aiAudioVolume: mixer.aiAudioVolume,
                hasAudioContext: !!mixer.audioContext,
                hasMixedStream: !!mixer.mixedStream,
                hasMicrophoneSource: !!mixer.microphoneSource,
                hasAIAudioSource: !!mixer.aiAudioSource,
                activeStreamsCount: mixer.activeStreams.size,
                audioContextState: mixer.audioContext ? mixer.audioContext.state : 'none'
            };
        },
        
        // Debug function to get detailed mixer status
        getDebugInfo: function() {
            return {
                mixer: mixer,
                state: this.getState(),
                audioTracks: mixer.mixedStream ? mixer.mixedStream.getAudioTracks().length : 0,
                mixerDestinationTracks: mixer.mixerDestination ? mixer.mixerDestination.stream.getAudioTracks().length : 0
            };
        }
    };

    // Install getUserMedia override immediately
    if (document.readyState === 'loading') {
        // If document is still loading, override immediately
        overrideGetUserMedia();
        mixer.log('getUserMedia override installed during document load');
    } else {
        // If document already loaded, install override anyway (might still work)
        overrideGetUserMedia();
        mixer.log('getUserMedia override installed after document load');
    }

    // Also try to install on DOMContentLoaded as backup
    document.addEventListener('DOMContentLoaded', () => {
        if (!mixer.originalGetUserMedia) {
            overrideGetUserMedia();
            mixer.log('getUserMedia override installed on DOMContentLoaded');
        }
    });

    mixer.log('Audio mixer script loaded and ready');

})();
