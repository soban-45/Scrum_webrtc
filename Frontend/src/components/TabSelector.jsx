import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  ListItemButton,
  Typography,
  Box,
  CircularProgress,
  Chip,
  Alert
} from '@mui/material';
import {
  Web as WebIcon,
  Videocam as VideoIcon,
  Mic as MicIcon,
  Close as CloseIcon
} from '@mui/icons-material';

const TabSelector = ({ open, onClose, onTabSelected, onCurrentTabSelected }) => {
  const [tabs, setTabs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [selectedTabId, setSelectedTabId] = useState(null);

  useEffect(() => {
    if (open) {
      fetchTabs();
    }
  }, [open]);

  const fetchTabs = async () => {
    setLoading(true);
    setError(null);
    
    try {
      console.log("[TAB_SELECTOR] Fetching available tabs...");
      
      // Check if we're in a browser extension context
      if (typeof chrome !== 'undefined' && chrome.tabs) {
        const browserTabs = await chrome.tabs.query({});
        console.log("[TAB_SELECTOR] Found browser tabs:", browserTabs.length);
        
        // Filter capturable tabs (exclude system pages, extensions, etc.)
        const capturableTabs = browserTabs.filter(tab => {
          const url = tab.url || '';
          return (
            !url.startsWith('chrome://') &&
            !url.startsWith('chrome-extension://') &&
            !url.startsWith('edge://') &&
            !url.startsWith('about:') &&
            !url.startsWith('moz-extension://') &&
            tab.status === 'complete' &&
            !tab.incognito
          );
        });
        
        console.log("[TAB_SELECTOR] Found capturable tabs:", capturableTabs.length);
        setTabs(capturableTabs);
      } else {
        // Fallback: simulate tabs for development
        console.log("[TAB_SELECTOR] Chrome API not available, using fallback");
        const mockTabs = [
          {
            id: 'current',
            title: 'Current Tab',
            url: window.location.href,
            favIconUrl: '/favicon.ico'
          },
          {
            id: 'meet-1',
            title: 'Google Meet - Room ABC',
            url: 'https://meet.google.com/abc-def-ghi',
            favIconUrl: 'https://meet.google.com/favicon.ico'
          },
          {
            id: 'meet-2', 
            title: 'Google Meet - Team Standup',
            url: 'https://meet.google.com/xyz-123-456',
            favIconUrl: 'https://meet.google.com/favicon.ico'
          }
        ];
        setTabs(mockTabs);
      }
    } catch (err) {
      console.error("[TAB_SELECTOR] Error fetching tabs:", err);
      setError('Failed to fetch tabs. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleTabSelect = (tab) => {
    console.log(`[TAB_SELECTOR] User selected tab: "${tab.title}" (ID: ${tab.id})`);
    setSelectedTabId(tab.id);
    
    if (tab.id === 'current') {
      onCurrentTabSelected();
    } else {
      onTabSelected(tab);
    }
    onClose();
  };

  const getTabIcon = (tab) => {
    if (tab.favIconUrl) {
      return <img src={tab.favIconUrl} alt="" width="16" height="16" style={{ borderRadius: '2px' }} />;
    }
    
    if (tab.url?.includes('meet.google.com')) {
      return <VideoIcon fontSize="small" color="primary" />;
    }
    
    return <WebIcon fontSize="small" />;
  };

  const truncateUrl = (url) => {
    if (!url) return '';
    try {
      const urlObj = new URL(url);
      return `${urlObj.hostname}${urlObj.pathname}`;
    } catch {
      return url.length > 50 ? url.substring(0, 50) + '...' : url;
    }
  };

  const getTabType = (tab) => {
    if (tab.url?.includes('meet.google.com')) {
      return <Chip label="Google Meet" size="small" color="primary" variant="outlined" />;
    }
    if (tab.url?.includes('teams.microsoft.com')) {
      return <Chip label="Teams" size="small" color="secondary" variant="outlined" />;
    }
    if (tab.url?.includes('zoom.us')) {
      return <Chip label="Zoom" size="small" color="info" variant="outlined" />;
    }
    return <Chip label="Web" size="small" variant="outlined" />;
  };

  return (
    <Dialog 
      open={open} 
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      PaperProps={{
        sx: { borderRadius: 2 }
      }}
    >
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <MicIcon color="primary" />
          <Typography variant="h6">Select Tab for Audio Capture</Typography>
        </Box>
        <Button
          onClick={onClose}
          size="small"
          sx={{ minWidth: 'auto', p: 1 }}
        >
          <CloseIcon />
        </Button>
      </DialogTitle>
      
      <DialogContent sx={{ p: 0 }}>
        {loading && (
          <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}>
            <CircularProgress />
            <Typography variant="body2" sx={{ ml: 2, alignSelf: 'center' }}>
              Loading available tabs...
            </Typography>
          </Box>
        )}
        
        {error && (
          <Alert severity="error" sx={{ m: 2 }}>
            {error}
          </Alert>
        )}
        
        {!loading && !error && (
          <List sx={{ p: 0 }}>
            {/* Current Tab Option */}
            <ListItemButton
              onClick={() => handleTabSelect({ id: 'current', title: 'Current Tab', url: window.location.href })}
              selected={selectedTabId === 'current'}
              sx={{ 
                borderBottom: '1px solid',
                borderColor: 'divider',
                '&.Mui-selected': {
                  bgcolor: 'primary.50'
                }
              }}
            >
              <ListItemIcon>
                <MicIcon color="primary" />
              </ListItemIcon>
              <ListItemText
                primary="Current Tab"
                secondary={truncateUrl(window.location.href)}
                primaryTypographyProps={{ fontWeight: 'bold' }}
              />
              <Chip label="Default" size="small" color="primary" />
            </ListItemButton>
            
            {/* Available Tabs */}
            {tabs.map((tab) => (
              <ListItemButton
                key={tab.id}
                onClick={() => handleTabSelect(tab)}
                selected={selectedTabId === tab.id}
                sx={{ 
                  borderBottom: '1px solid',
                  borderColor: 'divider',
                  '&.Mui-selected': {
                    bgcolor: 'primary.50'
                  }
                }}
              >
                <ListItemIcon>
                  {getTabIcon(tab)}
                </ListItemIcon>
                <ListItemText
                  primary={tab.title}
                  secondary={truncateUrl(tab.url)}
                  primaryTypographyProps={{ 
                    fontWeight: selectedTabId === tab.id ? 'bold' : 'normal' 
                  }}
                />
                {getTabType(tab)}
              </ListItemButton>
            ))}
          </List>
        )}
      </DialogContent>
      
      <DialogActions sx={{ p: 2, gap: 1 }}>
        <Button onClick={onClose} variant="outlined">
          Cancel
        </Button>
        <Button 
          onClick={fetchTabs} 
          variant="text" 
          disabled={loading}
          startIcon={<MicIcon />}
        >
          Refresh Tabs
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default TabSelector;
