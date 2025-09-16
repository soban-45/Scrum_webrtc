// This file shows how to configure your React frontend to work with the extension
// Add this to your Frontend/src/main.jsx or create a config file

// Check if we're being opened from the browser extension
const urlParams = new URLSearchParams(window.location.search);
const backendUrl = urlParams.get('backend');

if (backendUrl) {
    // Set the backend URL from extension parameter
    window.VITE_BACKEND_URL = backendUrl;
    console.log('Backend URL set from extension:', backendUrl);
}

// You can also modify your VoiceAssistant component to use this:
// const BACKEND_URL = window.VITE_BACKEND_URL || import.meta.env.VITE_BACKEND_URL || "http://localhost:8000";
