(function () {
  'use strict';

  let currentVideoId = null;
  let audioElement = null;
  let playerContainer = null;
  let isEnabled = true;
  let lastHeartbeatTime = 0;
  let currentAudioInfo = null;
  // Tracks the latest audio playback position for handoff to native video and vice versa
  let lastKnownAudioTime = 0;
  // Set before calling processCurrentVideo() when we want audio to start at a specific time
  let pendingResumeTime = 0;
  // Miniplayer drag position variables
  let xOffset = 0;
  let yOffset = 0;
  let initialX = 0;
  let initialY = 0;

  function handleStateChange(enabled) {
    console.log('[CONTENT] Applying state change:', enabled);
    isEnabled = enabled;
    
    // Update power UI (miniplayer)
    if (typeof window._updateMiniplayerPower === 'function') {
      window._updateMiniplayerPower(isEnabled);
    }
    // Update native bar UI
    if (typeof window._updateNativeToggle === 'function') {
      window._updateNativeToggle(isEnabled);
    }

    if (isEnabled) {
      // Force process to detect current video (may be new URL after toggle off/on)
      const videoId = getVideoId();
      if (videoId && videoId !== currentVideoId) {
        processCurrentVideo();
        return;
      }

      // Scenario 2: Extension turned ON while native video is playing.
      // Read currentTime BEFORE applyAggressiveBlock() pauses the video.
      const nativePlayer = document.querySelector('video');
      const resumeTime = nativePlayer ? nativePlayer.currentTime : 0;

      applyAggressiveBlock(); // pauses native video

      if (currentAudioInfo && audioElement && audioElement.dataset.currentUrl && audioElement.src) {
        // Audio is already loaded — seek and play from native video position
        audioElement.currentTime = resumeTime;
        audioElement.play().then(() => {
          // Playback started successfully with cached URL
          lastHeartbeatTime = resumeTime;
          lastKnownAudioTime = resumeTime;
          updatePlayerUI(currentAudioInfo);
          updatePlayIcon(true);
          safeSend({
            type: 'SET_AUDIO',
            audioUrl: currentAudioInfo.url,
            videoId: currentVideoId,
            title: currentAudioInfo.title,
            artist: currentAudioInfo.artist,
            duration: currentAudioInfo.duration,
            bitrate: currentAudioInfo.bitrate,
            formats: currentAudioInfo.formats,
            currentFormatId: currentAudioInfo.currentFormatId
          });
        }).catch(e => {
          // AbortError = normal pause() interrupted play() — not an expired URL.
          // Only re-fetch for NotSupportedError (actual expired/invalid URL).
          if (e.name === 'AbortError') return;
          console.log('Cached URL failed, fetching fresh stream:', e.name);
          audioElement.src = '';
          audioElement.dataset.currentUrl = '';
          currentVideoId = null;
          pendingResumeTime = resumeTime;
          processCurrentVideo();
        });
      } else {
        // No cached audio — fetch fresh. Store resumeTime so processCurrentVideo picks it up.
        currentVideoId = null;
        pendingResumeTime = resumeTime;
        processCurrentVideo();
      }
    } else {
      // Scenario 1: Extension turned OFF.
      // Use lastKnownAudioTime (updated by timeupdate) as primary — it's immune
      // to audioElement.currentTime getting corrupted by source reloads.
      const resumeTime = lastKnownAudioTime > 0
        ? lastKnownAudioTime
        : (audioElement ? audioElement.currentTime : 0);
      
      // Restore volume to native YouTube video before turning off
      const savedVol = audioElement ? audioElement.volume : 1;
      if (audioElement) {
        audioElement.pause();
        // Do NOT clear src yet, keep it for instant resumption
      }
      
      if (playerContainer) playerContainer.style.display = 'none';
      
      // Remove block and seek native player to exact audio position
      removeAggressiveBlock(resumeTime);
      
      // Unregister this tab from active audio tabs
      safeSend({ type: 'UNREGISTER_AUDIO_TAB' });
      
      // Restore volume to native video
      const nativePlayer = document.querySelector('video');
      if (nativePlayer) {
        nativePlayer.volume = savedVol;
        nativePlayer.muted = audioElement ? audioElement.muted : false;
      }
    }
  }

  let isEnabledResolved = false;
  let isLoading = false;
  let playbackSpeed = 1;

  // Silently send message, ignore extension context invalidated errors
  // (happens when extension is reloaded while old content scripts are still active)
  function safeSend(msg) {
    try { 
      // In MV3, this returns a Promise. In some environments it might return undefined.
      const p = chrome.runtime.sendMessage(msg);
      if (p && typeof p.catch === 'function') {
        return p;
      }
      return Promise.resolve();
    } catch (e) { 
      /* context invalidated or other synchronous error */ 
      return Promise.resolve(); 
    }
  }

  // ── Focus Mode (CSS-only hide distractions) ────────────

  const FOCUS_CSS = {
    hideComments: `
      #comments, ytd-comments { display: none !important; }
      #comment-teaser { display: none !important; }
    `,
    hideSidebar: `
      #secondary, ytd-watch-next-secondary-results-renderer { display: none !important; }
      ytd-compact-movie-renderer, ytd-compact-video-renderer { display: none !important; }
    `,
    hideEndScreen: `
      .ytp-ce-element, .ytp-end-screen, .ytp-cards-teaser { display: none !important; }
    `,
    hideShorts: `
      ytd-reel-shelf-renderer, ytd-rich-section-renderer:has(ytd-rich-grid-media[is-shorts]) { display: none !important; }
      ytd-reel-shelf-renderer ~ *, yt-horizontal-list-renderer { display: none !important; }
    `
  };

  function applyFocusStyles(key, enabled) {
    let style = document.getElementById('yt-focus-styles');
    if (enabled) {
      if (!style) {
        style = document.createElement('style');
        style.id = 'yt-focus-styles';
        document.head.appendChild(style);
      }
      if (FOCUS_CSS[key]) {
        // Append to existing rules
        style.textContent += FOCUS_CSS[key];
      }
    } else if (style && FOCUS_CSS[key]) {
      // Remove the specific rules by rebuilding without them
      // Simplest: rebuild entire style from scratch using all currently-enabled keys
      style.textContent = '';
      chrome.storage.local.get(Object.keys(FOCUS_CSS), (result) => {
        Object.keys(FOCUS_CSS).forEach(k => {
          if (result[k] === true) style.textContent += FOCUS_CSS[k];
        });
        if (!style.textContent) style.remove();
      });
    }
  }

  // Restore focus mode on page load
  function restoreFocusMode() {
    const focusKeys = Object.keys(FOCUS_CSS);
    chrome.storage.local.get(focusKeys, (result) => {
      focusKeys.forEach(key => {
        if (result[key] === true) applyFocusStyles(key, true);
      });
    });
  }

  // Restore autoplay state on page load
  function restoreAutoplay() {
    // Just reads the value — actual autoplay control is in initAudioPlayer
    chrome.storage.local.get(['autoplayEnabled'], () => { /* stored */ });
  }

  // ── Volume Sync: YouTube ↔ Extension ──────────────────

  // Listen for YouTube native video volume changes (capture phase)
  // volumechange doesn't bubble, but capture phase still fires on document
  document.addEventListener('volumechange', (e) => {
    const video = e.target;
    if (video.tagName !== 'VIDEO') return;
    if (!audioElement) return;

    const vol = video.muted ? 0 : video.volume;

    // Avoid feedback loop
    if (!video.muted && Math.abs(video.volume - audioElement.volume) < 0.01) return;

    audioElement.volume = vol;
    audioElement.muted = video.muted;

    // Sync mini player slider
    const miniVol = document.getElementById('yt-volume');
    if (miniVol) {
      miniVol.value = Math.round(vol * 100);
      miniVol.style.setProperty('--vol-pct', Math.round(vol * 100) + '%');
    }

    // Sync mute button icons
    const muted = video.muted || vol === 0;
    const volOnIcon = document.querySelector('.ytap-volume-on-icon');
    const volOffIcon = document.querySelector('.ytap-volume-off-icon');
    if (volOnIcon) volOnIcon.style.display = muted ? 'none' : 'block';
    if (volOffIcon) volOffIcon.style.display = muted ? 'block' : 'none';

    // Notify popup to update slider
    safeSend({
      type: 'VOLUME_SYNCED_FROM_YT',
      volume: Math.round(vol * 100)
    });
  }, true); // capture phase

  // ── Native UI Injection: YouTube Action Bar ────────────

  function isVideoPage() {
    return window.location.pathname === '/watch' || 
           window.location.pathname.startsWith('/shorts/') ||
           window.location.pathname.startsWith('/embed/');
  }

  function injectNativeButtons(retryCount = 0) {
    console.log('[SaveZone] injectNativeButtons called, retryCount:', retryCount);
    
    // Only inject buttons on video pages, not home page or other pages
    if (!isVideoPage()) {
      console.log('[SaveZone] Not a video page, skipping button injection');
      return;
    }
    
    // Check if already injected
    if (document.getElementById('ytap-native-toggle')) {
      console.log('[SaveZone] Button already injected, returning early');
      return;
    }
    
    // Wait for page to be fully loaded before injecting
    if (document.readyState !== 'complete') {
      console.log('[SaveZone] Page not fully loaded, waiting...');
      window.addEventListener('load', () => {
        console.log('[SaveZone] Page loaded, starting injection');
        injectNativeButtons(0);
      });
      return;
    }
    
    // Also wait for video element to be available and have dimensions
    const videoElement = document.querySelector('video.html5-main-video') || 
                         document.querySelector('video');
    if (!videoElement) {
      console.log('[SaveZone] Video element not found, waiting...');
      const observer = new MutationObserver(() => {
        const vid = document.querySelector('video.html5-main-video') || document.querySelector('video');
        if (vid) {
          observer.disconnect();
          console.log('[SaveZone] Video element now available');
          setTimeout(() => injectNativeButtons(0), 500); // Wait a bit for dimensions
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      return;
    }
    
    // Check if video has dimensions (might be 0x0 if not fully rendered)
    const rect = videoElement.getBoundingClientRect();
    if (rect.height === 0 || rect.width === 0) {
      console.log('[SaveZone] Video element has no dimensions, waiting for render...');
      setTimeout(() => injectNativeButtons(retryCount), 100);
      return;
    }

    // Target the YouTube buttons container (multiple possible selectors)
    const targetSelectors = [
      '#top-level-buttons-computed',
      '#top-level-buttons-inner',
      '#owner #subscribe-button',
      'ytd-subscribe-button-renderer',
      '#channel-header-container'
    ];

    let target = null;
    let foundSelector = null;
    for (const selector of targetSelectors) {
      const el = document.querySelector(selector);
      if (el) {
        foundSelector = selector;
        if (!el.querySelector('.ytap-native-wrapper')) {
          target = el;
          break;
        }
      }
    }

    console.log('[SaveZone] Target search result:', foundSelector ? `Found: ${foundSelector}` : 'No target found', 'target:', target ? 'ELEMENT' : 'NULL');

    // If target not found, retry with exponential backoff (max 10 retries over ~46 seconds)
    if (!target) {
      console.log('[SaveZone] No target found, scheduling retry', retryCount + 1, 'of 10');
      if (retryCount < 10) {
        // Only retry if still on a video page
        if (!isVideoPage()) {
          console.log('[SaveZone] No longer on video page, stopping retries');
          return;
        }
        const delay = Math.min(1200 * Math.pow(1.3, retryCount), 8000);
        setTimeout(() => injectNativeButtons(retryCount + 1), delay);
      } else {
        console.log('[SaveZone] MAX RETRIES EXHAUSTED - giving up');
      }
      return;
    }

    console.log('[SaveZone] About to inject buttons into:', foundSelector);
    
    const wrapper = document.createElement('div');
    wrapper.className = 'ytap-native-wrapper';
    wrapper.style.cssText = `
      display: inline-flex !important;
      align-items: center !important;
      margin-left: 8px !important;
      visibility: visible !important;
      opacity: 1 !important;
      pointer-events: auto !important;
      position: relative !important;
      z-index: 9999 !important;
    `;

    // 1. Toggle Button
    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'ytap-native-toggle-btn yt-spec-button-shape-next yt-spec-button-shape-next--outline yt-spec-button-shape-next--mono yt-spec-button-shape-next--size-m yt-spec-button-shape-next--icon-leading';
    toggleBtn.id = 'ytap-native-toggle';
    toggleBtn.style.cssText = `
      margin-right: 8px !important;
      flex-shrink: 0 !important;
      padding: 0 16px !important;
      min-width: max-content !important;
      visibility: visible !important;
      opacity: 1 !important;
    `;
    toggleBtn.title = 'Toggle Audio Mode';
    
    const updateToggleLabel = (enabled) => {
      const label = isLoading ? 'Loading...' : (enabled ? 'SZ ON' : 'SZ OFF');
      toggleBtn.innerHTML = `
        <div class="yt-spec-button-shape-next__icon" style="color: ${enabled ? 'var(--ytap-accent, #2563eb)' : 'currentColor'}">
          ${isLoading ? `
            <svg class="ytap-spin" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
            </svg>
          ` : `
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M18.36 6.64a9 9 0 1 1-12.73 0"/>
              <line x1="12" y1="2" x2="12" y2="12"/>
            </svg>
          `}
        </div>
        <div class="yt-spec-button-shape-next__button-text-content" style="color: ${enabled ? 'var(--ytap-accent, #2563eb)' : 'currentColor'}; overflow: visible !important; text-overflow: clip !important; white-space: nowrap !important;">
          ${label}
        </div>
      `;
    };

    updateToggleLabel(isEnabled);
    toggleBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const newState = !isEnabled;
      sessionStorage.setItem('ytap_enabled', newState);
      handleStateChange(newState);
      safeSend({ type: 'STATE_CHANGED', enabled: newState });
    });

    // 2. Download Button
    const downloadBtn = document.createElement('button');
    downloadBtn.className = 'ytap-native-download-btn yt-spec-button-shape-next yt-spec-button-shape-next--outline yt-spec-button-shape-next--mono yt-spec-button-shape-next--size-m yt-spec-button-shape-next--icon-leading';
    downloadBtn.id = 'ytap-native-download';
    downloadBtn.style.cssText = `
      flex-shrink: 0 !important;
      width: auto !important;
      min-width: max-content !important;
      padding: 0 16px !important;
      visibility: visible !important;
      opacity: 1 !important;
    `;
    downloadBtn.title = 'Download via SaveZone';
    downloadBtn.innerHTML = `
      <div class="yt-spec-button-shape-next__icon">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
          <polyline points="7 10 12 15 17 10"/>
          <line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
      </div>
      <div class="yt-spec-button-shape-next__button-text-content" style="overflow: visible !important; text-overflow: clip !important; white-space: nowrap !important;">SZ Download</div>
    `;

    downloadBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (chrome.runtime?.id) {
        chrome.storage.local.set({ openDownloadPanel: true });
        // Ask background to open popup
        chrome.runtime.sendMessage({ type: 'OPEN_POPUP' });
      }
    });

    wrapper.appendChild(toggleBtn);
    wrapper.appendChild(downloadBtn);
    
    // Position buttons below the video player
    console.log('[SaveZone] Using video-relative positioning approach');
    
    // Find the video element - use multiple selectors with fallbacks
    // Check in order of reliability for getting video position
    // Note: videoElement already declared at top of function
    const moviePlayer = document.querySelector('#movie_player');
    const videoContainer = document.querySelector('.html5-video-container');
    const playerElement = document.querySelector('#player');
    
    console.log('[SaveZone] Video element:', videoElement ? 'FOUND' : 'NOT FOUND');
    console.log('[SaveZone] Movie player:', moviePlayer ? 'FOUND' : 'NOT FOUND');
    console.log('[SaveZone] Video container:', videoContainer ? 'FOUND' : 'NOT FOUND');
    console.log('[SaveZone] Player element:', playerElement ? 'FOUND' : 'NOT FOUND');
    
    // Calculate position relative to video
    let buttonTop, buttonLeft;
    
    // Priority: video element > movie player > video container > player
    // Video element gives actual video bounds, others are container approximations
    let targetElement = videoElement;
    
    if (!targetElement && moviePlayer) {
      // Use movie player but get its inner video element if possible
      const innerVideo = moviePlayer.querySelector('video');
      if (innerVideo) {
        targetElement = innerVideo;
        console.log('[SaveZone] Using inner video from movie player');
      } else {
        targetElement = moviePlayer;
      }
    }
    
    if (!targetElement && videoContainer) {
      const innerVideo = videoContainer.querySelector('video');
      if (innerVideo) {
        targetElement = innerVideo;
        console.log('[SaveZone] Using inner video from container');
      } else {
        targetElement = videoContainer;
      }
    }
    
    if (!targetElement && playerElement) {
      targetElement = playerElement;
    }
    
    if (targetElement) {
      const rect = targetElement.getBoundingClientRect();
      const scrollY = window.scrollY || window.pageYOffset;
      console.log('[SaveZone] Target element rect - top:', rect.top, 'bottom:', rect.bottom, 'left:', rect.left, 'width:', rect.width);
      console.log('[SaveZone] ScrollY:', scrollY);
      
      // Position relative to the page (so it scrolls with the page)
      // Use rect.bottom which is the actual bottom edge of the video
      buttonTop = rect.bottom + scrollY + 8; // 8px below video, in page coordinates
      buttonLeft = rect.left + (rect.width / 2); // center horizontally
      
      console.log('[SaveZone] Calculated buttonTop from rect.bottom:', rect.bottom, '+ scrollY:', scrollY, '= buttonTop:', buttonTop);
    } else {
      console.log('[SaveZone] No video elements found, using viewport fallback');
      buttonTop = window.innerHeight * 0.4 + (window.scrollY || 0);
      buttonLeft = window.innerWidth / 2;
    }
    
    console.log('[SaveZone] Button position - top:', buttonTop, 'left:', buttonLeft);
    
    // Use absolute positioning so it scrolls with the page
    // Append to body with calculated absolute position
    document.body.appendChild(wrapper);
    
    // Apply absolute positioning so buttons scroll with the page
    wrapper.style.cssText = `
      position: absolute !important;
      top: ${buttonTop}px !important;
      left: ${buttonLeft}px !important;
      z-index: 99999999 !important;
      display: inline-flex !important;
      align-items: center !important;
      background: #1a1a1a !important;
      border-radius: 24px !important;
      padding: 6px !important;
      box-shadow: 0 4px 20px rgba(0,0,0,0.5) !important;
      visibility: visible !important;
      opacity: 1 !important;
      transform: translateX(-50%) !important;
    `;
    
    // Style toggle button
    toggleBtn.style.cssText = `
      margin-right: 6px !important;
      padding: 10px 16px !important;
      background: #2563eb !important;
      color: white !important;
      border: none !important;
      border-radius: 20px !important;
      cursor: pointer !important;
      font-weight: 600 !important;
      font-size: 14px !important;
      visibility: visible !important;
      opacity: 1 !important;
    `;
    toggleBtn.textContent = 'SZ ON/OFF';
    
    // Style download button
    downloadBtn.style.cssText = `
      padding: 10px 16px !important;
      background: #2563eb !important;
      color: white !important;
      border: none !important;
      border-radius: 20px !important;
      cursor: pointer !important;
      font-weight: 600 !important;
      font-size: 14px !important;
      visibility: visible !important;
      opacity: 1 !important;
    `;
    downloadBtn.textContent = 'Download';
    
    console.log('[SaveZone] Buttons injected with video-relative positioning');
    console.log('[SaveZone] Buttons appended to body');
    
    // Debug: Log computed styles and position
    requestAnimationFrame(() => {
      const style = window.getComputedStyle(wrapper);
      console.log('[SaveZone] Wrapper computed display:', style.display);
      console.log('[SaveZone] Wrapper computed visibility:', style.visibility);
      console.log('[SaveZone] Wrapper computed opacity:', style.opacity);
      console.log('[SaveZone] Wrapper computed position:', style.position);
      console.log('[SaveZone] Wrapper computed top:', style.top);
      console.log('[SaveZone] Wrapper computed left:', style.left);
      console.log('[SaveZone] Wrapper clientHeight:', wrapper.clientHeight);
      console.log('[SaveZone] Wrapper offsetWidth:', wrapper.offsetWidth);
      
      const btn = wrapper.querySelector('button');
      if (btn) {
        const btnStyle = window.getComputedStyle(btn);
        console.log('[SaveZone] Button computed display:', btnStyle.display);
        console.log('[SaveZone] Button computed visibility:', btnStyle.visibility);
      }
      
      // Check actual position in viewport
      const rect = wrapper.getBoundingClientRect();
      console.log('[SaveZone] Wrapper actual rect - top:', rect.top, 'left:', rect.left, 'right:', rect.right, 'bottom:', rect.bottom);
      console.log('[SaveZone] Viewport width:', window.innerWidth, 'height:', window.innerHeight);
      
      // Debug video element position
      const videoEl = document.querySelector('.html5-main-video');
      if (videoEl) {
        const vpRect = videoEl.getBoundingClientRect();
        console.log('[SaveZone] Video element actual rect - top:', vpRect.top, 'bottom:', vpRect.bottom, 'width:', vpRect.width);
      }
    });

    // Keep active label in sync
    window._updateNativeToggle = updateToggleLabel;
  }

  // Observer to handle YouTube's dynamic page updates (SPA navigation) with debounce
  let injectionTimeout = null;
  const nativeObserver = new MutationObserver(() => {
    if (injectionTimeout) clearTimeout(injectionTimeout);
    injectionTimeout = setTimeout(() => {
      if (!chrome.runtime?.id) return;
      injectNativeButtons();
    }, 1500);
  });

  nativeObserver.observe(document.body, { childList: true, subtree: true });

  // Listen for YouTube's navigation completion events (more reliable than timeouts)
  ['yt-navigate-finish', 'yt-page-data-updated', 'yt-visible-tick'].forEach(event => {
    window.addEventListener(event, () => {
      console.log('[SaveZone] YouTube event:', event);
      injectNativeButtons(0);
    });
  });

  function setIsLoading(state) {
    if (isLoading === state) return;
    isLoading = state;
    
    // Update miniplayer
    const player = document.querySelector('.yt-audio-player');
    if (player) {
      if (isLoading) player.classList.add('is-loading');
      else player.classList.remove('is-loading');
    }
    
    // Update native bar button
    if (typeof window._updateNativeToggle === 'function') {
      window._updateNativeToggle(isEnabled);
    }

    // Broadcast immediately to popup
    safeSend({
      type: 'PROGRESS_UPDATED',
      videoId: currentVideoId,
      isLoading: isLoading,
      position: audioElement && audioElement.duration ? (audioElement.currentTime / audioElement.duration) : 0,
      currentTime: audioElement ? audioElement.currentTime : 0,
      duration: audioElement ? audioElement.duration : 0
    });
  }

  // ── Audio Mode Overlay ────────────────────────────────────────────────────
  // Shows a beautiful "audio only" screen over the hidden video player
  // Supports 5 overlay styles: thumbnail, minimal, waveform, gradient, lyrics

  let currentOverlayStyle = 'thumbnail';

  const overlayStyles = {
    thumbnail: (videoId) => {
      const thumbUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      return `
        <style>
          #yt-audio-overlay {
            position: absolute;
            inset: 0;
            z-index: 50;
            overflow: hidden;
            border-radius: inherit;
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: default;
            pointer-events: none;
          }
          #yt-audio-overlay .ytao-bg {
            position: absolute;
            inset: -20px;
            background-image: url('${thumbUrl}');
            background-size: cover;
            background-position: center;
            filter: blur(18px) brightness(0.35) saturate(1.4);
            transform: scale(1.08);
          }
          #yt-audio-overlay .ytao-card {
            position: relative;
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 14px;
          }
          #yt-audio-overlay .ytao-thumb {
            width: 120px;
            height: 120px;
            border-radius: 12px;
            background-image: url('${thumbUrl}');
            background-size: cover;
            background-position: center;
            box-shadow: 0 8px 40px rgba(0,0,0,0.7);
          }
          #yt-audio-overlay .ytao-badge {
            display: flex;
            align-items: center;
            gap: 6px;
            background: rgba(255,255,255,0.08);
            backdrop-filter: blur(8px);
            border: 1px solid rgba(255,255,255,0.14);
            border-radius: 999px;
            padding: 6px 14px;
            color: rgba(255,255,255,0.85);
            font-family: 'Inter', -apple-system, sans-serif;
            font-size: 12px;
            font-weight: 500;
            letter-spacing: 0.02em;
          }
          @keyframes ytao-pulse {
            0%, 100% { opacity: 0.6; transform: scale(1); }
            50% { opacity: 1; transform: scale(1.12); }
          }
          #yt-audio-overlay .ytao-icon {
            animation: ytao-pulse 2s ease-in-out infinite;
          }
        </style>
        <div class="ytao-bg"></div>
        <div class="ytao-card">
          <div class="ytao-thumb"></div>
          <div class="ytao-badge">
            <svg class="ytao-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>
            </svg>
            Audio Only Mode
          </div>
        </div>
      `;
    },
    minimal: () => {
      return `
        <style>
          #yt-audio-overlay {
            position: absolute;
            inset: 0;
            z-index: 50;
            overflow: hidden;
            border-radius: inherit;
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: default;
            pointer-events: none;
          }
          #yt-audio-overlay .ytao-minimal-icon {
            width: 48px;
            height: 48px;
            display: flex;
            align-items: center;
            justify-content: center;
            background: rgba(255,255,255,0.1);
            border-radius: 50%;
            box-shadow: 0 0 30px rgba(255,255,255,0.2);
          }
          #yt-audio-overlay .ytao-minimal-icon svg {
            color: rgba(255,255,255,0.9);
          }
          @keyframes ytao-minimal-pulse {
            0%, 100% { opacity: 0.7; transform: scale(1); }
            50% { opacity: 1; transform: scale(1.05); }
          }
          #yt-audio-overlay .ytao-minimal-icon {
            animation: ytao-minimal-pulse 2s ease-in-out infinite;
          }
        </style>
        <div class="ytao-minimal-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>
          </svg>
        </div>
      `;
    },
    waveform: () => {
      const bars = Array(8).fill(0).map((_, i) => {
        const height = 20 + Math.floor(Math.random() * 60);
        return `<div class="ytao-bar" style="height: ${height}px; animation-delay: ${i * 0.1}s;"></div>`;
      }).join('');
      return `
        <style>
          #yt-audio-overlay {
            position: absolute;
            inset: 0;
            z-index: 50;
            overflow: hidden;
            border-radius: inherit;
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: default;
            pointer-events: none;
            background: linear-gradient(135deg, #0f0f0f 0%, #1a1a2e 50%, #16213e 100%);
          }
          #yt-audio-overlay .ytao-waveform {
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 20px 30px;
            background: rgba(255,255,255,0.05);
            border-radius: 16px;
            backdrop-filter: blur(10px);
            border: 1px solid rgba(255,255,255,0.1);
          }
          #yt-audio-overlay .ytao-bar {
            width: 6px;
            background: linear-gradient(to top, #00d4ff, #7c3aed);
            border-radius: 3px;
            animation: ytao-wave 1.2s ease-in-out infinite;
          }
          @keyframes ytao-wave {
            0%, 100% { transform: scaleY(0.4); opacity: 0.6; }
            50% { transform: scaleY(1); opacity: 1; }
          }
        </style>
        <div class="ytao-waveform">
          ${bars}
        </div>
      `;
    },
    gradient: () => {
      return `
        <style>
          #yt-audio-overlay {
            position: absolute;
            inset: 0;
            z-index: 50;
            overflow: hidden;
            border-radius: inherit;
            display: flex;
            align-items: center;
            justify-content: center;
            cursor: default;
            pointer-events: none;
            background: linear-gradient(135deg, #1a1a2e 0%, #16213e 50%, #0f3460 100%);
          }
          #yt-audio-overlay .ytao-gradient-icon {
            width: 80px;
            height: 80px;
            display: flex;
            align-items: center;
            justify-content: center;
            background: rgba(255,255,255,0.08);
            border-radius: 50%;
            box-shadow: 0 0 60px rgba(124, 58, 237, 0.3), 0 0 120px rgba(0, 212, 255, 0.2);
            border: 1px solid rgba(255,255,255,0.1);
          }
          #yt-audio-overlay .ytao-gradient-icon svg {
            color: rgba(255,255,255,0.9);
          }
          @keyframes ytao-gradient-pulse {
            0%, 100% { transform: scale(1); opacity: 0.8; }
            50% { transform: scale(1.05); opacity: 1; }
          }
          #yt-audio-overlay .ytao-gradient-icon {
            animation: ytao-gradient-pulse 3s ease-in-out infinite;
          }
        </style>
        <div class="ytao-gradient-icon">
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>
          </svg>
        </div>
      `;
    }
  };

  // ── Load Settings ────────────────────────────────────────────────────────
  console.log('[SaveZone] Script loaded, checking chrome.runtime...');
  if (!chrome.runtime?.id) {
    console.log('[SaveZone] ERROR: chrome.runtime.id not available - extension may not be enabled');
    return;
  }
  console.log('[SaveZone] Extension ID:', chrome.runtime.id);
  chrome.storage.local.get(['extensionEnabled', 'preferredSpeed', 'miniplayerOpacity', 'overlayStyle'], (result) => {
    if (!chrome.runtime?.id) return;
    const globalEnabled = result.extensionEnabled === true;
    const tabOverride = sessionStorage.getItem('ytap_enabled');
    
    if (tabOverride !== null) {
      isEnabled = (tabOverride === 'true');
    } else {
      isEnabled = globalEnabled;
    }

    if (result.preferredSpeed) {
      playbackSpeed = parseFloat(result.preferredSpeed);
      if (audioElement) audioElement.playbackRate = playbackSpeed;
    }
    // Load mini player opacity
    const savedOpacity = result.miniplayerOpacity || 1;
    if (savedOpacity < 1) {
      window._savedOpacity = savedOpacity;
    }
    // Load overlay style
    if (result.overlayStyle && overlayStyles[result.overlayStyle]) {
      currentOverlayStyle = result.overlayStyle;
    }
    isEnabledResolved = true;
    if (isEnabled) {
      restoreFocusMode();
      restoreAutoplay();
    }
    processCurrentVideo();
    injectNativeButtons();
  });

  function showAudioOverlay(videoId) {
    // Always remove existing overlay to ensure we update with new video ID details
    removeAudioOverlay();
    
    // Guard: don't show if disabled or no video ID
    if (!isEnabled || !videoId) return;

    const hqdefaultUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    
    // We need to wait for the YouTube player to actually exist before we can attach to it
    const tryShow = (retryCount = 0) => {
      // Stop retrying if state not resolved, disabled, or we navigated to a different video
      if (!isEnabledResolved || !isEnabled || videoId !== currentVideoId) return;

      const playerEl = document.querySelector('#movie_player, .html5-video-container, ytd-player');
      if (!playerEl) {
        if (retryCount < 30) { // Try for ~15 seconds
          setTimeout(() => tryShow(retryCount + 1), 500);
        }
        return;
      }

      // For thumbnail style, load the image first
      if (currentOverlayStyle === 'thumbnail') {
        const img = new Image();
        let resolved = false;
        
        const resolve = (url) => {
          if (resolved) return;
          if (!isEnabled || videoId !== currentVideoId) return;
          
          resolved = true;
          if (document.getElementById('yt-audio-overlay')) return;
          showOverlayWithStyle(videoId, currentOverlayStyle, url);
        };
        
        img.onload = () => {
          if (img.naturalWidth >= 600) {
            resolve(`https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`);
          } else {
            resolve(hqdefaultUrl);
          }
        };
        img.onerror = () => resolve(hqdefaultUrl);
        img.src = `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`;
        
        // Fallback retry
        if (retryCount < 10) {
          setTimeout(() => {
            if (isEnabled && videoId === currentVideoId && !document.getElementById('yt-audio-overlay')) {
              tryShow(retryCount + 1);
            }
          }, 1000);
        }
      } else {
        // For non-thumbnail styles, show immediately
        showOverlayWithStyle(videoId, currentOverlayStyle);
        
        // Retry logic for non-thumbnail styles too
        if (retryCount < 10) {
          setTimeout(() => {
            if (isEnabled && videoId === currentVideoId && !document.getElementById('yt-audio-overlay')) {
              tryShow(retryCount + 1);
            }
          }, 1000);
        }
      }
    };

    tryShow();
  }

  function showOverlayWithStyle(videoId, style, thumbUrl) {
    const overlay = document.createElement('div');
    overlay.id = 'yt-audio-overlay';
    
    const renderer = overlayStyles[style] || overlayStyles.thumbnail;
    overlay.innerHTML = renderer(videoId, thumbUrl);

    // Inject into the YouTube player container (not document.body)
    const playerEl = document.querySelector('#movie_player, .html5-video-container, ytd-player');
    if (playerEl) {
      // Ensure the container is position:relative so our absolute overlay works
      if (getComputedStyle(playerEl).position === 'static') {
        playerEl.style.position = 'relative';
      }
      playerEl.appendChild(overlay);
    }
  }

  function removeAudioOverlay() {
    const overlay = document.getElementById('yt-audio-overlay');
    if (overlay) overlay.remove();
  }

  function updateOverlayStyle(newStyle) {
    if (overlayStyles[newStyle]) {
      currentOverlayStyle = newStyle;
      const vid = getVideoId();
      if (vid && isEnabled) {
        showAudioOverlay(vid);
      }
    }
  }
  // ─────────────────────────────────────────────────────────────────────────

  function applyAggressiveBlock() {
    if (!document.getElementById('yt-audio-block-style')) {
      const style = document.createElement('style');
      style.id = 'yt-audio-block-style';
      style.textContent = `
        video.html5-main-video { opacity: 0 !important; pointer-events: none !important; }
        .ytp-cued-thumbnail-overlay { display: none !important; }
      `;
      document.head.appendChild(style);
    }

    // Show audio overlay on the player
    const vid = getVideoId();
    if (vid) showAudioOverlay(vid);

    // Immediate pause of any existing video
    const nativePlayer = document.querySelector('video');
    if (nativePlayer) nativePlayer.pause();

    // Apply RTL fix if enabled
    if (chrome.runtime?.id) {
      chrome.storage.local.get(['rtlTitleEnabled'], (result) => {
        if (!chrome.runtime?.id) return;
        if (result.rtlTitleEnabled !== false && !document.getElementById('yt-rtl-style')) {
          const rtlStyle = document.createElement('style');
          rtlStyle.id = 'yt-rtl-style';
          rtlStyle.textContent = `
            h1 yt-formatted-string,
            #title yt-formatted-string,
            .ytd-video-primary-info-renderer yt-formatted-string,
            yt-formatted-string.style-scope.ytd-video-primary-info-renderer,
            yt-formatted-string#text.style-scope.ytd-video-primary-info-renderer {
              unicode-bidi: plaintext !important;
              text-align: start !important;
              direction: unset !important;
            }
            #channel-name a,
            #channel-name yt-formatted-string,
            #upload-info yt-formatted-string,
            #owner yt-formatted-string {
              unicode-bidi: plaintext !important;
              text-align: start !important;
            }
          `;
          document.head.appendChild(rtlStyle);
        }
      });
    }
  }

  function removeAggressiveBlock(resumeTime = null) {
    removeAudioOverlay();
    if (resumeTime !== null && resumeTime > 0) {
      // Post-aggressive-block cleanup: this path is primarily for re-syncing
      // after a manual unblock or navigation.
      const p = safeSend({
        type: 'SEEK_NATIVE_PLAYER',
        time: resumeTime
      });
      
      const fallback = () => {
        // Fallback: direct DOM manipulation
        const style = document.getElementById('yt-audio-block-style');
        if (style) style.remove();
        const nativePlayer = document.querySelector('video');
        if (nativePlayer) {
          nativePlayer.currentTime = resumeTime;
          nativePlayer.play();
        }
      };

      if (p && typeof p.catch === 'function') {
        p.catch(fallback);
      } else {
        // Safe fallback not supported or not needed
      }
    } else {
      // No seek needed — just unblock and play
      const style = document.getElementById('yt-audio-block-style');
      if (style) style.remove();
      const nativePlayer = document.querySelector('video');
      if (nativePlayer) nativePlayer.play();

    }
  }



  // Prevent video from playing even for a second (Capture phase)
  document.addEventListener('play', (e) => {
    if (e.target.tagName !== 'VIDEO') return;
    if (e.target.closest('#yt-audio-player-container')) return; // Don't block our mini player
    
    // Block ALL video play until extension state is resolved
    if (!isEnabledResolved) {
      e.preventDefault();
      e.target.pause();
      return;
    }
    
    // Once resolved, block if extension is enabled
    if (isEnabled) {
      e.preventDefault();
      e.target.pause();
    }
  }, true);

  function getVideoId() {
    const url = new URL(window.location.href);
    if (url.pathname === '/watch') {
      return url.searchParams.get('v');
    }
    if (url.pathname.startsWith('/shorts/')) {
      const match = url.pathname.match(/\/shorts\/([a-zA-Z0-9_-]{11})/);
      if (match) return match[1];
    }
    if (url.pathname.startsWith('/embed/')) {
      const match = url.pathname.match(/\/embed\/([a-zA-Z0-9_-]{11})/);
      if (match) return match[1];
    }
    return null;
  }

  async function fetchStreamUrl(videoId, formatId = null) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000); // 30 second timeout for stream extraction

      let fetchUrl = `http://127.0.0.1:8000/stream/${videoId}`;
      if (formatId) fetchUrl += `?format_id=${formatId}`;

      console.log('[SaveZone] Fetching stream URL for:', videoId);
      const response = await fetch(fetchUrl, {
        signal: controller.signal
      });
      clearTimeout(timeout);

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        console.warn(`Server returned ${response.status}: ${text.substring(0, 100)}`);
        return null;
      }

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        console.warn(`Server returned non-JSON content type: ${contentType}`);
        return null;
      }

      const data = await response.json();
      if (!data.url) return null;

      return {
        url: data.url,
        title: data.title,
        artist: data.artist,
        duration: data.duration,
        bitrate: data.bitrate,
        formats: data.formats,
        currentFormatId: data.current_format_id
      };
    } catch (error) {
      if (error.name === 'AbortError') {
        console.warn('Stream fetch timed out (10s). Server may be slow or busy.');
      } else if (error.name === 'TypeError' && error.message.includes('JSON')) {
        console.warn('Server returned non-JSON response. Check server logs.');
      } else {
        console.warn('Failed to fetch from local yt-dlp proxy:', error.name, error.message);
      }
      console.warn('Make sure the Python server is running on port 8000!');
      return null;
    }
  }

  function formatTimeShort(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    if (h > 0) {
      return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
    return `${m}:${s.toString().padStart(2, '0')}`;
  }

  function createPlayerContainer() {
    if (playerContainer) return;

    playerContainer = document.createElement('div');
    playerContainer.id = 'yt-audio-player-container';
    playerContainer.innerHTML = `
      <style>
        #yt-audio-player-container {
          --player-opacity: 1;
          position: fixed;
          bottom: 24px;
          right: 24px;
          z-index: 999999;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
          opacity: var(--player-opacity);
        }

        .yt-audio-player {
          --ytap-bg: #192134;
          --ytap-bg-elevated: #1E293B;
          --ytap-border: rgba(255,255,255,0.06);
          --ytap-text: #F0F4FF;
          --ytap-text-secondary: #94A3B8;
          --ytap-text-muted: #64748B;
          --ytap-accent: #2563EB;
          --ytap-accent-glow: rgba(37,99,235,0.28);
          --ytap-radius: 14px;
          --ytap-ease: cubic-bezier(0.16, 1, 0.3, 1);

          background: var(--ytap-bg);
          border: 1px solid var(--ytap-border);
          border-radius: var(--ytap-radius);
          padding: 10px;
          width: 300px;
          box-shadow: 0 8px 32px rgba(0,0,0,0.5);
          color: var(--ytap-text);
          animation: ytap-slide-up 0.3s ease-out;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        @keyframes ytap-slide-up {
          from { opacity: 0; transform: translateY(12px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .yt-audio-player.is-loading {
          opacity: 0.6;
          filter: grayscale(0.5);
          pointer-events: none;
        }

        .yt-audio-player.is-loading::after {
          content: "";
          position: absolute;
          top: 50%;
          left: 50%;
          width: 20px;
          height: 20px;
          margin: -10px 0 0 -10px;
          border: 2px solid rgba(255,255,255,0.1);
          border-top-color: var(--ytap-accent);
          border-radius: 50%;
          animation: ytap-spin 0.8s linear infinite;
        }

        @keyframes ytap-spin {
          to { transform: rotate(360deg); }
        }

        .ytap-spin {
          animation: ytap-spin 0.8s linear infinite;
        }

        .ytap-track-header {
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .ytap-track-details {
          flex: 1;
          min-width: 0;
        }

        .ytap-track-title {
          font-size: 11px;
          font-weight: 600;
          line-height: 1.35;
          word-break: break-word;
          unicode-bidi: plaintext;
          text-align: start;
          margin-bottom: 4px;
        }

        .ytap-track-artist {
          font-size: 9px;
          color: var(--ytap-text-muted);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          unicode-bidi: plaintext;
          text-align: start;
        }

        .ytap-mute-btn {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 28px;
          height: 28px;
          background: transparent;
          border: none;
          color: var(--ytap-text-muted);
          border-radius: 50%;
          cursor: pointer;
          transition: all 150ms ease;
          flex-shrink: 0;
          padding: 0;
        }

        .ytap-mute-btn:hover {
          background: rgba(255,255,255,0.08);
          color: var(--ytap-text);
        }

        .ytap-transport {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 14px;
        }

        .ytap-btn {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 30px;
          height: 30px;
          background: transparent;
          border: none;
          color: var(--ytap-text-secondary);
          cursor: pointer;
          border-radius: 50%;
          transition: all 150ms var(--ytap-ease);
        }

        .ytap-btn:hover { background: rgba(255,255,255,0.08); }
        .ytap-btn:active { transform: scale(0.92); }

        .ytap-btn.play {
          width: 38px;
          height: 38px;
          background: var(--ytap-accent);
          color: white;
          box-shadow: 0 4px 16px var(--ytap-accent-glow);
        }

        .ytap-btn.play:hover {
          background: #1D4ED8;
          box-shadow: 0 6px 20px rgba(37,99,235,0.4);
        }

        .ytap-btn.play:active { transform: scale(0.95); }

        .ytap-btn svg {
          width: 18px;
          height: 18px;
          fill: none;
          stroke: currentColor;
          stroke-width: 2;
          stroke-linecap: round;
          stroke-linejoin: round;
        }

        .ytap-btn.play svg {
          width: 20px;
          height: 20px;
          fill: currentColor;
          stroke: none;
        }

        .ytap-progress-section {
          display: flex;
          flex-direction: column;
          gap: 3px;
          margin-top: 8px;
        }

        .ytap-progress-bar {
          position: relative;
          height: 4px;
          background: var(--ytap-bg-elevated);
          border-radius: 9999px;
          cursor: pointer;
          transition: height 150ms ease;
          direction: ltr;
        }

        .ytap-progress-bar:hover { height: 6px; }

        .ytap-progress-fill {
          position: absolute;
          top: 0;
          left: 0;
          height: 100%;
          background: linear-gradient(90deg, var(--ytap-accent), #3B82F6);
          border-radius: 9999px;
          width: 0%;
          transition: none;
        }

        .ytap-progress-thumb {
          position: absolute;
          top: 50%;
          right: -5px;
          width: 10px;
          height: 10px;
          background: white;
          border-radius: 50%;
          transform: translate(0, -50%) scale(0);
          transition: transform 150ms ease;
          box-shadow: 0 1px 4px rgba(0,0,0,0.3);
          pointer-events: none;
        }

        .ytap-progress-bar:hover .ytap-progress-thumb {
          transform: translate(-50%, -50%) scale(1);
        }

        .ytap-time {
          display: flex;
          justify-content: space-between;
          font-size: 9px;
          color: var(--ytap-text-muted);
          font-variant-numeric: tabular-nums;
        }

        .ytap-bottom-bar {
          display: flex;
          align-items: center;
          gap: 6px;
        }

        .ytap-volume {
          display: flex;
          align-items: center;
          gap: 4px;
          flex-shrink: 0;
        }

        .ytap-volume-icon {
          flex-shrink: 0;
          color: var(--ytap-text-muted);
        }

        .ytap-volume input[type="range"] {
          width: 72px;
          height: 3px;
          -webkit-appearance: none;
          appearance: none;
          border-radius: 9999px;
          outline: none;
          cursor: pointer;
          --vol-pct: 100%;
          background: linear-gradient(to right, var(--ytap-accent) var(--vol-pct), rgba(255,255,255,0.06) var(--vol-pct));
        }

        .ytap-volume input[type="range"]::-webkit-slider-thumb {
          -webkit-appearance: none;
          width: 10px;
          height: 10px;
          border-radius: 50%;
          background: var(--ytap-text-secondary);
          cursor: pointer;
        }

        .ytap-volume input[type="range"]::-webkit-slider-thumb:hover {
          background: white;
          transform: scale(1.2);
        }

        .ytap-volume {
          display: flex;
          align-items: center;
          gap: 4px;
          flex-shrink: 0;
        }

        .ytap-volume input[type="range"] {
          width: 72px;
          height: 3px;
          -webkit-appearance: none;
          appearance: none;
          border-radius: 9999px;
          outline: none;
          cursor: pointer;
          --vol-pct: 100%;
          background: linear-gradient(to right, var(--ytap-accent) var(--vol-pct), rgba(255,255,255,0.06) var(--vol-pct));
        }

        .ytap-volume input[type="range"]::-webkit-slider-thumb {
          -webkit-appearance: none;
          width: 10px;
          height: 10px;
          border-radius: 50%;
          background: var(--ytap-text-secondary);
          cursor: pointer;
        }

        .ytap-volume input[type="range"]::-webkit-slider-thumb:hover {
          background: white;
          transform: scale(1.2);
        }

        .ytap-track-header {
          display: flex;
          align-items: center;
          gap: 8px;
          cursor: move;
          user-select: none;
        }

        .ytap-hide {
          background: none;
          border: none;
          color: var(--ytap-text-muted);
          cursor: pointer;
          padding: 2px;
          border-radius: 50%;
          line-height: 1;
          flex-shrink: 0;
          transition: all 150ms ease;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .ytap-hide:hover {
          color: var(--ytap-text);
          background: rgba(255,255,255,0.08);
        }

        .ytap-download { display: none; } /* Moved to native bar */

        /* ── Light mode overrides ── */
        .yt-audio-player.light-mode {
          --ytap-bg: #FFFFFF;
          --ytap-bg-elevated: #EDF1FA;
          --ytap-border: rgba(0,0,0,0.08);
          --ytap-text: #0F172A;
          --ytap-text-secondary: #475569;
          --ytap-text-muted: #94A3B8;
          --ytap-accent-glow: rgba(37,99,235,0.12);
          box-shadow: 0 8px 32px rgba(0,0,0,0.12);
        }

        .yt-audio-player.light-mode .ytap-btn:hover {
          background: rgba(0,0,0,0.06);
        }

        .yt-audio-player.light-mode .ytap-mute-btn:hover {
          background: rgba(0,0,0,0.06);
          color: var(--ytap-text);
        }
      </style>
        <div class="yt-audio-player">
        <!-- Track info -->
        <div class="ytap-track-header">
          <div class="ytap-track-details">
            <div class="ytap-track-title">No track loaded</div>
            <div class="ytap-track-artist">Waiting...</div>
          </div>
          <button class="ytap-hide" id="yt-hide" title="Hide Player">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>

        <!-- Transport -->
        <div class="ytap-transport">
          <button class="ytap-btn" id="yt-rewind" aria-label="Back 10s">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>
            </svg>
          </button>
          <button class="ytap-btn play" id="yt-play" aria-label="Play/Pause">
            <svg class="icon-play" viewBox="0 0 24 24">
              <polygon points="5 3 19 12 5 21 5 3"/>
            </svg>
            <svg class="icon-pause" viewBox="0 0 24 24" style="display:none;">
              <rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>
            </svg>
          </button>
          <button class="ytap-btn" id="yt-forward" aria-label="Forward 10s">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
            </svg>
          </button>
        </div>

        <!-- Progress -->
        <div class="ytap-progress-section">
          <div class="ytap-progress-bar">
            <div class="ytap-progress-fill">
              <div class="ytap-progress-thumb"></div>
            </div>
          </div>
          <div class="ytap-time">
            <span class="ytap-time-current">0:00</span>
            <span class="ytap-time-total">0:00</span>
          </div>
        </div>

        <!-- Bottom bar: volume -->
        <div class="ytap-bottom-bar">
          <div class="ytap-volume">
            <button class="ytap-mute-btn" id="yt-mute" title="Mute / Unmute">
              <svg class="ytap-volume-on-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>
              </svg>
              <svg class="ytap-volume-off-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:none;">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
                <line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>
              </svg>
            </button>
            <input type="range" min="0" max="100" value="100" id="yt-volume" aria-label="Volume">
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(playerContainer);

    // Apply stored opacity if any
    if (window._savedOpacity && window._savedOpacity < 1) {
      playerContainer.style.setProperty('--player-opacity', window._savedOpacity);
      window._savedOpacity = null;
    }

    // Apply stored theme immediately
    if (chrome.runtime?.id) {
      chrome.storage.local.get('yt_theme', (result) => {
        if (!chrome.runtime?.id) return;
        const player = playerContainer.querySelector('.yt-audio-player');
        if (player) player.classList.toggle('light-mode', result.yt_theme === 'light');
      });
    }

    // ── Apply stored position ──
    if (chrome.runtime?.id) {
      chrome.storage.local.get('miniplayerPos', (result) => {
        if (result.miniplayerPos) {
          xOffset = result.miniplayerPos.x;
          yOffset = result.miniplayerPos.y;
          initialX = xOffset;
          initialY = yOffset;
          setTranslate(xOffset, yOffset, playerContainer);
        }
      });
    }

    attachPlayerEvents();
    
    // Initialize toggle UI to match current state
    if (typeof window._updateMiniplayerToggle === 'function') {
      window._updateMiniplayerToggle(isEnabled);
    }
    
    return playerContainer;
  }

  function updatePlayIcon(playing) {
    document.querySelectorAll('#yt-play .icon-play').forEach(el => {
      if (el) el.style.display = playing ? 'none' : 'block';
    });
    document.querySelectorAll('#yt-play .icon-pause').forEach(el => {
      if (el) el.style.display = playing ? 'block' : 'none';
    });
  }

  function attachPlayerEvents() {
    const playBtn = document.getElementById('yt-play');
    const hideBtn = document.getElementById('yt-hide');
    const progress = document.querySelector('.ytap-progress-bar');
    const volume = document.getElementById('yt-volume');
    const rewindBtn = document.getElementById('yt-rewind');
    const forwardBtn = document.getElementById('yt-forward');
    const muteBtn = document.getElementById('yt-mute');
    const volumeOnIcon = document.querySelector('.ytap-volume-on-icon');
    const volumeOffIcon = document.querySelector('.ytap-volume-off-icon');
    let prevVolume = 100;

    if (hideBtn) {
      hideBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (playerContainer) {
          playerContainer.remove();
          playerContainer = null;
        }
      });
    }

    function togglePlayback() {
      if (!audioElement) return;
      if (audioElement.paused) {
        audioElement.play();
      } else {
        audioElement.pause();
      }
    }

    if (playBtn) playBtn.addEventListener('click', togglePlayback);

    // ── Drag Logic ──
    const header = playerContainer.querySelector('.ytap-track-header');
    let isDragging = false;
    let currentX;
    let currentY;
    let initialX;
    let initialY;
    let xOffset = 0;
    let yOffset = 0;

    if (header) {
      header.addEventListener('mousedown', dragStart);
      document.addEventListener('mousemove', drag);
      document.addEventListener('mouseup', dragEnd);
    }

    function dragStart(e) {
      if (e.target.closest('button')) return; // Don't drag if clicking buttons
      initialX = e.clientX - xOffset;
      initialY = e.clientY - yOffset;
      isDragging = true;
    }

    function drag(e) {
      if (isDragging) {
        e.preventDefault();
        currentX = e.clientX - initialX;
        currentY = e.clientY - initialY;
        xOffset = currentX;
        yOffset = currentY;
        setTranslate(currentX, currentY, playerContainer);
      }
    }

    function setTranslate(xPos, yPos, el) {
      el.style.transform = `translate3d(${xPos}px, ${yPos}px, 0)`;
    }

    function dragEnd() {
      initialX = currentX;
      initialY = currentY;
      isDragging = false;
      
      // Persist position
      if (chrome.runtime?.id) {
        chrome.storage.local.set({ miniplayerPos: { x: xOffset, y: yOffset } });
      }
    }

    progress.addEventListener('click', (e) => {
      if (!audioElement || !isFinite(audioElement.duration)) return;
      const rect = progress.getBoundingClientRect();
      const pos = (e.clientX - rect.left) / rect.width;
      audioElement.currentTime = Math.max(0, Math.min(pos * audioElement.duration, audioElement.duration));
    });

    volume.addEventListener('input', (e) => {
      if (!audioElement) return;
      const val = parseInt(e.target.value);
      prevVolume = val;
      volume.style.setProperty('--vol-pct', val + '%');
      audioElement.volume = val / 100;
      // Unmute when adjusting volume
      if (audioElement.muted) {
        audioElement.muted = false;
        if (volumeOnIcon) volumeOnIcon.style.display = 'block';
        if (volumeOffIcon) volumeOffIcon.style.display = 'none';
      }
      // Sync popup slider
      safeSend({ type: 'VOLUME_SYNCED_FROM_YT', volume: val });
    });

    rewindBtn.addEventListener('click', () => {
      if (!audioElement || !isFinite(audioElement.currentTime)) return;
      audioElement.currentTime = Math.max(0, audioElement.currentTime - 10);
    });

    forwardBtn.addEventListener('click', () => {
      if (!audioElement || !isFinite(audioElement.duration) || !isFinite(audioElement.currentTime)) return;
      audioElement.currentTime = Math.min(audioElement.duration, audioElement.currentTime + 10);
    });

    if (muteBtn) {
      muteBtn.addEventListener('click', () => {
        if (!audioElement) return;
        audioElement.muted = !audioElement.muted;
        if (audioElement.muted) {
          prevVolume = Math.round(audioElement.volume * 100);
          audioElement.volume = 0;
          if (volume) {
            volume.value = 0;
            volume.style.setProperty('--vol-pct', '0%');
          }
          safeSend({ type: 'VOLUME_SYNCED_FROM_YT', volume: 0 });
        } else {
          audioElement.volume = prevVolume / 100;
          if (volume) {
            volume.value = prevVolume;
            volume.style.setProperty('--vol-pct', prevVolume + '%');
          }
          safeSend({ type: 'VOLUME_SYNCED_FROM_YT', volume: prevVolume });
        }
        if (volumeOnIcon) volumeOnIcon.style.display = audioElement.muted ? 'none' : 'block';
        if (volumeOffIcon) volumeOffIcon.style.display = audioElement.muted ? 'block' : 'none';
      });
    }
  }

  function updateMediaSession(streamData) {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: streamData.title,
        artist: streamData.artist || 'YouTube',
        artwork: [
          { src: `https://i.ytimg.com/vi/${currentVideoId}/hqdefault.jpg`, sizes: '480x360', type: 'image/jpeg' }
        ]
      });

      navigator.mediaSession.setActionHandler('play', () => {
        if (audioElement) audioElement.play();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        if (audioElement) audioElement.pause();
      });
      navigator.mediaSession.setActionHandler('seekbackward', () => {
        if (audioElement) audioElement.currentTime = Math.max(0, audioElement.currentTime - 10);
      });
      navigator.mediaSession.setActionHandler('seekforward', () => {
        if (audioElement) audioElement.currentTime = Math.min(audioElement.duration, audioElement.currentTime + 10);
      });
    }
  }

  // Set audio source and seek to startTime reliably.
  // Rejects if the audio source fails to load.
  function setAudioSourceAndSeek(audioEl, url, startTime) {
    return new Promise((resolve, reject) => {
      // Same URL already loaded — just seek
      if (audioEl.dataset.currentUrl === url && audioEl.readyState >= 2) {
        if (startTime > 0) {
          audioEl.currentTime = startTime;
          audioEl.addEventListener('seeked', () => resolve(), { once: true });
        } else {
          resolve();
        }
        return;
      }

      audioEl.src = url;
      audioEl.dataset.currentUrl = url;

      // Guard: ensure only ONE of onLoaded/onError/timeout ever takes effect.
      // Without this, the timeout's audioEl.currentTime = startTime fires 5s later
      // and snaps the audio back to the original position even after user seeks.
      let settled = false;

      const onError = () => {
        if (settled) return;
        settled = true;
        audioEl.removeEventListener('loadedmetadata', onLoaded);
        audioEl.removeEventListener('error', onError);
        reject(new Error('Audio load failed for: ' + url));
      };

      const onLoaded = () => {
        if (settled) return;
        settled = true;
        audioEl.removeEventListener('error', onError);
        audioEl.removeEventListener('loadedmetadata', onLoaded);
        if (startTime > 0) {
          audioEl.currentTime = startTime;
          audioEl.addEventListener('seeked', () => resolve(), { once: true });
        } else {
          resolve();
        }
      };

      audioEl.addEventListener('loadedmetadata', onLoaded);
      audioEl.addEventListener('error', onError);

      // Safety timeout — only acts if neither onLoaded nor onError fired
      setTimeout(() => {
        if (settled) return;
        settled = true;
        audioEl.removeEventListener('loadedmetadata', onLoaded);
        audioEl.removeEventListener('error', onError);
        if (audioEl.readyState >= 1) {
          if (startTime > 0) audioEl.currentTime = startTime;
          resolve();
        } else {
          reject(new Error('Audio load timeout for: ' + url));
        }
      }, 15000);
    });
  }

  function isAdShowing() {
    const moviePlayer = document.getElementById('movie_player');
    if (!moviePlayer) return false;
    
    // Check for actual ad overlay elements (more reliable than class names)
    const adOverlay = document.querySelector('.ad-showing, .video-ads, .ytp-ad-player-overlay, .ytp-ad-text');
    if (adOverlay) return true;
    
    // Also check class names but be more strict
    return moviePlayer.classList.contains('ad-interrupting');
  }

  // Only updates DOM — never touches playback. Caller is responsible for play/pause.
  function updatePlayerUI(trackInfo) {
    if (!playerContainer) {
      playerContainer = document.getElementById('yt-audio-player-container');
    }
    if (!playerContainer) createPlayerContainer();
    playerContainer.style.display = 'block';

    const compactTitle = document.querySelector('.ytap-track-title');
    const artistEl = document.querySelector('.ytap-track-artist');
    const durationEl = document.querySelector('.ytap-time-total');

    if (compactTitle) compactTitle.textContent = trackInfo.title;
    if (artistEl) artistEl.textContent = trackInfo.artist || 'YouTube';
    if (durationEl) {
      durationEl.textContent = formatTimeShort(trackInfo.duration);
    }
  }

  function initAudioPlayer(streamData, startTime = 0) {
    if (!streamData) return;

    // Pause native video to prevent playing both
    const nativePlayer = document.querySelector('video');
    if (nativePlayer && !nativePlayer.paused) {
      nativePlayer.pause();
    }

    if (!audioElement) {
      audioElement = new Audio();
      // Do NOT set crossOrigin — it triggers CORS preflight that many YouTube CDN nodes reject

      // Wire all events first, THEN load src (so no events are missed)
      audioElement.addEventListener('play', () => {
        lastHeartbeatTime = audioElement.currentTime;
        audioElement.playbackRate = playbackSpeed;
        updatePlayIcon(true);
        safeSend({ type: 'TOGGLE_PLAY', isPlaying: true });

      });

      audioElement.addEventListener('pause', () => {
        updatePlayIcon(false);
        safeSend({ type: 'TOGGLE_PLAY', isPlaying: false });

      });

      audioElement.addEventListener('canplay', () => setIsLoading(false));
      audioElement.addEventListener('waiting', () => setIsLoading(true));
      audioElement.addEventListener('stalled', () => setIsLoading(true));

      audioElement.addEventListener('playing', () => {
        setIsLoading(false);
        lastHeartbeatTime = audioElement.currentTime;
      });

      audioElement.addEventListener('seeking', () => {
        lastHeartbeatTime = audioElement.currentTime;
      });

      audioElement.addEventListener('seeked', () => {
        lastHeartbeatTime = audioElement.currentTime;
      });

      audioElement.addEventListener('timeupdate', () => {
        // Update mini player progress bar
        if (audioElement.duration) {
          const pct = (audioElement.currentTime / audioElement.duration) * 100;
          const fill = document.querySelector('.ytap-progress-fill');
          const thumb = document.querySelector('.ytap-progress-thumb');
          const timeCurrent = document.querySelector('.ytap-time-current');
          const timeTotal = document.querySelector('.ytap-time-total');
          if (fill) fill.style.width = pct + '%';
          if (timeCurrent) timeCurrent.textContent = formatTimeShort(audioElement.currentTime);
          if (timeTotal) timeTotal.textContent = formatTimeShort(audioElement.duration);
        }

        // Always track position regardless of isEnabled, so we can hand it off when toggling
        lastKnownAudioTime = audioElement.currentTime;
        if (!isEnabled) return;
        const delta = audioElement.currentTime - lastHeartbeatTime;

        // If it's a big jump (seeking) or negative (scrubbing back),
        // just sync up without recording bandwidth/time.
        if (delta < 0 || delta > 2) {
          lastHeartbeatTime = audioElement.currentTime;
          return;
        }

        if (delta >= 1) { // Normal playback increment
          safeSend({
            type: 'HEARTBEAT',
            seconds: Math.floor(delta),
            bitrate: streamData.bitrate
          });

          lastHeartbeatTime = audioElement.currentTime;
        }

        // Update progress bar and elapsed time
        const progressFill = document.querySelector('.ytap-progress-fill');
        const compactProgress = document.querySelector('.ytap-compact-progress');
        const currentTimeEl = document.querySelector('.ytap-time-current');
        if (progressFill && audioElement.duration) {
          progressFill.style.width = (audioElement.currentTime / audioElement.duration * 100) + '%';
        }
        if (compactProgress && audioElement.duration) {
          compactProgress.style.width = (audioElement.currentTime / audioElement.duration * 100) + '%';
        }
        if (currentTimeEl && audioElement.duration) {
          currentTimeEl.textContent = formatTimeShort(audioElement.currentTime);
        }

        // Broadcast progress to popup
        safeSend({
          type: 'PROGRESS_UPDATED',
          videoId: currentVideoId,
          currentTime: audioElement.currentTime,
          duration: audioElement.duration,
          position: audioElement.duration ? audioElement.currentTime / audioElement.duration : 0,
          isLoading: isLoading
        });

      });

      audioElement.addEventListener('ended', () => {
        updatePlayIcon(false);
      });

      audioElement.addEventListener('error', () => {
        const error = audioElement.error;
        const msg = error ? `Code ${error.code}; Message: ${error.message}` : 'Unknown error event';
        console.error('Audio element error details:', msg);

        // Error codes: 1=Aborted, 2=Network, 3=Decode, 4=SourceNotSupported (likely empty src during nav)
        // Skip recovery for code 4 (empty src) - normal during navigation
        if (isEnabled && currentVideoId && error && error.code >= 2 && error.code !== 4) {
          console.log('Attempting stream recovery for:', currentVideoId);
          const currentPos = audioElement.currentTime;

          setIsLoading(true);

          pendingResumeTime = currentPos;
          currentVideoId = null; // force reload
          setTimeout(processCurrentVideo, 1000); // Small delay before retry
        }
      });

      // Now load src and play — all listeners are already wired above
      setAudioSourceAndSeek(audioElement, streamData.url, startTime)
        .then(() => {
          setIsLoading(false);
          updatePlayerUI(streamData);
          chrome.storage.local.get(['autoplayEnabled'], (result) => {
            if (result.autoplayEnabled !== false) {
              audioElement.play().catch(e => console.log('Audio autoplay failed:', e));
            } else {
              audioElement.pause();
            }
          });
        })
        .catch(e => {
          setIsLoading(false);
          console.log('Audio source load failed:', e.message);
        });

    } else {
      // Existing element — load new URL if needed, or seek + play
      setAudioSourceAndSeek(audioElement, streamData.url, startTime)
        .then(() => {
          setIsLoading(false);
          updatePlayerUI(streamData);
          chrome.storage.local.get(['autoplayEnabled'], (result) => {
            if (result.autoplayEnabled !== false) {
              audioElement.play().catch(e => console.log('Play error:', e));
            } else {
              audioElement.pause();
            }
          });
        })
        .catch(e => {
          setIsLoading(false);
          console.log('Audio source load failed (existing):', e.message);
        });
    }

    updateMediaSession(streamData);
    updatePlayerUI(streamData);

    safeSend({
      type: 'SET_AUDIO',
      audioUrl: streamData.url,
      videoId: currentVideoId,
      title: streamData.title,
      artist: streamData.artist,
      duration: streamData.duration,
      bitrate: streamData.bitrate,
      formats: streamData.formats,
      currentFormatId: streamData.currentFormatId
    });
    
    // Register this tab as having active audio
    safeSend({
      type: 'REGISTER_AUDIO_TAB',
      videoId: currentVideoId,
      title: streamData.title
    });
  }

  async function processCurrentVideo() {
    if (!isEnabledResolved) {
      setTimeout(processCurrentVideo, 50);
      return;
    }
    if (!isEnabled) return;

    const videoId = getVideoId();
    
    // If we left the watch page, clear state and remove overlay
    if (!videoId) {
      if (currentVideoId) {
        currentVideoId = null;
        removeAggressiveBlock();
        if (playerContainer) playerContainer.style.display = 'none';
      }
      return;
    }

    if (videoId === currentVideoId) return;

    setIsLoading(true);

    if (isAdShowing()) {
      if (playerContainer) playerContainer.style.display = 'none';
      removeAggressiveBlock(); // Remove block if ad is showing
      setTimeout(processCurrentVideo, 1000);
      return;
    }

    // If we have a pending resume time (set when toggling ON), use it.
    // Otherwise read from the native video (new-page scenario).
    const nativePlayer = document.querySelector('video');
    const startTime = (pendingResumeTime > 0)
      ? pendingResumeTime
      : (nativePlayer ? nativePlayer.currentTime : 0);
    pendingResumeTime = 0; // consume it

    if (nativePlayer && !nativePlayer.paused) {
      nativePlayer.pause();
    }

    currentVideoId = videoId;
    lastHeartbeatTime = startTime;

    // Apply overlay IMMEDIATELY before fetching stream info for better UX
    applyAggressiveBlock();

    // Read quality preference
    if (!chrome.runtime?.id) {
      removeAggressiveBlock();
      return;
    }
    const prefs = await chrome.storage.local.get('preferredFormatId');
    if (!chrome.runtime?.id) {
      removeAggressiveBlock();
      return;
    }
    const formatId = prefs.preferredFormatId || null;

    setIsLoading(true);
    const streamData = await fetchStreamUrl(videoId, formatId);
    if (streamData && currentVideoId === videoId) {
      currentAudioInfo = streamData;
      initAudioPlayer(streamData, startTime);
    } else {
      // Remove aggressive block on failure and retry
      removeAggressiveBlock();
      setIsLoading(false);
      if (currentVideoId === videoId) { // Only retry if we're still on the same video
        setTimeout(() => processCurrentVideo(), 3000);
      }
    }
  }

  document.addEventListener('yt-navigate-start', () => {
    // Don't clear immediately - let processCurrentVideo detect new video first
    if (audioElement) {
      audioElement.pause();
    }
    const nativePlayer = document.querySelector('video');
    if (nativePlayer) nativePlayer.pause();

    // Force recreation on new video
    if (playerContainer) {
      playerContainer.remove();
      playerContainer = null;
    }
  });

  // Override pushState to catch all SPA navigation immediately
  const originalPushState = history.pushState;
  history.pushState = function (...args) {
    originalPushState.apply(this, args);
    setTimeout(processCurrentVideo, 100);
  };

  // Also poll for URL changes as fallback
  let lastUrl = location.href;
  const urlCheckInterval = setInterval(() => {
    if (!chrome.runtime?.id) {
      clearInterval(urlCheckInterval);
      return;
    }
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      setTimeout(processCurrentVideo, 100);
    }
  }, 500);

  window.addEventListener('yt-page-data-updated', () => {
    processCurrentVideo();
  });

  const playButton = document.querySelector('.ytp-play-button, .video-controls .play');
  if (playButton) {
    playButton.addEventListener('click', () => {
      setTimeout(processCurrentVideo, 100);
    });
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'PLAY') {
      if (audioElement && audioElement.paused) {
        audioElement.play();
      }
      sendResponse({ success: true });
      return true;
    } else if (message.type === 'PAUSE') {
      if (audioElement && !audioElement.paused) {
        audioElement.pause();
      }
      sendResponse({ success: true });
      return true;
    } else if (message.type === 'SEEK') {
      if (audioElement && isFinite(audioElement.duration) && isFinite(message.position)) {
        audioElement.currentTime = Math.max(0, Math.min(message.position * audioElement.duration, audioElement.duration));
      }
      sendResponse({ success: true });
      return true;
    } else if (message.type === 'SKIP') {
      if (audioElement && isFinite(audioElement.duration) && isFinite(audioElement.currentTime)) {
        audioElement.currentTime = Math.max(0, Math.min(audioElement.duration, audioElement.currentTime + message.delta));
      }
      sendResponse({ success: true });
      return true;
    } else if (message.type === 'VOLUME') {
      const vol = Math.max(0, Math.min(1, message.volume));
      if (audioElement) {
        audioElement.volume = vol;
        audioElement.muted = false;
      }
      // Sync to native YouTube video
      const nativePlayer = document.querySelector('video');
      if (nativePlayer) {
        nativePlayer.volume = vol;
        nativePlayer.muted = false;
      }
      // Sync mini player slider so it matches the popup
      const miniVolSlider = document.getElementById('yt-volume');
      if (miniVolSlider) {
        const pct = Math.round(vol * 100);
        miniVolSlider.value = pct;
        miniVolSlider.style.setProperty('--vol-pct', pct + '%');
      }
      const volOnIcon = document.querySelector('.ytap-volume-on-icon');
      const volOffIcon = document.querySelector('.ytap-volume-off-icon');
      const isMuted = vol === 0;
      if (volOnIcon) volOnIcon.style.display = isMuted ? 'none' : 'block';
      if (volOffIcon) volOffIcon.style.display = isMuted ? 'block' : 'none';
      sendResponse({ success: true });
      return true;
    } else if (message.type === 'SET_SPEED') {
      playbackSpeed = message.speed;
      if (audioElement) {
        audioElement.playbackRate = playbackSpeed;
      }
      sendResponse({ success: true });
      return true;
    } else if (message.type === 'SET_RTL_ENABLED') {
      const rtlStyle = document.getElementById('yt-rtl-style');
      if (message.enabled) {
        if (!rtlStyle) {
          const style = document.createElement('style');
          style.id = 'yt-rtl-style';
          style.textContent = `
            h1 yt-formatted-string,
            #title yt-formatted-string,
            .ytd-video-primary-info-renderer yt-formatted-string,
            yt-formatted-string.style-scope.ytd-video-primary-info-renderer,
            yt-formatted-string#text.style-scope.ytd-video-primary-info-renderer {
              unicode-bidi: plaintext !important;
              text-align: start !important;
              direction: unset !important;
            }
            #channel-name a,
            #channel-name yt-formatted-string,
            #upload-info yt-formatted-string,
            #owner yt-formatted-string {
              unicode-bidi: plaintext !important;
              text-align: start !important;
            }
          `;
          document.head.appendChild(style);
        }
      } else if (rtlStyle) {
        rtlStyle.remove();
      }
      sendResponse({ success: true });
      return true;
    } else if (message.type === 'SET_FOCUS_SETTING') {
      applyFocusStyles(message.key, message.enabled);
      sendResponse({ success: true });
      return true;
    } else if (message.type === 'SET_AUTOPLAY') {
      // Toggle YouTube's autoplay button
      const autoplayBtn = document.querySelector('.ytp-autonav-toggle-button');
      if (autoplayBtn) {
        // Get current state from the button's aria-label or data
        const isOn = autoplayBtn.getAttribute('aria-checked') === 'true';
        if ((message.enabled && !isOn) || (!message.enabled && isOn)) {
          autoplayBtn.click();
        }
      }
      sendResponse({ success: true });
      return true;
    } else if (message.type === 'SET_OPACITY') {
      console.log('[SET_OPACITY] Got opacity:', message.opacity);
      const playerContainer = document.getElementById('yt-audio-player-container');
      if (playerContainer) {
        playerContainer.style.setProperty('--player-opacity', message.opacity);
      } else {
        window._savedOpacity = message.opacity;
      }
      if (chrome.runtime?.id) {
        chrome.storage.local.set({ miniplayerOpacity: message.opacity });
      }
      sendResponse({ success: true });
      return true;
    } else if (message.type === 'SET_OVERLAY_STYLE') {
      updateOverlayStyle(message.style);
      sendResponse({ success: true });
      return true;
    } else if (message.type === 'CHANGE_FORMAT') {
      if (currentVideoId && isEnabled) {
        // Force refresh of the current video to grab the new format from server/storage
        const currentPos = audioElement ? audioElement.currentTime : 0;
        pendingResumeTime = currentPos;
        currentVideoId = null; // force reload detection
        processCurrentVideo();
      }
      sendResponse({ success: true });
      return true;
    } else if (message.type === 'STATE_CHANGED') {
      console.log('[CONTENT] STATE_CHANGED received:', message.enabled);
      sessionStorage.setItem('ytap_enabled', message.enabled);
      handleStateChange(message.enabled);
      if (typeof window._updateNativeToggle === 'function') window._updateNativeToggle(message.enabled);
      sendResponse({ success: true });
      return true;
    } else if (message.type === 'GET_STATUS') {
      const response = {
        audioUrl: audioElement?.src || null,
        isPlaying: !audioElement?.paused,
        title: currentAudioInfo?.title || document.querySelector('.yt-audio-player-title')?.textContent || 'YouTube Audio',
        artist: currentAudioInfo?.artist || document.querySelector('.yt-audio-player-info')?.textContent || '',
        formats: currentAudioInfo?.formats || [],
        currentFormatId: currentAudioInfo?.currentFormatId || null,
        videoId: currentVideoId,
        isLoading: isLoading,
        isEnabled: isEnabled
      };
      console.log('Sending status response to popup:', response);
      sendResponse(response);
    } else if (message.type === 'TOGGLE_PLAYER') {
      if (!isEnabled) {
        sendResponse({ success: false });
        return true;
      }
      if (playerContainer) {
        playerContainer.style.display = playerContainer.style.display === 'none' ? 'block' : 'none';
      } else {
        createPlayerContainer();
      }
      sendResponse({ success: true });
    } else if (message.type === 'GLOBAL_STATE_CHANGED') {
      const tabOverride = sessionStorage.getItem('ytap_enabled');
      // Only update if this tab doesn't have a manual override
      if (tabOverride === null) {
        console.log('[CONTENT] Global state updated, applying to tab:', message.enabled);
        if (isEnabled !== message.enabled) {
          handleStateChange(message.enabled);
        }
      }
      sendResponse({ success: true });
    }
    return true;
  });

  console.log('SaveZone extension loaded');

  // Live-sync theme with popup toggle
  if (chrome.runtime?.id) {
    chrome.storage.onChanged.addListener((changes) => {
      if (!chrome.runtime?.id) return;
      if (changes.yt_theme) {
        const isLight = changes.yt_theme.newValue === 'light';
        const player = document.querySelector('.yt-audio-player');
        if (player) player.classList.toggle('light-mode', isLight);
      }
    });
  }
})();