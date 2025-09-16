// DOM elements
const serverUrlInput = document.getElementById('serverUrl');
const statusIndicator = document.getElementById('statusIndicator');
const statusText = document.getElementById('statusText');
const launchBtn = document.getElementById('launchBtn');

// Default configuration
const DEFAULT_SERVER_URL = 'http://localhost:8000';
const FRONTEND_URL = 'http://localhost:5173'; // Default Vite dev server port

// Initialize popup
document.addEventListener('DOMContentLoaded', async () => {
    // Load saved server URL
    const savedUrl = await getSavedServerUrl();
    serverUrlInput.value = savedUrl || DEFAULT_SERVER_URL;
    
    // Check server status
    await checkServerStatus();
    
    // Set up event listeners
    serverUrlInput.addEventListener('input', debounce(handleServerUrlChange, 500));
    launchBtn.addEventListener('click', handleLaunchClick);
});

// Get saved server URL from storage
async function getSavedServerUrl() {
    try {
        const result = await chrome.storage.local.get(['serverUrl']);
        return result.serverUrl;
    } catch (error) {
        console.error('Error loading saved server URL:', error);
        return null;
    }
}

// Save server URL to storage
async function saveServerUrl(url) {
    try {
        await chrome.storage.local.set({ serverUrl: url });
    } catch (error) {
        console.error('Error saving server URL:', error);
    }
}

// Handle server URL input change
async function handleServerUrlChange() {
    const url = serverUrlInput.value.trim();
    if (url) {
        await saveServerUrl(url);
        await checkServerStatus();
    }
}

// Check if server is running
async function checkServerStatus() {
    const serverUrl = serverUrlInput.value.trim() || DEFAULT_SERVER_URL;
    
    setStatus('checking', 'Checking server...');
    launchBtn.disabled = true;
    
    try {
        // Try to fetch from the backend API
        const response = await fetch(`${serverUrl}/projects/`, {
            method: 'GET',
            mode: 'cors',
            headers: {
                'Content-Type': 'application/json',
            },
        });
        
        if (response.ok) {
            setStatus('connected', 'Server is running');
            launchBtn.disabled = false;
        } else {
            setStatus('error', 'Server responded with error');
            launchBtn.disabled = true;
        }
    } catch (error) {
        console.error('Server check failed:', error);
        setStatus('error', 'Server not accessible');
        launchBtn.disabled = true;
    }
}

// Set status indicator and text
function setStatus(type, text) {
    statusIndicator.className = `status-indicator ${type}`;
    statusText.textContent = text;
}

// Handle launch button click
async function handleLaunchClick() {
    if (launchBtn.disabled) return;
    
    const serverUrl = serverUrlInput.value.trim() || DEFAULT_SERVER_URL;
    
    // Show loading state
    const originalText = launchBtn.innerHTML;
    launchBtn.innerHTML = '<div class="loading"></div> Launching...';
    launchBtn.disabled = true;
    
    try {
        // Open the frontend application in a new tab
        const frontendUrl = `${FRONTEND_URL}?backend=${encodeURIComponent(serverUrl)}`;
        
        await chrome.tabs.create({
            url: frontendUrl,
            active: true
        });
        
        // Close the popup
        window.close();
        
    } catch (error) {
        console.error('Error launching application:', error);
        setStatus('error', 'Failed to launch application');
        
        // Restore button state
        launchBtn.innerHTML = originalText;
        launchBtn.disabled = false;
    }
}

// Utility function to debounce input changes
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

// Handle Enter key in input field
serverUrlInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter' && !launchBtn.disabled) {
        handleLaunchClick();
    }
});
