# Quick Setup Guide

## 1. Start Your Servers

**Backend (Django):**
```bash
cd Backend
python manage.py runserver
```

**Frontend (React):**
```bash
cd Frontend
npm run dev
```

## 2. Install Extension

1. Open Chrome/Edge → `chrome://extensions/`
2. Enable "Developer mode"
3. Click "Load unpacked"
4. Select the `browser-extension` folder

## 3. Test

1. Click extension icon in toolbar
2. Verify "Server is running" status
3. Click "Launch Application"

## Notes

- Backend should run on `http://localhost:8000`
- Frontend should run on `http://localhost:5173`
- Both servers must be running for the extension to work
