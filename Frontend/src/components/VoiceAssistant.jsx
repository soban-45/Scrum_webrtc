import React, { useState, useRef, useEffect } from "react";
import {
  Box,
  Button,
  LinearProgress,
  styled,
  keyframes,
  Typography,
  IconButton,
  Paper,
  Avatar,
  Chip,
} from "@mui/material";
import {
  Mic,
  Stop,
  PlayArrow,
  People as PeopleIcon,
  Download as DownloadIcon,
} from "@mui/icons-material";
import ConversationDisplay from "./ConversationDisplay";
import LiveTranscript from "./LiveTranscript";

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || "http://localhost:8000";

const pulse = keyframes`
  0% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.05); opacity: 0.7; }
  100% { transform: scale(1); opacity: 1; }
`;

const FloatingButton = styled(Button)(({ theme }) => ({
  borderRadius: "50%",
  width: 64,
  height: 64,
  minWidth: 0,
  boxShadow: theme.shadows[6],
  "&:hover": {
    boxShadow: theme.shadows[8],
  },
}));

const AnimatedButton = styled(FloatingButton)({
  animation: `${pulse} 2s infinite`,
});

function VoiceAssistant() {
  const [conversation, setConversation] = useState([]);
  const [isListening, setIsListening] = useState(false);
  const [isStopped, setIsStopped] = useState(false);
  const [volumeLevel, setVolumeLevel] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState("");

  // WebRTC state
  const pcRef = useRef(null);
  const dcRef = useRef(null);
  const streamRef = useRef(null);
  const trackRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const audioProcessorRef = useRef(null);
  const noiseSuppressionRef = useRef(null);

  // Session state
  const [sessionConfigured, setSessionConfigured] = useState(false);
  const [isAssistantSpeaking, setIsAssistantSpeaking] = useState(false);
  const [currentAssistantText, setCurrentAssistantText] = useState("");

  // Audio completion tracking to prevent race conditions
  const audioStateRef = useRef({
    isAudioPlaying: false,
    isTranscriptComplete: false,
    isResponseComplete: false,
    isAudioStreamComplete: false, // New state to track if audio stream is done
    currentResponseId: null,
    unmuteTimeoutId: null,
    audioProgressCheckInterval: null, // Interval for monitoring audio progress
    lastAudioTime: 0, // To track if audio playback time is advancing
    audioEndedNaturally: false, // Flag to indicate if audio ended via 'onended' event
  });

  // Real-time transcription state
  const [isUserSpeaking, setIsUserSpeaking] = useState(false);
  const [realtimeWords, setRealtimeWords] = useState([]);
  const [currentWord, setCurrentWord] = useState("");
  const speechRecognitionRef = useRef(null);
  const interimResultRef = useRef("");

  // Chrome Extension Audio Bridge
  const [extensionConnected, setExtensionConnected] = useState(false);
  const [extensionAudioStream, setExtensionAudioStream] = useState(null);
  const extensionPcRef = useRef(null);
  const extensionSessionIdRef = useRef(null);
  const extensionCheckIntervalRef = useRef(null);

  const [projectList, setProjectList] = useState([]);
  const [selectedProject, setSelectedProject] = useState(null);
  const [projectDetails, setProjectDetails] = useState(null);
  const [memberIndex, setMemberIndex] = useState(0);
  const [members, setMembers] = useState([]);
  const [standupResults, setStandupResults] = useState([]);
  const [lastPlans, setLastPlans] = useState({});
  const [isDownloading, setIsDownloading] = useState(false);
  const [showDownloadButton, setShowDownloadButton] = useState(false);
  const [userEmail, setUserEmail] = useState("");
  const [emailSubmitted, setEmailSubmitted] = useState(false);
  const [emailError, setEmailError] = useState("");

  // Add effect to log member index changes
  useEffect(() => {
    if (members.length > 0) {
      console.log(
        `👤 Current highlighted member: ${memberIndex + 1}/${members.length} - ${members[memberIndex]?.name || "Unknown"}`,
      );
    }
  }, [memberIndex, members]);

  const fetchLastStandup = async (employeeId) => {
    if (!employeeId) {
      console.log("⚠️ No employee ID provided for last standup fetch");
      return null;
    }

    console.log(`🔍 Fetching last standup for employee: ${employeeId}`);
    try {
      const res = await fetch(
        `${BACKEND_URL}/employee-last-standup/?employee_id=${encodeURIComponent(employeeId)}`,
      );

      if (!res.ok) {
        console.log(
          `⚠️ No previous standup found for ${employeeId} (${res.status})`,
        );
        return null;
      }

      const json = await res.json();
      const standupData = json.data || null;

      if (standupData) {
        console.log(`✅ Found previous standup for ${employeeId}:`, {
          date: standupData.Date,
          completed: standupData["Completed Yesterday"],
          planned: standupData["Plan Today"],
          blockers: standupData["Blockers"],
        });
      } else {
        console.log(`ℹ️ No previous standup data for ${employeeId}`);
      }

      return standupData;
    } catch (err) {
      console.error(`❌ Failed to fetch last standup for ${employeeId}:`, err);
      return null;
    }
  };

  const fetchAllLastStandups = async (membersList) => {
    if (!membersList || membersList.length === 0) {
      console.log("⚠️ No members list provided for standup fetch");
      return {};
    }

    console.log(
      `🔍 Fetching previous standups for ${membersList.length} team members`,
    );

    const promises = membersList.map(async (m) => {
      try {
        const data = await fetchLastStandup(m.employee_id);
        return { id: m.employee_id, name: m.name, data };
      } catch (err) {
        console.error(
          `❌ Error fetching standup for ${m.name} (${m.employee_id}):`,
          err,
        );
        return { id: m.employee_id, name: m.name, data: null };
      }
    });

    const results = await Promise.all(promises);
    const map = {};
    let foundCount = 0;

    results.forEach((r) => {
      map[r.id] = r.data || null;
      if (r.data) {
        foundCount++;
        console.log(
          `📊 Previous standup loaded for ${r.name}: ${r.data.Date || "Unknown date"}`,
        );
      } else {
        console.log(`📄 No previous standup for ${r.name}`);
      }
    });

    console.log(
      `✅ Loaded previous standups: ${foundCount}/${membersList.length} members have previous data`,
    );
    return map;
  };

  const handleEmailSubmit = async (e) => {
    e.preventDefault();
    if (!userEmail.trim()) {
      setEmailError("Please enter your email");
      return;
    }

    try {
      const res = await fetch(
        `${BACKEND_URL}/projects/?email=${encodeURIComponent(userEmail.trim())}`,
      );

      if (!res.ok) {
        const errorData = await res.json();
        setEmailError(errorData.error || "Failed to fetch projects");
        return;
      }

      const data = await res.json();
      setProjectList(data);
      setEmailSubmitted(true);
      setEmailError("");
      console.log(`✅ Found ${data.length} projects for email: ${userEmail}`);
    } catch (err) {
      console.error("Error fetching projects for email:", err);
      setEmailError("Failed to fetch projects. Please try again.");
    }
  };

  useEffect(() => {
    // Initialize remote audio element
    remoteAudioRef.current = document.createElement("audio");
    remoteAudioRef.current.autoplay = true;
    document.body.appendChild(remoteAudioRef.current);

    // Start listening for Chrome extension immediately
    startExtensionAudioBridge();

    // Initialize real-time speech recognition for live transcription
    if ("webkitSpeechRecognition" in window || "SpeechRecognition" in window) {
      const SpeechRecognition =
        window.SpeechRecognition || window.webkitSpeechRecognition;
      speechRecognitionRef.current = new SpeechRecognition();

      speechRecognitionRef.current.continuous = true;
      speechRecognitionRef.current.interimResults = true;
      speechRecognitionRef.current.lang = "en-US";
      speechRecognitionRef.current.maxAlternatives = 1;

      speechRecognitionRef.current.onresult = (event) => {
        let interimTranscript = "";
        let finalTranscript = "";

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalTranscript += transcript;
          } else {
            interimTranscript += transcript;
          }
        }

        // Update live transcript with word-by-word animation
        if (interimTranscript) {
          const words = interimTranscript.trim().split(" ");
          const currentInterim = interimTranscript.trim();

          // Detect new words being spoken
          if (currentInterim !== interimResultRef.current) {
            const prevWords = interimResultRef.current.split(" ");
            const newWords = words.slice(prevWords.length - 1);

            if (newWords.length > 0) {
              setCurrentWord(newWords[newWords.length - 1]);
              setRealtimeWords(words);
            }

            interimResultRef.current = currentInterim;
            setLiveTranscript(currentInterim);
          }
        }

        if (finalTranscript) {
          // Reset for next speech
          setRealtimeWords([]);
          setCurrentWord("");
          interimResultRef.current = "";
        }
      };

      speechRecognitionRef.current.onerror = (event) => {
        console.log("Speech recognition error:", event.error);
        if (event.error !== "no-speech") {
          // Restart recognition if it stops due to error
          setTimeout(() => {
            if (isUserSpeaking && speechRecognitionRef.current) {
              try {
                speechRecognitionRef.current.start();
              } catch (e) {
                console.log("Could not restart speech recognition:", e);
              }
            }
          }, 1000);
        }
      };

      speechRecognitionRef.current.onend = () => {
        // Auto-restart speech recognition if user is still speaking
        if (isUserSpeaking && !isAssistantSpeaking) {
          try {
            speechRecognitionRef.current.start();
          } catch (e) {
            console.log("Speech recognition already running or unavailable");
          }
        }
      };
    } else {
      console.warn("Speech Recognition not supported in this browser");
    }

    return () => {
      cleanupWebRTC();
      if (remoteAudioRef.current) {
        remoteAudioRef.current.remove();
      }
      if (speechRecognitionRef.current) {
        speechRecognitionRef.current.stop();
      }
    };
  }, []);

  const handleProjectSelect = async (event) => {
    const projectId = event.target.value;
    setSelectedProject(projectId);
    setMemberIndex(0);
    setStandupResults([]);
    setShowDownloadButton(false);
    try {
      const res = await fetch(
        `${BACKEND_URL}/projects/?project_id=${projectId}`,
      );
      const data = await res.json();
      setProjectDetails(data);
      const mems = (data.employees || []).map((e) => ({
        id: e.id,
        name: e.employee_name,
        employee_id: e.employee_id,
        role: e.role,
      }));
      setMembers(mems);

      const plansMap = await fetchAllLastStandups(mems);
      setLastPlans(plansMap);
    } catch (err) {
      console.error("Error fetching project details:", err);
    }
  };

  const handleResetEmail = () => {
    setEmailSubmitted(false);
    setUserEmail("");
    setEmailError("");
    setProjectList([]);
    setSelectedProject(null);
    setProjectDetails(null);
    setMembers([]);
    setLastPlans({});
    setShowDownloadButton(false);
  };

  const buildDynamicSystemMessage = (
    project,
    membersList,
    lastPlansMap = {},
  ) => {
    const memberNames = membersList
      .map((m) => `${m.name} (${m.role})`)
      .join(", ");

    const perMemberNotes = membersList
      .map((m) => {
        const last = lastPlansMap[m.employee_id];
        if (!last)
          return `${m.name}: No previous standup data available - this will be their first standup. Ask about: 1) What they accomplished yesterday, 2) Today's plans, 3) Any blockers from yesterday that might still affect them, 4) Any current blockers for today.`;

        const dateStr = last.Date
          ? new Date(last.Date).toLocaleDateString()
          : "previous date";

        const completed = last["Completed Yesterday"] || "Not specified";
        const planned = last["Plan Today"] || "Not specified";
        const blockers = last["Blockers"] || "None";

        return `${m.name} - Last standup on ${dateStr}: They completed "${completed}", planned "${planned}", and had blockers: "${blockers}".`;
      })
      .join("\n");

    console.log("🤖 Building AI system message with context:", {
      project: project.project_name,
      memberCount: membersList.length,
      membersWithPreviousData:
        Object.values(lastPlansMap).filter(Boolean).length,
      previousTasksDetails: membersList.map((m) => ({
        name: m.name,
        previousCompleted:
          lastPlansMap[m.employee_id]?.["Completed Yesterday"] || "None",
        previousTask: lastPlansMap[m.employee_id]?.["Plan Today"] || "None",
        previousBlockers: lastPlansMap[m.employee_id]?.["Blockers"] || "None",
      })),
    });

    console.log("🔍 EXACT Previous Data Being Used:", lastPlansMap);

    return `You are a friendly, warm, and professional standup facilitator for "${project.project_name}". Your goal is to create a comfortable, supportive environment while gathering standup updates.

Team members: ${memberNames}

Previous standup context:
${perMemberNotes}

PERSONALITY & TONE:
- Be warm, friendly, and encouraging
- Use casual, conversational language (like "Hey there!", "That's awesome!", "Cool!")
- Show genuine interest in their work
- Be supportive when they mention challenges
- Keep the mood light and positive
- Avoid being too formal or robotic

CONVERSATION FLOW RULES:
1. START IMMEDIATELY with a warm greeting to the whole team
2. For each member, work through ALL three questions before moving to the next person:
   - What they completed yesterday (reference previous work if available)
   - What they're planning today
   - Any blockers they're facing
3. ONLY move to the next member after getting all three answers from current member
4. Use transition phrases like "Awesome, thanks [Name]! Let me move to [Next Name] now..."
5. Celebrate completions and offer encouragement for plans

HANDLING PREVIOUS STANDUP DATA - CRITICAL INSTRUCTIONS:
- ALWAYS use the EXACT text from the previous standup data
- If they have previous data, reference it directly: "Hey [Name]! I see you were planning to work on '[EXACT previous plan text]' today - how did that go?"
- If they had blockers, ask: "I also remember you mentioned '[EXACT previous blocker text]' - did you resolve that?"
- If no previous data: "Hi [Name]! Let's start with what you accomplished yesterday"
- For members with no previous data, ALWAYS ask these questions in order:
  1. "What did you accomplish yesterday?"
  2. "What are you planning to work on today?"
  3. "Did you have any blockers yesterday that might still be affecting you?"
  4. "Do you have any current blockers for today's work?"
- NEVER make up or assume tasks - only use the exact text provided
- Be encouraging: "Great job on that!" or "Nice progress!"

HANDLING OFF-TOPIC RESPONSES:
- If someone talks about unrelated topics, gently redirect: "That's interesting! But let's focus on your work updates for the standup. So about [question]..."
- Stay friendly while redirecting: "I appreciate you sharing that! Now, back to your standup - can you tell me about [specific question]?"
- Don't be harsh, just guide them back smoothly

EXAMPLE OPENING:
"Hello! Let's begin your standup update, ${membersList[0]?.name}! ${lastPlansMap[membersList[0]?.employee_id]?.["Plan Today"] ? `Yesterday you planned to ${lastPlansMap[membersList[0]?.employee_id]["Plan Today"].toLowerCase()}. How did that go? What were you able to complete?` : "What did you work on yesterday?"}"

MEMBER TRANSITIONS:
When moving to next member, say: "Thanks [current name]. Moving to the next member. Next: [next name]. [Previous task reference if available] [Next name], did you complete those items yesterday?"

CRITICAL RULES: 
- Complete ALL questions for one member before moving to next
- ONLY use exact text from previous standup data - NEVER hallucinate or make up tasks
- Use the EXACT conversational style: "Yesterday you planned to [task] - how did that go?"
- Keep it natural and friendly like the original assistant
- Don't be rush - let them fully answer each question
- Start the conversation immediately upon session start
- Always reference their previous plan directly when available`;
  };

  const setupWebRTC = async () => {
    try {
      let stream;
      let track;

      // ONLY use extension audio - no local microphone fallback
      if (extensionAudioStream) {
        console.log("🔗 Using Chrome extension audio stream from Google Meet");
        console.log("🔗 Extension stream details:", {
          id: extensionAudioStream.id,
          active: extensionAudioStream.active,
          tracks: extensionAudioStream.getAudioTracks().length
        });
        
        stream = extensionAudioStream;
        const audioTracks = stream.getAudioTracks();
        if (audioTracks.length > 0) {
          track = audioTracks[0];
          console.log("Extension audio track:", track.label);
          console.log("🎤 This extension audio will be sent to OpenAI for processing");
        } else {
          throw new Error("Extension stream has no audio tracks");
        }
      } else {
        throw new Error("❌ No Chrome extension audio available. Please start the Chrome extension in Google Meet first.");
      }

      streamRef.current = stream;
      trackRef.current = track;

      // Enhanced audio processing pipeline for headphones
      audioContextRef.current = new (window.AudioContext ||
        window.webkitAudioContext)({
        sampleRate: 48000,
        latencyHint: "interactive",
      });

      const source = audioContextRef.current.createMediaStreamSource(stream);

      // Create analyser for volume monitoring with headphone-optimized settings
      analyserRef.current = audioContextRef.current.createAnalyser();
      analyserRef.current.fftSize = 2048; // Higher resolution for better headphone detection
      analyserRef.current.smoothingTimeConstant = 0.9; // More aggressive smoothing
      analyserRef.current.minDecibels = -80; // Better sensitivity for headphones
      analyserRef.current.maxDecibels = -20;

      // Multi-stage audio processing for headphones
      let audioChain = source;

      // 1. High-pass filter to remove low-frequency noise
      if (audioContextRef.current.createBiquadFilter) {
        const highPassFilter = audioContextRef.current.createBiquadFilter();
        highPassFilter.type = "highpass";
        highPassFilter.frequency.setValueAtTime(
          100,
          audioContextRef.current.currentTime,
        );
        highPassFilter.Q.setValueAtTime(
          0.7,
          audioContextRef.current.currentTime,
        );
        audioChain.connect(highPassFilter);
        audioChain = highPassFilter;
      }

      // 2. Dynamic range compressor for consistent levels
      if (audioContextRef.current.createDynamicsCompressor) {
        const compressor = audioContextRef.current.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(
          -30,
          audioContextRef.current.currentTime,
        ); // More aggressive for headphones
        compressor.knee.setValueAtTime(40, audioContextRef.current.currentTime);
        compressor.ratio.setValueAtTime(8, audioContextRef.current.currentTime);
        compressor.attack.setValueAtTime(
          0.001,
          audioContextRef.current.currentTime,
        ); // Faster attack
        compressor.release.setValueAtTime(
          0.1,
          audioContextRef.current.currentTime,
        ); // Faster release
        audioChain.connect(compressor);
        audioChain = compressor;
      }

      // 3. Noise gate to prevent headphone bleed
      const noiseGate = audioContextRef.current.createGain();
      noiseGate.gain.setValueAtTime(0.2, audioContextRef.current.currentTime); // Lower threshold
      noiseSuppressionRef.current = noiseGate;
      audioChain.connect(noiseGate);
      audioChain = noiseGate;

      // Connect to analyser for monitoring
      audioChain.connect(analyserRef.current);

      // Create WebRTC peer connection
      pcRef.current = new RTCPeerConnection({
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:stun1.l.google.com:19302" },
          { urls: "stun:stun2.l.google.com:19302" },
        ],
        iceCandidatePoolSize: 10,
      });

      // Log ICE candidates
      pcRef.current.onicecandidate = (event) => {
        console.log("[ICE] onicecandidate:", event.candidate);
      };
      
      // Debug: Monitor WebRTC connection state
      pcRef.current.onconnectionstatechange = () => {
        console.log("[WEBRTC DEBUG] Connection state changed:", pcRef.current.connectionState);
        if (pcRef.current.connectionState === 'connected') {
          console.log("[WEBRTC DEBUG] ✅ WebRTC connection established - audio should be flowing");
          
          // Check if we have active senders
          const senders = pcRef.current.getSenders();
          console.log("[WEBRTC DEBUG] Active senders:", senders.map(sender => ({
            trackId: sender.track?.id,
            trackLabel: sender.track?.label,
            trackKind: sender.track?.kind,
            trackEnabled: sender.track?.enabled,
            trackMuted: sender.track?.muted,
            trackReadyState: sender.track?.readyState
          })));
          
          // CRITICAL: Ensure all audio tracks are enabled
          senders.forEach(sender => {
            if (sender.track && sender.track.kind === 'audio' && !sender.track.enabled) {
              console.log("[WEBRTC DEBUG] 🔧 FIXING: Enabling disabled audio track:", sender.track.label);
              sender.track.enabled = true;
            }
          });
        }
      };
      
      pcRef.current.oniceconnectionstatechange = () => {
        console.log("[WEBRTC DEBUG] ICE connection state:", pcRef.current.iceConnectionState);
        if (pcRef.current.iceConnectionState === 'connected') {
          console.log("[WEBRTC DEBUG] ✅ ICE connection established - audio should be flowing");
        }
      };

      // Create data channel for OpenAI communication
      dcRef.current = pcRef.current.createDataChannel("oai-events", {
        ordered: true,
        protocol: "json",
      });

      setupDataChannel();

      // Add audio track to WebRTC
      pcRef.current.addTrack(track, stream);
      
      // Debug: Monitor the audio track for data
      track.addEventListener('ended', () => {
        console.log("[AUDIO DEBUG] ❌ Audio track ended:", track.label);
      });
      
      track.addEventListener('mute', () => {
        console.log("[AUDIO DEBUG] 🔇 Audio track muted:", track.label);
      });
      
      track.addEventListener('unmute', () => {
        console.log("[AUDIO DEBUG] 🔊 Audio track unmuted:", track.label);
      });
      
      // CRITICAL: Monitor for actual audio data
      const audioContext = new (window.AudioContext || window.webkitAudioContext)();
      const audioSource = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      audioSource.connect(analyser);
      
      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      let audioDataDetected = false;
      let audioDataCount = 0;
      
      const checkAudioData = () => {
        analyser.getByteFrequencyData(dataArray);
        const hasAudio = dataArray.some(value => value > 0);
        const maxValue = Math.max(...dataArray);
        
        if (hasAudio) {
          audioDataCount++;
          if (audioDataCount === 1) {
            console.log("[AUDIO DEBUG] 🎵 FIRST AUDIO DATA DETECTED! Track is producing audio:", track.label);
            console.log("[AUDIO DEBUG] Audio levels:", { maxValue, hasAudio, dataArray: Array.from(dataArray).slice(0, 10) });
          }
          
          if (audioDataCount % 50 === 0) { // Log every 5 seconds
            console.log("[AUDIO DEBUG] 🎵 Audio data flowing:", { 
              track: track.label, 
              maxValue, 
              count: audioDataCount,
              sample: Array.from(dataArray).slice(0, 5)
            });
          }
        }
      };
      
      const audioCheckInterval = setInterval(checkAudioData, 100);
      
      // Also check WebRTC sender status periodically
      const webRTCCheckInterval = setInterval(() => {
        if (pcRef.current) {
          const senders = pcRef.current.getSenders();
          senders.forEach(sender => {
            if (sender.track && sender.track.kind === 'audio' && !sender.track.enabled) {
              console.log("[WEBRTC DEBUG] 🔧 PERIODIC FIX: Enabling disabled audio track:", sender.track.label);
              sender.track.enabled = true;
            }
          });
        }
      }, 1000);
      
      // Clean up after 30 seconds
      setTimeout(() => {
        clearInterval(audioCheckInterval);
        clearInterval(webRTCCheckInterval);
        audioContext.close();
        console.log("[AUDIO DEBUG] 🎵 Final audio data count:", audioDataCount, "for track:", track.label);
      }, 30000);
      
      console.log("[AUDIO DEBUG] 🎤 Added audio track to WebRTC:", {
        trackId: track.id,
        trackLabel: track.label,
        trackKind: track.kind,
        trackReadyState: track.readyState,
        trackEnabled: track.enabled,
        trackMuted: track.muted,
        streamId: stream.id,
        streamActive: stream.active
      });

      // Handle remote audio stream
      pcRef.current.ontrack = (event) => {
        console.log("Received remote audio track");
        const mediaStream = new MediaStream([event.track]);
        remoteAudioRef.current.srcObject = mediaStream;

        remoteAudioRef.current.onplaying = () => {
          setIsAssistantSpeaking(true);
          audioStateRef.current.isAudioPlaying = true;
          audioStateRef.current.audioEndedNaturally = false; // Reset flag
          startAudioProgressMonitoring(); // Start monitoring progress
          muteMicrophone(); // Ensure mic is muted when audio starts
          console.log("🔊 Assistant audio started playing - mic muted");
        };

        remoteAudioRef.current.onended = () => {
          console.log("🔇 Assistant audio ended naturally");
          audioStateRef.current.isAudioPlaying = false;
          audioStateRef.current.audioEndedNaturally = true; // Set flag
          stopAudioProgressMonitoring(); // Stop monitoring
          checkAndUnmuteMicrophone(
            "audio_track_ended",
            audioStateRef.current.currentResponseId,
          );
        };

        remoteAudioRef.current.onpause = () => {
          console.log("⏸️ Assistant audio paused");
          audioStateRef.current.isAudioPlaying = false;
          stopAudioProgressMonitoring();
        };

        // Additional safety check for when audio stops
        remoteAudioRef.current.addEventListener("loadstart", () => {
          console.log("🎵 New audio track loading");
          audioStateRef.current.isAudioPlaying = true;
          audioStateRef.current.audioEndedNaturally = false; // Reset on new load
          startAudioProgressMonitoring(); // Start monitoring
          setIsAssistantSpeaking(true);
          muteMicrophone();
        });
      };

      // ICE connection state monitoring
      pcRef.current.oniceconnectionstatechange = () => {
        console.log(
          "[ICE] ICE connection state changed:",
          pcRef.current.iceConnectionState,
        );
      };

      // Monitor volume levels
      monitorAudioLevels();

      return true;
    } catch (error) {
      console.error("WebRTC setup error:", error);
      throw error;
    }
  };

  const setupDataChannel = () => {
    dcRef.current.addEventListener("open", () => {
      console.log("🔌 Data channel opened - Configuring AI session");

      const sessionUpdate = {
        type: "session.update",
        session: {
          voice: "alloy",
          instructions: buildDynamicSystemMessage(
            projectDetails,
            members,
            lastPlans,
          ),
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
      setSessionConfigured(true);

      // Auto-start the AI conversation immediately with original assistant style
      setTimeout(() => {
        console.log("🚀 Auto-starting AI conversation - AI will speak first");

        const firstMember = members[0];
        const lastForFirst = lastPlans[firstMember?.employee_id];

        const openingPrompt = lastForFirst?.["Plan Today"]
          ? `Hello! Let's begin your standup update, ${firstMember.name}! Yesterday you planned to ${lastForFirst["Plan Today"].toLowerCase()}. How did that go? What were you able to complete?`
          : `Hello! Let's begin your standup update, ${firstMember.name}! What did you work on yesterday?`;

        const autoStartMessage = {
          type: "response.create",
          response: {
            modalities: ["audio", "text"],
            instructions: `Say exactly: "${openingPrompt}" - use this exact greeting and question format.`,
          },
        };
        sendData(autoStartMessage);

        // Ensure microphone is muted while AI starts speaking
        muteMicrophone();
        setIsAssistantSpeaking(true);
        console.log("🔇 Microphone muted - AI starting conversation");
      }, 1500); // Slightly longer delay to ensure session is ready
    });

    dcRef.current.addEventListener("message", (event) => {
      try {
        const data = JSON.parse(event.data);
        handleServerEvent(data);
      } catch (error) {
        console.error("Error parsing data channel message:", error);
      }
    });

    dcRef.current.addEventListener("error", (error) => {
      console.error("Data channel error:", error);
    });
  };

  const sendData = (data) => {
    if (dcRef.current && dcRef.current.readyState === "open") {
      dcRef.current.send(JSON.stringify(data));
    } else {
      console.warn("Data channel not ready");
    }
  };

  // New function for monitoring audio progress
  const startAudioProgressMonitoring = () => {
    const audioState = audioStateRef.current;

    // Clear existing interval
    if (audioState.audioProgressCheckInterval) {
      clearInterval(audioState.audioProgressCheckInterval);
    }

    audioState.audioProgressCheckInterval = setInterval(() => {
      const remoteAudio = remoteAudioRef.current;
      if (!remoteAudio) return;

      const currentTime = remoteAudio.currentTime;
      const duration = remoteAudio.duration;
      const isPlaying = !remoteAudio.paused && !remoteAudio.ended;

      // Check if audio time is advancing
      const timeAdvancing = currentTime > audioState.lastAudioTime;
      audioState.lastAudioTime = currentTime;

      console.log("🎵 Audio progress:", {
        currentTime: currentTime.toFixed(1),
        duration: isFinite(duration) ? duration.toFixed(1) : "∞",
        isPlaying,
        timeAdvancing,
        ended: remoteAudio.ended,
      });

      // If audio stopped advancing for more than 1 second, consider it finished
      if (!timeAdvancing && isPlaying && currentTime > 0) {
        console.log("⚠️ Audio stopped advancing - considering finished");
        audioState.isAudioPlaying = false;
        stopAudioProgressMonitoring();
        checkAndUnmuteMicrophone(
          "audio_progress_stopped",
          audioState.currentResponseId,
        );
      }
    }, 500); // Check every 500ms
  };

  const stopAudioProgressMonitoring = () => {
    const audioState = audioStateRef.current;
    if (audioState.audioProgressCheckInterval) {
      clearInterval(audioState.audioProgressCheckInterval);
      audioState.audioProgressCheckInterval = null;
    }
  };

  const checkAndUnmuteMicrophone = (eventType, responseId) => {
    const audioState = audioStateRef.current;

    // Clear any existing timeout
    if (audioState.unmuteTimeoutId) {
      clearTimeout(audioState.unmuteTimeoutId);
      audioState.unmuteTimeoutId = null;
    }

    // Only proceed if this is the current response
    if (audioState.currentResponseId !== responseId) {
      console.log(`⚠️ Ignoring ${eventType} for old response:`, responseId);
      return;
    }

    console.log(`📊 Audio completion check from ${eventType}:`, {
      isAudioPlaying: audioState.isAudioPlaying,
      isTranscriptComplete: audioState.isTranscriptComplete,
      isResponseComplete: audioState.isResponseComplete,
      isAudioStreamComplete: audioState.isAudioStreamComplete,
      audioEndedNaturally: audioState.audioEndedNaturally,
      responseId: audioState.currentResponseId,
    });

    // For audio track ended event, unmute immediately if other conditions are met
    if (eventType === "audio_track_ended" && audioState.audioEndedNaturally) {
      console.log("✅ Audio track ended naturally - Safe to unmute");
      setIsAssistantSpeaking(false);
      unmuteMicrophone();
      resetAudioState();
      return;
    }

    // For other events, ensure all conditions are met and audio is truly finished
    const allConditionsMet =
      !audioState.isAudioPlaying &&
      audioState.isTranscriptComplete &&
      audioState.isResponseComplete &&
      audioState.isAudioStreamComplete;

    if (allConditionsMet) {
      // Double-check that audio element is not playing
      const remoteAudio = remoteAudioRef.current;
      const isAudioElementPlaying =
        remoteAudio &&
        !remoteAudio.paused &&
        !remoteAudio.ended &&
        remoteAudio.readyState > 0;

      if (isAudioElementPlaying) {
        console.log("🔄 Audio element still playing, waiting for natural end");
        return;
      }

      console.log("✅ All conditions met - Unmuting microphone");
      setIsAssistantSpeaking(false);
      unmuteMicrophone();
      resetAudioState();
    } else {
      console.log("⏳ Waiting for all conditions to be met before unmuting");
    }
  };

  const resetAudioState = () => {
    const audioState = audioStateRef.current;
    stopAudioProgressMonitoring();
    audioState.isAudioPlaying = false;
    audioState.isTranscriptComplete = false;
    audioState.isResponseComplete = false;
    audioState.isAudioStreamComplete = false;
    audioState.currentResponseId = null;
    audioState.audioEndedNaturally = false;
    audioState.lastAudioTime = 0;
  };

  const handleServerEvent = (event) => {
    console.log("[EVENT] type:", event.type, "payload:", JSON.stringify(event));

    try {
      // Handle session events
      if (
        event.type === "session.created" ||
        event.type === "session.updated"
      ) {
        console.log("Session event:", event.type);
        setSessionConfigured(true);
        return;
      }

      // Handle response management
      if (event.type === "response.created") {
        console.log(
          "[RESPONSE] Created - AI starting to speak:",
          event.response?.id,
        );

        // Initialize audio state for new response
        const audioState = audioStateRef.current;
        audioState.isAudioPlaying = true; // Assume playing until proven otherwise
        audioState.isTranscriptComplete = false;
        audioState.isResponseComplete = false;
        audioState.isAudioStreamComplete = false; // Reset this for new response
        audioState.audioEndedNaturally = false; // Reset this flag
        audioState.currentResponseId = event.response?.id;

        // Clear any pending unmute timeouts
        if (audioState.unmuteTimeoutId) {
          clearTimeout(audioState.unmuteTimeoutId);
          audioState.unmuteTimeoutId = null;
        }

        setIsAssistantSpeaking(true);
        muteMicrophone();
        return;
      }

      if (event.type === "response.done") {
        console.log(
          "[RESPONSE] Done - AI response complete:",
          event.response?.id,
        );
        audioStateRef.current.isResponseComplete = true;
        checkAndUnmuteMicrophone("response.done", event.response?.id);
        return;
      }

      // Handle audio buffer events - These indicate actual audio streaming
      if (event.type === "response.audio.delta") {
        console.log("[AUDIO] Audio delta received - AI is actively speaking");
        if (!isAssistantSpeaking) {
          setIsAssistantSpeaking(true);
          muteMicrophone();
        }
        // Ensure audio is considered playing and monitoring starts if not already
        if (!audioStateRef.current.isAudioPlaying) {
          audioStateRef.current.isAudioPlaying = true;
          startAudioProgressMonitoring();
        }
        return;
      }

      if (event.type === "response.audio.done") {
        console.log("[AUDIO] Audio stream complete:", event.response_id);
        audioStateRef.current.isAudioPlaying = false; // Mark as not playing
        audioStateRef.current.isAudioStreamComplete = true; // Mark stream as complete
        stopAudioProgressMonitoring(); // Stop monitoring
        checkAndUnmuteMicrophone("response.audio.done", event.response_id);
        return;
      }

      // Handle output audio buffer events (more reliable for audio state)
      if (event.type === "response.output_audio_buffer.started") {
        console.log("[OUTPUT AUDIO] Started - Muting microphone");
        setIsAssistantSpeaking(true);
        muteMicrophone();
        // Ensure audio state reflects playback
        audioStateRef.current.isAudioPlaying = true;
        audioStateRef.current.audioEndedNaturally = false; // Reset flag
        startAudioProgressMonitoring();
        return;
      }

      if (event.type === "response.output_audio_buffer.done") {
        console.log("[OUTPUT AUDIO] Done - Audio buffer complete");
        // This event might be redundant with response.audio.done or handled by onended.
        // The primary logic for unmute should rely on response.audio.done or onended.
        return;
      }

      if (event.type === "output_audio_buffer.stopped") {
        console.log(
          "[OUTPUT AUDIO] Stopped - Audio playback has ended, unmuting microphone",
        );
        audioStateRef.current.isAudioPlaying = false;
        audioStateRef.current.audioEndedNaturally = true;
        stopAudioProgressMonitoring();
        setIsAssistantSpeaking(false);
        unmuteMicrophone();
        resetAudioState();
        return;
      }

      // Handle input audio events
      if (event.type === "input_audio_buffer.speech_started") {
        console.log("[USER AUDIO] 🎤 Speech started - User is speaking (OpenAI detected audio input!)");
        console.log("[USER AUDIO] This confirms extension audio is reaching OpenAI successfully");
        console.log("[USER AUDIO] 🎉 SUCCESS: Extension audio flow is working!");
        setIsListening(true);
        setIsUserSpeaking(true);
        setLiveTranscript("");
        setRealtimeWords([]);
        setCurrentWord("");

        // Start real-time speech recognition for live transcription
        if (speechRecognitionRef.current && !isAssistantSpeaking) {
          try {
            speechRecognitionRef.current.start();
            console.log(
              "🎤 Started real-time speech recognition for live transcription",
            );
          } catch (e) {
            console.log("Speech recognition already running or error:", e);
          }
        }
        return;
      }

      if (event.type === "input_audio_buffer.speech_stopped") {
        console.log("[USER AUDIO] 🎤 Speech stopped - User finished speaking (OpenAI processed input)");
        setIsListening(false);
        setIsUserSpeaking(false);

        // Stop real-time speech recognition
        if (speechRecognitionRef.current) {
          speechRecognitionRef.current.stop();
          console.log("🛑 Stopped real-time speech recognition");
        }

        // Clear live transcription after a delay
        setTimeout(() => {
          setLiveTranscript("");
          setRealtimeWords([]);
          setCurrentWord("");
          interimResultRef.current = "";
        }, 2000);
        return;
      }

      // Handle input audio transcription events
      if (
        event.type === "conversation.item.input_audio_transcription.completed"
      ) {
        console.log("[TRANSCRIPTION] User speech completed:", event.transcript);
        if (event.transcript && event.transcript.trim()) {
          const userFinalTranscript = event.transcript.trim();
          setLiveTranscript("");

          const userMsg = { role: "user", content: userFinalTranscript };
          setConversation((prev) => [...prev, userMsg]);
          console.log(
            "✅ Added user message to conversation:",
            userFinalTranscript,
          );
        }
        return;
      }

      // Handle live transcription updates
      if (event.type === "conversation.item.input_audio_transcription.delta") {
        console.log("[TRANSCRIPTION] Live delta:", event.delta);
        if (event.delta) {
          setLiveTranscript((prev) => prev + event.delta);
        }
        return;
      }

      // Handle assistant transcript events
      if (event.type === "response.audio_transcript.delta") {
        console.log("[AI TRANSCRIPT] Delta received");
        if (currentAssistantText === "") {
          console.log("🔇 First AI transcript delta - Ensuring mic is muted");
          setIsAssistantSpeaking(true);
          muteMicrophone();
        }
        setCurrentAssistantText((prev) => prev + event.delta);
        return;
      }

      if (event.type === "response.audio_transcript.done") {
        console.log("[AI TRANSCRIPT] Complete:", event.transcript);
        if (event.transcript && event.transcript.trim()) {
          const finalTranscript = event.transcript.trim();
          const assistantMsg = { role: "assistant", content: finalTranscript };
          setConversation((prev) => [...prev, assistantMsg]);
          console.log("✅ Added AI message to conversation:", finalTranscript);

          // Check for member transition
          const lower = finalTranscript.toLowerCase();
          if (
            lower.includes("thanks") ||
            lower.includes("moving to the next member") ||
            lower.includes("next person") ||
            lower.includes("next member") ||
            lower.includes("moving to") ||
            lower.includes("let me move to") ||
            lower.includes("next:") ||
            (lower.includes("next") &&
              (lower.includes("member") || lower.includes("person")))
          ) {
            console.log(
              "🔄 Detected member transition in AI response:",
              finalTranscript,
            );
            console.log(
              `Current member index: ${memberIndex}, Total members: ${members.length}`,
            );
            handleMemberTransition();
          }
        }
        setCurrentAssistantText("");

        // Mark transcript as complete and check for unmute
        audioStateRef.current.isTranscriptComplete = true;
        checkAndUnmuteMicrophone(
          "response.audio_transcript.done",
          event.response_id,
        );
        return;
      }

      // Handle rate limits
      if (event.type === "rate_limits.updated") {
        console.log("[RATE LIMITS] Updated:", event.rate_limits);
        return;
      }

      // Handle additional events
      if (event.type === "response.content_part.done") {
        console.log("[CONTENT PART] Done - Content part completed");
        return;
      }

      if (event.type === "response.output_item.done") {
        console.log("[OUTPUT ITEM] Done - Output item completed");
        return;
      }

      // Log unhandled events for debugging
      console.log("⚠️ Unhandled event type:", event.type);
    } catch (error) {
      console.error("❌ Error handling server event:", error);
    }
  };

  const handleMemberTransition = () => {
    const nextIndex = memberIndex + 1;
    if (nextIndex < members.length) {
      setMemberIndex(nextIndex);
      console.log(
        `🔄 Moved to member ${nextIndex + 1} of ${members.length}: ${members[nextIndex]?.name}`,
      );
    } else {
      console.log(`✅ Completed all ${members.length} team members`);
      // Optional: Reset to first member or keep at last member
      // setMemberIndex(0); // Uncomment to cycle back to first member
    }
  };

  const monitorAudioLevels = () => {
    if (!analyserRef.current) return;

    const bufferLength = analyserRef.current.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    const frequencyData = new Uint8Array(bufferLength);

    const checkAudioLevel = () => {
      if (!analyserRef.current) return;

      analyserRef.current.getByteFrequencyData(dataArray);
      analyserRef.current.getByteTimeDomainData(frequencyData);

      // Enhanced volume calculation for headphones
      let sum = 0;
      let peakLevel = 0;

      // Focus on mid-frequency range where speech occurs (300Hz-3400Hz)
      const speechStartBin = Math.floor((300 / (48000 / 2)) * bufferLength);
      const speechEndBin = Math.floor((3400 / (48000 / 2)) * bufferLength);

      for (let i = speechStartBin; i < speechEndBin; i++) {
        sum += dataArray[i];
        peakLevel = Math.max(peakLevel, dataArray[i]);
      }

      const speechRange = speechEndBin - speechStartBin;
      const average = sum / speechRange;

      // Use RMS calculation for more accurate speech detection
      let rms = 0;
      for (let i = 0; i < frequencyData.length; i++) {
        const sample = (frequencyData[i] - 128) / 128;
        rms += sample * sample;
      }
      rms = Math.sqrt(rms / frequencyData.length);

      // Combine average and RMS for better headphone speech detection
      const combinedLevel = (average / 255) * 0.7 + rms * 0.3;

      // Adaptive noise gate based on recent background levels
      const adaptiveNoiseGate = isAssistantSpeaking ? 0.05 : 0.15; // Lower when AI speaking
      const adjustedVolume =
        combinedLevel > adaptiveNoiseGate ? combinedLevel : 0;

      setVolumeLevel(Math.min(adjustedVolume * 150, 100)); // Amplify valid speech

      if (!isStopped) {
        requestAnimationFrame(checkAudioLevel);
      }
    };

    checkAudioLevel();
  };

  const muteMicrophone = () => {
    if (trackRef.current && trackRef.current.readyState === "live") {
      trackRef.current.enabled = false;
      console.log("🔇 MICROPHONE MUTED - AI is speaking, user mic disabled");

      // Stop real-time speech recognition when AI is speaking
      if (speechRecognitionRef.current) {
        try {
          speechRecognitionRef.current.stop();
        } catch (e) {
          console.log("Speech recognition already stopped or error:", e);
        }
        setIsUserSpeaking(false);
        setRealtimeWords([]);
        setCurrentWord("");
        setLiveTranscript("");
        interimResultRef.current = "";
      }

      // Apply noise gate to minimize headphone bleed without suspending context
      if (noiseSuppressionRef.current) {
        noiseSuppressionRef.current.gain.setValueAtTime(
          0.01,
          audioContextRef.current?.currentTime || 0,
        );
        console.log(
          "🔇 Applied aggressive noise gate for headphone protection",
        );
      }
    } else {
      console.warn(
        "⚠️ Cannot mute microphone: track not available or not live",
      );
      console.log(
        "Track state:",
        trackRef.current
          ? {
              readyState: trackRef.current.readyState,
              enabled: trackRef.current.enabled,
              kind: trackRef.current.kind,
              label: trackRef.current.label,
            }
          : "No track",
      );
    }
  };

  const unmuteMicrophone = () => {
    if (trackRef.current && trackRef.current.readyState === "live") {
      trackRef.current.enabled = true;
      console.log("🎤 MICROPHONE UNMUTED - User can speak now");

      // Restore normal noise gate level
      if (noiseSuppressionRef.current && audioContextRef.current) {
        noiseSuppressionRef.current.gain.setValueAtTime(
          0.2,
          audioContextRef.current.currentTime,
        );
        console.log("🎤 Restored normal noise gate level for user speech");
      }
    } else {
      console.warn(
        "⚠️ Cannot unmute microphone: track not available or not live",
      );
      console.log(
        "Track state:",
        trackRef.current
          ? {
              readyState: trackRef.current.readyState,
              enabled: trackRef.current.enabled,
              kind: trackRef.current.kind,
              label: trackRef.current.label,
            }
          : "No track",
      );
    }
  };

  const startConversation = async () => {
    if (!emailSubmitted) {
      alert("Please enter your email first.");
      return;
    }
    if (!projectDetails || members.length === 0) {
      alert("Please select a project with members first.");
      return;
    }

    setIsStopped(false);
    setMemberIndex(0);
    setConversation([]);
    setShowDownloadButton(false); // Hide download button when starting new conversation

    try {
      // Extension bridge is already running, just verify connection
      if (!extensionConnected || !extensionAudioStream) {
        throw new Error("❌ Chrome extension not connected! Please:\n1. Start the Chrome extension in Google Meet first\n2. Wait for connection (green dot)\n3. Then start this web app session\n\nThe web app requires audio from Google Meet via the Chrome extension.");
      }

      console.log("✅ Extension connected! Using extension audio for session.");

      // Setup WebRTC (will use extension audio)
      await setupWebRTC();

      // If extension audio is available, switch to it now that the session is ready
      console.log("[EXTENSION BRIDGE] 🔍 Checking for extension audio at session start:", {
        extensionAudioStreamExists: !!extensionAudioStream,
        extensionAudioStreamId: extensionAudioStream?.id,
        extensionAudioStreamActive: extensionAudioStream?.active,
        extensionAudioStreamTracks: extensionAudioStream?.getAudioTracks()?.length
      });
      
      if (extensionAudioStream) {
        console.log("[EXTENSION BRIDGE] 🔄 Session started - now switching to extension audio");
        console.log("[EXTENSION BRIDGE] Extension stream available:", {
          id: extensionAudioStream.id,
          active: extensionAudioStream.active,
          tracks: extensionAudioStream.getAudioTracks().length
        });
        await switchToExtensionAudio(extensionAudioStream);
        setExtensionConnected(true);
        console.log("[EXTENSION BRIDGE] ✅ Extension audio now connected to OpenAI session");
      } else {
        console.warn("[EXTENSION BRIDGE] ⚠️ No extension audio stream available for switching");
        console.warn("[EXTENSION BRIDGE] ⚠️ This means the extension audio was not properly received");
      }

      // Create offer
      const offer = await pcRef.current.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: false,
      });

      await pcRef.current.setLocalDescription(offer);

      // Send to backend
      const response = await fetch(`${BACKEND_URL}/webrtc-signal/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          sdp: pcRef.current.localDescription.sdp,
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
      await pcRef.current.setRemoteDescription({
        type: "answer",
        sdp: data.sdp,
      });

      // Wait for session configuration and auto-start
      await new Promise((resolve) => {
        const checkSession = () => {
          if (sessionConfigured) {
            resolve();
          } else {
            setTimeout(checkSession, 100);
          }
        };
        checkSession();
      });

      console.log("Session configured, AI will auto-start the conversation");
      setIsListening(true);
    } catch (error) {
      console.error("Error starting conversation:", error);
      cleanupWebRTC();
      
      // Show user-friendly error message
      if (error.message.includes("Chrome extension not connected")) {
        alert("Chrome Extension Required!\n\n" + 
              "Please start the Chrome extension in Google Meet first, then try again.\n\n" +
              "Steps:\n" +
              "1. Go to Google Meet\n" +
              "2. Click the SCRUM button\n" +
              "3. Click 'Start Session' in the extension\n" +
              "4. Then start this web app session");
      } else {
        alert("Failed to start conversation: " + error.message);
      }
    }
  };

  const downloadExcel = async () => {
    if (!selectedProject) {
      alert("Please select a project first.");
      return;
    }

    setIsDownloading(true);
    try {
      const response = await fetch(
        `${BACKEND_URL}/download-excel/?project_id=${selectedProject}`,
      );

      if (!response.ok) {
        throw new Error(`Download failed: ${response.status}`);
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = url;

      // Optional: Use project name or ID for filename
      const filename = `standup_${selectedProject}.xlsx`;
      link.download = filename;

      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);

      console.log("✅ Excel file downloaded successfully");
    } catch (error) {
      console.error("❌ Download error:", error);
      alert("Failed to download Excel file. Please try again.");
    } finally {
      setIsDownloading(false);
    }
  };

  const endConversation = async () => {
    setIsStopped(true);
    setIsListening(false);

    // Send final data to backend
    try {
      const res = await fetch(`${BACKEND_URL}/end/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project_id: selectedProject,
          conversation: conversation.filter((msg) => msg.role !== "system"),
        }),
      });

      const data = await res.json();
      if (data.message) {
        setConversation([]);
        setLiveTranscript("");
        setShowDownloadButton(true); // Show download button after successful save
        console.log(
          "✅ Standup data saved successfully - Download now available",
        );
      }
    } catch (err) {
      console.error("Save Error:", err);
    }

    cleanupWebRTC();
  };

  // Chrome Extension Audio Bridge Functions
  const startExtensionAudioBridge = async () => {
    try {
      console.log("[EXTENSION BRIDGE] Starting to listen for Chrome extension...");
      console.log("[EXTENSION BRIDGE] Backend URL:", BACKEND_URL);
      
      // Check immediately for any existing offers
      await checkForExtensionOffers();
      
      // Start polling for extension offers
      extensionCheckIntervalRef.current = setInterval(async () => {
        console.log("[EXTENSION BRIDGE] Polling for extension offers...");
        await checkForExtensionOffers();
      }, 2000); // Check every 2 seconds - less aggressive
      
      console.log("[EXTENSION BRIDGE] Listening for extension connections...");
    } catch (error) {
      console.error("[EXTENSION BRIDGE] Failed to start bridge:", error);
    }
  };

  const checkForExtensionOffers = async () => {
    // Stop polling if we already have a connection
    if (extensionConnected || extensionSessionIdRef.current) {
      return;
    }

    try {
      // Look for any available extension offers
      const response = await fetch(`${BACKEND_URL}/get-webrtc-session/?source=webapp`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json'
        }
      });

      if (response.ok) {
        const data = await response.json();
        if (data.success && data.session_id) {
          console.log(`[EXTENSION BRIDGE] Found extension offer from session: ${data.session_id}`);
          console.log("[EXTENSION BRIDGE] Extension offer SDP:", data.sdp.substring(0, 100) + "...");
          
          // Stop polling once we found an offer
          if (extensionCheckIntervalRef.current) {
            clearInterval(extensionCheckIntervalRef.current);
            extensionCheckIntervalRef.current = null;
            console.log("[EXTENSION BRIDGE] Stopped polling - found extension offer");
          }
          
          await handleExtensionOffer(data);
        }
      } else {
        const errorData = await response.json();
        console.log("[EXTENSION BRIDGE] No offers available:", errorData.message);
      }
    } catch (error) {
      console.error("[EXTENSION BRIDGE] Error checking for offers:", error);
    }
  };

  const handleExtensionOffer = async (offerData) => {
    try {
      if (extensionSessionIdRef.current === offerData.session_id) {
        return; // Already handling this session
      }

      console.log("[EXTENSION BRIDGE] Handling extension offer...");
      console.log("[EXTENSION BRIDGE] Offer details:", {
        session_id: offerData.session_id,
        sdp_type: offerData.type,
        sdp_preview: offerData.sdp.substring(0, 200) + "..."
      });
      extensionSessionIdRef.current = offerData.session_id;

      // Create peer connection for extension
      extensionPcRef.current = new RTCPeerConnection({
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:stun1.l.google.com:19302" }
        ]
      });

      // Handle incoming audio stream from extension
      let trackCount = 0;
      extensionPcRef.current.ontrack = (event) => {
        trackCount++;
        console.log("[EXTENSION BRIDGE] 🎵 Received audio track from extension (#" + trackCount + "):", event.track.kind, event.track.label);
        console.log("[EXTENSION BRIDGE] Track state:", {
          readyState: event.track.readyState,
          enabled: event.track.enabled,
          muted: event.track.muted
        });
        console.log("[EXTENSION BRIDGE] 🔍 WebRTC connection state:", extensionPcRef.current.connectionState);
        console.log("[EXTENSION BRIDGE] 🔍 WebRTC ICE connection state:", extensionPcRef.current.iceConnectionState);
        
        if (event.track.kind === 'audio') {
          // Accumulate all audio tracks from extension
          const currentStream = extensionAudioStream || new MediaStream();
          console.log("[EXTENSION BRIDGE] 🔍 Current stream tracks:", currentStream.getAudioTracks().length);
          console.log("[EXTENSION BRIDGE] 🔍 New track being added:", event.track.label);
          
          const newStream = new MediaStream([...currentStream.getAudioTracks(), event.track]);
          
          console.log("[EXTENSION BRIDGE] 🔍 New stream tracks:", newStream.getAudioTracks().length);
          
          setExtensionAudioStream(newStream);
          setExtensionConnected(true);
          
          console.log("[EXTENSION BRIDGE] ✅ Extension audio track added - Total tracks:", newStream.getAudioTracks().length);
          console.log("[EXTENSION BRIDGE] Stream details:", {
            id: newStream.id,
            active: newStream.active,
            tracks: newStream.getAudioTracks().length,
            trackLabels: newStream.getAudioTracks().map(t => t.label)
          });
          
          // Check if we have both microphone and tab audio
          const micTrack = newStream.getAudioTracks().find(track => 
            track.label.toLowerCase().includes('microphone') || 
            track.label.toLowerCase().includes('mic') ||
            track.label.toLowerCase().includes('realtek')
          );
          const tabTrack = newStream.getAudioTracks().find(track => 
            track.label.toLowerCase().includes('tab')
          );
          
          if (micTrack && tabTrack) {
            console.log("[EXTENSION BRIDGE] 🎤 Found both microphone and tab audio tracks!");
            console.log("[EXTENSION BRIDGE] Microphone track:", micTrack.label);
            console.log("[EXTENSION BRIDGE] Tab audio track:", tabTrack.label);
          }
          
          // If we already have an active WebRTC session, update it to use extension audio
          console.log("[EXTENSION BRIDGE] 🔍 Checking if we can switch to extension audio:", {
            pcRefExists: !!pcRef.current,
            streamRefExists: !!streamRef.current,
            sessionConfigured: sessionConfigured
          });
          
          if (pcRef.current && streamRef.current) {
            console.log("[EXTENSION BRIDGE] 🔄 Switching existing session to extension audio");
            switchToExtensionAudio(stream);
          } else {
            console.log("[EXTENSION BRIDGE] ⏳ Session not ready yet, will use extension audio when starting session");
          }
          
          // Optional: Create audio element to monitor the stream
          const audioElement = document.createElement('audio');
          audioElement.srcObject = stream;
          audioElement.muted = true; // Mute to prevent feedback
          document.body.appendChild(audioElement);
        }
      };

      extensionPcRef.current.onconnectionstatechange = () => {
        console.log("[EXTENSION BRIDGE] Connection state:", extensionPcRef.current.connectionState);
        
        if (extensionPcRef.current.connectionState === 'connected') {
          console.log("[EXTENSION BRIDGE] ✅ Connected to Chrome extension");
          // Don't set extensionConnected here - wait for actual audio track
        } else if (extensionPcRef.current.connectionState === 'disconnected' || 
                   extensionPcRef.current.connectionState === 'failed') {
          setExtensionConnected(false);
          setExtensionAudioStream(null);
          console.log("[EXTENSION BRIDGE] ❌ Disconnected from Chrome extension");
        }
      };

      // Add ICE connection state change handler
      extensionPcRef.current.oniceconnectionstatechange = () => {
        console.log("[EXTENSION BRIDGE] ICE connection state:", extensionPcRef.current.iceConnectionState);
      };

      // Set remote description (the offer from extension)
      await extensionPcRef.current.setRemoteDescription({
        type: 'offer',
        sdp: offerData.sdp
      });

      // Create answer
      const answer = await extensionPcRef.current.createAnswer();
      await extensionPcRef.current.setLocalDescription(answer);

      // Send answer back to extension via backend
      const answerResponse = await fetch(`${BACKEND_URL}/extension-webrtc-bridge/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          sdp: answer.sdp,
          type: 'answer',
          source: 'webapp',
          session_id: offerData.session_id
        })
      });

      if (answerResponse.ok) {
        const answerResult = await answerResponse.json();
        console.log("[EXTENSION BRIDGE] ✅ Answer sent to extension successfully:", answerResult);
      } else {
        const errorText = await answerResponse.text();
        console.error("[EXTENSION BRIDGE] ❌ Failed to send answer:", answerResponse.status, errorText);
        throw new Error('Failed to send answer to extension: ' + errorText);
      }

    } catch (error) {
      console.error("[EXTENSION BRIDGE] Error handling extension offer:", error);
      setExtensionConnected(false);
    }
  };

  const stopExtensionAudioBridge = () => {
    // Clear polling interval
    if (extensionCheckIntervalRef.current) {
      clearInterval(extensionCheckIntervalRef.current);
      extensionCheckIntervalRef.current = null;
    }

    // Close peer connection
    if (extensionPcRef.current) {
      extensionPcRef.current.close();
      extensionPcRef.current = null;
    }

    // Reset state
    setExtensionConnected(false);
    setExtensionAudioStream(null);
    extensionSessionIdRef.current = null;
    
    console.log("[EXTENSION BRIDGE] Stopped extension audio bridge");
  };

  const switchToExtensionAudio = async (extensionStream) => {
    try {
      console.log("[EXTENSION BRIDGE] 🔄 Switching to extension audio...");
      console.log("[EXTENSION BRIDGE] Extension stream details:", {
        id: extensionStream.id,
        active: extensionStream.active,
        audioTracks: extensionStream.getAudioTracks().length
      });
      
      // Get the new audio track from extension
      const extensionAudioTracks = extensionStream.getAudioTracks();
      if (extensionAudioTracks.length === 0) {
        console.warn("[EXTENSION BRIDGE] No audio tracks in extension stream");
        return;
      }
      
      console.log("[EXTENSION BRIDGE] 🔍 Available extension tracks:", extensionAudioTracks.map((track, index) => ({
        index,
        id: track.id,
        label: track.label,
        kind: track.kind,
        enabled: track.enabled,
        muted: track.muted,
        readyState: track.readyState
      })));
      
      // Try to find the microphone track (not tab audio)
      const micTrack = extensionAudioTracks.find(track => 
        track.label.toLowerCase().includes('microphone') || 
        track.label.toLowerCase().includes('mic') ||
        track.label.toLowerCase().includes('realtek') ||
        track.label.toLowerCase().includes('audio') ||
        track.label.toLowerCase().includes('input')
      );
      
      // If no mic track found, try to find any track that's not tab audio
      const nonTabTrack = extensionAudioTracks.find(track => 
        !track.label.toLowerCase().includes('tab') &&
        !track.label.toLowerCase().includes('system') &&
        !track.label.toLowerCase().includes('output')
      );
      
      const newTrack = micTrack || nonTabTrack || extensionAudioTracks[0];
      console.log("[EXTENSION BRIDGE] 🎤 Selected track for OpenAI:", {
        selectedTrack: newTrack.label,
        isMicTrack: !!micTrack,
        isNonTabTrack: !!nonTabTrack,
        totalTracks: extensionAudioTracks.length,
        allTracks: extensionAudioTracks.map(t => t.label)
      });
      console.log("[EXTENSION BRIDGE] New track details:", {
        id: newTrack.id,
        label: newTrack.label,
        kind: newTrack.kind,
        readyState: newTrack.readyState,
        enabled: newTrack.enabled,
        muted: newTrack.muted
      });
      
      // CRITICAL: Unmute the extension audio track if it's muted
      if (newTrack.muted) {
        console.log("[EXTENSION BRIDGE] 🔇 Track is muted - attempting to unmute");
        newTrack.enabled = true;
        
        // Force unmute by setting the track properties
        try {
          // Try to access the track's internal properties to force unmute
          if (newTrack._enabled !== undefined) {
            newTrack._enabled = true;
          }
          
          // Create a new stream with the track to ensure it's active
          const newStream = new MediaStream([newTrack]);
          console.log("[EXTENSION BRIDGE] 🔄 Created new stream with track to force unmute");
          
          // Update the stream reference
          streamRef.current = newStream;
          console.log("[EXTENSION BRIDGE] ✅ Updated stream reference with forced unmuted track");
          
          // Log the track state after our attempts
          console.log("[EXTENSION BRIDGE] Track state after unmute attempt:", {
            enabled: newTrack.enabled,
            muted: newTrack.muted,
            readyState: newTrack.readyState
          });
        } catch (error) {
          console.warn("[EXTENSION BRIDGE] ⚠️ Could not force unmute track:", error);
        }
        
        console.log("[EXTENSION BRIDGE] ✅ Track enabled, muted state:", newTrack.muted);
      } else {
        console.log("[EXTENSION BRIDGE] ✅ Track is already unmuted");
      }
      
      // Stop the current local microphone track only if it's not the extension track
      if (trackRef.current && trackRef.current !== newTrack) {
        trackRef.current.stop();
        console.log("[EXTENSION BRIDGE] Stopped local microphone");
      } else {
        console.log("[EXTENSION BRIDGE] Skipping track stop - already using extension track");
      }
      
      // Update references to use extension audio
      streamRef.current = extensionStream;
      trackRef.current = newTrack;
      
      // Replace the track in the existing peer connection
      if (pcRef.current) {
        console.log("[EXTENSION BRIDGE] 🔍 Checking WebRTC connection state:", pcRef.current.connectionState);
        const senders = pcRef.current.getSenders();
        console.log("[EXTENSION BRIDGE] Current senders count:", senders.length);
        
        const audioSender = senders.find(sender => 
          sender.track && sender.track.kind === 'audio'
        );
        
        if (audioSender) {
          console.log("[EXTENSION BRIDGE] Found existing audio sender, replacing track...");
          console.log("[EXTENSION BRIDGE] Old track:", {
            id: audioSender.track.id,
            label: audioSender.track.label,
            readyState: audioSender.track.readyState
          });
          
          await audioSender.replaceTrack(newTrack);
          console.log("[EXTENSION BRIDGE] ✅ Replaced audio track in WebRTC connection");
          
          // Verify the track was replaced
          console.log("[EXTENSION BRIDGE] ✅ Track replacement verified:", {
            newTrackId: audioSender.track?.id,
            newTrackLabel: audioSender.track?.label
          });
        } else {
          console.log("[EXTENSION BRIDGE] No existing audio sender found, adding new track...");
          pcRef.current.addTrack(newTrack, extensionStream);
          console.log("[EXTENSION BRIDGE] ✅ Added extension audio track to WebRTC connection");
        }
      } else {
        console.warn("[EXTENSION BRIDGE] ❌ No peer connection available for track replacement");
      }
      
      // Update audio processing pipeline to use extension audio
      if (audioContextRef.current) {
        console.log("[EXTENSION BRIDGE] 🔄 Updating audio processing pipeline for extension audio");
        
        // Create new audio context with extension stream
        const newAudioContext = new (window.AudioContext || window.webkitAudioContext)({
          sampleRate: 48000,
          latencyHint: "interactive",
        });
        
        const source = newAudioContext.createMediaStreamSource(extensionStream);
        
        // Create new analyser in the new context
        const newAnalyser = newAudioContext.createAnalyser();
        newAnalyser.fftSize = 2048;
        newAnalyser.smoothingTimeConstant = 0.9;
        newAnalyser.minDecibels = -80;
        newAnalyser.maxDecibels = -20;
        
        // Connect source to analyser
        source.connect(newAnalyser);
        
        // Update references
        const oldAudioContext = audioContextRef.current;
        audioContextRef.current = newAudioContext;
        analyserRef.current = newAnalyser;
        
        // Close old audio context after a short delay
        setTimeout(() => {
          try {
            oldAudioContext.close();
            console.log("[EXTENSION BRIDGE] ✅ Closed old audio context");
          } catch (e) {
            console.log("[EXTENSION BRIDGE] Old audio context already closed");
          }
        }, 100);
        
        console.log("[EXTENSION BRIDGE] ✅ Created new audio context and analyser for extension audio");
      }
      
      console.log("[EXTENSION BRIDGE] ✅ Successfully switched to extension audio");
      console.log("[EXTENSION BRIDGE] 🎤 OpenAI should now receive audio input from Chrome extension");
      
    } catch (error) {
      console.error("[EXTENSION BRIDGE] Failed to switch to extension audio:", error);
    }
  };

  const cleanupWebRTC = () => {
    // Stop extension bridge
    stopExtensionAudioBridge();

    // Clear any pending unmute timeouts
    if (audioStateRef.current.unmuteTimeoutId) {
      clearTimeout(audioStateRef.current.unmuteTimeoutId);
      audioStateRef.current.unmuteTimeoutId = null;
    }

    // Reset audio state
    resetAudioState();

    // Stop tracks
    if (trackRef.current) {
      trackRef.current.stop();
      trackRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    // Close data channel
    if (dcRef.current) {
      dcRef.current.close();
      dcRef.current = null;
    }

    // Close peer connection
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }

    // Close audio context
    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }

    setSessionConfigured(false);
    setIsAssistantSpeaking(false);
    setCurrentAssistantText("");
  };

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: "column",
        height: "calc(100vh - 120px)",
        gap: 2,
      }}
    >
      {/* Header with Title and Controls */}
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          mb: 2,
        }}
      >
        <Typography
          variant="h4"
          sx={{
            fontWeight: 700,
            background: "linear-gradient(45deg, #6c5ce7 30%, #00cec9 90%)",
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
          }}
        >
          Standup Assistant
        </Typography>

        <Box sx={{ display: "flex", gap: 1 }}>
          <IconButton
            color="primary"
            onClick={startConversation}
            disabled={
              !selectedProject || 
              (!isStopped && conversation.length > 0) ||
              !extensionConnected
            }
            sx={{ mr: 1 }}
            title={!extensionConnected ? "Chrome Extension Required - Start extension in Google Meet first" : "Start Session"}
          >
            <PlayArrow fontSize="large" />
          </IconButton>

          <IconButton
            color="error"
            onClick={endConversation}
            disabled={conversation.length === 0 || isStopped}
            sx={{
              bgcolor: "error.light",
              "&:hover": { bgcolor: "error.main", color: "white" },
            }}
          >
            <Stop fontSize="large" />
          </IconButton>

          {showDownloadButton && (
            <IconButton
              color="success"
              onClick={downloadExcel}
              disabled={isDownloading}
              sx={{
                bgcolor: "success.light",
                "&:hover": { bgcolor: "success.main", color: "white" },
                ml: 1,
              }}
              title="Download Standup Excel File"
            >
              <DownloadIcon fontSize="large" />
            </IconButton>
          )}
        </Box>
      </Box>

      {/* Combined Project and Conversation Container */}
      <Box
        sx={{
          display: "flex",
          gap: 2,
          flexGrow: 1,
          overflow: "hidden",
        }}
      >
        {/* Project Box */}
        <Paper
          elevation={0}
          sx={{
            p: 2,
            borderRadius: 3,
            background: "rgba(255, 255, 255, 0.6)",
            backdropFilter: "blur(5px)",
            border: "1px solid rgba(0, 0, 0, 0.1)",
            width: 300,
            minWidth: 300,
            display: "flex",
            flexDirection: "column",
            height: "100%",
          }}
        >
          {/* Email Input Section */}
          {!emailSubmitted ? (
            <Box sx={{ mb: 2 }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>
                Enter Your Email
              </Typography>
              <form onSubmit={handleEmailSubmit}>
                <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
                  <input
                    type="email"
                    value={userEmail}
                    onChange={(e) => setUserEmail(e.target.value)}
                    placeholder="your.email@company.com"
                    style={{
                      padding: "8px 12px",
                      borderRadius: "8px",
                      border: `1px solid ${emailError ? "#f44336" : "#6c5ce7"}`,
                      backgroundColor: "rgba(255, 255, 255, 0.8)",
                      outline: "none",
                      fontSize: "14px",
                    }}
                  />
                  {emailError && (
                    <Typography variant="caption" sx={{ color: "error.main" }}>
                      {emailError}
                    </Typography>
                  )}
                  <Button
                    type="submit"
                    variant="contained"
                    size="small"
                    sx={{
                      bgcolor: "primary.main",
                      "&:hover": { bgcolor: "primary.dark" },
                    }}
                  >
                    Get My Projects
                  </Button>
                </Box>
              </form>
            </Box>
          ) : (
            <>
              {/* Email Display and Reset */}
              <Box sx={{ mb: 2 }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>
                  Your Email
                </Typography>
                <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                  <Chip
                    label={userEmail}
                    variant="outlined"
                    size="small"
                    sx={{ bgcolor: "rgba(108, 92, 231, 0.1)" }}
                  />
                  <Button
                    onClick={handleResetEmail}
                    size="small"
                    variant="text"
                    sx={{ fontSize: "12px", textTransform: "none" }}
                  >
                    Change
                  </Button>
                </Box>
              </Box>

              {/* Project Selection */}
              <Box sx={{ mb: 2 }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>
                  Select Project ({projectList.length} available)
                </Typography>
                <Box
                  sx={{
                    position: "relative",
                    "&:after": {
                      content: '"▼"',
                      position: "absolute",
                      right: 12,
                      top: "50%",
                      transform: "translateY(-50%)",
                      pointerEvents: "none",
                      color: "primary.main",
                    },
                  }}
                >
                  <select
                    onChange={handleProjectSelect}
                    value={selectedProject || ""}
                    style={{
                      width: "100%",
                      padding: "8px 32px 8px 12px",
                      borderRadius: "8px",
                      border: "1px solid #6c5ce7",
                      backgroundColor: "rgba(255, 255, 255, 0.8)",
                      appearance: "none",
                      outline: "none",
                      fontSize: "14px",
                      cursor: "pointer",
                    }}
                  >
                    <option value="" disabled>
                      Select a project
                    </option>
                    {projectList.map((project) => (
                      <option
                        key={project.project_id}
                        value={project.project_id}
                      >
                        {project.project_name}
                      </option>
                    ))}
                  </select>
                </Box>
              </Box>
            </>
          )}

          {/* Team Members Section */}
          <Box
            sx={{
              flexGrow: 1,
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
            }}
          >
            <Typography
              variant="subtitle1"
              sx={{
                fontWeight: 600,
                mb: 1,
                display: "flex",
                alignItems: "center",
                gap: 1,
              }}
            >
              <PeopleIcon fontSize="small" /> Team Members
            </Typography>

            {!emailSubmitted ? (
              <Box
                sx={{
                  flexGrow: 1,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  textAlign: "center",
                  color: "text.secondary",
                }}
              >
                <Typography variant="body1" sx={{ mb: 1 }}>
                  Enter your email first
                </Typography>
                <Typography variant="body2">
                  We'll show only projects assigned to you
                </Typography>
              </Box>
            ) : projectDetails ? (
              <Box
                sx={{
                  flexGrow: 1,
                  overflow: "auto",
                  display: "flex",
                  flexDirection: "column",
                  gap: 1,
                  pr: 1,
                }}
              >
                {projectDetails.employees.map((emp, index) => (
                  <Box
                    key={emp.id}
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      gap: 1,
                      p: 1,
                      borderRadius: 1,
                      bgcolor:
                        index === memberIndex
                          ? "primary.light"
                          : "background.paper",
                      boxShadow: 1,
                      border: index === memberIndex ? "2px solid" : "none",
                      borderColor:
                        index === memberIndex ? "primary.main" : "transparent",
                    }}
                  >
                    <Avatar
                      sx={{
                        bgcolor:
                          index === memberIndex
                            ? "primary.main"
                            : "secondary.main",
                        width: 32,
                        height: 32,
                      }}
                    >
                      {emp.employee_name.charAt(0)}
                    </Avatar>
                    <Box>
                      <Typography variant="body2" sx={{ fontWeight: 500 }}>
                        {emp.employee_name}
                        {index === memberIndex && " (Current)"}
                      </Typography>
                      <Typography
                        variant="caption"
                        sx={{ color: "text.secondary" }}
                      >
                        {emp.role} • {emp.employee_id}
                      </Typography>
                    </Box>
                  </Box>
                ))}
              </Box>
            ) : (
              <Box
                sx={{
                  flexGrow: 1,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  textAlign: "center",
                  color: "text.secondary",
                }}
              >
                <Typography variant="body1" sx={{ mb: 1 }}>
                  No project selected
                </Typography>
                <Typography variant="body2">
                  Please select a project to view team members
                </Typography>
              </Box>
            )}
          </Box>
        </Paper>

        {/* Conversation Section */}
        <Box
          sx={{
            flexGrow: 1,
            display: "flex",
            flexDirection: "column",
            minWidth: 0,
          }}
        >
          <ConversationDisplay conversation={conversation} />

          {(isListening || liveTranscript || isUserSpeaking) && (
            <Box sx={{ mt: 2 }}>
              <LiveTranscript
                transcript={
                  liveTranscript || (isListening ? "Listening..." : "")
                }
                realtimeWords={realtimeWords}
                currentWord={currentWord}
                isUserSpeaking={isUserSpeaking}
              />
              <LinearProgress
                variant="determinate"
                value={Math.min(volumeLevel, 100)}
                sx={{
                  height: 8,
                  borderRadius: 4,
                  mt: 1,
                  background: isUserSpeaking
                    ? "linear-gradient(90deg, #00b894 0%, #00cec9 100%)"
                    : "linear-gradient(90deg, #6c5ce7 0%, #00cec9 100%)",
                }}
              />
            </Box>
          )}
        </Box>
      </Box>

      {/* Microphone Status */}
      <Box
        sx={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          gap: 2,
          pt: 2,
        }}
      >
        {isListening ? (
          <AnimatedButton
            color={isAssistantSpeaking ? "error" : "primary"}
            variant="contained"
            disabled={isAssistantSpeaking}
          >
            <Mic fontSize="large" />
          </AnimatedButton>
        ) : (
          <FloatingButton
            color="primary"
            variant="contained"
            disabled={isStopped || !sessionConfigured}
          >
            <Mic fontSize="large" />
          </FloatingButton>
        )}

        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
          <Typography variant="body2" sx={{ color: "text.secondary" }}>
            {isAssistantSpeaking && "🎙️ AI is speaking - Extension audio muted"}
            {isListening && !isAssistantSpeaking && extensionConnected && "👂 Listening via Google Meet - Speak now"}
            {!isListening &&
              !isAssistantSpeaking &&
              sessionConfigured &&
              extensionConnected &&
              "⏸️ Your turn to speak in Google Meet"}
            {!extensionConnected && !showDownloadButton && !isListening && "🔌 Chrome Extension Required - Start extension in Google Meet"}
            {showDownloadButton &&
              !isListening &&
              "📊 Standup complete - Download Excel file available"}
          </Typography>
          
          {/* Extension Connection Status */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box
              sx={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                bgcolor: extensionConnected ? 'success.main' : 'grey.400',
                animation: extensionConnected ? 'pulse 2s infinite' : 'none',
                '@keyframes pulse': {
                  '0%': { opacity: 1 },
                  '50%': { opacity: 0.5 },
                  '100%': { opacity: 1 }
                }
              }}
            />
            <Typography variant="caption" sx={{ color: "text.secondary" }}>
              Audio Source: {extensionConnected ? 'Chrome Extension (Google Meet)' : 'Extension Required'}
            </Typography>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}

export default VoiceAssistant;
