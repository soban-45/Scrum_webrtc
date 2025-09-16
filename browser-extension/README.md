# Scrum Voice Assistant Browser Extension

A browser extension that provides quick access to your local Scrum Voice Assistant web application.

## Features

- **Quick Launch**: One-click access to your local Scrum Voice Assistant
- **Server Status Check**: Automatically verifies if your Django backend is running
- **Configurable URL**: Set custom server URL if needed
- **Modern UI**: Clean, responsive popup interface

## Installation

### Prerequisites

1. **Django Backend**: Your Django server must be running on `http://localhost:8000` (or custom URL)
2. **React Frontend**: Your React app should be running on `http://localhost:5173` (Vite default)
3. **Chrome/Edge Browser**: This extension works with Chromium-based browsers

### Setup Steps

1. **Start your backend server:**
   ```bash
   cd Backend
   python manage.py runserver
   ```

2. **Start your frontend server:**
   ```bash
   cd Frontend
   npm run dev
   ```

3. **Install the extension:**
   - Open Chrome/Edge and go to `chrome://extensions/` (or `edge://extensions/`)
   - Enable "Developer mode" in the top right
   - Click "Load unpacked"
   - Select the `browser-extension` folder from this project

4. **Test the extension:**
   - Click the extension icon in your browser toolbar
   - Verify the server status shows "Server is running"
   - Click "Launch Application" to open your web app

## Configuration

### Server URL
- Default: `http://localhost:8000`
- You can change this in the extension popup
- The URL is automatically saved and remembered

### Frontend URL
- Default: `http://localhost:5173`
- This is the Vite development server default port
- If you're using a different port, you'll need to modify `popup.js`

## File Structure

```
browser-extension/
├── manifest.json          # Extension configuration
├── popup.html             # Popup interface
├── popup.css              # Popup styling
├── popup.js               # Popup functionality
├── icons/                 # Extension icons
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
└── README.md              # This file
```

## Troubleshooting

### "Server not accessible" Error
- Ensure your Django server is running on the correct port
- Check that CORS is properly configured in your Django settings
- Verify the server URL in the extension popup

### "Failed to launch application" Error
- Ensure your React frontend is running
- Check that the frontend URL is correct
- Verify both servers are accessible in your browser

### Extension Not Loading
- Make sure you're using a Chromium-based browser (Chrome, Edge, Brave, etc.)
- Check that Developer mode is enabled
- Verify all files are present in the extension folder

## Development

### Modifying the Extension
- Edit `popup.html`, `popup.css`, or `popup.js` as needed
- Reload the extension in `chrome://extensions/`
- Test your changes

### Adding Icons
- Replace the placeholder icons in the `icons/` folder
- Icons should be 16x16, 32x32, 48x48, and 128x128 pixels
- Use PNG format for best compatibility

## Security Notes

- The extension only requests minimal permissions
- It only accesses localhost URLs for security
- No data is stored outside of your local browser storage

## Support

If you encounter issues:
1. Check that both your Django and React servers are running
2. Verify the server URLs are correct
3. Check the browser console for any error messages
4. Ensure your Django CORS settings allow localhost requests
