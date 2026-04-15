/**
 * SaveZone - Background Service Worker (Manifest V3)
 * Best Practice Audit: 
 * - Statelessness: State is stored in chrome.storage to survive service worker suspension.
 * - Messaging: Asynchronous response handling.
 * - Resource Management: Tab-specific state cleanup.
 */

let trackedDownloads = [];

// Track which tabs have active audio playing
let activeAudioTabs = new Map(); // tabId -> { videoId, title, isPlaying }

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Register tab as having audio
  if (message.type === 'REGISTER_AUDIO_TAB') {
    const tabId = sender.tab?.id;
    if (tabId) {
      activeAudioTabs.set(tabId, {
        videoId: message.videoId,
        title: message.title,
        isPlaying: true,
        tabId: tabId
      });
    }
    sendResponse({ success: true });
  }
  
  // Unregister tab audio
  else if (message.type === 'UNREGISTER_AUDIO_TAB') {
    const tabId = sender.tab?.id;
    if (tabId) {
      activeAudioTabs.delete(tabId);
    }
    sendResponse({ success: true });
  }
  
  // Get other tabs with active audio (for switch button)
  else if (message.type === 'GET_OTHER_ACTIVE_TABS') {
    const currentTabId = message.currentTabId;
    chrome.tabs.query({}, (tabs) => {
      const otherTabs = [];
      tabs.forEach((tab) => {
        if (tab.id !== currentTabId && tab.url && tab.url.includes('youtube.com')) {
          otherTabs.push({ tabId: tab.id, title: tab.title || 'YouTube' });
        }
      });
      sendResponse({ tabs: otherTabs });
    });
    return true;
  }
  
  // Pause all other tabs except specified one
  else if (message.type === 'PAUSE_OTHER_TABS') {
    const exceptTabId = message.exceptTabId;
    chrome.tabs.query({}, (tabs) => {
      const promises = [];
      tabs.forEach((tab) => {
        if (tab.id !== exceptTabId && tab.url && tab.url.includes('youtube.com')) {
          promises.push(chrome.tabs.sendMessage(tab.id, { type: 'PAUSE' }).catch(() => {}));
        }
      });
      Promise.all(promises).then(() => sendResponse({ success: true }));
    });
    return true;
  }
  
  else if (message.type === 'SET_AUDIO') {
    const sessionState = {
      audioUrl: message.audioUrl,
      videoId: message.videoId,
      title: message.title || 'YouTube Audio',
      artist: message.artist || '',
      bitrate: message.bitrate || 128,
      formats: message.formats || [],
      currentFormatId: message.currentFormatId || null,
      isPlaying: true
    };
    
    // Persist session state so it survives service worker sleep
    chrome.storage.local.set({ sessionState });
    
    chrome.runtime.sendMessage({
      type: 'AUDIO_UPDATED',
      ...sessionState
    }).catch(() => {});
    
    sendResponse({ success: true });
  } 
  
  else if (message.type === 'HEARTBEAT') {
    const seconds = message.seconds || 0;
    const bitrate = message.bitrate || 128;
    // Calculate actual bandwidth used in bytes (1kbps = 1000bps in networking)
    const bytesUsed = (bitrate * 1000 / 8) * seconds;
    const today = new Date().toISOString().split('T')[0];

    chrome.storage.local.get(['usageHistory'], (result) => {
      let history = result.usageHistory || {};
      if (!history[today]) {
        history[today] = { duration: 0, used: 0 };
      }
      history[today].duration = (history[today].duration || 0) + seconds;
      history[today].used = (history[today].used || 0) + bytesUsed;

      chrome.storage.local.set({ usageHistory: history });

      // Calculate aggregate totals
      let totalDur = 0, totalUsed = 0;
      for (const date in history) {
        totalDur += history[date].duration;
        totalUsed += (history[date].used || 0);
      }

      chrome.runtime.sendMessage({
        type: 'STATS_UPDATED',
        bandwidthUsed: totalUsed,
        durationListened: totalDur,
        history: history
      }).catch(() => {});
    });
  }
  
  else if (message.type === 'GET_CURRENT_AUDIO') {
    // Fetch both playback state and history concurrently
    chrome.storage.local.get(['usageHistory', 'sessionState'], (result) => {
      const history = result.usageHistory || {};
      const session = result.sessionState || {};

      let totalDur = 0, totalUsed = 0;
      for (const date in history) {
        totalDur += history[date].duration;
        totalUsed += (history[date].used || 0);
      }

      sendResponse({
        audioUrl: session.audioUrl || null,
        videoId: session.videoId || null,
        title: session.title || 'YouTube Audio',
        artist: session.artist || '',
        isPlaying: session.isPlaying || false,
        formats: session.formats || [],
        currentFormatId: session.currentFormatId || null,
        bandwidthUsed: totalUsed,
        durationListened: totalDur,
        history: history
      });
    });
    return true; // Keep channel open for async sendResponse
  }
  
  else if (message.type === 'TOGGLE_PLAY') {
    chrome.storage.local.get(['sessionState'], (result) => {
      if (result.sessionState) {
        const newState = { ...result.sessionState, isPlaying: message.isPlaying };
        chrome.storage.local.set({ sessionState: newState });
        
        chrome.runtime.sendMessage({
          type: 'PLAY_STATE_CHANGED',
          isPlaying: message.isPlaying
        }).catch(() => {});
      }
      sendResponse({ success: true });
    });
    return true;
  }
  
  else if (message.type === 'SEEK_NATIVE_PLAYER') {
    const time = message.time;
    const tabId = sender.tab?.id;
    if (!tabId) { sendResponse({ success: false }); return true; }

    chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN', // Runs in page context — can access movie_player.seekTo()
      func: (seekTime) => {
        try {
          // Remove blocking style
          const style = document.getElementById('yt-audio-block-style');
          if (style) style.remove();

          const player = document.getElementById('movie_player');
          if (player && typeof player.seekTo === 'function') {
            // Initial seek + play
            player.seekTo(seekTime, true);
            player.playVideo();

            // YouTube may override our seek during re-initialization.
            // Monitor the video position and re-seek until it sticks.
            let checks = 0;
            const monitor = setInterval(() => {
              checks++;
              const vid = document.querySelector('video');
              if (!vid || checks > 10) { clearInterval(monitor); return; }
              if (Math.abs(vid.currentTime - seekTime) > 2) {
                player.seekTo(seekTime, true);
              } else {
                clearInterval(monitor); // Position is correct, stop monitoring
              }
            }, 300);
          } else {
            const v = document.querySelector('video');
            if (v) { v.currentTime = seekTime; v.play(); }
          }
        } catch (e) {
          console.warn('SEEK_NATIVE_PLAYER failed:', e);
        }
      },
      args: [time]
    }).then(() => sendResponse({ success: true }))
      .catch((e) => {
        console.warn('executeScript failed:', e);
        sendResponse({ success: false });
      });

    return true; // Keep channel open for async response
  }

  else if (message.type === 'DOWNLOAD_VIDEO') {
    const { videoId, formatId, title, filename } = message;
    let endpoint = `http://127.0.0.1:8000/start_download/${videoId}?format_id=${encodeURIComponent(formatId)}`;
    if (filename) endpoint += `&filename=${encodeURIComponent(filename)}`;
    
    fetch(endpoint)
      .then(r => r.json())
      .then(data => {
        sendResponse({ success: true, downloadId: data.download_id, status: data.status });
      })
      .catch(e => {
        sendResponse({ success: false, error: e.message });
      });
      
    return true;
  }
  
  else if (message.type === 'GET_ACTIVE_DOWNLOADS') {
    fetch('http://127.0.0.1:8000/downloads/status')
      .then(r => r.json())
      .then(data => {
        sendResponse({ downloads: data.downloads || [] });
      })
      .catch(e => {
        sendResponse({ downloads: [] });
      });
    return true;
  }
  
  else if (message.type === 'GLOBAL_STATE_CHANGED') {
    const isEnabled = message.enabled;
    // Broadcast to all tabs so they can update their global reference
    chrome.tabs.query({ url: "*://*.youtube.com/*" }, (tabs) => {
      tabs.forEach(tab => {
        chrome.tabs.sendMessage(tab.id, { type: 'GLOBAL_STATE_CHANGED', enabled: isEnabled }).catch(() => {});
      });
    });
    sendResponse({ success: true });
    return true;
  }
  
  else if (message.type === 'TOGGLE_ENABLED_FROM_MINIPLAYER') {
    // Relay to popup - the popup will handle the toggle
    chrome.runtime.sendMessage({ type: 'REQUEST_TOGGLE_FROM_MINIPLAYER', tabId: sender.tab?.id }).catch(() => {});
    sendResponse({ success: true });
    return true;
  }
  
  else if (message.type === 'REQUEST_TOGGLE_FROM_MINIPLAYER') {
    // This is handled by popup, no-op here
    sendResponse({ success: true });
    return true;
  }
  
  else if (message.type === 'OPEN_POPUP') {
    // Try to open the extension popup
    chrome.action.openPopup().catch(() => {
      // Popup can only be opened on user gesture, not programmatically in most cases
      console.log('Cannot open popup programmatically - user must click extension icon');
    });
    sendResponse({ success: true });
    return true;
  }
  
  return true;
});

/**
 * Tab state management: Clear session only when navigating away from the current video.
 * Preserves state for non-video URL changes (search, filters, etc.).
 */
let lastKnownVideoId = null;

/**
 * Extract video ID from standard YouTube watch URLs.
 * Supports: /watch?v=, /v/, /embed/, /shorts/, /e/
 */
function extractVideoId(url) {
  try {
    const parsed = new URL(url);
    const pathname = parsed.pathname;

    // /watch?v=VIDEO_ID
    if (pathname.startsWith('/watch')) {
      return parsed.searchParams.get('v');
    }

    // /shorts/VIDEO_ID, /v/VIDEO_ID, /embed/VIDEO_ID, /e/VIDEO_ID
    const match = pathname.match(/^\/(?:shorts|v|embed|e)\/([a-zA-Z0-9_-]{11})/);
    if (match) return match[1];

    return null;
  } catch {
    return null;
  }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url && changeInfo.url.includes('youtube.com')) {
    const currentVideoId = extractVideoId(changeInfo.url);

    if (lastKnownVideoId && currentVideoId !== lastKnownVideoId) {
      // Video ID changed or left video page — clear old session
      chrome.storage.local.remove('sessionState');
    }

    if (currentVideoId) {
      lastKnownVideoId = currentVideoId;
    }
  }
});