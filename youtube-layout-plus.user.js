// ==UserScript==
// @name         YouTube Layout Plus
// @namespace    https://qazwsx123.uk/
// @version      0.18.1
// @description  Home: collapse guide, fixed hero layout for the first 5 videos, then 4/5 col grid below, hide Shorts. Flat chip bar. Watch: hide recommendations sidebar and center the player/content, while preserving live chat on streams/replays and engagement panels. Adds topbar theme and home grid switchers.
// @author       Codex
// @match        https://www.youtube.com/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  // ============================================================================
  // 模块1: 常量定义
  // ============================================================================
  const Constants = {
    // ID 常量
    STYLE_ID: 'tm-youtube-layout-plus-style',
    STYLE_VERSION: '0.18.1',
    THEME_SWITCHER_ID: 'tm-youtube-layout-plus-theme-switcher',
    HOME_GRID_SWITCHER_ID: 'tm-youtube-layout-plus-home-grid-switcher',
    THEME_STATUS_ID: 'tm-youtube-layout-plus-theme-status',

    // CSS 类名
    Classes: {
      REPLAY_HIDE: 'tm-youtube-layout-plus-hide-replay-prompt',
      WATCH_PANEL_OPEN: 'tm-youtube-layout-plus-watch-panel-open',
      WATCH_THEATER: 'tm-youtube-layout-plus-watch-theater',
      WATCH_VERTICAL: 'tm-youtube-layout-plus-watch-vertical',
      ROUTE_TRANSITION: 'tm-youtube-layout-plus-route-transition',
      HERO_MIX: 'tm-youtube-layout-plus-hero-mix',
      PREVIEW_ON_HERO: 'tm-youtube-layout-plus-preview-on-hero',
      CARD_HOVER: 'tm-youtube-layout-plus-card-hover',
      HERO_SLOT: 'tm-youtube-layout-plus-hero-slot',
      HERO_MAIN: 'tm-youtube-layout-plus-hero-main',
      HERO_SIDE: 'tm-youtube-layout-plus-hero-side',
      HERO_PENDING: 'tm-youtube-layout-plus-hero-pending',
      AD_BLOCKED: 'tm-youtube-layout-plus-ad-blocked',
      WATCH_CHAT_OPEN: 'tm-youtube-layout-plus-watch-chat-open',
      WATCH_CHAT_COLLAPSED: 'tm-youtube-layout-plus-watch-chat-collapsed',
      GUIDE_AUTO_COLLAPSED: 'tm-youtube-layout-plus-guide-auto-collapsed',
      LAYOUT_MODES: [
        'tm-youtube-layout-plus-home',
        'tm-youtube-layout-plus-watch',
        'tm-youtube-layout-plus-watch-chat',
        'tm-youtube-layout-plus-watch-plain',
      ],
    },

    // 属性名
    LOADED_THEME_ATTR: 'data-tm-loaded-theme',

    // 存储键
    Storage: {
      THEME_MODE: 'tm-youtube-layout-plus-theme-mode',
      HOME_GRID_COLUMNS: 'tm-youtube-layout-plus-home-grid-columns',
    },

    // 主题配置
    THEME_MODES: [
      { mode: 'auto', label: 'Auto', actionName: 'yt-signal-action-toggle-dark-theme-device' },
      { mode: 'light', label: 'Light', actionName: 'yt-signal-action-toggle-dark-theme-off' },
      { mode: 'dark', label: 'Dark', actionName: 'yt-signal-action-toggle-dark-theme-on' },
    ],

    // 主题切换后 YouTube 在页面内广播的通知。ytd-app 收到后会重开整页（首页推荐随之换一批），
    // 其余组件只是更新自己的配色
    THEME_TOGGLED_ACTION: 'yt-dark-mode-toggled-action',
    THEME_TOGGLED_APP_HANDLERS: { 'yt-dark-mode-toggled-action': 'onDarkModeToggledAction' },

    // 布局配置
    Layout: {
      HOME_GRID_COLUMN_OPTIONS: [4, 5],
      HOME_GRID_TRACK_COUNT: 20,
      HOME_MAX_LAYOUT_WIDTH: 3000,
      MAX_LAYOUT_WIDTH: 1300,
      HOME_SIDE_CARDS_STACK_MEDIA: '(max-width: 1024px)',
      HOME_SIDE_CARD_THUMB_DEFAULT: 'clamp(96px, 10vw, 180px)',
      HOME_SIDE_CARD_TEXT_WIDTH_RATIO: 0.52,
      HOME_SIDE_CARD_WIDE_THUMB_CAP: 460,
      HOME_SIDE_CARD_ULTRAWIDE_THUMB_CAP: 520,
    },

    // 定时器配置
    Timing: {
      OBSERVER_APPLY_DEBOUNCE_MS: 150,
      HERO_PARTIAL_GRACE_MS: 1500,
      ROUTE_POLL_INTERVAL_MS: 3000,
      PAGE_SWAP_MAX_MS: 500,
      SWITCHER_WAIT_MAX_MS: 20000,
      WATCH_RECHECK_DELAYS: [400, 1200, 3000],
      // 换视频时标题、简介最多藏多久：正常由“数据已更新”的通知结束，这两个只是兜底
      INFO_HOLD_MAX_MS: 3000,
      INFO_HOLD_AFTER_FINISH_MS: 600,
      // 侧栏按网址判断要不要留给播放队列，最多等多久；同样正常由“数据已更新”的通知结束
      WATCH_DATA_WAIT_MAX_MS: 6000,
    },

    // 首页里这些区域的内容变化与布局无关
    HOME_IGNORED_MUTATIONS: [
      '#movie_player', '.html5-video-player', 'ytd-video-preview', 'ytd-miniplayer', 'ytd-watch-flexy',
      'ytd-popup-container', 'tp-yt-iron-dropdown',
      '#tm-youtube-layout-plus-theme-switcher', '#tm-youtube-layout-plus-home-grid-switcher',
    ].join(', '),

    // 标准封面文件名（不带 _custom_N、_live 等后缀）
    STANDARD_THUMB_PATTERN: /\/(?:maxresdefault|hq720|sddefault|hqdefault|mqdefault|default|0)\.(?:jpg|webp)(?:[?#]|$)/,

    // Cookie 位掩码
    PREF_F6_DARK_BIT: 0x400,
    PREF_F6_LIGHT_BIT: 0x80000,
  };

  // ============================================================================
  // 模块2: 状态管理
  // ============================================================================
  const State = {
    // 屏幕上当前显示的页面（home / watch / other）和它的网址。站内跳转时网址会先变、画面后换，
    // 布局以画面为准，所以单独记录，由 Router 更新
    page: null,
    currentUrl: '',

    // 本次站内跳转里，YouTube 已经发过哪些通知
    navigation: {
      dataUpdated: false,
      finished: false,
    },

    // 排队中的布局（动画帧）
    applyFrame: 0,

    // 定时器
    timers: {
      applyDelay: null,
      route: null,
      pageSwap: null,
      switcherWait: null,
      resize: null,
      infoHold: null,
      watchData: null,
      watchRechecks: [],
      themeStatusHide: null,
      guideCollapse: null,
      playerNudge: null,
      heroPartial: null,
    },

    // 观察者
    observers: {
      body: null,
      watch: null,
      watchFlexyElement: null,
      watchContainers: [],
    },

    // 布局状态
    layout: {
      lastPlayerSizingKey: '',
      lastAutoCollapsedHomeUrl: '',
      homeGuideUserExpanded: false,
      lastAutoCollapsedWatchChatKey: '',
      watchChatSeenKey: '',
      // 数据已经到齐的播放页（视频 + 播放列表）
      watchDataKey: '',
      // 当前视频的方向（来自视频资料），同一个视频只判断一次
      mainVideo: { id: '', isVertical: false },
    },

    // 主题状态
    theme: {
      currentMode: null,
      switchInFlight: false,
      pendingMode: null,
      lastRenderedMode: null,
      lastRenderedDisabled: null,
      lastPersistedMode: null,
      // 页面打开时是否为深色：YouTube 下发的样式表以它为默认主题
      pageLoadedDark: null,
    },

    // 网格状态
    grid: {
      currentColumns: 5,
      lastRenderedColumns: null,
    },

    // Hero 区
    hero: {
      // 占位的卡片，凑满时为 5 张
      slots: [],
      // 不足 5 张卡片这一状态的起始时间（0 表示没有处于该状态）
      partialSince: 0,
      fitFrame: 0,
    },

    // 首页里的广告卡片
    ads: {
      observer: null,
      seen: new WeakSet(),
    },
  };

  // ============================================================================
  // 模块3: 工具函数
  // ============================================================================
  const Utils = {
    /**
     * 延迟执行
     */
    delay(ms) {
      return new Promise(resolve => setTimeout(resolve, ms));
    },

    /**
     * 等 <html> 出现后执行（已有则立即执行）
     */
    whenRootReady(callback) {
      this.whenChildReady(document, () => document.documentElement, callback);
    },

    /**
     * 等 <body> 出现后执行（已有则立即执行）
     */
    whenBodyReady(callback) {
      this.whenChildReady(document.documentElement, () => document.body, callback);
    },

    whenChildReady(parent, getChild, callback) {
      if (getChild()) {
        callback();
        return;
      }
      const observer = new MutationObserver(() => {
        if (!getChild()) return;
        observer.disconnect();
        callback();
      });
      observer.observe(parent, { childList: true });
    },

    /**
     * 安全获取数值样式
     */
    getNumericStyle(style, property) {
      const value = parseFloat(style.getPropertyValue(property));
      return Number.isFinite(value) ? value : 0;
    },

    /**
     * 从 URL 提取视频 ID
     */
    extractVideoId(value) {
      const text = String(value || '');
      const directMatch = text.match(/(?:\/vi(?:_webp)?\/|[?&]v=)([a-zA-Z0-9_-]{11})/);
      if (directMatch) return directMatch[1];

      try {
        const url = new URL(text, location.origin);
        return url.searchParams.get('v');
      } catch {
        return null;
      }
    },

    /**
     * 从 Cookie 获取主题模式；没有存过明确选择时为 auto，只有解析失败才返回 null
     */
    getThemeModeFromCookie() {
      const prefEntries = document.cookie
        .split('; ')
        .filter(entry => entry.startsWith('PREF='));
      const lastEntry = prefEntries[prefEntries.length - 1];
      if (!lastEntry) return 'auto';

      try {
        const pref = decodeURIComponent(lastEntry.slice(5));
        const f6Match = pref.match(/(?:^|&)f6=([0-9a-fA-F]+)/);
        if (!f6Match) return 'auto';

        const f6 = parseInt(f6Match[1], 16);
        if (!Number.isFinite(f6)) return null;

        if ((f6 & Constants.PREF_F6_LIGHT_BIT) !== 0) return 'light';
        if ((f6 & Constants.PREF_F6_DARK_BIT) !== 0) return 'dark';
        // 没有 light/dark 位即为"跟随设备"（YouTube 默认值）
        return 'auto';
      } catch {
        return null;
      }
    },

    /**
     * 从文档推断主题模式
     */
    inferThemeMode() {
      return document.documentElement.hasAttribute('dark') ? 'dark' : 'light';
    },

    /**
     * 某个主题模式最终是否显示为深色
     */
    isDarkForMode(mode) {
      return mode === 'dark'
        || (mode === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    },

    /**
     * 获取观察到的主题模式
     */
    getObservedThemeMode() {
      return this.getThemeModeFromCookie() || this.inferThemeMode();
    },
  };

  // ============================================================================
  // 模块4: 存储管理
  // ============================================================================
  const Storage = {
    /**
     * 加载主题模式
     */
    loadThemeMode() {
      try {
        const mode = localStorage.getItem(Constants.Storage.THEME_MODE);
        return Constants.THEME_MODES.some(item => item.mode === mode) ? mode : null;
      } catch {
        return null;
      }
    },

    /**
     * 保存主题模式
     */
    saveThemeMode(mode) {
      if (State.theme.lastPersistedMode === mode) return;
      try {
        if (Constants.THEME_MODES.some(item => item.mode === mode)) {
          localStorage.setItem(Constants.Storage.THEME_MODE, mode);
        } else {
          localStorage.removeItem(Constants.Storage.THEME_MODE);
        }
        State.theme.lastPersistedMode = mode;
      } catch {
        // 忽略存储失败
      }
    },

    /**
     * 加载首页网格列数
     */
    loadHomeGridColumns() {
      try {
        const value = localStorage.getItem(Constants.Storage.HOME_GRID_COLUMNS);
        return this.normalizeGridColumns(value);
      } catch {
        return 5;
      }
    },

    /**
     * 保存首页网格列数
     */
    saveHomeGridColumns(columns) {
      try {
        localStorage.setItem(Constants.Storage.HOME_GRID_COLUMNS, String(this.normalizeGridColumns(columns)));
      } catch {
        // 忽略存储失败
      }
    },

    /**
     * 标准化网格列数
     */
    normalizeGridColumns(value) {
      const columns = Number(value);
      return Constants.Layout.HOME_GRID_COLUMN_OPTIONS.includes(columns) ? columns : 5;
    },
  };

  // ============================================================================
  // 模块5: DOM 查询助手
  // ============================================================================
  const DOM = {
    /**
     * 页面类型判断（以屏幕上显示的页面为准，见 State.page）
     */
    isHomePage() {
      return State.page === 'home';
    },

    isWatchPage() {
      return State.page === 'watch';
    },

    /**
     * 获取观看页面键
     */
    getWatchPageKey() {
      const videoId = new URLSearchParams(location.search).get('v');
      return videoId ? `${location.pathname}?v=${videoId}` : location.pathname;
    },

    /**
     * 获取页面元素
     */
    getApp() {
      return document.querySelector('ytd-app');
    },

    getWatchFlexy() {
      return document.querySelector('ytd-watch-flexy');
    },

    getRichGrid() {
      return document.querySelector('ytd-rich-grid-renderer');
    },

    getRichGridItems() {
      return Array.from(document.querySelectorAll('#contents.ytd-rich-grid-renderer > ytd-rich-item-renderer'));
    },

    getLogoRenderer() {
      return document.querySelector('ytd-topbar-logo-renderer');
    },

    /**
     * 提示卡片是否为“实时聊天重播”（正在直播的提示不算）
     */
    hasReplayWatchPrompt(teaserCarousel) {
      const text = teaserCarousel.textContent.replace(/\s+/g, ' ');
      if (/join the conversation to interact with the creator and others watching this live stream/i.test(text)) return false;
      return /live chat replay/i.test(text)
        || /see what others said about this video while it was live/i.test(text);
    },

    /**
     * 直播或回放的聊天框；没有聊天时返回 null
     */
    getWatchChatFrame(watchFlexy) {
      const chatFrame = watchFlexy?.querySelector('ytd-live-chat-frame');
      return chatFrame && !chatFrame.hasAttribute('hidden') ? chatFrame : null;
    },

    /**
     * 聊天是否展开。不看它是否可见：收起时侧栏整个隐藏，展开的瞬间它仍是不可见的
     */
    isWatchChatExpanded(chatFrame) {
      return !chatFrame.hasAttribute('collapsed');
    },

    /**
     * 检查互动面板。广告面板会随广告自动弹开，不算在内，否则播放器会被挤窄
     */
    hasOpenEngagementPanel(watchFlexy) {
      return !!watchFlexy?.querySelector(
        'ytd-engagement-panel-section-list-renderer[visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED"]:not([target-id="engagement-panel-ads"])'
      );
    },

    /**
     * 侧栏要不要留给播放队列。数据到齐之前，面板还是上一个页面的样子，先看网址里有没有播放列表，
     * 一打开就排在最终位置；到齐后以面板为准（有的合辑没有队列可显示）
     */
    hasPlaylistPanel(watchFlexy) {
      if (State.layout.watchDataKey !== this.getWatchDataKey()) {
        return new URLSearchParams(location.search).has('list');
      }
      return !!watchFlexy?.querySelector('ytd-playlist-panel-renderer#playlist:not([hidden])');
    },

    getWatchDataKey() {
      const params = new URLSearchParams(location.search);
      return `${params.get('v')}|${params.get('list') || ''}`;
    },

    /**
     * 检查剧院模式
     */
    isTheaterModeActive(watchFlexy) {
      return !!watchFlexy?.hasAttribute('theater');
    },

    /**
     * 检查全屏
     */
    isFullscreenActive() {
      if (document.fullscreenElement) return true;
      const flexy = this.getWatchFlexy();
      return !!(flexy && flexy.hasAttribute('fullscreen'));
    },

    /**
     * 检查是否为 Mix 卡片
     */
    isHomeHeroMixCard(item) {
      if (!item) return false;

      if (item.querySelector('yt-collection-thumbnail-view-model, .ytCollectionThumbnailViewModelHost')) {
        return true;
      }

      const titleElement = item.querySelector('#video-title, yt-formatted-string#video-title, a[title], h3');
      const title = (titleElement?.getAttribute('title') || titleElement?.innerText || titleElement?.textContent || '').trim();

      return /^mix\b/i.test(title);
    },

    /**
     * 卡片能否放进 Hero/侧边位：排除广告和被隐藏（如被广告拦截器 display:none）的卡片
     */
    isHomeHeroEligible(item) {
      if (!item || item.hidden) return false;
      if (item.querySelector('ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer, ytd-display-ad-renderer')) {
        return false;
      }
      return window.getComputedStyle(item).display !== 'none';
    },

    /**
     * 获取侧边卡片容器
     */
    getHomeSideCardShell(item) {
      return item.querySelector(
        'ytd-rich-grid-media, yt-lockup-view-model, ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer'
      ) || item.querySelector(':scope > #content') || item;
    },

    /**
     * 安全获取 iframe 文档
     */
    safeGetIframeDocument(frame) {
      try {
        return frame?.contentDocument || null;
      } catch {
        return null;
      }
    },
  };

  // ============================================================================
  // 模块6: 样式管理
  // ============================================================================
  const StyleManager = {
    sheet: null,

    /**
     * 确保样式存在。用“构造样式表”挂到文档上：<head> 还没出现时也能生效，
     * 并且始终排在 YouTube 自己的样式之后，不受它加载先后的影响
     */
    ensure() {
      if (this.sheet ? document.adoptedStyleSheets.includes(this.sheet) : document.getElementById(Constants.STYLE_ID)) return;

      try {
        if (!this.sheet) {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(this.generateCSS());
          this.sheet = sheet;
        }
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, this.sheet];
      } catch {
        // 不支持构造样式表的旧浏览器
        this.sheet = null;
        const style = document.createElement('style');
        style.id = Constants.STYLE_ID;
        style.textContent = this.generateCSS();
        (document.head || document.documentElement).appendChild(style);
      }
    },

    /**
     * 生成 CSS
     */
    generateCSS() {
      const { Classes, Layout } = Constants;
      const { HOME_MAX_LAYOUT_WIDTH, MAX_LAYOUT_WIDTH, HOME_SIDE_CARDS_STACK_MEDIA, HOME_SIDE_CARD_THUMB_DEFAULT } = Layout;
      // 正文颜色需要随主题纠正的页面
      const THEMED_TEXT_PAGES = ':is(ytd-watch-flexy, ytd-browse[page-subtype="channels"])';

      return `
        /* 首页变量 */
        html.tm-youtube-layout-plus-home {
          --tm-guide-collapsed-width: 72px;
          --tm-home-page-gutter: clamp(14px, 2.1vw, 28px);
          --tm-home-available-width: calc(100vw - var(--tm-guide-collapsed-width));
          --tm-home-layout-width: min(${HOME_MAX_LAYOUT_WIDTH}px, var(--tm-home-available-width));
          --tm-hero-mix-object-position: center 82%;
          --tm-radius: 16px;
          --tm-card-bg: #f8f9fa;
          --tm-card-border: rgba(15, 15, 15, 0.06);
          --tm-card-shadow: 0 1px 2px rgba(15, 15, 15, 0.04), 0 6px 18px rgba(15, 15, 15, 0.05);
          --tm-text-primary: #0f0f0f;
          --tm-text-secondary: rgba(15, 15, 15, 0.62);
          --tm-meta-secondary: rgba(15, 15, 15, 0.6);
          --tm-chip-bg: rgba(15, 15, 15, 0.05);
          --tm-chip-bg-hover: rgba(15, 15, 15, 0.09);
          --tm-chip-bg-active: #0f0f0f;
          --tm-chip-text: #0f0f0f;
          --tm-chip-text-active: #ffffff;
          --tm-font: 'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Display',
                     'Segoe UI', 'Helvetica Neue', Roboto, Arial, sans-serif;
        }

        /* 暗色模式变量 */
        html[dark].tm-youtube-layout-plus-home {
          --tm-card-bg: #1f1f1f;
          --tm-card-border: rgba(255, 255, 255, 0.08);
          --tm-card-shadow: 0 1px 2px rgba(0, 0, 0, 0.3), 0 6px 18px rgba(0, 0, 0, 0.18);
          --tm-text-primary: #f1f1f1;
          --tm-text-secondary: rgba(255, 255, 255, 0.72);
          --tm-meta-secondary: rgba(255, 255, 255, 0.6);
          --tm-chip-bg: rgba(255, 255, 255, 0.08);
          --tm-chip-bg-hover: rgba(255, 255, 255, 0.14);
          --tm-chip-bg-active: #ffffff;
          --tm-chip-text: rgba(255, 255, 255, 0.92);
          --tm-chip-text-active: #0f0f0f;
        }

        /* 频道页的横幅底色、@账号名和认证图标，YouTube 用页面打开时那个主题的颜色直接写进行内样式，
           原地切换主题后再进频道页不会更新（深色下横幅变成一大片白，文字看不清），这里换成当前主题的颜色。
           每组最后一个颜色来自它正在小范围试用的新配色 */
        html[${Constants.LOADED_THEME_ATTR}="light"][dark] .ytLightContainerShapeCone,
        html[${Constants.LOADED_THEME_ATTR}="dark"]:not([dark]) .ytLightContainerShapeCone {
          background: var(--yt-sys-color-baseline--base-background) !important;
        }

        html[${Constants.LOADED_THEME_ATTR}="light"][dark] [class*="ytContentMetadataViewModel"]:is([style*="color: rgb(15, 15, 15)"], [style*="color: rgb(20, 20, 22)"]),
        html[${Constants.LOADED_THEME_ATTR}="dark"]:not([dark]) [class*="ytContentMetadataViewModel"]:is([style*="color: rgb(241, 241, 241)"], [style*="color: rgb(238, 238, 240)"]) {
          color: var(--yt-sys-color-baseline--text-primary) !important;
        }

        /* 视频简介、频道页头同理：正文、链接、@频道的底色，以及简介下方列表的文字和图标。
           播放列表页的页头始终是深色卡片配白字，不能算进来 */
        html[${Constants.LOADED_THEME_ATTR}="light"][dark] ${THEMED_TEXT_PAGES} .ytAttributedStringLinkInheritColor:is([style*="color: rgb(19, 19, 19)"], [style*="color: rgb(20, 20, 22)"]),
        html[${Constants.LOADED_THEME_ATTR}="dark"]:not([dark]) ${THEMED_TEXT_PAGES} .ytAttributedStringLinkInheritColor:is([style*="color: rgb(255, 255, 255)"], [style*="color: rgb(238, 238, 240)"]) {
          color: var(--yt-sys-color-baseline--text-primary) !important;
        }

        html[${Constants.LOADED_THEME_ATTR}="light"][dark] ${THEMED_TEXT_PAGES} .ytAttributedStringLinkInheritColor:is([style*="color: rgb(6, 95, 212)"], [style*="color: rgb(59, 63, 255)"]),
        html[${Constants.LOADED_THEME_ATTR}="dark"]:not([dark]) ${THEMED_TEXT_PAGES} .ytAttributedStringLinkInheritColor[style*="color: rgb(62, 166, 255)"] {
          color: var(--yt-sys-color-baseline--call-to-action) !important;
        }

        html[${Constants.LOADED_THEME_ATTR}="light"][dark] ${THEMED_TEXT_PAGES} .ytAttributedStringHost span:is([style*="background-color: rgba(0, 0, 0, 0.05)"], [style*="background-color: rgba(29, 29, 32, 0.05)"]),
        html[${Constants.LOADED_THEME_ATTR}="dark"]:not([dark]) ${THEMED_TEXT_PAGES} .ytAttributedStringHost span[style*="background-color: rgba(255, 255, 255, 0.1)"] {
          background-color: var(--yt-sys-color-baseline--additive-background) !important;
        }

        html[${Constants.LOADED_THEME_ATTR}="light"][dark] [class*="ytListItemViewModel"][style*="color: rgb(96, 96, 96)"],
        html[${Constants.LOADED_THEME_ATTR}="dark"]:not([dark]) [class*="ytListItemViewModel"][style*="color: rgb(170, 170, 170)"] {
          color: var(--yt-sys-color-baseline--text-secondary) !important;
        }

        /* 文字稿里当前这句的时间戳，颜色在列表画出来时就定了 */
        html:is([${Constants.LOADED_THEME_ATTR}="light"][dark], [${Constants.LOADED_THEME_ATTR}="dark"]:not([dark])) .ytwTranscriptSegmentViewModelTimestampActive {
          color: var(--yt-sys-color-baseline--text-primary) !important;
        }

        /* 首页默认折叠锁：防止浏览器缩放时 YouTube 瞬间恢复完整侧栏 */
        html.${Classes.GUIDE_AUTO_COLLAPSED} tp-yt-app-drawer#guide {
          display: none !important;
        }

        html.tm-youtube-layout-plus-home.${Classes.GUIDE_AUTO_COLLAPSED} ytd-mini-guide-renderer {
          display: block !important;
          visibility: visible !important;
        }

        html.tm-youtube-layout-plus-home.${Classes.GUIDE_AUTO_COLLAPSED} ytd-feed-filter-chip-bar-renderer {
          left: var(--tm-guide-collapsed-width) !important;
          width: 100% !important;
          max-width: 100% !important;
          box-sizing: border-box !important;
        }

        html.tm-youtube-layout-plus-home.${Classes.GUIDE_AUTO_COLLAPSED} #chips-wrapper {
          left: var(--tm-guide-collapsed-width) !important;
          width: calc(100% - var(--tm-guide-collapsed-width)) !important;
          max-width: calc(100% - var(--tm-guide-collapsed-width)) !important;
        }

        html.tm-youtube-layout-plus-home.${Classes.GUIDE_AUTO_COLLAPSED} ytd-page-manager {
          margin-left: var(--tm-guide-collapsed-width) !important;
          width: calc(100% - var(--tm-guide-collapsed-width)) !important;
        }

        html.tm-youtube-layout-plus-home.${Classes.GUIDE_AUTO_COLLAPSED} ytd-two-column-browse-results-renderer {
          margin-left: 0 !important;
          width: 100% !important;
          min-width: 0 !important;
          max-width: 100% !important;
          box-sizing: border-box !important;
        }

        html.tm-youtube-layout-plus-home.${Classes.GUIDE_AUTO_COLLAPSED} ytd-rich-grid-renderer {
          width: min(100%, var(--tm-home-layout-width)) !important;
          max-width: var(--tm-home-layout-width) !important;
          min-width: 0 !important;
          margin-left: auto !important;
          margin-right: auto !important;
          box-sizing: border-box !important;
        }

        /* 网格切换器只在首页有意义；窄屏时让出搜索框空间 */
        html:not(.tm-youtube-layout-plus-home) #${Constants.HOME_GRID_SWITCHER_ID} {
          display: none !important;
        }

        @media (max-width: 800px) {
          #${Constants.THEME_SWITCHER_ID},
          #${Constants.HOME_GRID_SWITCHER_ID} {
            display: none !important;
          }
        }

        /* 隐藏重播提示 */
        .${Classes.REPLAY_HIDE} {
          display: none !important;
        }

        /* 主题切换器样式 */
        #${Constants.THEME_SWITCHER_ID} {
          position: relative;
          display: flex;
          align-items: center;
          gap: 0;
          margin-left: 12px;
          padding: 4px 6px;
          border: 1px solid var(--yt-spec-10-percent-layer, rgba(0, 0, 0, 0.1));
          border-radius: 999px;
          background: var(--yt-spec-badge-chip-background, rgba(0, 0, 0, 0.05));
        }

        #${Constants.THEME_STATUS_ID} {
          position: fixed;
          top: 72px;
          right: 24px;
          z-index: 2200;
          max-width: 320px;
          padding: 10px 14px;
          border: 1px solid rgba(190, 60, 60, 0.28);
          border-radius: 14px;
          background: rgba(126, 28, 28, 0.92);
          color: #fff;
          font: 500 13px/1.4 Roboto, Arial, sans-serif;
          box-shadow: 0 10px 24px rgba(0, 0, 0, 0.24);
          opacity: 0;
          transform: translateY(-6px);
          pointer-events: none;
          transition: opacity 160ms ease, transform 160ms ease;
        }

        #${Constants.THEME_STATUS_ID}[data-visible="true"] {
          opacity: 1;
          transform: translateY(0);
        }

        #${Constants.THEME_SWITCHER_ID} .tm-theme-switch-track {
          display: inline-flex;
          align-items: center;
          gap: 4px;
        }

        #${Constants.THEME_SWITCHER_ID} .tm-theme-switch-option {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 32px;
          min-width: 32px;
          height: 28px;
          padding: 0;
          border: 0;
          border-radius: 999px;
          background: transparent;
          color: var(--yt-spec-text-primary, #0f0f0f);
          cursor: pointer;
          font: 600 12px/1 'Inter', -apple-system, BlinkMacSystemFont, Roboto, Arial, sans-serif;
          letter-spacing: 0;
          transition: background 140ms ease, color 140ms ease, box-shadow 140ms ease;
        }

        #${Constants.THEME_SWITCHER_ID} .tm-theme-switch-option:hover {
          background: var(--yt-spec-badge-chip-background-hover, rgba(0, 0, 0, 0.08));
        }

        #${Constants.THEME_SWITCHER_ID} .tm-theme-switch-option[data-active="true"] {
          background: var(--yt-spec-brand-background-solid, rgba(15, 15, 15, 0.92));
          color: var(--yt-spec-static-brand-white, #fff);
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.18);
        }

        html[dark] #${Constants.THEME_SWITCHER_ID} {
          border-color: rgba(255, 255, 255, 0.14);
          background: rgba(255, 255, 255, 0.04);
        }

        html[dark] #${Constants.THEME_SWITCHER_ID} .tm-theme-switch-option {
          color: rgba(255, 255, 255, 0.92);
        }

        html[dark] #${Constants.THEME_SWITCHER_ID} .tm-theme-switch-option[data-active="true"] {
          background: rgba(255, 255, 255, 0.14);
          color: #fff;
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.32);
        }

        /* 两个切换器是低频操作：只压低未选中项的文字，当前选中项保持实色；
           鼠标移上或键盘聚焦时全部恢复。不能给整个容器降透明度，
           否则浅色主题下黑色的选中项会被冲成灰色，看起来像禁用。 */
        #${Constants.THEME_SWITCHER_ID} .tm-theme-switch-option:not([data-active="true"]),
        #${Constants.HOME_GRID_SWITCHER_ID} .tm-home-grid-option:not([data-active="true"]) {
          opacity: 0.55;
          transition: opacity 180ms ease, background 140ms ease, color 140ms ease;
        }

        #${Constants.THEME_SWITCHER_ID}:hover .tm-theme-switch-option,
        #${Constants.THEME_SWITCHER_ID}:focus-within .tm-theme-switch-option,
        #${Constants.HOME_GRID_SWITCHER_ID}:hover .tm-home-grid-option,
        #${Constants.HOME_GRID_SWITCHER_ID}:focus-within .tm-home-grid-option {
          opacity: 1;
        }

        /* 切换器图标 */
        #${Constants.THEME_SWITCHER_ID} .tm-switch-icon,
        #${Constants.HOME_GRID_SWITCHER_ID} .tm-switch-icon {
          display: block;
          width: 16px;
          height: 16px;
          flex: none;
          pointer-events: none;
        }

        /* 网格切换器样式 */
        #${Constants.HOME_GRID_SWITCHER_ID} {
          position: relative;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          margin-left: 8px;
          padding: 4px 6px;
          border: 1px solid var(--yt-spec-10-percent-layer, rgba(0, 0, 0, 0.1));
          border-radius: 999px;
          background: var(--yt-spec-badge-chip-background, rgba(0, 0, 0, 0.05));
        }

        #${Constants.HOME_GRID_SWITCHER_ID} .tm-home-grid-option {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 28px;
          height: 28px;
          border: 0;
          border-radius: 999px;
          background: transparent;
          color: var(--yt-spec-text-primary, #0f0f0f);
          cursor: pointer;
          font: 700 12px/1 'Inter', -apple-system, BlinkMacSystemFont, Roboto, Arial, sans-serif;
          transition: background 140ms ease, color 140ms ease, box-shadow 140ms ease;
        }

        #${Constants.HOME_GRID_SWITCHER_ID} .tm-home-grid-option:hover {
          background: var(--yt-spec-badge-chip-background-hover, rgba(0, 0, 0, 0.08));
        }

        #${Constants.HOME_GRID_SWITCHER_ID} .tm-home-grid-option[data-active="true"] {
          background: var(--yt-spec-brand-background-solid, rgba(15, 15, 15, 0.92));
          color: var(--yt-spec-static-brand-white, #fff);
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.18);
        }

        html[dark] #${Constants.HOME_GRID_SWITCHER_ID} {
          border-color: rgba(255, 255, 255, 0.14);
          background: rgba(255, 255, 255, 0.04);
        }

        html[dark] #${Constants.HOME_GRID_SWITCHER_ID} .tm-home-grid-option {
          color: rgba(255, 255, 255, 0.92);
        }

        html[dark] #${Constants.HOME_GRID_SWITCHER_ID} .tm-home-grid-option[data-active="true"] {
          background: rgba(255, 255, 255, 0.14);
          color: #fff;
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.32);
        }

        /* 剧院模式下的切换器样式 */
        html.${Classes.WATCH_THEATER} #${Constants.THEME_SWITCHER_ID},
        html.${Classes.WATCH_THEATER} #${Constants.HOME_GRID_SWITCHER_ID} {
          border-color: rgba(255, 255, 255, 0.18) !important;
          background: rgba(255, 255, 255, 0.06) !important;
        }

        html.${Classes.WATCH_THEATER} #${Constants.THEME_SWITCHER_ID} .tm-theme-switch-option,
        html.${Classes.WATCH_THEATER} #${Constants.HOME_GRID_SWITCHER_ID} .tm-home-grid-option {
          color: rgba(255, 255, 255, 0.92) !important;
        }

        html.${Classes.WATCH_THEATER} #${Constants.THEME_SWITCHER_ID} .tm-theme-switch-option:hover,
        html.${Classes.WATCH_THEATER} #${Constants.HOME_GRID_SWITCHER_ID} .tm-home-grid-option:hover {
          background: rgba(255, 255, 255, 0.1) !important;
        }

        html.${Classes.WATCH_THEATER} #${Constants.THEME_SWITCHER_ID} .tm-theme-switch-option[data-active="true"],
        html.${Classes.WATCH_THEATER} #${Constants.HOME_GRID_SWITCHER_ID} .tm-home-grid-option[data-active="true"] {
          background: rgba(255, 255, 255, 0.22) !important;
          color: #fff !important;
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.42) !important;
        }

        /* 首页芯片栏样式 */
        html.tm-youtube-layout-plus-home ytd-app[mini-guide-visible]:not([guide-persistent-and-visible]) ytd-feed-filter-chip-bar-renderer {
          left: var(--tm-guide-collapsed-width) !important;
          width: 100% !important;
          max-width: 100% !important;
          box-sizing: border-box !important;
        }

        html.tm-youtube-layout-plus-home ytd-app[mini-guide-visible]:not([guide-persistent-and-visible]) #chips-wrapper {
          left: var(--tm-guide-collapsed-width) !important;
          width: calc(100% - var(--tm-guide-collapsed-width)) !important;
          max-width: calc(100% - var(--tm-guide-collapsed-width)) !important;
        }

        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer #chips-wrapper {
          top: 66px !important;
        }

        html.tm-youtube-layout-plus-home ytd-app[mini-guide-visible]:not([guide-persistent-and-visible]) ytd-page-manager {
          margin-left: var(--tm-guide-collapsed-width) !important;
          width: calc(100% - var(--tm-guide-collapsed-width)) !important;
        }

        html.tm-youtube-layout-plus-home ytd-browse {
          width: 100% !important;
          max-width: 100% !important;
          box-sizing: border-box !important;
          overflow: visible !important;
        }

        html.tm-youtube-layout-plus-home ytd-app[mini-guide-visible]:not([guide-persistent-and-visible]) ytd-two-column-browse-results-renderer {
          margin-left: 0 !important;
          width: 100% !important;
          min-width: 0 !important;
          max-width: 100% !important;
          box-sizing: border-box !important;
        }

        html.tm-youtube-layout-plus-home ytd-app[mini-guide-visible]:not([guide-persistent-and-visible]) ytd-rich-grid-renderer {
          width: min(100%, var(--tm-home-layout-width)) !important;
          max-width: var(--tm-home-layout-width) !important;
          min-width: 0 !important;
          margin-left: auto !important;
          margin-right: auto !important;
          box-sizing: border-box !important;
        }

        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer {
          padding: 20px 24px 6px !important;
          background: transparent !important;
          width: 100% !important;
          max-width: 100% !important;
          box-sizing: border-box !important;
        }

        html.tm-youtube-layout-plus-home ytd-app[mini-guide-visible]:not([guide-persistent-and-visible]) #chips-wrapper {
          width: calc(100% - var(--tm-guide-collapsed-width)) !important;
          max-width: calc(100% - var(--tm-guide-collapsed-width)) !important;
        }

        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer #chips-wrapper,
        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer #chips {
          align-items: center !important;
        }

        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer #chips-content {
          position: static !important;
          overflow: visible !important;
          isolation: auto !important;
          padding: 0 !important;
          margin: 0 !important;
          border: 0 !important;
          border-radius: 0 !important;
          background: transparent !important;
          backdrop-filter: none !important;
          -webkit-backdrop-filter: none !important;
          box-shadow: none !important;
        }

        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer #chips-content::before,
        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer #chips-content::after {
          content: none !important;
          display: none !important;
        }

        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer yt-chip-cloud-chip-renderer {
          position: relative !important;
          margin: 0 8px 0 0 !important;
          padding: 0 !important;
        }

        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer yt-chip-cloud-chip-renderer + yt-chip-cloud-chip-renderer::before {
          display: none !important;
          content: none !important;
        }

        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer yt-chip-cloud-chip-renderer button.ytChipShapeButtonReset {
          border-radius: 999px !important;
          overflow: hidden !important;
        }

        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer yt-chip-cloud-chip-renderer .ytChipShapeChip {
          position: relative !important;
          min-height: 34px !important;
          padding: 0 14px !important;
          border: 1px solid transparent !important;
          border-radius: 999px !important;
          background: var(--tm-chip-bg) !important;
          color: var(--tm-chip-text) !important;
          font-family: var(--tm-font) !important;
          font-weight: 500 !important;
          letter-spacing: 0 !important;
          backdrop-filter: none !important;
          -webkit-backdrop-filter: none !important;
          box-shadow: none !important;
          transition: background 140ms ease, color 140ms ease !important;
        }

        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer yt-chip-cloud-chip-renderer .ytChipShapeChip > div {
          font-size: 14px !important;
          line-height: 32px !important;
        }

        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer yt-chip-cloud-chip-renderer:hover .ytChipShapeChip,
        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer yt-chip-cloud-chip-renderer button:focus-visible .ytChipShapeChip {
          background: var(--tm-chip-bg-hover) !important;
        }

        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer yt-chip-cloud-chip-renderer[selected] .ytChipShapeChip,
        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer yt-chip-cloud-chip-renderer .ytChipShapeChip.ytChipShapeActive {
          background: var(--tm-chip-bg-active) !important;
          color: var(--tm-chip-text-active) !important;
          border-color: transparent !important;
          box-shadow: none !important;
        }

        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer yt-chip-cloud-chip-renderer yt-touch-feedback-shape,
        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer yt-chip-cloud-chip-renderer .yt-spec-touch-feedback-shape__stroke,
        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer yt-chip-cloud-chip-renderer .yt-spec-touch-feedback-shape__fill {
          border-radius: 999px !important;
        }

        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer #right-arrow.ytd-feed-filter-chip-bar-renderer,
        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer #left-arrow.ytd-feed-filter-chip-bar-renderer {
          top: 0 !important;
          margin-top: 0 !important;
        }

        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer #right-arrow button,
        html.tm-youtube-layout-plus-home ytd-feed-filter-chip-bar-renderer #left-arrow button {
          border: 0 !important;
          border-radius: 999px !important;
          background: var(--tm-chip-bg) !important;
          backdrop-filter: none !important;
          -webkit-backdrop-filter: none !important;
          box-shadow: none !important;
          transform: none !important;
        }

        /* 首页网格布局 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer {
          display: grid !important;
          grid-template-columns: repeat(20, minmax(0, 1fr)) !important;
          grid-template-rows: repeat(4, minmax(0, 1fr)) !important;
          grid-auto-rows: min-content !important;
          gap: 16px !important; /* 所有卡片横竖间距一致 */
          width: min(100%, var(--tm-home-layout-width)) !important;
          max-width: var(--tm-home-layout-width) !important;
          margin: 0 auto !important;
          padding: 26px var(--tm-home-page-gutter) 40px var(--tm-home-page-gutter) !important; /* 顶部磨砂栏底边在 112px，内容区从 92px 起，留足 20px + 6px 才不会被盖住 */
          box-sizing: border-box !important;
          font-family: var(--tm-font) !important;
          align-items: stretch !important;
          min-width: 0 !important;
          overflow-x: clip !important;
        }

        html.tm-youtube-layout-plus-home ytd-rich-grid-renderer {
          --ytd-rich-grid-items-per-row: var(--tm-home-grid-items-per-row, 5) !important;
          --ytd-rich-grid-posts-per-row: var(--tm-home-grid-items-per-row, 5) !important;
          width: min(100%, var(--tm-home-layout-width)) !important;
          max-width: var(--tm-home-layout-width) !important;
          min-width: 0 !important;
          margin: -20px auto 0 !important;
          box-sizing: border-box !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer {
          width: auto !important;
          min-width: 0 !important;
          max-width: 100% !important;
          margin: 0 !important;
          padding: 0 !important;
          box-sizing: border-box !important;
        }

        html.tm-youtube-layout-plus-home ytd-rich-section-renderer:has(ytd-feed-nudge-renderer) {
          grid-column: 1 / -1 !important;
        }

        /* 列表末尾的“加载更多”占位块默认独占一行；最后一行没排满时由脚本改成刚好补满缺口的宽度 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-continuation-item-renderer {
          grid-column: span var(--tm-loading-span, 20) !important;
          min-width: 0 !important;
          align-self: stretch !important;
        }

        html.tm-youtube-layout-plus-home ytd-rich-section-renderer:not(:has(ytd-feed-nudge-renderer)),
        html.tm-youtube-layout-plus-home ytd-rich-shelf-renderer,
        html.tm-youtube-layout-plus-home ytd-reel-shelf-renderer {
          display: none !important;
        }

        /* 广告被拦截后留下的空卡片：内容只是被隐藏，或已经整个删掉（不收起会被当成大视频，把顶部压塌） */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.AD_BLOCKED}:has(ytd-ad-slot-renderer),
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:empty {
          display: none !important;
        }

        /* Hero/侧边卡片由脚本标记（跳过广告和被隐藏的卡片），视觉顺序始终排在最前 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SLOT} {
          order: -1 !important;
        }

        /* 顶部 5 张还没到齐时，先到的其它卡片（多为广告）会落进空着的小卡位置、把大视频区撑高，
           先移出网格，到齐后再显示。不能用 display: none，那会被当成已被拦截的广告 */
        html.tm-youtube-layout-plus-home.${Classes.HERO_PENDING} #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) {
          position: absolute !important;
          visibility: hidden !important;
        }

        /* 首页 Hero 布局 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} {
          grid-column: 1 / 13 !important;
          grid-row: 1 / span 4 !important;
          align-self: stretch !important;
          height: auto !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} > #content {
          height: auto !important;
          min-height: 0 !important;
          max-height: none !important;
          /* 不再做成带底色/边框/阴影的“卡片”，与下方网格统一为“缩略图 + 文字” */
          background: transparent !important;
          border: 0 !important;
          border-radius: 0 !important;
          box-shadow: none !important;
          overflow: visible !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} ytd-rich-grid-media,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} yt-lockup-view-model {
          height: auto !important;
          max-height: none !important;
          min-height: 0 !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} ytd-rich-grid-media #dismissible,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} yt-lockup-view-model > div,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} .ytLockupViewModelHost,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} .yt-lockup-view-model-wiz {
          display: grid !important;
          grid-template-columns: minmax(0, 1fr) !important;
          grid-template-rows: auto auto !important;
          gap: 10px !important;
          align-items: stretch !important;
          height: auto !important;
          min-height: 0 !important;
          max-height: none !important;
          overflow: visible !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} ytd-thumbnail,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} #thumbnail,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} yt-thumbnail-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} yt-collection-thumbnail-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} .ytCollectionThumbnailViewModelHost,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} .ytLockupViewModelContentImage,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} .yt-lockup-view-model-wiz__content-image {
          grid-column: 1 !important;
          grid-row: 1 !important;
          width: 100% !important;
          max-width: 100% !important;
          height: auto !important;
          min-height: 0 !important;
          max-height: none !important;
          aspect-ratio: 16 / 9 !important;
          margin: 0 !important;
          border-radius: var(--tm-radius) !important;
          overflow: hidden !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_MIX}).${Classes.HERO_MAIN} ytd-thumbnail a,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_MIX}).${Classes.HERO_MAIN} #thumbnail a,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_MIX}).${Classes.HERO_MAIN} ytd-thumbnail img,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_MIX}).${Classes.HERO_MAIN} #thumbnail img,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_MIX}).${Classes.HERO_MAIN} yt-thumbnail-view-model a,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_MIX}).${Classes.HERO_MAIN} yt-thumbnail-view-model img,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_MIX}).${Classes.HERO_MAIN} .ytLockupViewModelContentImage > *,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_MIX}).${Classes.HERO_MAIN} .ytLockupViewModelContentImage img,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_MIX}).${Classes.HERO_MAIN} .yt-lockup-view-model-wiz__content-image a,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_MIX}).${Classes.HERO_MAIN} .yt-lockup-view-model-wiz__content-image img {
          width: 100% !important;
          height: 100% !important;
          object-fit: cover !important;
          object-position: var(--tm-hero-mix-object-position) !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MIX}.${Classes.HERO_MAIN} ytd-thumbnail,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MIX}.${Classes.HERO_MAIN} #thumbnail,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MIX}.${Classes.HERO_MAIN} yt-thumbnail-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MIX}.${Classes.HERO_MAIN} yt-collection-thumbnail-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MIX}.${Classes.HERO_MAIN} .ytCollectionThumbnailViewModelHost,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MIX}.${Classes.HERO_MAIN} .ytLockupViewModelContentImage,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MIX}.${Classes.HERO_MAIN} .yt-lockup-view-model-wiz__content-image {
          aspect-ratio: auto !important;
          overflow: visible !important;
          border-radius: 0 !important;
          margin-top: 12px !important;
          margin-left: 0 !important;
          margin-right: 0 !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MIX}.${Classes.HERO_MAIN} yt-collection-thumbnail-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MIX}.${Classes.HERO_MAIN} .ytCollectionThumbnailViewModelHost {
          width: 100% !important;
          height: auto !important;
          max-width: none !important;
          max-height: none !important;
        }

        /* 上面那条规则给嵌套的三层（链接、合集容器、缩略图）各加了 12px 上边距，叠起来是 36px，
           而背后的叠层只需要 12px。只保留缩略图这一层的，外面两层归零 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MIX}.${Classes.HERO_MAIN} yt-collection-thumbnail-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MIX}.${Classes.HERO_MAIN} .ytCollectionThumbnailViewModelHost,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MIX}.${Classes.HERO_MAIN} .ytLockupViewModelContentImage,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MIX}.${Classes.HERO_MAIN} .yt-lockup-view-model-wiz__content-image {
          margin-top: 0 !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} #details,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} .ytLockupViewModelMetadata,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} .yt-lockup-view-model-wiz__metadata,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} yt-lockup-metadata-view-model {
          grid-column: 1 !important;
          grid-row: 2 !important;
          display: block !important;
          min-width: 0 !important;
          width: 100% !important;
          max-width: 100% !important;
          min-height: 0 !important;
          margin: 0 !important;
          padding: 2px 0 6px !important;
          background: transparent !important;
          box-sizing: border-box !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} yt-lockup-metadata-view-model {
          display: grid !important;
          grid-template-columns: auto minmax(0, 1fr) auto !important;
          grid-template-rows: auto auto !important;
          column-gap: 12px !important;
          row-gap: 2px !important;
          align-items: start !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} .ytLockupMetadataViewModelTextContainer {
          grid-column: 2 !important;
          grid-row: 1 / span 2 !important;
          min-width: 0 !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} .ytLockupMetadataViewModelAvatar {
          grid-column: 1 !important;
          grid-row: 1 / span 2 !important;
          align-self: start !important;
          margin: 0 !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} .ytLockupMetadataViewModelMenuButton {
          grid-column: 3 !important;
          grid-row: 1 / span 2 !important;
          align-self: start !important;
          margin-top: -4px !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} #details::after {
          content: none !important;
          display: none !important;
        }

        /* 侧边卡片布局 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}-1 { grid-column: 13 / 21 !important; grid-row: 1 !important; }
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}-2 { grid-column: 13 / 21 !important; grid-row: 2 !important; }
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}-3 { grid-column: 13 / 21 !important; grid-row: 3 !important; }
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}-4 { grid-column: 13 / 21 !important; grid-row: 4 !important; }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) {
          position: relative !important;
          align-self: stretch !important;
          height: 100% !important;
          min-height: 0 !important;
          padding: 0 !important;
          margin: 0 !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) > #content {
          position: absolute !important;
          /* 向外扩 6px 留给悬停高亮，内部再用 6px padding 抵回来，缩略图仍与栅格对齐 */
          top: -6px !important;
          left: -6px !important;
          right: -6px !important;
          bottom: -6px !important;
          width: calc(100% + 12px) !important;
          height: calc(100% + 12px) !important;
          min-height: 0 !important;
          margin: 0 !important;
          overflow: hidden !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-rich-grid-media,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-lockup-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-view-model-wiz,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-lockup-view-model > div,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-ad-slot-renderer,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-in-feed-ad-layout-renderer {
          height: 100% !important;
          min-height: 0 !important;
          margin: 0 !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-rich-grid-media,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-lockup-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-ad-slot-renderer,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-in-feed-ad-layout-renderer {
          background: transparent !important;
          border: 0 !important;
          border-radius: var(--tm-radius) !important;
          padding: 6px !important;
          box-shadow: none !important;
          box-sizing: border-box !important;
          overflow: hidden !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-rich-grid-media #dismissible,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytLockupViewModelHost,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-view-model-wiz,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-lockup-view-model > div,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-ad-slot-renderer #dismissible,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-in-feed-ad-layout-renderer #dismissible,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-in-feed-ad-layout-renderer > div {
          display: flex !important;
          flex-direction: row !important;
          gap: 12px !important;
          align-items: center !important;
          height: 100% !important;
          min-height: 0 !important;
          background: transparent !important;
          border: 0 !important;
          border-radius: 0 !important;
          padding: 0 !important;
          box-shadow: none !important;
          box-sizing: border-box !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-thumbnail,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) #thumbnail,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-thumbnail-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-collection-thumbnail-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytCollectionThumbnailViewModelHost,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytLockupViewModelContentImage,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-view-model-wiz__content-image,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-view-model-wiz__content,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-in-feed-ad-layout-renderer #thumbnail {
          grid-column: 1 !important;
          grid-row: 1 !important;
          width: var(--tm-side-card-thumb-width, ${HOME_SIDE_CARD_THUMB_DEFAULT}) !important;
          min-width: var(--tm-side-card-thumb-width, 96px) !important;
          max-width: var(--tm-side-card-thumb-width, 180px) !important;
          flex: 0 0 var(--tm-side-card-thumb-width, ${HOME_SIDE_CARD_THUMB_DEFAULT}) !important;
          aspect-ratio: 16 / 9 !important;
          height: auto !important;
          align-self: center !important;
          margin: 0 !important;
          border-radius: var(--tm-radius) !important;
          overflow: hidden !important;
          box-sizing: border-box !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) #avatar-link,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) #avatar,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) #avatar-container,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) #channel-thumbnail,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-channel-name yt-img-shadow,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytLockupMetadataViewModelAvatar {
          display: none !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) #details,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) #meta,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytLockupViewModelMetadata,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-view-model-wiz__metadata,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-lockup-metadata-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-in-feed-ad-layout-renderer #details,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-in-feed-ad-layout-renderer #meta {
          padding: 0 !important;
          margin: 0 !important;
          min-width: 0 !important;
          max-width: 100% !important;
          grid-column: 2 !important;
          grid-row: 1 !important;
          flex: 1 1 auto !important;
          display: flex !important;
          flex-direction: column !important;
          justify-content: center !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) #video-title,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-formatted-string#video-title,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-view-model-wiz__title,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) h3,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-view-model-wiz__title yt-core-attributed-string,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-view-model-wiz__title .yt-core-attributed-string,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-view-model-wiz__title yt-formatted-string {
          --yt-core-attributed-string-font-size: 15px !important;
          --yt-core-attributed-string-line-height: 21px !important;
          --yt-endpoint-font-size: 15px !important;
          font-family: var(--tm-font) !important;
          font-size: 15px !important;
          font-weight: 500 !important;
          line-height: 21px !important;
          letter-spacing: 0 !important;
          margin: 0 !important;
          color: var(--tm-text-primary) !important;
          display: -webkit-box !important;
          -webkit-line-clamp: 2 !important;
          -webkit-box-orient: vertical !important;
          overflow: hidden !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-channel-name #text,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-channel-name a,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) #metadata-line,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) #metadata-line span,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-metadata-view-model-wiz__text-block,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-metadata-view-model-wiz__text-block yt-core-attributed-string,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-metadata-view-model-wiz__text-block .yt-core-attributed-string,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-metadata-view-model-wiz__text-block yt-formatted-string,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-content-metadata-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-content-metadata-view-model span {
          --yt-core-attributed-string-font-size: 13px !important;
          --yt-core-attributed-string-line-height: 18px !important;
          --yt-endpoint-font-size: 13px !important;
          font-family: var(--tm-font) !important;
          font-size: 13px !important;
          line-height: 18px !important;
          color: var(--tm-meta-secondary) !important;
        }

        /* 缩略图圆角统一跟随 --tm-radius（YouTube 新版卡片自带 12px） */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) yt-thumbnail-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) yt-collection-thumbnail-view-model yt-thumbnail-view-model {
          border-radius: var(--tm-radius) !important;
        }

        /* 悬停预览播放器盖在封面上，圆角要与封面一致，否则四角会露出底下的封面：
           小卡片的封面是 --tm-radius 减 6px，大视频是 --tm-radius（由脚本按鼠标所在卡片切换） */
        html.tm-youtube-layout-plus-home ytd-video-preview .ytdVideoPreviewMediaContainer,
        html.tm-youtube-layout-plus-home ytd-video-preview #media-container {
          border-radius: calc(var(--tm-radius) - 6px) !important;
        }

        html.tm-youtube-layout-plus-home.${Classes.PREVIEW_ON_HERO} ytd-video-preview .ytdVideoPreviewMediaContainer,
        html.tm-youtube-layout-plus-home.${Classes.PREVIEW_ON_HERO} ytd-video-preview #media-container {
          border-radius: var(--tm-radius) !important;
        }

        /* Hero 位是合集时原先图片为直角，这里让图片和背后的叠层一起跟随圆角 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MIX}.${Classes.HERO_MAIN} .ytThumbnailViewModelImage,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MIX}.${Classes.HERO_MAIN} yt-collections-stack yt-thumbnail-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MIX}.${Classes.HERO_MAIN} yt-collections-stack yt-thumbnail-view-model img,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MIX}.${Classes.HERO_MAIN} [class*="ytCollectionsStackCollectionStack"] {
          border-radius: var(--tm-radius) !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MIX}.${Classes.HERO_MAIN} yt-collections-stack yt-thumbnail-view-model {
          overflow: hidden !important;
        }

        /* 悬停微动效：图片在圆角框内轻微放大，卡片本身不位移 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer .ytThumbnailViewModelImage,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer ytd-thumbnail yt-image {
          overflow: hidden !important;
          border-radius: inherit;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer .ytThumbnailViewModelImage img,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer ytd-thumbnail yt-image img {
          transition: transform 420ms cubic-bezier(0.2, 0.7, 0.2, 1), opacity 240ms ease !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:is(:hover, .${Classes.CARD_HOVER}) .ytThumbnailViewModelImage img,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:is(:hover, .${Classes.CARD_HOVER}) ytd-thumbnail yt-image img {
          transform: scale(1.03) !important;
        }

        /* 悬停约 0.2 秒后 YouTube 的预览播放器会盖上来并接管悬停状态；
           让预览画面保持同样的放大倍数，衔接时画面不会缩回去跳一下 */
        html.tm-youtube-layout-plus-home ytd-video-preview .ytdVideoPreviewPlayerContainer {
          transform: scale(1.03) !important;
        }

        @media (prefers-reduced-motion: reduce) {
          html.tm-youtube-layout-plus-home ytd-video-preview .ytdVideoPreviewPlayerContainer {
            transform: none !important;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer .ytThumbnailViewModelImage img,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer ytd-thumbnail yt-image img {
            transition: none !important;
            transform: none !important;
          }
        }

        /* 时长等缩略图角标：统一的深色胶囊。半透明毛玻璃会随封面忽深忽浅，几十张卡片放在一起显得杂乱。
           不写 background 的 !important，合集卡片内联的取色底色得以保留 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer badge-shape.ytBadgeShapeThumbnailBadge {
          padding: 2px 8px !important;
          border-radius: 999px !important;
          background-color: rgba(0, 0, 0, 0.78);
          -webkit-backdrop-filter: none !important;
          backdrop-filter: none !important;
          box-shadow: none !important;
          letter-spacing: 0.02em !important;
        }

        /* 常规网格布局 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) {
          grid-column: span var(--tm-home-grid-card-span, 4) !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) ytd-thumbnail,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) #thumbnail {
          border-radius: var(--tm-radius) !important;
          overflow: hidden !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) #video-title,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) yt-formatted-string#video-title {
          font-family: var(--tm-font) !important;
          font-weight: 500 !important;
          letter-spacing: 0 !important;
          color: var(--tm-text-primary) !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) ytd-channel-name #text,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) #metadata-line {
          font-family: var(--tm-font) !important;
          color: var(--tm-meta-secondary) !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:is(:hover, .${Classes.CARD_HOVER}),
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:focus-within {
          /* 悬停只保留高亮底色，不再上浮；z-index 让高亮压在相邻卡片之上 */
          z-index: 4 !important;
        }

        /* 悬停预览播放器：卡片的 transform/will-change/z-index 会形成层叠上下文盖住它，需要抬到卡片之上 */
        html.tm-youtube-layout-plus-home ytd-video-preview {
          z-index: 5 !important;
        }

        /* 进度条上的画面预览图连同时间需要播放器高度 ≥150px 才放得下；小卡片（如 Hero 右侧）里会被裁掉上半截，放不下时等比缩小 */
        html.tm-youtube-layout-plus-home ytd-video-preview .ytdVideoPreviewMediaContainer {
          container-type: size !important;
          container-name: tm-inline-preview !important;
        }

        @container tm-inline-preview (max-height: 150px) {
          /* 用 YouTube 自带的缩放变量把预览图按播放器高度等比缩小：(高度 - 4px) / 150px，97px 高时约 0.62；第一行是不支持 tan/atan2 时的兜底 */
          .ytPlayerStoryboardHost {
            --storyboard-scale: 0.6 !important;
            --storyboard-scale: tan(atan2(100cqh - 4px, 150px)) !important;
            /* YouTube 自己的左右限位在播放器比预览图窄时上下限会反过来（鼠标在左图在右），改由脚本按鼠标位置写入 --tm-sb-left */
            left: var(--tm-sb-left, 50%) !important;
          }

          /* 右上角静音 / 字幕按钮各 48px，两个叠起来就占满了小播放器并压住时长，缩到 60% */
          .ytInlinePlayerControlsTopRightControls {
            transform: scale(0.6) !important;
            transform-origin: top right !important;
            top: 4px !important;
            right: 4px !important;
            margin: 0 !important;
          }
        }

        /* 悬停高亮：YouTube 默认向外扩 12px，会盖住相邻卡片（行距只有 8px），收到间距以内 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer .ytLockupViewModelHost > yt-touch-feedback-shape {
          inset: -6px !important;
          margin: 0 !important;
        }

        /* YouTube 给缩略图链接留了 12px 的底部内边距（竖排时用来隔开文字），横排的小卡片里会把缩略图顶高 6px */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytLockupViewModelContentImage {
          padding: 0 !important;
        }

        /* Hero 右侧小卡片：高亮与常驻底色重合（不外扩），圆角见下方 Hero 区底色规则 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytLockupViewModelHost > yt-touch-feedback-shape {
          inset: 0 !important;
        }

        /* Hero 区（大视频 + 右侧四张小卡）常驻底色：
           底色层正好铺满栅格单元（不外扩），相邻小卡之间保留 16px 行距；
           悬停时底色加深，YouTube 自带的取色高亮再叠在上面淡入 */
        html.tm-youtube-layout-plus-home {
          --tm-tile-bg: rgba(15, 15, 15, 0.045);
          --tm-tile-bg-hover: rgba(15, 15, 15, 0.085);
          --tm-tile-ring: rgba(15, 15, 15, 0.1);
          --tm-tile-ring-hover: rgba(15, 15, 15, 0.2);
        }

        html[dark].tm-youtube-layout-plus-home {
          --tm-tile-bg: rgba(255, 255, 255, 0.06);
          --tm-tile-bg-hover: rgba(255, 255, 255, 0.11);
          --tm-tile-ring: rgba(255, 255, 255, 0.1);
          --tm-tile-ring-hover: rgba(255, 255, 255, 0.22);
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SLOT} .ytLockupViewModelHost {
          isolation: isolate !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SLOT} .ytLockupViewModelHost::before {
          content: '' !important;
          position: absolute !important;
          inset: 0 !important;
          z-index: -1 !important;
          border-radius: var(--tm-radius) !important;
          background: var(--tm-tile-bg) !important;
          pointer-events: none !important;
          transition: background-color 240ms ease !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SLOT}:is(:hover, .${Classes.CARD_HOVER}) .ytLockupViewModelHost::before,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SLOT}:focus-within .ytLockupViewModelHost::before {
          background: var(--tm-tile-bg-hover) !important;
        }

        /* 高亮层与底色层重合，不再外扩 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SLOT} .ytLockupViewModelHost > yt-touch-feedback-shape {
          inset: 0 !important;
          border-radius: var(--tm-radius) !important;
          overflow: hidden !important;
        }

        /* YouTube 的悬停高亮默认从 0.9 倍放大到 1 倍（从中间向外扩），
           这里去掉缩放，只保留颜色淡入淡出 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer yt-touch-feedback-shape .ytSpecTouchFeedbackShapeHoverEffect,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer yt-touch-feedback-shape .ytSpecTouchFeedbackShapeStroke {
          transform: none !important;
          transition: opacity 240ms ease !important;
        }

        /* 大视频的文字区原先贴着左右边，有了底色后往里收一点 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} .ytLockupViewModelMetadata {
          padding-left: 14px !important;
          padding-right: 8px !important;
          padding-bottom: 12px !important;
        }

        /* 小卡内容与底色块之间留 6px 空隙：
           卡片盒子本身外扩 6px、原有 6px 内边距正好抵回栅格单元；这里把内边距加到 12px，
           内容区就比栅格单元（也就是底色块）四周各小 6px。缩略图宽度由脚本按可用高度重新计算。
           底色层和高亮层挂在内容区上，所以反向外扩 6px 回到栅格单元 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-rich-grid-media,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-lockup-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-ad-slot-renderer,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-in-feed-ad-layout-renderer {
          padding: 12px !important;
        }

        /* YouTube 新版首页去掉了 #content 这层容器，卡片直接放在栅格单元里，没有外扩的 6px，
           内边距也就只需要 6px；仍用 12px 的话底色块会比栅格单元四周各小一圈，与大视频对不齐 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) > ytd-rich-grid-media,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) > yt-lockup-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) > ytd-ad-slot-renderer {
          padding: 6px !important;
        }

        /* 同样因为少了 #content（它原本是绝对定位），小卡内容会参与计算行高：缩略图按行高放大后又反过来撑住行高，
           窗口变窄或大视频变矮时缩不回去。这里让卡片脱离文档流，行高只由大视频决定；单栏堆叠时不需要 */
        @media not all and ${HOME_SIDE_CARDS_STACK_MEDIA} {
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) > ytd-rich-grid-media,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) > yt-lockup-view-model,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) > ytd-ad-slot-renderer {
            position: absolute !important;
            inset: 0 !important;
            width: 100% !important;
          }
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytLockupViewModelHost::before,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytLockupViewModelHost > yt-touch-feedback-shape {
          inset: -6px !important;
        }

        /* 缩略图离底色块边缘 6px，圆角相应减 6px，内外两道圆弧才是同心的 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytLockupViewModelContentImage,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-thumbnail-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-collection-thumbnail-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-thumbnail,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) #thumbnail {
          border-radius: calc(var(--tm-radius) - 6px) !important;
        }

        /* ===== 整齐化：布局不变，统一外边框、间距、字号、小字对齐和按钮显隐 ===== */

        /* 外边框：所有卡片（大视频、右侧小卡、下方网格）同一圈 1px 描边，悬停时稍亮。
           画在栅格单元外侧，不占位置，也不会被封面盖住 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer {
          border-radius: var(--tm-radius) !important;
          box-shadow: 0 0 0 1px var(--tm-tile-ring) !important;
          transition: box-shadow 240ms ease, background-color 240ms ease !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:is(:hover, .${Classes.CARD_HOVER}),
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:focus-within {
          box-shadow: 0 0 0 1px var(--tm-tile-ring-hover) !important;
        }

        /* 网格卡片与顶部区用同样的底色；底色画在栅格单元上，同一行的卡片总是等高 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) {
          align-items: stretch !important;
          background-color: var(--tm-tile-bg) !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}):is(:hover, .${Classes.CARD_HOVER}),
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}):focus-within {
          background-color: var(--tm-tile-bg-hover) !important;
        }

        /* 内容离边框 6px，与右侧小卡一致；底部多留一点，文字不贴边 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) > :is(yt-lockup-view-model, ytd-rich-grid-media, ytd-ad-slot-renderer, #content) {
          flex: 1 1 auto !important;
          align-items: stretch !important;
          width: 100% !important;
          min-width: 0 !important;
          padding: 6px 6px 12px !important;
          box-sizing: border-box !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) .ytLockupViewModelMetadata {
          padding: 0 4px !important;
          box-sizing: border-box !important;
        }

        /* 悬停高亮正好铺满边框以内；内容较短的卡片也撑到与同行一样高，高亮才不会只盖住上半截 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) .ytLockupViewModelHost {
          flex: 1 0 auto !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) .ytLockupViewModelHost > yt-touch-feedback-shape {
          inset: -6px -6px -12px !important;
          border-radius: var(--tm-radius) !important;
          overflow: hidden !important;
        }

        /* 封面离边框 6px，圆角相应减 6px，内外两道圆弧同心 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) :is(yt-thumbnail-view-model, yt-collection-thumbnail-view-model, ytd-thumbnail, #thumbnail) {
          border-radius: calc(var(--tm-radius) - 6px) !important;
        }

        /* 标题只有两级：大视频 19px，其余一律 15px */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer .ytLockupMetadataViewModelHeadingReset {
          margin: 0 !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer .ytLockupMetadataViewModelTitle,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer .ytLockupMetadataViewModelTitle > span {
          font-family: var(--tm-font) !important;
          font-size: 15px !important;
          line-height: 21px !important;
          font-weight: 500 !important;
          letter-spacing: 0 !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} .ytLockupMetadataViewModelTitle,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} .ytLockupMetadataViewModelTitle > span {
          font-size: 19px !important;
          line-height: 26px !important;
          font-weight: 600 !important;
        }

        /* YouTube 把标题高度限制在 44px（按 22px 行高的两行算），大视频字号调大后要放宽，否则第二行会被切掉下半截 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} .ytLockupMetadataViewModelTitle {
          max-height: 52px !important;
        }

        /* 频道、播放量、时间：统一 13px，排成一行；放不下时只截断频道名，播放量和时间保持完整 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer .ytContentMetadataViewModelMetadataRow {
          flex-wrap: nowrap !important;
          overflow: hidden !important;
          color: var(--tm-meta-secondary) !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer .ytContentMetadataViewModelMetadataRow .ytContentMetadataViewModelMetadataText,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer .ytContentMetadataViewModelMetadataRow .ytContentMetadataViewModelMetadataText :is(span, a) {
          font-family: var(--tm-font) !important;
          font-size: 13px !important;
          line-height: 18px !important;
          color: var(--tm-meta-secondary) !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer .ytContentMetadataViewModelMetadataRow > * {
          flex-shrink: 0 !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer .ytContentMetadataViewModelMetadataRow > .ytContentMetadataViewModelMetadataText:not(.ytContentMetadataViewModelDelimiter ~ .ytContentMetadataViewModelMetadataText) {
          flex: 0 1 auto !important;
          min-width: 0 !important;
          overflow: hidden !important;
          text-overflow: ellipsis !important;
          white-space: nowrap !important;
        }

        /* 联名视频有两个频道名：先收缩第二个，再收缩第一个 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer .ytContentMetadataViewModelMetadataRow > .ytContentMetadataViewModelMetadataText ~ .ytContentMetadataViewModelMetadataText:not(.ytContentMetadataViewModelDelimiter ~ .ytContentMetadataViewModelMetadataText) {
          flex-shrink: 1000 !important;
        }

        /* 联名视频的两个认证勾会占掉频道名仅有的空间，窄卡片上省去；大视频空间充足，保留 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_MAIN}) .ytContentMetadataViewModelMetadataRow:has(> .ytContentMetadataViewModelMetadataText ~ .ytContentMetadataViewModelMetadataText:not(.ytContentMetadataViewModelDelimiter ~ .ytContentMetadataViewModelMetadataText)) > .ytContentMetadataViewModelIcon {
          display: none !important;
        }

        /* 卡片较窄时（窗口不够宽又选了 5 列）一行放不下，硬挤会把频道名截得只剩几个字，
           于是所有卡片一致改成两行：频道名一行，播放量和时间一行。断行靠把第一个分隔符撑满整行。
           有些账号的页面本来就把播放量和时间放在第二个 MetadataRow 里，所以只处理第一行，否则播放量和时间会被拆开 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) {
          container: tm-home-card / inline-size !important;
        }

        @container tm-home-card (max-width: 263px) {
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) .ytContentMetadataViewModelMetadataRow {
            flex-wrap: wrap !important;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) .ytContentMetadataViewModelMetadataRow:not(.ytContentMetadataViewModelMetadataRow ~ .ytContentMetadataViewModelMetadataRow) > .ytContentMetadataViewModelMetadataText:first-child ~ .ytContentMetadataViewModelDelimiter:not(.ytContentMetadataViewModelDelimiter ~ .ytContentMetadataViewModelDelimiter) {
            flex: 0 0 100% !important;
            height: 0 !important; /* 只用来断行；有些账号的分隔符里带“•”，不能让它单独占一行 */
            margin: 0 !important;
            overflow: hidden !important;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) .ytContentMetadataViewModelMetadataRow:not(.ytContentMetadataViewModelMetadataRow ~ .ytContentMetadataViewModelMetadataRow) > .ytContentMetadataViewModelMetadataText:not(.ytContentMetadataViewModelDelimiter ~ .ytContentMetadataViewModelMetadataText) {
            max-width: calc(100% - 20px) !important;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) .ytContentMetadataViewModelMetadataRow:not(.ytContentMetadataViewModelMetadataRow ~ .ytContentMetadataViewModelMetadataRow):has(> .ytContentMetadataViewModelMetadataText ~ .ytContentMetadataViewModelMetadataText:not(.ytContentMetadataViewModelDelimiter ~ .ytContentMetadataViewModelMetadataText)) > .ytContentMetadataViewModelMetadataText:not(.ytContentMetadataViewModelDelimiter ~ .ytContentMetadataViewModelMetadataText) {
            max-width: 46% !important; /* 联名视频：两个频道名各占一半 */
          }
        }

        /* 卡片更窄时，省掉播放量前的小三角和文字区两侧的留白，保证“播放量 + 时间”仍在一行 */
        @container tm-home-card (max-width: 199px) {
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) .ytContentMetadataViewModelLeadingIcon {
            display: none !important;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) .ytLockupViewModelMetadata {
            padding: 0 !important;
          }
        }

        /* 右侧小卡并排时最窄约 350px，高度只放得下一行小字，不能像网格卡片那样折成两行；
           省掉播放量前的小三角，把位置让给频道名。实测 1030px 宽、播放量和时间都较长时，频道名仍有约 65–80px，时间完整 */
        @media (min-width: 1025px) and (max-width: 1120px) {
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytContentMetadataViewModelLeadingIcon {
            display: none !important;
          }
        }

        /* 右侧小卡的高度由大视频决定，窗口较窄时放不下“两行标题 + 小字 + 自动配音标签”，会上下各切掉一截；
           按小卡的实际高度省去标签：小字一行的卡片需要 94px，两行的需要 112px */
        @media not all and ${HOME_SIDE_CARDS_STACK_MEDIA} {
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) {
            container: tm-side-card / size !important;
          }
        }

        @container tm-side-card (max-height: 93px) {
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytContentMetadataViewModelMetadataRow:has(badge-shape) {
            display: none !important;
          }
        }

        @container tm-side-card (max-height: 111px) {
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytContentMetadataViewModelMetadataRow ~ .ytContentMetadataViewModelMetadataRow ~ .ytContentMetadataViewModelMetadataRow:has(badge-shape) {
            display: none !important;
          }
        }

        /* 自动配音等标签与上一行小字同一颜色和粗细，不抢标题 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer yt-lockup-metadata-view-model badge-shape {
          color: var(--tm-meta-secondary) !important;
          font-weight: 400 !important;
        }

        /* 头像占位统一 36px：多人头像只有 32px，会让标题起点偏左；直播中的红圈有 44px，缩到接近普通头像 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer .ytLockupMetadataViewModelAvatar {
          min-width: 36px !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer .ytLockupMetadataViewModelAvatar .ytSpecAvatarShapeLiveRing {
          transform: scale(0.86) !important;
        }

        /* 三点菜单平时隐藏，鼠标移上卡片或键盘聚焦时出现；触屏没有悬停，保持常显 */
        @media (hover: hover) {
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer .ytLockupMetadataViewModelMenuButton {
            opacity: 0;
            transition: opacity 160ms ease;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:is(:hover, .${Classes.CARD_HOVER}) .ytLockupMetadataViewModelMenuButton,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:focus-within .ytLockupMetadataViewModelMenuButton {
            opacity: 1;
          }
        }

        /* 广告等卡片悬停时 YouTube 会画一圈外扩 10px 的描边（outline-offset），同样会压到上下相邻的卡片 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}).ytd-rich-item-renderer-highlight-border {
          outline-offset: 4px !important;
          border-radius: var(--tm-radius) !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SLOT}.ytd-rich-item-renderer-highlight-border {
          outline: none !important;
        }

        /* 广告卡片底部的操作按钮行（Watch / Learn more 等）会把整行撑高 52px，隐藏后与普通卡片等高；点缩略图或标题仍可打开广告 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer ytd-ad-slot-renderer lockup-attachments-view-model,
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer ytd-ad-slot-renderer ad-button-group-view-model {
          display: none !important;
        }

        /* 图片类广告的描述默认两行，比普通卡片高出约 20px，压成一行 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer ytd-ad-slot-renderer .ytwFeedAdMetadataViewModelHostTextsStyleStandardDescription {
          display: -webkit-box !important;
          -webkit-line-clamp: 1 !important;
          -webkit-box-orient: vertical !important;
          overflow: hidden !important;
        }

        /* 往下滚动加载新视频：占位卡与真正的卡片同尺寸、同位置，只补满一行，内容到了原地换上。
           除了封面图淡入，没有别的动画。YouTube 的占位块有新旧两种结构，这里都照顾到 */
        html.tm-youtube-layout-plus-home {
          --tm-skeleton-bg: rgba(15, 15, 15, 0.07);
        }

        html[dark].tm-youtube-layout-plus-home {
          --tm-skeleton-bg: rgba(255, 255, 255, 0.08);
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-continuation-item-renderer :is(.ytdGhostGridRendererGhostGrid, .ytdGhostGridViewModelHost) {
          display: grid !important;
          grid-template-columns: repeat(var(--tm-loading-span, 20), minmax(0, 1fr)) !important;
          grid-template-rows: minmax(min-content, 1fr) !important;
          grid-auto-rows: 0 !important; /* 第一行之后的占位卡高度归零并被裁掉，不留落单的 */
          gap: 0 16px !important;
          width: 100% !important;
          max-width: none !important;
          margin: 0 !important;
          overflow: clip !important;
        }

        /* 与同一行的卡片等高 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-continuation-item-renderer > #ghost-cards {
          flex: 1 1 auto !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-continuation-item-renderer > #ghost-cards :is(ytd-ghost-grid-renderer, .ytdGhostGridRendererGhostGrid, .ytdGhostGridViewModelHost) {
          height: 100% !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-continuation-item-renderer :is(.ytdGhostGridRendererGhostCard, .ytdGhostGridViewModelGhostCardLayout) {
          grid-column: span var(--tm-home-grid-card-span, 4) !important;
          width: auto !important;
          min-width: 0 !important;
          max-width: none !important;
          margin: 0 !important;
          padding: 6px 6px 12px !important;
          box-sizing: border-box !important;
          border-radius: var(--tm-radius) !important;
          background: var(--tm-tile-bg) !important;
          box-shadow: inset 0 0 0 1px var(--tm-tile-ring) !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-continuation-item-renderer :is(.ytdGhostGridRendererSkeletonBgColor, .ytGhostGridViewModelGhostColor) {
          background: var(--tm-skeleton-bg) !important;
          animation: none !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-continuation-item-renderer .ytGhostGridViewModelGhostColor::after {
          display: none !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-continuation-item-renderer :is(.ytdGhostGridRendererRichThumbnail, .ytGhostGridViewModelThumbnail) {
          border-radius: calc(var(--tm-radius) - 6px) !important;
        }

        /* 文字区与真正的卡片等高：两行标题 42px + 两行信息 38px */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-continuation-item-renderer :is(.ytdGhostGridRendererDetails, .ytGhostGridViewModelDetails) {
          height: 80px !important;
          margin: 12px 4px 0 !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-continuation-item-renderer :is(.ytdGhostGridRendererChannelAvatar, .ytGhostGridViewModelChannelAvatar) {
          flex: 0 0 auto !important;
          margin: 0 8px 0 0 !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-continuation-item-renderer :is(.ytdGhostGridRendererTextShell, .ytGhostGridViewModelTextShell) {
          height: 12px !important;
          margin: 4px 0 8px !important;
          padding: 0 !important;
          border-radius: 6px !important;
        }

        /* 已经有占位卡，不再另外转圈 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-continuation-item-renderer > #ghost-cards:not([hidden]):not(:empty) ~ tp-yt-paper-spinner {
          display: none !important;
        }

        /* 封面和头像加载完之前显示同色底块，图片到了再淡入；底块等淡入结束才撤掉，中间不会闪一下。
           用过渡而不是动画：从播放页返回首页时，已经加载好的图片不会重新淡入 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer :is(.ytThumbnailViewModelImage, .ytSpecAvatarShapeHost div:has(> img.ytCoreImageHost)) {
          transition: background-color 0s linear 240ms;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer :is(.ytThumbnailViewModelImage, .ytSpecAvatarShapeHost div):has(> img.ytCoreImageHost:not(.ytCoreImageLoaded)) {
          background-color: var(--tm-skeleton-bg);
          transition: none;
        }

        /* 图片广告的模糊底图，加载前原本是一块黑 */
        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer .ytwTopLandscapeImageLayoutViewModelHostImageHoverOverlayContainerBackgroundImage {
          background-color: var(--tm-skeleton-bg) !important;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer .ytSpecAvatarShapeHost div:has(> img.ytCoreImageHost) {
          border-radius: 50%;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer img.ytCoreImageHost {
          transition: opacity 240ms ease;
        }

        html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer img.ytCoreImageHost:not(.ytCoreImageLoaded) {
          opacity: 0;
        }

        @media (prefers-reduced-motion: reduce) {
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer img.ytCoreImageHost {
            transition: none;
          }
        }

        /* 响应式布局 */
        @media ${HOME_SIDE_CARDS_STACK_MEDIA} {
          html.tm-youtube-layout-plus-home ytd-app[mini-guide-visible]:not([guide-persistent-and-visible]) ytd-rich-grid-renderer,
          html.tm-youtube-layout-plus-home ytd-app[mini-guide-visible]:not([guide-persistent-and-visible]) #contents.ytd-rich-grid-renderer {
            width: min(100%, var(--tm-home-available-width)) !important;
            max-width: var(--tm-home-available-width) !important;
            min-width: 0 !important;
            box-sizing: border-box !important;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer {
            grid-template-rows: auto !important;
            align-items: start !important;
            width: 100% !important;
            min-width: 0 !important;
            max-width: 100% !important;
            overflow-x: clip !important;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN} {
            grid-column: 1 / 21 !important;
            grid-row: auto !important;
            align-self: start !important;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}-1,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}-2,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}-3,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}-4 {
            grid-column: 1 / 21 !important;
            grid-row: auto !important;
            align-self: start !important;
            height: auto !important;
            width: 100% !important;
            min-width: 0 !important;
            max-width: 100% !important;
            overflow: hidden !important;
            box-sizing: border-box !important;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) > #content {
            position: relative !important;
            /* 单栏堆叠时只在左右各外扩 6px（留给悬停高亮），缩略图左缘仍与上方大图对齐 */
            top: 0 !important;
            left: -6px !important;
            right: auto !important;
            bottom: auto !important;
            width: calc(100% + 12px) !important;
            min-width: 0 !important;
            max-width: none !important;
            height: auto !important;
            overflow: hidden !important;
            box-sizing: border-box !important;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) {
            overflow: visible !important;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-rich-grid-media,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-lockup-view-model,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-view-model-wiz,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-lockup-view-model > div,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-ad-slot-renderer,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-in-feed-ad-layout-renderer {
            width: 100% !important;
            min-width: 0 !important;
            max-width: 100% !important;
            height: auto !important;
            box-sizing: border-box !important;
            overflow: hidden !important;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-rich-grid-media #dismissible,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytLockupViewModelHost,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-view-model-wiz,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-lockup-view-model > div,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-ad-slot-renderer #dismissible,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-in-feed-ad-layout-renderer #dismissible,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-in-feed-ad-layout-renderer > div {
            width: 100% !important;
            min-width: 0 !important;
            max-width: 100% !important;
            height: auto !important;
            overflow: hidden !important;
            box-sizing: border-box !important;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-thumbnail,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) #thumbnail,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-thumbnail-view-model,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-collection-thumbnail-view-model,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytCollectionThumbnailViewModelHost,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytLockupViewModelContentImage,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-view-model-wiz__content-image,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-view-model-wiz__content,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-in-feed-ad-layout-renderer #thumbnail {
            width: clamp(128px, 22vw, 220px) !important;
            min-width: 0 !important;
            max-width: 220px !important;
            flex: 0 0 clamp(128px, 22vw, 220px) !important;
            box-sizing: border-box !important;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) #details,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) #meta,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytLockupViewModelMetadata,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-view-model-wiz__metadata,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-lockup-metadata-view-model,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-in-feed-ad-layout-renderer #details,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-in-feed-ad-layout-renderer #meta,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytLockupMetadataViewModelTextContainer,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-metadata-view-model-wiz__text-block,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-content-metadata-view-model {
            min-width: 0 !important;
            max-width: 100% !important;
            overflow: hidden !important;
            box-sizing: border-box !important;
          }

          /* 单栏堆叠时栅格改成了顶端对齐，下方网格的卡片仍要同行等高 */
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) {
            align-self: stretch !important;
          }

          /* 底色和高亮比内容框外扩 6px，内容框不能裁剪，否则小卡底色比大视频窄一圈，圆角也变成直角 */
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytLockupViewModelHost {
            overflow: visible !important;
          }
        }

        @media (max-width: 760px) {
          html.tm-youtube-layout-plus-home {
            --tm-home-page-gutter: 14px;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer {
            padding: 26px var(--tm-home-page-gutter) 32px var(--tm-home-page-gutter) !important;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_MAIN},
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}-1,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}-2,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}-3,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}-4,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer:not(.${Classes.HERO_SLOT}) {
            grid-column: 1 / 21 !important;
            grid-row: auto !important;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-continuation-item-renderer :is(.ytdGhostGridRendererGhostCard, .ytdGhostGridViewModelGhostCardLayout) {
            grid-column: 1 / 21 !important;
          }

          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-thumbnail,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) #thumbnail,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-thumbnail-view-model,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) yt-collection-thumbnail-view-model,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytCollectionThumbnailViewModelHost,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .ytLockupViewModelContentImage,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-view-model-wiz__content-image,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) .yt-lockup-view-model-wiz__content,
          html.tm-youtube-layout-plus-home #contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Classes.HERO_SIDE}:not(.${Classes.HERO_MAIN}) ytd-in-feed-ad-layout-renderer #thumbnail {
            width: clamp(108px, 34vw, 160px) !important;
            flex: 0 0 clamp(108px, 34vw, 160px) !important;
          }
        }

        /* 观看页面变量 */
        html.tm-youtube-layout-plus-watch {
          --tm-watch-edge-gutter: clamp(16px, 2.4vw, 40px);
          --tm-watch-content-width: clamp(320px, calc(100vw - var(--tm-watch-edge-gutter) - var(--tm-watch-edge-gutter)), ${MAX_LAYOUT_WIDTH}px);
          --tm-watch-vertical-content-width: min(760px, var(--tm-watch-content-width));
          --tm-watch-vertical-player-width: min(460px, var(--tm-watch-content-width));
        }

        html.tm-youtube-layout-plus-watch,
        html.tm-youtube-layout-plus-watch body {
          overflow-x: hidden !important;
          overscroll-behavior-x: none !important;
          max-width: 100% !important;
        }

        /* 真正滚动的是 html。加载途中 YouTube 会让 body 也带上滚动条，占掉 15px，画面会左右晃一下 */
        html.tm-youtube-layout-plus-watch body {
          scrollbar-width: none !important;
        }

        /* 横向溢出只在最外层（html/body、ytd-app、ytd-watch-flexy）裁掉，用 clip 而不是 hidden，
           避免浏览器把 overflow-y 算成 auto 而多出内部滚动条。
           #columns / #primary / #primary-inner 不能裁切：氛围模式的光晕画在播放器后面并向四周扩散，
           在这几层裁切会把光晕切成一个矩形——视频圆角后面露出直角、视频下方出现一条明暗分界线。 */
        html.tm-youtube-layout-plus-watch ytd-app,
        html.tm-youtube-layout-plus-watch ytd-watch-flexy {
          overflow-x: hidden !important;
          overflow-x: clip !important;
          overflow-y: visible !important;
          overscroll-behavior-x: none !important;
          max-width: 100% !important;
        }

        /* 标题、评论还没加载时页面不足一屏，滚动条会先消失再出现，带着画面左右移动几像素 */
        html.tm-youtube-layout-plus-watch ytd-watch-flexy:not([fullscreen]) {
          min-height: 100vh !important;
        }

        html.tm-youtube-layout-plus-watch ytd-watch-flexy #columns,
        html.tm-youtube-layout-plus-watch ytd-watch-flexy #primary,
        html.tm-youtube-layout-plus-watch ytd-watch-flexy #primary-inner,
        html.tm-youtube-layout-plus-watch ytd-watch-flexy #below {
          overflow: visible !important;
          overscroll-behavior-x: none !important;
          max-width: 100% !important;
        }

        html.tm-youtube-layout-plus-watch ytd-watch-flexy[fullscreen],
        html.tm-youtube-layout-plus-watch ytd-watch-flexy[fullscreen] #columns,
        html.tm-youtube-layout-plus-watch ytd-watch-flexy[fullscreen] #primary,
        html.tm-youtube-layout-plus-watch ytd-watch-flexy[fullscreen] #primary-inner {
          overflow-x: visible !important;
          max-width: none !important;
        }

        /* 隐藏推荐视频；播放列表的队列也在侧栏里，不能一起藏 */
        html:is(.tm-youtube-layout-plus-watch-plain, .tm-youtube-layout-plus-watch-chat)
          ytd-watch-flexy #related,
        html:is(.tm-youtube-layout-plus-watch-plain, .tm-youtube-layout-plus-watch-chat)
          ytd-watch-next-secondary-results-renderer,
        html:is(.tm-youtube-layout-plus-watch-plain, .tm-youtube-layout-plus-watch-chat)
          ytd-radio-renderer,
        html:is(.tm-youtube-layout-plus-watch-plain, .tm-youtube-layout-plus-watch-chat)
          ytd-compact-radio-renderer {
          display: none !important;
        }

        /* 广告面板会随广告自动弹开，不让它占用侧栏 */
        html.tm-youtube-layout-plus-watch ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"] {
          display: none !important;
        }

        /* 播放页没有左侧小导航栏；从别的页面进来时 YouTube 要稍后才收掉它和给它留的边距 */
        html.tm-youtube-layout-plus-watch ytd-mini-guide-renderer,
        html.${Classes.ROUTE_TRANSITION} tp-yt-app-drawer#guide {
          display: none !important;
        }

        html.tm-youtube-layout-plus-watch ytd-page-manager {
          margin-left: 0 !important;
          width: 100% !important;
        }

        html.${Classes.ROUTE_TRANSITION} ytd-watch-flexy :is(
          ytd-watch-metadata,
          #above-the-fold,
          #bottom-row,
          #below,
          #comments,
          #teaser-carousel,
          ytd-comments,
          ytd-comment-thread-renderer
        ) {
          visibility: hidden !important;
          pointer-events: none !important;
        }

        html:is(.tm-youtube-layout-plus-watch-plain, .tm-youtube-layout-plus-watch-chat-collapsed):not(.${Classes.WATCH_PANEL_OPEN})
          ytd-watch-flexy:not([fullscreen]) :is(#secondary, #secondary-inner) {
          display: none !important;
        }

        html:is(.tm-youtube-layout-plus-watch-plain, .tm-youtube-layout-plus-watch-chat-collapsed):not(.${Classes.WATCH_PANEL_OPEN})
          ytd-watch-flexy:not([fullscreen]) #primary {
          max-width: none !important;
          width: var(--tm-watch-content-width) !important;
          margin-left: auto !important;
          margin-right: auto !important;
          box-sizing: border-box !important;
        }

        html:is(.tm-youtube-layout-plus-watch-plain, .tm-youtube-layout-plus-watch-chat-collapsed):not(.${Classes.WATCH_PANEL_OPEN})
          ytd-watch-flexy:not([fullscreen]) #columns {
          display: block !important;
          width: 100% !important;
          max-width: 100% !important;
          margin-left: 0 !important;
          margin-right: 0 !important;
        }

        html:is(.tm-youtube-layout-plus-watch-plain, .tm-youtube-layout-plus-watch-chat-collapsed):not(.${Classes.WATCH_PANEL_OPEN})
          ytd-watch-flexy:not([fullscreen]) :is(#primary-inner, #above-the-fold, #below, ytd-watch-metadata, #comments) {
          width: var(--tm-watch-content-width) !important;
          max-width: var(--tm-watch-content-width) !important;
          min-width: 0 !important;
          margin-left: auto !important;
          margin-right: auto !important;
          box-sizing: border-box !important;
        }

        html:is(.tm-youtube-layout-plus-watch-plain, .tm-youtube-layout-plus-watch-chat-collapsed):not(.${Classes.WATCH_PANEL_OPEN})
          ytd-watch-flexy:not([fullscreen]) :is(#player-theater-container, #player-full-bleed-container, #player-container-outer) {
          width: var(--tm-watch-content-width) !important;
          max-width: var(--tm-watch-content-width) !important;
          min-width: 0 !important;
          margin-left: auto !important;
          margin-right: auto !important;
          box-sizing: border-box !important;
        }

        html:is(.tm-youtube-layout-plus-watch-plain, .tm-youtube-layout-plus-watch-chat-collapsed):not(.${Classes.WATCH_PANEL_OPEN})
          ytd-watch-flexy:not([fullscreen]) :is(#player-container-inner, #player-container, #player, #player-api, #movie_player, .html5-video-player) {
          width: 100% !important;
          max-width: 100% !important;
          min-width: 0 !important;
          margin-left: 0 !important;
          margin-right: 0 !important;
          box-sizing: border-box !important;
        }

        /* 竖屏视频布局 */
        html.${Classes.WATCH_VERTICAL}:is(.tm-youtube-layout-plus-watch-plain, .tm-youtube-layout-plus-watch-chat-collapsed):not(.${Classes.WATCH_PANEL_OPEN})
          ytd-watch-flexy:not([fullscreen]) :is(#primary, #primary-inner, #above-the-fold, #below, ytd-watch-metadata, #comments) {
          width: var(--tm-watch-vertical-content-width) !important;
          max-width: var(--tm-watch-vertical-content-width) !important;
          margin-left: auto !important;
          margin-right: auto !important;
        }

        html.${Classes.WATCH_VERTICAL}:is(.tm-youtube-layout-plus-watch-plain, .tm-youtube-layout-plus-watch-chat-collapsed):not(.${Classes.WATCH_PANEL_OPEN})
          ytd-watch-flexy:not([fullscreen]) :is(#player-theater-container, #player-full-bleed-container, #player-container-outer) {
          width: var(--tm-watch-vertical-player-width) !important;
          max-width: var(--tm-watch-vertical-player-width) !important;
          min-width: 0 !important;
          margin-left: auto !important;
          margin-right: auto !important;
        }

        /* 加载时的占位画面（骨架屏）：按最终布局摆放，真正的内容出现时不会整体挪位 */
        html.tm-youtube-layout-plus-watch #player.skeleton:not(.theater) {
          width: var(--tm-watch-content-width) !important;
          max-width: none !important;
          margin: 56px auto 0 !important;
          padding: 12px 0 0 !important;
          box-sizing: border-box !important;
        }

        html.tm-youtube-layout-plus-watch #player.skeleton:not(.theater) #player-wrap {
          width: 100% !important;
          max-width: none !important;
          margin: 0 !important;
          padding: 0 !important;
        }

        html.tm-youtube-layout-plus-watch #player.skeleton:not(.theater) :is(#player-api, #player-placeholder) {
          width: 100% !important;
          max-width: none !important;
          height: auto !important;
          aspect-ratio: 16 / 9 !important;
        }

        html.tm-youtube-layout-plus-watch #watch-page-skeleton:not(.theater) {
          width: var(--tm-watch-content-width) !important;
          max-width: none !important;
          /* 撑出滚动条，正文出现时不会因为多出滚动条而左移 */
          min-height: 100vh !important;
          padding: 0 !important;
        }

        html.tm-youtube-layout-plus-watch #watch-page-skeleton:not(.theater) #info-container {
          width: 100% !important;
        }

        /* 打开播放列表时右侧留给队列，宽度与 YouTube 的侧栏一致（窗口不足 1000px 时它改为单栏） */
        @media (min-width: 1000px) {
          html.tm-youtube-layout-plus-watch.${Classes.WATCH_PANEL_OPEN} :is(#player.skeleton, #watch-page-skeleton):not(.theater) {
            width: calc(100% - 48px - max(320px, 27.5% - 4px)) !important;
            margin-left: 16px !important;
            margin-right: auto !important;
          }
        }

        html.tm-youtube-layout-plus-watch #watch-page-skeleton #related {
          display: none !important;
        }

        html.tm-youtube-layout-plus-home.${Classes.GUIDE_AUTO_COLLAPSED} #home-page-skeleton #guide-skeleton {
          width: var(--tm-guide-collapsed-width) !important;
        }

        html.tm-youtube-layout-plus-home #home-page-skeleton #home-chips {
          height: 62px !important;
          border-color: transparent !important;
          box-sizing: border-box !important;
        }

        html.tm-youtube-layout-plus-home #home-page-skeleton #home-container-media {
          display: grid !important;
          grid-template-columns: repeat(20, minmax(0, 1fr)) !important;
          gap: 16px !important;
          width: min(100%, var(--tm-home-layout-width)) !important;
          max-width: var(--tm-home-layout-width) !important;
          margin: 0 auto !important;
          padding: 0 var(--tm-home-page-gutter) !important;
          box-sizing: border-box !important;
        }

        html.tm-youtube-layout-plus-home #home-page-skeleton .rich-grid-media-skeleton {
          grid-column: span var(--tm-home-grid-card-span, 4) !important;
          width: auto !important;
          max-width: none !important;
          margin: 0 !important;
        }

        html.tm-youtube-layout-plus-home #home-page-skeleton .rich-thumbnail,
        html.tm-youtube-layout-plus-home #home-page-skeleton .rich-thumbnail::before {
          border-radius: var(--tm-radius) !important;
        }

        html.tm-youtube-layout-plus-home #home-page-skeleton .rich-grid-media-skeleton:first-child {
          grid-column: 1 / 13 !important;
          grid-row: 1 / span 4 !important;
        }

        html.tm-youtube-layout-plus-home #home-page-skeleton .rich-grid-media-skeleton:nth-child(-n + 5) .video-details {
          padding-bottom: 12px !important;
        }

        html.tm-youtube-layout-plus-home #home-page-skeleton .rich-grid-media-skeleton:nth-child(n + 2):nth-child(-n + 5) {
          grid-column: 13 / 21 !important;
        }

        html.tm-youtube-layout-plus-home #home-page-skeleton .rich-grid-media-skeleton:nth-child(n + 2):nth-child(-n + 5) .video-details {
          flex-direction: row !important;
          gap: 12px !important;
          padding: 0 !important;
        }

        html.tm-youtube-layout-plus-home #home-page-skeleton .rich-grid-media-skeleton:nth-child(n + 2):nth-child(-n + 5) .rich-thumbnail {
          flex: 0 0 38% !important;
          width: 38% !important;
        }

        html.tm-youtube-layout-plus-home #home-page-skeleton .rich-grid-media-skeleton:nth-child(n + 2):nth-child(-n + 5) .details {
          flex: 1 1 auto !important;
        }

        html.tm-youtube-layout-plus-home #home-page-skeleton .rich-grid-media-skeleton:nth-child(n + 2):nth-child(-n + 5) .channel-avatar {
          display: none !important;
        }

        @media ${HOME_SIDE_CARDS_STACK_MEDIA} {
          html.tm-youtube-layout-plus-home #home-page-skeleton .rich-grid-media-skeleton:nth-child(-n + 5) {
            grid-column: 1 / 21 !important;
            grid-row: auto !important;
          }
        }

        @media (max-width: 760px) {
          html.tm-youtube-layout-plus-home #home-page-skeleton .rich-grid-media-skeleton {
            grid-column: 1 / 21 !important;
          }
        }
      `;
    },
  };

  // ============================================================================
  // 模块7: 首页布局管理
  // ============================================================================
  const HomeLayout = {
    /**
     * 应用首页布局
     */
    apply() {
      this.setLayoutClasses(['tm-youtube-layout-plus-home']);
      this.applyGridColumns();
      if (DOM.getRichGrid()) this.applyHeroInlineLayout();

      if (State.layout.homeGuideUserExpanded) {
        this.setGuideAutoCollapse(false);
        this.cancelGuideCollapseRetry();
        return;
      }

      this.setGuideAutoCollapse(true);
      if (!DOM.getApp()) return;

      if (
        State.layout.lastAutoCollapsedHomeUrl !== location.href
        || this.isGuideExpanded()
      ) {
        this.collapseGuide();
        State.layout.lastAutoCollapsedHomeUrl = location.href;
        this.scheduleGuideCollapseRetry();
      }
    },

    /**
     * 设置布局类名
     */
    setLayoutClasses(targetClasses) {
      for (const cls of Constants.Classes.LAYOUT_MODES) {
        document.documentElement.classList.toggle(cls, targetClasses.includes(cls));
      }
    },

    /**
     * 设置首页默认折叠的即时样式锁。
     */
    setGuideAutoCollapse(locked) {
      document.documentElement.classList.toggle(
        Constants.Classes.GUIDE_AUTO_COLLAPSED,
        locked && DOM.isHomePage()
      );
    },

    /**
     * 应用网格列数
     */
    applyGridColumns() {
      const columns = String(Storage.normalizeGridColumns(State.grid.currentColumns));
      const rootStyle = document.documentElement.style;
      if (rootStyle.getPropertyValue('--tm-home-grid-items-per-row') === columns) return;
      rootStyle.setProperty('--tm-home-grid-items-per-row', columns);
      rootStyle.setProperty('--tm-home-grid-card-span', String(Constants.Layout.HOME_GRID_TRACK_COUNT / columns));
    },

    /**
     * 不足 5 张卡片时，是否先按 Hero 布局摆放。
     * 加载过程中先到的几张直接放进最终位置，后面的补上来时顶部就不会重排；
     * 超过宽限时间仍不足 5 张，说明内容本来就少，退回普通网格。
     */
    isHeroFillPending(count) {
      if (count === 0 || count >= 5) {
        State.hero.partialSince = 0;
        clearTimeout(State.timers.heroPartial);
        State.timers.heroPartial = null;
        return false;
      }

      const grace = Constants.Timing.HERO_PARTIAL_GRACE_MS;
      if (!State.hero.partialSince) {
        State.hero.partialSince = Date.now();
        clearTimeout(State.timers.heroPartial);
        State.timers.heroPartial = setTimeout(() => {
          State.timers.heroPartial = null;
          Scheduler.scheduleApply();
        }, grace + 20);
      }
      return Date.now() - State.hero.partialSince < grace;
    },

    /**
     * 给前 5 个可用卡片打上 Hero/侧边标记，并清理不再占位的旧标记。
     * 不足 5 个时只在加载宽限期内启用 Hero 布局。
     */
    markHeroSlots() {
      const { HERO_SLOT, HERO_MAIN, HERO_SIDE, HERO_MIX } = Constants.Classes;
      const sideClasses = [1, 2, 3, 4].map(index => `${HERO_SIDE}-${index}`);

      const eligible = [];
      for (const item of DOM.getRichGridItems()) {
        if (!DOM.isHomeHeroEligible(item)) continue;
        eligible.push(item);
        if (eligible.length === 5) break;
      }
      const fillPending = this.isHeroFillPending(eligible.length);
      const slots = eligible.length === 5 || fillPending ? eligible : [];
      State.hero.slots = slots;
      document.documentElement.classList.toggle(Constants.Classes.HERO_PENDING, fillPending);

      // 卡片被拦截器删掉后，YouTube 会拿旧卡片去装别的内容：类名被重置，写在元素上的位置却还在，
      // 所以两种标记都要查，否则那张卡片会盖在大视频上
      for (const item of document.querySelectorAll(
        `#contents.ytd-rich-grid-renderer > :is(.${HERO_SLOT}, [style*="grid-area"], [style*="grid-column"])`
      )) {
        if (slots.includes(item)) continue;
        item.classList.remove(HERO_SLOT, HERO_MAIN, HERO_SIDE, HERO_MIX, ...sideClasses);
        item.style.removeProperty('grid-column');
        item.style.removeProperty('grid-row');
        item.style.removeProperty('--tm-side-card-thumb-width');
      }

      slots.forEach((item, index) => {
        item.classList.add(HERO_SLOT);
        item.classList.toggle(HERO_MAIN, index === 0);
        item.classList.toggle(HERO_SIDE, index > 0);
        sideClasses.forEach((cls, sideIndex) => item.classList.toggle(cls, index === sideIndex + 1));
        if (index > 0) item.classList.remove(HERO_MIX);
      });

      return slots;
    },

    /**
     * 广告拦截器有时只隐藏广告内容，外层的空卡片还占着一格。把外层一起收起，由后面的视频补上。
     * 有的拦截器要等广告出现后才动手，那时广告的尺寸会变，靠尺寸监听再判断一次
     */
    collapseBlockedAds() {
      State.ads.observer ||= new ResizeObserver((entries) => {
        for (const { target } of entries) this.updateBlockedAd(target);
        this.fitLoadingRow();
      });

      for (const ad of document.querySelectorAll(
        '#contents.ytd-rich-grid-renderer > ytd-rich-item-renderer ytd-ad-slot-renderer'
      )) {
        this.updateBlockedAd(ad);
        if (State.ads.seen.has(ad)) continue;
        State.ads.seen.add(ad);
        State.ads.observer.observe(ad);
      }
    },

    updateBlockedAd(ad) {
      const layout = ad.querySelector('ytd-in-feed-ad-layout-renderer');
      const isBlocked = [ad, layout].some(element => element && window.getComputedStyle(element).display === 'none');
      ad.closest('ytd-rich-item-renderer')?.classList.toggle(Constants.Classes.AD_BLOCKED, isBlocked);
    },

    /**
     * 最后一行没排满时，让“加载更多”的占位卡接在最后一张卡片后面，正好补满这一行；
     * 已经排满就另起一整行。新视频到了直接落在占位卡的位置上
     */
    fitLoadingRow() {
      const loader = document.querySelector('#contents.ytd-rich-grid-renderer > ytd-continuation-item-renderer');
      if (!loader) return;

      let last = loader.previousElementSibling;
      while (last && !last.offsetWidth) last = last.previousElementSibling;

      let span = 0;
      if (
        last?.localName === 'ytd-rich-item-renderer'
        && !last.classList.contains(Constants.Classes.HERO_SLOT)
        && !document.documentElement.classList.contains(Constants.Classes.HERO_PENDING)
        && loader.querySelector('.ytdGhostGridRendererGhostCard, .ytdGhostGridViewModelGhostCardLayout')
      ) {
        const style = window.getComputedStyle(loader.parentElement);
        const gap = parseFloat(style.columnGap) || 0;
        const grid = loader.parentElement.getBoundingClientRect();
        const left = grid.left + parseFloat(style.paddingLeft);
        const right = grid.right - parseFloat(style.paddingRight);
        const trackSize = (right - left + gap) / Constants.Layout.HOME_GRID_TRACK_COUNT;
        span = Math.round((right - last.getBoundingClientRect().right) / trackSize);
      }
      loader.style.setProperty('--tm-loading-span', String(span || Constants.Layout.HOME_GRID_TRACK_COUNT));
    },

    /**
     * 应用 Hero 内联布局
     */
    applyHeroInlineLayout() {
      this.collapseBlockedAds();
      const items = this.markHeroSlots();
      if (items.length) this.placeHeroSlots(items);
      this.fitLoadingRow();
    },

    /**
     * 把大视频和右侧小卡放到各自的位置
     */
    placeHeroSlots(items) {
      const stackSideCards = window.matchMedia(Constants.Layout.HOME_SIDE_CARDS_STACK_MEDIA).matches;
      const heroIsMix = DOM.isHomeHeroMixCard(items[0]);

      items[0].classList.toggle(Constants.Classes.HERO_MIX, heroIsMix);
      items[0].style.setProperty('grid-column', stackSideCards ? '1 / 21' : '1 / 13', 'important');
      items[0].style.setProperty('grid-row', stackSideCards ? 'auto' : '1 / span 4', 'important');

      for (let i = 1; i < items.length; i++) {
        items[i].style.setProperty('grid-column', stackSideCards ? '1 / 21' : '13 / 21', 'important');
        items[i].style.setProperty('grid-row', stackSideCards ? 'auto' : String(i), 'important');
      }

      this.upgradeHeroThumbnail();
      this.scheduleSideCardThumbnailFit();
    },

    /**
     * 升级 Hero 缩略图
     */
    upgradeHeroThumbnail() {
      const item = document.querySelector(
        `#contents.ytd-rich-grid-renderer > ytd-rich-item-renderer.${Constants.Classes.HERO_MAIN}`
      );
      if (!item) return;

      const heroIsMix = DOM.isHomeHeroMixCard(item);
      item.classList.toggle(Constants.Classes.HERO_MIX, heroIsMix);

      const link = item.querySelector('a#thumbnail[href], a[href*="/watch?v="]');
      const img = item.querySelector('img[src*="ytimg.com"]');
      const videoId = Utils.extractVideoId(link?.href) || Utils.extractVideoId(img?.src);
      if (!videoId) return;

      // 只替换缩略图容器内的图片，避免把频道头像也换成视频封面
      const images = Array.from(item.querySelectorAll(
        'yt-thumbnail-view-model img, yt-collection-thumbnail-view-model img, ytd-thumbnail img, a#thumbnail img'
      ));
      if (!images.length) return;

      const key = `${heroIsMix ? 'mix' : 'video'}:${videoId}`;
      const currentThumbUrl = item.dataset.tmHeroThumbUrl || '';

      if (
        item.dataset.tmHeroThumbKey === key &&
        currentThumbUrl &&
        images.some(img => img.src === currentThumbUrl)
      ) {
        return;
      }

      // 封面还没有地址时先等它加载，才能判断该不该升级
      const originalUrl = images.map(image => image.src).find(src => src.includes('ytimg.com')) || '';
      if (!originalUrl) {
        images[0].addEventListener('load', () => this.upgradeHeroThumbnail(), { once: true });
        return;
      }

      // 只升级标准封面。带后缀的（_custom_N 是作者正在测试的多张封面之一，_live 是直播画面）
      // 与 maxresdefault 不是同一张图，换掉会让大视频看起来像突然变成了另一个视频
      if (!Constants.STANDARD_THUMB_PATTERN.test(originalUrl)) return;

      if (item.dataset.tmHeroThumbPending === key) return;
      item.dataset.tmHeroThumbPending = key;

      const candidates = heroIsMix
        ? [
          `https://i.ytimg.com/vi_webp/${videoId}/maxresdefault.webp`,
          `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
          `https://i.ytimg.com/vi_webp/${videoId}/hq720.webp`,
          `https://i.ytimg.com/vi/${videoId}/hq720.jpg`,
          `https://i.ytimg.com/vi_webp/${videoId}/sddefault.webp`,
          `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
          `https://i.ytimg.com/vi_webp/${videoId}/hqdefault.webp`,
          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        ]
        : [
          `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
          `https://i.ytimg.com/vi/${videoId}/hq720.jpg`,
          `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        ];

      const minimumWidth = heroIsMix ? 320 : 640;

      const clearPending = () => {
        if (item.dataset.tmHeroThumbPending === key) delete item.dataset.tmHeroThumbPending;
      };

      const applyCandidate = (url) => {
        const isCurrent = item.dataset.tmHeroThumbPending === key;
        clearPending();
        // 探测期间卡片可能已被 YouTube 换成别的视频或别的封面，这时不能再写入
        if (!isCurrent || !images.some(image => image.src === originalUrl)) return;
        item.dataset.tmHeroThumbKey = key;
        item.dataset.tmHeroThumbUrl = url;
        for (const image of images) {
          image.removeAttribute('srcset');
          image.src = url;
          image.loading = 'eager';
          image.fetchPriority = 'high';
          image.decoding = 'async';
        }
      };

      const tryCandidate = (index = 0) => {
        const url = candidates[index];
        if (!url) {
          clearPending();
          return;
        }

        const probe = new Image();
        probe.onload = () => {
          if (probe.naturalWidth >= minimumWidth || index === candidates.length - 1) {
            applyCandidate(url);
          } else {
            tryCandidate(index + 1);
          }
        };
        probe.onerror = () => tryCandidate(index + 1);
        probe.src = url;
      };

      tryCandidate();
    },

    /**
     * 计算侧边卡片缩略图宽度
     */
    calculateSideCardThumbnailWidth(cardShell) {
      const rect = cardShell.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;

      const style = window.getComputedStyle(cardShell);
      const hPadding = Utils.getNumericStyle(style, 'padding-left') + Utils.getNumericStyle(style, 'padding-right');
      const vPadding = Utils.getNumericStyle(style, 'padding-top') + Utils.getNumericStyle(style, 'padding-bottom');

      const availableHeight = Math.max(54, rect.height - vPadding - 2);
      const availableWidth = Math.max(160, rect.width - hPadding - 2);
      const widthByHeight = availableHeight * (16 / 9);
      const widthByTextReserve = availableWidth * (1 - Constants.Layout.HOME_SIDE_CARD_TEXT_WIDTH_RATIO);
      const widthCap = window.innerWidth >= 1900
        ? Constants.Layout.HOME_SIDE_CARD_ULTRAWIDE_THUMB_CAP
        : Constants.Layout.HOME_SIDE_CARD_WIDE_THUMB_CAP;
      const minimumWidth = Math.min(180, Math.max(120, availableWidth * 0.22));

      return Math.round(Math.max(minimumWidth, Math.min(widthByHeight, widthByTextReserve, widthCap)));
    },

    /**
     * 应用侧边卡片缩略图适配
     */
    applySideCardThumbnailFit() {
      const items = State.hero.slots.slice(1);
      if (!DOM.isHomePage() || !items.length) return;

      if (window.matchMedia(Constants.Layout.HOME_SIDE_CARDS_STACK_MEDIA).matches) {
        this.clearSideCardThumbnailFit(items);
        return;
      }

      const widths = items.map(item => this.calculateSideCardThumbnailWidth(DOM.getHomeSideCardShell(item)));
      items.forEach((item, index) => {
        if (widths[index]) item.style.setProperty('--tm-side-card-thumb-width', `${widths[index]}px`);
      });
    },

    /**
     * 清除侧边卡片缩略图适配
     */
    clearSideCardThumbnailFit(items) {
      for (const item of items) {
        item.style.removeProperty('--tm-side-card-thumb-width');
      }
    },

    /**
     * 调度侧边卡片缩略图适配
     */
    scheduleSideCardThumbnailFit() {
      if (!DOM.isHomePage() || State.hero.fitFrame) return;
      State.hero.fitFrame = requestAnimationFrame(() => {
        this.applySideCardThumbnailFit();
        State.hero.fitFrame = requestAnimationFrame(() => {
          State.hero.fitFrame = 0;
          this.applySideCardThumbnailFit();
        });
      });
    },

    /**
     * 判断侧边栏是否处于展开状态。
     */
    isGuideExpanded() {
      const app = DOM.getApp();
      const drawer = document.querySelector('tp-yt-app-drawer#guide');
      return !!(
        app?.hasAttribute('guide-persistent-and-visible')
        || drawer?.hasAttribute('opened')
      );
    },

    /**
     * 折叠侧边栏
     */
    collapseGuide() {
      const app = DOM.getApp();
      if (app) {
        app.removeAttribute('guide-persistent-and-visible');
        app.setAttribute('mini-guide-visible', '');
      }

      const drawer = document.querySelector('tp-yt-app-drawer#guide');
      if (drawer) {
        drawer.removeAttribute('opened');
        drawer.style.width = '';
        drawer.style.minWidth = '';
        drawer.style.visibility = '';
      }

      const guideRenderer = document.querySelector('ytd-guide-renderer');
      if (guideRenderer) {
        guideRenderer.style.display = '';
        guideRenderer.style.width = '';
        guideRenderer.style.minWidth = '';
      }
    },

    /**
     * 取消尚未执行的自动折叠重试。
     */
    cancelGuideCollapseRetry() {
      if (!State.timers.guideCollapse) return;
      clearTimeout(State.timers.guideCollapse);
      State.timers.guideCollapse = null;
    },

    /**
     * YouTube 会在 SPA 返回首页时异步恢复侧栏，短暂重试以确保默认折叠。
     */
    scheduleGuideCollapseRetry() {
      this.cancelGuideCollapseRetry();

      const homeUrl = location.href;
      const retryDelays = [80, 240, 600, 1200];
      let retryIndex = 0;

      const retry = () => {
        State.timers.guideCollapse = null;
        if (
          State.layout.homeGuideUserExpanded
          || !DOM.isHomePage()
          || location.href !== homeUrl
        ) return;

        const app = DOM.getApp();
        const drawer = document.querySelector('tp-yt-app-drawer#guide');
        const isCollapsed = !!app
          && app.hasAttribute('mini-guide-visible')
          && !app.hasAttribute('guide-persistent-and-visible')
          && !drawer?.hasAttribute('opened');

        if (isCollapsed) return;

        this.collapseGuide();
        if (retryIndex < retryDelays.length) {
          State.timers.guideCollapse = setTimeout(retry, retryDelays[retryIndex++]);
        }
      };

      State.timers.guideCollapse = setTimeout(retry, retryDelays[retryIndex++]);
    },
  };

  // ============================================================================
  // 模块8: 观看页面布局管理
  // ============================================================================
  const WatchLayout = {
    /**
     * 按当前页面状态套用观看页布局。可反复调用：状态没变时只做几次属性读取，不写页面。
     * 播放器组件还没出现时也先套上布局，YouTube 一画出来就在最终位置
     */
    apply() {
      const { Classes } = Constants;
      const watchFlexy = DOM.getWatchFlexy();
      const chatFrame = DOM.getWatchChatFrame(watchFlexy);
      const hasChat = !!chatFrame;

      if (hasChat) this.autoCollapseLiveChatPanel(chatFrame);
      else State.layout.watchChatSeenKey = '';

      // 直播间刚打开时聊天可能先展开、随后才被收起，收起之前不让它撑出侧栏
      const chatSettled = State.layout.lastAutoCollapsedWatchChatKey === DOM.getWatchPageKey();
      const chatOpen = hasChat && chatSettled && DOM.isWatchChatExpanded(chatFrame);
      const sidebarOpen = DOM.hasOpenEngagementPanel(watchFlexy) || DOM.hasPlaylistPanel(watchFlexy);

      HomeLayout.setLayoutClasses([
        'tm-youtube-layout-plus-watch',
        hasChat ? 'tm-youtube-layout-plus-watch-chat' : 'tm-youtube-layout-plus-watch-plain',
      ]);
      const rootClasses = document.documentElement.classList;
      rootClasses.toggle(Classes.WATCH_PANEL_OPEN, sidebarOpen);
      rootClasses.toggle(Classes.WATCH_THEATER, DOM.isTheaterModeActive(watchFlexy));
      rootClasses.toggle(Classes.WATCH_CHAT_OPEN, chatOpen);
      rootClasses.toggle(Classes.WATCH_CHAT_COLLAPSED, hasChat && !chatOpen);
      const isVertical = this.updateVideoOrientation();

      if (!watchFlexy) return;

      this.attachObservers(watchFlexy);
      const sizingKey = `${chatOpen}:${sidebarOpen}:${isVertical}`;
      if (State.layout.lastPlayerSizingKey !== sizingKey) {
        State.layout.lastPlayerSizingKey = sizingKey;
        this.nudgePlayerResize();
      }
      this.updateReplayPrompt(hasChat);
    },

    /**
     * 离开观看页：停掉监听并清除状态
     */
    leave() {
      this.detachObservers();
      this.cancelRechecks();
      this.releaseInfo();
      State.layout.lastPlayerSizingKey = '';
      State.layout.lastAutoCollapsedWatchChatKey = '';
      State.layout.watchChatSeenKey = '';
      document.documentElement.classList.remove(
        Constants.Classes.WATCH_PANEL_OPEN,
        Constants.Classes.WATCH_THEATER,
        Constants.Classes.WATCH_CHAT_OPEN,
        Constants.Classes.WATCH_CHAT_COLLAPSED,
        Constants.Classes.WATCH_VERTICAL
      );
    },

    /**
     * 更新视频方向。广告和正片共用同一个播放器，竖版广告的尺寸不能算作正片的，
     * 所以优先看视频资料；资料里没有尺寸时才看播放器，且广告期间保持不变
     */
    updateVideoOrientation() {
      const root = document.documentElement.classList;
      const player = document.querySelector('#movie_player');
      const isVerticalSize = (width, height) => width > 0 && height / width >= 1.12;

      let isVertical = this.getMainVideoOrientation(player, isVerticalSize);
      if (isVertical === null) {
        const video = player?.querySelector('video.html5-main-video');
        isVertical = player?.classList.contains('ad-showing')
          ? root.contains(Constants.Classes.WATCH_VERTICAL)
          : isVerticalSize(video?.videoWidth || 0, video?.videoHeight || 0);
      }
      root.toggle(Constants.Classes.WATCH_VERTICAL, isVertical);
      return isVertical;
    },

    /**
     * 从当前视频自己的资料里判断是否竖屏；资料还没到或没有尺寸时返回 null
     */
    getMainVideoOrientation(player, isVerticalSize) {
      const videoId = Utils.extractVideoId(location.href);
      if (!videoId) return null;

      const { mainVideo } = State.layout;
      if (mainVideo.id === videoId) return mainVideo.isVertical;

      for (const response of [player?.getPlayerResponse?.(), DOM.getWatchFlexy()?.playerData]) {
        // 切换视频的瞬间可能还是上一个视频的资料
        if (response?.videoDetails?.videoId !== videoId) continue;
        const format = response.streamingData?.adaptiveFormats?.find(({ width, height }) => width && height);
        if (!format) continue;
        State.layout.mainVideo = { id: videoId, isVertical: isVerticalSize(format.width, format.height) };
        return State.layout.mainVideo.isVertical;
      }
      return null;
    },

    /**
     * 布局宽度被 CSS 改变后，YouTube 播放器不会自行重新计算 video/控制条尺寸，
     * 派发一次合成 resize 让它重排（本脚本自己的 resize 监听会忽略非 trusted 事件）。
     */
    nudgePlayerResize() {
      if (State.timers.playerNudge) return;
      State.timers.playerNudge = setTimeout(() => {
        State.timers.playerNudge = null;
        if (!DOM.isWatchPage() || DOM.isFullscreenActive()) return;
        window.dispatchEvent(new Event('resize'));
      }, 60);
    },

    /**
     * 监听剧院模式、互动面板、播放队列和聊天的开合，不需要定时检查。多数体现在元素属性上；
     * 也有点击后才插入、关闭时直接移除的面板，所以还要监听面板和聊天容器里节点的增减
     */
    attachObservers(watchFlexy) {
      const containers = [...watchFlexy.querySelectorAll('#chat-container, #panels')];
      const observed = State.observers.watchContainers;
      if (
        State.observers.watchFlexyElement === watchFlexy
        && containers.length === observed.length
        && containers.every((container, index) => container === observed[index])
      ) return;

      this.detachObservers();
      State.observers.watch = new MutationObserver((mutations) => {
        const relevant = mutations.some(({ type, target }) => (
          type === 'childList'
          || target === watchFlexy
          || target.localName === 'ytd-engagement-panel-section-list-renderer'
          || target.localName === 'ytd-live-chat-frame'
          || target.localName === 'ytd-playlist-panel-renderer'
        ));
        if (relevant && DOM.isWatchPage()) this.apply();
      });
      State.observers.watch.observe(watchFlexy, {
        attributes: true,
        subtree: true,
        attributeFilter: ['theater', 'fullscreen', 'should-stamp-chat', 'visibility', 'collapsed', 'hidden'],
      });
      for (const container of containers) State.observers.watch.observe(container, { childList: true });
      State.observers.watchFlexyElement = watchFlexy;
      State.observers.watchContainers = containers;
    },

    /**
     * 分离观察者
     */
    detachObservers() {
      State.observers.watch?.disconnect();
      State.observers.watch = null;
      State.observers.watchFlexyElement = null;
      State.observers.watchContainers = [];
    },

    /**
     * 聊天框和提示卡片的内容由 YouTube 稍后填入，不触发上面监听的属性，所以补查几次。
     * 换视频、数据到齐、聊天框出现时各重新算起：网络慢时它们可能相隔很久。
     * 聊天框出现后补查完一轮仍没能收起，就不再等，按它实际的开合显示
     */
    scheduleRechecks() {
      this.cancelRechecks();
      const pageKey = DOM.getWatchPageKey();
      State.timers.watchRechecks = Constants.Timing.WATCH_RECHECK_DELAYS.map((delay, index, delays) => (
        setTimeout(() => {
          if (!DOM.isWatchPage() || DOM.getWatchPageKey() !== pageKey) return;
          const chatSeen = State.layout.watchChatSeenKey === pageKey;
          this.apply();
          const isLast = index === delays.length - 1;
          if (!isLast || !chatSeen || State.layout.lastAutoCollapsedWatchChatKey === pageKey) return;
          State.layout.lastAutoCollapsedWatchChatKey = pageKey;
          this.apply();
        }, delay)
      ));
    },

    cancelRechecks() {
      State.timers.watchRechecks.forEach(clearTimeout);
      State.timers.watchRechecks = [];
    },

    /**
     * 换视频时先藏起标题、简介和评论，新视频的数据填好再显示，避免看到上一个视频的信息
     */
    holdInfo() {
      document.documentElement.classList.add(Constants.Classes.ROUTE_TRANSITION);
      this.releaseInfoAfter(Constants.Timing.INFO_HOLD_MAX_MS);
    },

    releaseInfoAfter(delay) {
      clearTimeout(State.timers.infoHold);
      State.timers.infoHold = setTimeout(() => this.releaseInfo(), delay);
    },

    releaseInfo() {
      clearTimeout(State.timers.infoHold);
      State.timers.infoHold = null;
      document.documentElement.classList.remove(Constants.Classes.ROUTE_TRANSITION);
    },

    /**
     * 每个直播/回放打开时自动收起一次聊天面板，之后由用户自己开合
     */
    autoCollapseLiveChatPanel(chatFrame) {
      const watchPageKey = DOM.getWatchPageKey();
      if (State.layout.lastAutoCollapsedWatchChatKey === watchPageKey) return;

      if (!DOM.isWatchChatExpanded(chatFrame)) {
        State.layout.lastAutoCollapsedWatchChatKey = watchPageKey;
        return;
      }

      const closeButton = chatFrame.querySelector(
        '#show-hide-button button, #show-hide-button yt-button-shape button, #show-hide-button tp-yt-paper-button'
      ) || Array.from(
        DOM.safeGetIframeDocument(chatFrame.querySelector('#chatframe, iframe'))?.querySelectorAll('button') || []
      ).find(button => /close/i.test(button.getAttribute('aria-label') || ''));
      if (!closeButton) {
        // 收起按钮还没填进来：从聊天框出现这一刻起补查
        if (State.layout.watchChatSeenKey !== watchPageKey) {
          State.layout.watchChatSeenKey = watchPageKey;
          this.scheduleRechecks();
        }
        return;
      }

      State.layout.lastAutoCollapsedWatchChatKey = watchPageKey;
      closeButton.click();
      Scheduler.scheduleApply(80);
    },

    /**
     * 没有聊天可看时，隐藏“实时聊天重播”提示卡片
     */
    updateReplayPrompt(hasChat) {
      const teaserCarousel = document.querySelector('ytd-watch-metadata #teaser-carousel');
      if (!teaserCarousel) return;
      const hide = !hasChat && DOM.hasReplayWatchPrompt(teaserCarousel);
      teaserCarousel.classList.toggle(Constants.Classes.REPLAY_HIDE, hide);
    },
  };

  // ============================================================================
  // 模块9: 主题管理
  // ============================================================================
  const ThemeManager = {
    /**
     * 初始化
     */
    init() {
      State.theme.currentMode = Storage.loadThemeMode();
      State.theme.lastPersistedMode = State.theme.currentMode;
      if (document.readyState === 'complete') this.captureLoadedTheme();
    },

    /**
     * 记下页面是以哪个主题打开的。“跟随系统”时 YouTube 启动后才标上深色，
     * 所以等它完成首次加载再记；此前就切换主题的话，在切换前记
     */
    captureLoadedTheme() {
      if (State.theme.pageLoadedDark !== null) return;
      State.theme.pageLoadedDark = document.documentElement.hasAttribute('dark');
      document.documentElement.setAttribute(Constants.LOADED_THEME_ATTR, State.theme.pageLoadedDark ? 'dark' : 'light');
    },

    /**
     * 获取主题动作名
     */
    getActionName(mode) {
      return Constants.THEME_MODES.find(item => item.mode === mode)?.actionName || null;
    },

    /**
     * 派发主题信号
     */
    dispatchSignal(mode) {
      const actionName = this.getActionName(mode);
      return actionName ? this.dispatchAction(actionName) : false;
    },

    /**
     * 派发 YouTube 页面内动作
     */
    dispatchAction(actionName, args = []) {
      const target = DOM.getApp() || document.documentElement;
      try {
        target.dispatchEvent(new CustomEvent('yt-action', {
          detail: {
            actionName,
            args,
            optionalAction: false,
            returnValue: [],
          },
          bubbles: true,
          cancelable: false,
          composed: true,
        }));
        return true;
      } catch (error) {
        console.debug('YouTube Layout Plus theme dispatch failed:', error);
        return false;
      }
    },

    /**
     * 原地切换主题：保存选择仍交给 YouTube，只是不让它重开页面，
     * 因此页面内容和滚动位置不变、视频不中断。
     * 返回 false 表示当前页面不适用，由调用方改走官方切换（会重开页面）
     */
    switchInPlace(mode) {
      const app = DOM.getApp();
      if (
        typeof app?.unregisterActionMap !== 'function'
        || typeof app.registerActionMap !== 'function'
        || typeof app.onDarkModeToggledAction !== 'function'
      ) return false;

      const html = document.documentElement;
      const dark = Utils.isDarkForMode(mode);
      const wasDark = html.hasAttribute('dark');
      const setThemeAttributes = (isDark) => {
        html.toggleAttribute('dark', isDark);
        // 以深色打开的页面，样式表默认值就是深色，只去掉 dark 不会变浅，需要显式标记 light
        html.toggleAttribute('light', !isDark);
      };
      const actionName = Constants.THEME_TOGGLED_ACTION;
      let notified = false;
      const onAction = (event) => {
        if (event.detail?.actionName === actionName) notified = true;
      };

      this.captureLoadedTheme();
      this.scopeLoadedThemeOverrides();
      app.unregisterActionMap(Constants.THEME_TOGGLED_APP_HANDLERS);
      window.addEventListener('yt-action', onAction, true);
      try {
        // 组件收到通知时会读这两个属性，要先改好再派发
        setThemeAttributes(dark);
        if (!this.dispatchSignal(mode)) {
          setThemeAttributes(wasDark);
          return false;
        }
        // 之前是"跟随系统"时，YouTube 以页面属性判断当前主题，会认为没有变化而不发通知
        if (dark !== wasDark && !notified) this.dispatchAction(actionName, [dark]);
      } finally {
        window.removeEventListener('yt-action', onAction, true);
        app.registerActionMap(Constants.THEME_TOGGLED_APP_HANDLERS);
      }

      this.syncMasthead(dark);
      if (dark !== wasDark) {
        this.refreshChannelHeaders();
        this.refreshSearchChapters();
        this.refreshWatchPage(dark);
      }
      return true;
    },

    /**
     * 播放页里有几处只在创建时读一次主题，切换后要逐个更新。
     * 在首页切换时播放页可能还留在后台，同样要处理，否则下次打开视频仍是旧主题的氛围光
     */
    refreshWatchPage(dark) {
      const watchFlexy = document.querySelector('ytd-watch-flexy');
      if (!watchFlexy) return;
      for (const refresh of [this.refreshAmbientGlow, this.reloadLiveChat]) {
        try {
          refresh.call(this, watchFlexy, dark);
        } catch (error) {
          console.debug('YouTube Layout Plus watch theme refresh failed:', error);
        }
      }
    },

    /**
     * 搜索结果里的“章节”按封面取色，只在填入数据时按当时的主题算一次，让它重算；展开状态保持不变
     */
    refreshSearchChapters() {
      for (const chapters of document.querySelectorAll('ytd-expandable-metadata-renderer')) {
        if (!chapters.data?.colorData || typeof chapters.dataChanged !== 'function') continue;
        try {
          const { isExpanded } = chapters;
          chapters.dataChanged();
          chapters.isExpanded = isExpanded;
        } catch (error) {
          console.debug('YouTube Layout Plus chapters refresh failed:', error);
        }
      }
    },

    /**
     * 播放器四周的氛围光：深色主题才有，由播放页的控制器按它自己记下的主题开关
     */
    refreshAmbientGlow(watchFlexy, dark) {
      if ('isDarkTheme' in watchFlexy) watchFlexy.isDarkTheme = dark;
      const controller = Object.values(watchFlexy.watchController?.watchCinematicManager || {}).find(value => (
        value && typeof value === 'object' && 'isDarkModeEnabled' in value && typeof value.update === 'function'
      ));
      if (!controller) return;

      // 剧院模式下两种主题都有光效，先关再开，让它按新主题重建
      const wasEnabled = controller.isEnabled?.() && typeof controller.setSetting === 'function';
      if (wasEnabled) controller.setSetting(false);
      controller.isDarkModeEnabled = dark;
      if (wasEnabled) controller.setSetting(true);
      else controller.update();
    },

    /**
     * 直播聊天是内嵌的独立页面，样式表只带打开时那个主题的配色，只能单独重新加载它
     */
    reloadLiveChat(watchFlexy, dark) {
      const chatDocument = DOM.safeGetIframeDocument(
        watchFlexy.querySelector('ytd-live-chat-frame')?.querySelector('#chatframe, iframe')
      );
      if (!chatDocument?.querySelector('yt-live-chat-app')) return;
      if (chatDocument.documentElement.hasAttribute('dark') === dark) return;

      // 地址里可能带着打开时的主题，原样刷新不会变
      const url = new URL(chatDocument.location.href);
      if (dark) url.searchParams.set('dark_theme', 'true');
      else url.searchParams.delete('dark_theme');
      chatDocument.location.replace(url.href);
    },

    /**
     * YouTube 样式表里有一条 :root:root 规则，写死了页面打开时那个主题的几种颜色，
     * 原地切到另一主题后会压过正确的值（订阅按钮、选中标签的文字看不见），这里限定它只在原主题下生效
     */
    scopeLoadedThemeOverrides() {
      const scoped = State.theme.pageLoadedDark ? ':root:root[dark]' : ':root:root:not([dark])';
      for (const sheet of document.styleSheets) {
        if (!sheet.href?.startsWith(`${location.origin}/`)) continue;
        try {
          for (const rule of sheet.cssRules) {
            if (rule.selectorText === ':root:root') rule.selectorText = scoped;
          }
        } catch {
          // 样式表尚未加载完或不可读
        }
      }
    },

    /**
     * 频道页头（横幅底色、链接）的配色在画出来时就定了。
     * 正在看的频道：把页头原地摘下再放回，YouTube 会按新主题重画，滚动位置和下面的内容不受影响。
     * 留在后台的频道页：YouTube 会拿旧页头给下一个频道用，去掉它的页头数据，下次进入时填回完整数据并重建；
     * 重建后仍写死的底色和文字颜色由样式表里的规则纠正
     */
    refreshChannelHeaders() {
      for (const page of document.querySelectorAll('ytd-page-manager > ytd-browse[page-subtype="channels"]')) {
        try {
          if (!page.hidden) {
            const header = page.querySelector('yt-page-header-renderer');
            header?.parentNode.insertBefore(header, header.nextSibling);
          } else if (page.data?.header) {
            // 换成新对象，不改动 YouTube 自己缓存的那一份
            page.data = { ...page.data, header: undefined };
          }
        } catch (error) {
          console.debug('YouTube Layout Plus channel header refresh failed:', error);
        }
      }
    },

    /**
     * 顶栏和搜索框不监听主题通知，只在顶栏的 dark 属性变化时重算配色
     */
    syncMasthead(dark) {
      const masthead = document.querySelector('ytd-masthead');
      if (!masthead) return;

      // 以深色打开的页面会留下一次性的"强制深色"标记，不清掉的话下次站内跳转时顶栏会变回深色
      masthead.isDarkThemeForced = false;
      masthead.pageDarkTheme = dark;
      // 剧院模式下两种主题的顶栏都是黑的
      const mastheadDark = dark || (DOM.isWatchPage() && !!masthead.theater);
      // 值相同时不会触发重算，先拨到相反的值
      if (masthead.dark === mastheadDark) masthead.dark = !mastheadDark;
      masthead.dark = mastheadDark;

      // 深色播放页的顶栏底色是透明的，YouTube 随滚动把不透明度写进行内样式；浅色下它不再更新这个值，
      // 留着的话顶栏会一直透明。先清掉，再按当前滚动位置通知一次，由 YouTube 决定要不要重新写
      masthead.querySelector('#background')?.style.removeProperty('opacity');
      document.dispatchEvent(new CustomEvent('yt-watch-masthead-scroll', {
        detail: masthead.watchPageScrollTop || 0,
      }));
    },

    /**
     * 验证主题模式
     */
    async verifyMode(mode, { attempts = 10, intervalMs = 120 } = {}) {
      const expectedDarkAttr = mode === 'dark';
      let lastResult = null;

      for (let attempt = 0; attempt < attempts; attempt++) {
        const cookieMode = Utils.getThemeModeFromCookie();
        const hasDark = document.documentElement.hasAttribute('dark');
        const actualMode = cookieMode || Utils.inferThemeMode();
        const cookieConsistent = cookieMode ? cookieMode === mode : true;
        const darkConsistent = mode === 'auto' ? true : hasDark === expectedDarkAttr;

        lastResult = {
          ok: cookieConsistent && darkConsistent,
          actualMode,
          cookieMode,
          hasDark,
        };

        if (lastResult.ok) return lastResult;
        await Utils.delay(intervalMs);
      }

      return lastResult || {
        ok: false,
        actualMode: Utils.getObservedThemeMode(),
        cookieMode: Utils.getThemeModeFromCookie(),
        hasDark: document.documentElement.hasAttribute('dark'),
      };
    },

    /**
     * 设置主题模式
     */
    async setMode(mode) {
      if (State.theme.switchInFlight) return;
      if (!Constants.THEME_MODES.some(item => item.mode === mode)) return;

      const previousMode = State.theme.currentMode || Storage.loadThemeMode() || Utils.getThemeModeFromCookie() || Utils.inferThemeMode();
      const expectedDarkAttr = Utils.isDarkForMode(mode);

      if (previousMode === mode && document.documentElement.hasAttribute('dark') === expectedDarkAttr) {
        State.theme.currentMode = mode;
        Storage.saveThemeMode(mode);
        State.theme.pendingMode = null;
        this.updateSwitcherUI();
        return;
      }

      State.theme.switchInFlight = true;
      State.theme.pendingMode = mode;

      try {
        this.updateSwitcherUI();

        if (!this.switchInPlace(mode) && !this.dispatchSignal(mode)) {
          State.theme.currentMode = previousMode;
          Storage.saveThemeMode(previousMode);
          this.showStatus(`Theme switch failed: unable to dispatch ${mode}.`);
          return;
        }

        State.theme.currentMode = mode;
        Storage.saveThemeMode(mode);
        this.updateSwitcherUI();

        let verification = await this.verifyMode(mode);
        if (!verification.ok) {
          this.dispatchSignal(mode);
          verification = await this.verifyMode(mode, { attempts: 14, intervalMs: 140 });
        }

        if (!verification.ok) {
          State.theme.currentMode = verification.actualMode || previousMode;
          Storage.saveThemeMode(State.theme.currentMode);
          this.showStatus(`Theme switch failed: expected ${mode}, actual ${State.theme.currentMode || 'unknown'}.`);
          return;
        }

        State.theme.currentMode = verification.actualMode || mode;
        Storage.saveThemeMode(State.theme.currentMode);
        this.hideStatus();
      } finally {
        State.theme.switchInFlight = false;
        State.theme.pendingMode = null;
        State.theme.currentMode = State.theme.currentMode || Storage.loadThemeMode() || Utils.getThemeModeFromCookie() || previousMode;
        this.updateSwitcherUI();
      }
    },

    /**
     * 更新切换器 UI
     */
    updateSwitcherUI({ force = false } = {}) {
      const switcher = document.getElementById(Constants.THEME_SWITCHER_ID);
      if (!switcher) return;

      if (!State.theme.pendingMode) {
        const observedMode = Utils.getObservedThemeMode();
        if (observedMode && observedMode !== State.theme.currentMode) {
          State.theme.currentMode = observedMode;
          Storage.saveThemeMode(observedMode);
        }
      } else if (!State.theme.currentMode) {
        State.theme.currentMode = Storage.loadThemeMode() || Utils.inferThemeMode();
      }

      const visibleMode = State.theme.pendingMode || State.theme.currentMode;
      const disabled = State.theme.switchInFlight;

      if (!force && State.theme.lastRenderedMode === visibleMode && State.theme.lastRenderedDisabled === disabled) {
        return;
      }

      State.theme.lastRenderedMode = visibleMode;
      State.theme.lastRenderedDisabled = disabled;

      const optionButtons = switcher.querySelectorAll('.tm-theme-switch-option[data-mode]');
      for (const button of optionButtons) {
        const isActive = button.dataset.mode === visibleMode;
        button.dataset.active = String(isActive);
        button.setAttribute('aria-pressed', String(isActive));
        button.disabled = disabled;
      }
    },

    /**
     * 显示状态消息
     */
    showStatus(message) {
      let status = document.getElementById(Constants.THEME_STATUS_ID);
      if (!status) {
        status = document.createElement('div');
        status.id = Constants.THEME_STATUS_ID;
        status.dataset.visible = 'false';
        document.body.appendChild(status);
      }

      status.textContent = message;
      status.dataset.visible = 'true';

      if (State.timers.themeStatusHide) clearTimeout(State.timers.themeStatusHide);
      State.timers.themeStatusHide = setTimeout(() => {
        status.dataset.visible = 'false';
        State.timers.themeStatusHide = null;
      }, 2600);
    },

    /**
     * 隐藏状态消息
     */
    hideStatus() {
      const status = document.getElementById(Constants.THEME_STATUS_ID);
      if (status) status.dataset.visible = 'false';
      if (State.timers.themeStatusHide) {
        clearTimeout(State.timers.themeStatusHide);
        State.timers.themeStatusHide = null;
      }
    },

    /**
     * 确保切换器存在
     */
    ensureSwitcher() {
      const logoRenderer = DOM.getLogoRenderer();
      if (!logoRenderer) return;

      let switcher = document.getElementById(Constants.THEME_SWITCHER_ID);
      let justCreated = false;

      if (!switcher) {
        const track = document.createElement('div');
        track.className = 'tm-theme-switch-track';
        track.setAttribute('role', 'group');
        track.setAttribute('aria-label', 'Theme switcher');

        switcher = document.createElement('div');
        switcher.id = Constants.THEME_SWITCHER_ID;

        for (const item of Constants.THEME_MODES) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'tm-theme-switch-option';
          button.dataset.mode = item.mode;
          button.dataset.active = 'false';
          button.appendChild(createSwitchIcon(SWITCH_ICONS[item.mode]));
          button.title = SWITCH_LABELS[item.mode] || item.label;
          button.setAttribute('aria-label', item.label);
          button.setAttribute('aria-pressed', 'false');
          button.addEventListener('click', async (event) => {
            event.preventDefault();
            event.stopPropagation();
            await this.setMode(item.mode);
          });
          track.appendChild(button);
        }

        switcher.append(track);
        logoRenderer.insertAdjacentElement('afterend', switcher);
        justCreated = true;
      } else if (switcher.previousElementSibling !== logoRenderer) {
        logoRenderer.insertAdjacentElement('afterend', switcher);
      }

      this.updateSwitcherUI({ force: justCreated });
    },
  };

  // ============================================================================
  // 模块10: 网格切换器管理
  // ============================================================================
  // 切换器图标：用 DOM API 构建 SVG（YouTube 启用了 Trusted Types，不能用 innerHTML）
  const SWITCH_LABELS = { auto: '跟随系统', light: '浅色', dark: '深色' };
  const gridCells = (count, size, gap, radius) => {
    const start = (24 - (count * size + (count - 1) * gap)) / 2;
    const cells = [];
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        cells.push(['rect', {
          x: start + col * (size + gap),
          y: start + row * (size + gap),
          width: size,
          height: size,
          rx: radius,
          fill: 'currentColor',
          stroke: 'none'
        }]);
      }
    }
    return cells;
  };
  const SWITCH_ICONS = {
    auto: [
      ['circle', { cx: 12, cy: 12, r: 8.5 }],
      ['path', { d: 'M12 3.5a8.5 8.5 0 0 1 0 17z', fill: 'currentColor', stroke: 'none' }]
    ],
    light: [
      ['circle', { cx: 12, cy: 12, r: 4 }],
      ['path', { d: 'M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.93 4.93l1.77 1.77M17.3 17.3l1.77 1.77M4.93 19.07l1.77-1.77M17.3 6.7l1.77-1.77' }]
    ],
    dark: [
      ['path', { d: 'M20.5 13.2A8.5 8.5 0 1 1 10.8 3.5a6.6 6.6 0 0 0 9.7 9.7z' }]
    ],
    grid4: gridCells(2, 7.5, 3, 1.8),
    grid5: gridCells(3, 4.6, 2.1, 1.1)
  };
  function createSwitchIcon(shapes) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'tm-switch-icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (const [tag, attrs] of shapes || []) {
      const node = document.createElementNS(NS, tag);
      for (const [name, value] of Object.entries(attrs)) {
        node.setAttribute(name, String(value));
      }
      svg.appendChild(node);
    }
    return svg;
  }

  const GridSwitcher = {
    /**
     * 更新切换器 UI
     */
    updateUI({ force = false } = {}) {
      const switcher = document.getElementById(Constants.HOME_GRID_SWITCHER_ID);
      if (!switcher) return;

      const activeColumns = Storage.normalizeGridColumns(State.grid.currentColumns);
      if (!force && State.grid.lastRenderedColumns === activeColumns) return;
      State.grid.lastRenderedColumns = activeColumns;

      for (const button of switcher.querySelectorAll('.tm-home-grid-option[data-columns]')) {
        const isActive = Number(button.dataset.columns) === activeColumns;
        button.dataset.active = String(isActive);
        button.setAttribute('aria-pressed', String(isActive));
      }
    },

    /**
     * 设置列数
     */
    setColumns(columns) {
      const normalized = Storage.normalizeGridColumns(columns);
      if (normalized === State.grid.currentColumns) return;

      State.grid.currentColumns = normalized;
      Storage.saveHomeGridColumns(normalized);
      HomeLayout.applyGridColumns();
      this.updateUI();

      if (DOM.isHomePage()) {
        Scheduler.scheduleApply();
      }
    },

    /**
     * 确保切换器存在
     */
    ensureSwitcher() {
      const anchor = document.getElementById(Constants.THEME_SWITCHER_ID) || DOM.getLogoRenderer();
      if (!anchor) return;

      let switcher = document.getElementById(Constants.HOME_GRID_SWITCHER_ID);
      let justCreated = false;

      if (!switcher) {
        switcher = document.createElement('div');
        switcher.id = Constants.HOME_GRID_SWITCHER_ID;
        switcher.setAttribute('role', 'group');
        switcher.setAttribute('aria-label', 'Home grid columns');

        for (const columns of Constants.Layout.HOME_GRID_COLUMN_OPTIONS) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'tm-home-grid-option';
          button.dataset.columns = String(columns);
          button.dataset.active = 'false';
          const gridIcon = SWITCH_ICONS[`grid${columns}`];
          if (gridIcon) {
            button.appendChild(createSwitchIcon(gridIcon));
          } else {
            button.textContent = String(columns);
          }
          button.title = `${columns} 列`;
          button.setAttribute('aria-label', `${columns} columns`);
          button.setAttribute('aria-pressed', 'false');
          button.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            this.setColumns(columns);
          });
          switcher.appendChild(button);
        }

        anchor.insertAdjacentElement('afterend', switcher);
        justCreated = true;
      } else if (switcher.previousElementSibling !== anchor) {
        anchor.insertAdjacentElement('afterend', switcher);
      }

      this.updateUI({ force: justCreated });
    },
  };

  // ============================================================================
  // 模块11: 调度器
  // ============================================================================
  const Scheduler = {
    /**
     * 应用布局
     */
    applyLayout() {
      StyleManager.ensure();

      try {
        ThemeManager.ensureSwitcher();
        GridSwitcher.ensureSwitcher();
      } catch (error) {
        console.error('YouTube Layout Plus switcher insertion failed:', error);
      }

      if (DOM.isHomePage()) {
        HomeLayout.apply();
      } else if (DOM.isWatchPage()) {
        WatchLayout.apply();
      } else {
        HomeLayout.setLayoutClasses([]);
      }
    },

    /**
     * 立即应用，并取消尚未执行的排队
     */
    flush() {
      clearTimeout(State.timers.applyDelay);
      State.timers.applyDelay = null;
      cancelAnimationFrame(State.applyFrame);
      State.applyFrame = 0;
      this.applyLayout();
    },

    /**
     * 调度应用：不带延迟的在下一帧执行；带延迟的合并执行，已在排队时不重新计时，
     * 否则加载期间页面不停变化，会一直推迟
     */
    scheduleApply(delay = 0) {
      if (delay > 0) {
        if (State.timers.applyDelay || State.applyFrame) return;
        State.timers.applyDelay = setTimeout(() => this.flush(), delay);
        return;
      }
      if (State.applyFrame) return;
      State.applyFrame = requestAnimationFrame(() => this.flush());
    },
  };

  // ============================================================================
  // 模块12: 路由管理
  // ============================================================================
  const Router = {
    pageFromUrl() {
      if (location.pathname === '/') return 'home';
      if (location.pathname === '/watch') return 'watch';
      return 'other';
    },

    /**
     * 网址已经变了，但屏幕上还是旧页面。这时换布局，旧页面会露出原版样子
     */
    isPageSwapPending() {
      const shown = document.querySelector('ytd-page-manager > :not([hidden])');
      if (!shown) return false;
      let shownPage = 'other';
      if (shown.localName === 'ytd-watch-flexy') shownPage = 'watch';
      else if (shown.getAttribute('page-subtype') === 'home') shownPage = 'home';
      return shownPage !== this.pageFromUrl();
    },

    /**
     * 让布局跟上当前网址对应的页面，返回是否有变化
     */
    sync() {
      clearTimeout(State.timers.pageSwap);
      State.timers.pageSwap = null;

      const url = location.href;
      const page = this.pageFromUrl();
      const previousPage = State.page;
      if (page === previousPage && url === State.currentUrl) return false;

      State.currentUrl = url;
      State.page = page;

      if (page !== 'home') {
        State.layout.lastAutoCollapsedHomeUrl = '';
        State.layout.homeGuideUserExpanded = false;
        HomeLayout.cancelGuideCollapseRetry();
        HomeLayout.setGuideAutoCollapse(false);
      }

      if (page === 'watch') {
        WatchLayout.scheduleRechecks();
      } else if (previousPage === 'watch') {
        WatchLayout.leave();
      }

      Scheduler.flush();
      ObserverManager.update();
      return true;
    },

    /**
     * 开始跳转：此时屏幕上还是旧页面，不动它的布局；只有换视频时先藏起旧视频的信息
     */
    onNavigateStart(event) {
      State.navigation.dataUpdated = false;
      State.navigation.finished = false;
      clearTimeout(State.timers.watchData);
      if (DOM.isWatchPage() && event.detail?.pageType === 'watch') WatchLayout.holdInfo();
    },

    /**
     * YouTube 刚把新页面换上来、还没画到屏幕上：同一时刻换好布局，不会先露出原版
     */
    onPageShown() {
      const wasWatchPage = DOM.isWatchPage();
      this.sync();
      if (!DOM.isWatchPage() || wasWatchPage) return;
      // 内容已有缓存时，数据在换页之前就填好了，不需要再藏
      if (State.navigation.dataUpdated) return;
      WatchLayout.holdInfo();
      if (State.navigation.finished) WatchLayout.releaseInfoAfter(Constants.Timing.INFO_HOLD_AFTER_FINISH_MS);
    },

    onPageDataUpdated() {
      State.navigation.dataUpdated = true;
      if (!DOM.isWatchPage()) return;
      this.markWatchDataReady();
      Scheduler.flush();
      WatchLayout.scheduleRechecks();
      if (document.documentElement.classList.contains(Constants.Classes.ROUTE_TRANSITION)) {
        WatchLayout.releaseInfoAfter(0);
      }
    },

    /**
     * 当前播放页的数据已到齐，侧栏从此以播放队列面板为准
     */
    markWatchDataReady() {
      clearTimeout(State.timers.watchData);
      State.layout.watchDataKey = DOM.getWatchDataKey();
    },

    /**
     * “跳转完成”通常早于“数据到齐”，这时面板可能还是上一个视频的，等数据通知。
     * 网络慢时两者可能相隔一秒以上，所以兜底时间要留得比较长
     */
    waitForWatchData() {
      clearTimeout(State.timers.watchData);
      if (!DOM.isWatchPage()) return;
      State.timers.watchData = setTimeout(() => {
        if (!DOM.isWatchPage()) return;
        this.markWatchDataReady();
        Scheduler.flush();
      }, Constants.Timing.WATCH_DATA_WAIT_MAX_MS);
    },

    onNavigateFinish() {
      State.navigation.finished = true;
      if (State.navigation.dataUpdated) this.markWatchDataReady();
      else this.waitForWatchData();
      ThemeManager.captureLoadedTheme();
      if (this.isPageSwapPending()) {
        // 内容已有缓存时，“跳转完成”会早于换页，等 onPageShown 处理；这里只留兜底
        clearTimeout(State.timers.pageSwap);
        State.timers.pageSwap = setTimeout(() => this.sync(), Constants.Timing.PAGE_SWAP_MAX_MS);
      } else if (!this.sync()) {
        Scheduler.flush();
      }
      if (document.documentElement.classList.contains(Constants.Classes.ROUTE_TRANSITION)) {
        WatchLayout.releaseInfoAfter(Constants.Timing.INFO_HOLD_AFTER_FINISH_MS);
      }
    },

    /**
     * 兜底：网址变了却没有收到 YouTube 的跳转通知
     */
    startWatching() {
      if (State.timers.route) return;
      State.timers.route = setInterval(() => {
        if (location.href !== State.currentUrl && !this.isPageSwapPending()) this.sync();
      }, Constants.Timing.ROUTE_POLL_INTERVAL_MS);
    },
  };

  // ============================================================================
  // 模块13: 观察者管理
  // ============================================================================
  const ObserverManager = {
    /**
     * 首页需要一直监听内容变化；其它页面只在顶栏切换器插好之前监听
     */
    update() {
      if (!document.body) return;
      if (DOM.isHomePage() || !document.getElementById(Constants.THEME_SWITCHER_ID)) {
        this.startBody();
      } else {
        this.stopBody();
      }
    },

    startBody() {
      if (State.observers.body) return;
      State.observers.body = new MutationObserver(mutations => this.onBodyMutations(mutations));
      State.observers.body.observe(document.body, { childList: true, subtree: true });
      // 有些页面没有顶栏（例如弹出的聊天窗口），不一直等下去
      clearTimeout(State.timers.switcherWait);
      State.timers.switcherWait = setTimeout(() => {
        if (!DOM.isHomePage()) this.stopBody();
      }, Constants.Timing.SWITCHER_WAIT_MAX_MS);
    },

    /**
     * 停止 body 观察者
     */
    stopBody() {
      if (!State.observers.body) return;
      State.observers.body.disconnect();
      State.observers.body = null;
    },

    onBodyMutations(mutations) {
      // 顶栏一出现就插入切换器，与顶栏同时显示
      if (!document.getElementById(Constants.THEME_SWITCHER_ID) && DOM.getLogoRenderer()) {
        Scheduler.flush();
        this.update();
      }
      if (!DOM.isHomePage()) return;

      let change = '';
      for (const mutation of mutations) {
        const kind = this.classifyHomeMutation(mutation);
        if (kind === 'feed') {
          change = 'feed';
          break;
        }
        if (kind === 'other' || (kind === 'append' && !change)) change = kind;
      }
      if (!change) return;

      if (change === 'append') {
        // 只是往下滚动加载了更多卡片，顶部不受影响
        HomeLayout.collapseBlockedAds();
        HomeLayout.fitLoadingRow();
        return;
      }
      if (change === 'feed') {
        // 在浏览器绘制之前就把位置、缩略图尺寸一次排好，不等下面的合并执行
        HomeLayout.applyHeroInlineLayout();
      }
      Scheduler.scheduleApply(Constants.Timing.OBSERVER_APPLY_DEBOUNCE_MS);
    },

    /**
     * 判断一条首页变化要怎么处理：
     * feed 影响顶部 5 张卡片；append 只在后面追加（或后面的卡片里补进了广告）；
     * other 需要稍后检查一遍；空字符串表示无关
     */
    classifyHomeMutation({ target, addedNodes, removedNodes }) {
      const slots = State.hero.slots;
      const slotsFilled = slots.length === 5 && slots.every(item => item.isConnected);

      if (target.id === 'contents' && target.matches('#contents.ytd-rich-grid-renderer')) {
        if (!slotsFilled) return 'feed';
        const isAfterSlots = node => (
          slots[4].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING
        );
        for (const node of addedNodes) {
          if (node.isConnected && !isAfterSlots(node)) return 'feed';
        }
        // 移除的只有“加载更多”占位块时，顶部同样不受影响
        for (const node of removedNodes) {
          if (node.localName === 'ytd-rich-item-renderer') return 'feed';
        }
        return 'append';
      }

      const item = target.closest('ytd-rich-item-renderer');
      if (item) {
        if (slotsFilled && !slots.includes(item)) {
          return [...addedNodes].some(node => node.localName === 'ytd-ad-slot-renderer') ? 'append' : '';
        }
        return target === item || target.parentElement === item ? 'feed' : 'other';
      }

      return target.closest(Constants.HOME_IGNORED_MUTATIONS) ? '' : 'other';
    },
  };

  // ============================================================================
  // 模块14: 事件监听器
  // ============================================================================
  const EventListeners = {
    /**
     * 启动导航监听
     */
    startNavigation() {
      document.addEventListener('yt-navigate-start', event => Router.onNavigateStart(event), true);
      document.addEventListener('yt-page-type-changed', () => Router.onPageShown(), true);
      document.addEventListener('yt-page-data-updated', () => Router.onPageDataUpdated(), true);
      document.addEventListener('yt-navigate-finish', () => Router.onNavigateFinish(), true);
    },

    /**
     * 启动窗口监听
     */
    startWindow() {
      // 观看页的宽度全由 CSS 计算，只有首页需要在窗口变化后重排
      window.addEventListener('resize', (event) => {
        if (event.target !== window || !event.isTrusted || !DOM.isHomePage()) return;
        clearTimeout(State.timers.resize);
        State.timers.resize = setTimeout(() => {
          State.timers.resize = null;
          if (!DOM.isHomePage()) return;
          if (!State.layout.homeGuideUserExpanded) HomeLayout.scheduleGuideCollapseRetry();
          Scheduler.scheduleApply();
        }, 80);
      }, true);

      // 视频换源或分辨率变化后，可能在横屏和竖屏之间切换
      const onVideoSize = (event) => {
        if (!DOM.isWatchPage() || !(event.target instanceof HTMLVideoElement)) return;
        if (event.target.classList.contains('html5-main-video')) WatchLayout.apply();
      };
      document.addEventListener('loadedmetadata', onVideoSize, true);
      document.addEventListener('resize', onVideoSize, true);
    },

    /**
     * 启动交互监听
     */
    startInteraction() {
      document.addEventListener('click', (event) => {
        const trigger = event.target instanceof Element
          ? event.target.closest('button, yt-button-shape button, tp-yt-paper-button')
          : null;
        if (!trigger) return;

        if (DOM.isHomePage() && trigger.closest('#guide-button')) {
          const app = DOM.getApp();
          const drawer = document.querySelector('tp-yt-app-drawer#guide');
          const wasExpanded = trigger.getAttribute('aria-pressed') === 'true'
            || app?.hasAttribute('guide-persistent-and-visible')
            || drawer?.hasAttribute('opened');

          State.layout.homeGuideUserExpanded = !wasExpanded;
          if (State.layout.homeGuideUserExpanded) {
            HomeLayout.setGuideAutoCollapse(false);
            HomeLayout.cancelGuideCollapseRetry();
          } else {
            HomeLayout.setGuideAutoCollapse(true);
          }
        }

        if (DOM.isWatchPage()) {
          if (/open panel/i.test(trigger.textContent)) {
            State.layout.lastAutoCollapsedWatchChatKey = DOM.getWatchPageKey();
          }
          // 面板也可能开在监听不到的位置，点击后补查一次
          Scheduler.scheduleApply(120);
        }
      }, true);

      // 悬停预览播放器全页共用、不在卡片里，盖上来后卡片就失去 :hover。
      // 这里记住鼠标所在的卡片：鼠标移到预览上时保持不变，描边、底色和三点菜单才不会闪一下又消失；
      // 同时记住它是不是大视频，预览圆角才能与底下的封面一致
      let hoveredCard = null;
      const setHoveredCard = (card) => {
        if (card === hoveredCard) return;
        hoveredCard?.classList.remove(Constants.Classes.CARD_HOVER);
        card?.classList.add(Constants.Classes.CARD_HOVER);
        hoveredCard = card;
      };
      const syncPreviewRadius = (card) => {
        if (!card) return;
        document.documentElement.classList.toggle(Constants.Classes.PREVIEW_ON_HERO, card.classList.contains(Constants.Classes.HERO_MAIN));
      };

      // 小尺寸悬停预览（高度 < 150px）里，让进度条预览图跟随鼠标并限制在播放器范围内。
      // 只在鼠标位于预览上时才监听移动
      const onPreviewMove = (event) => {
        const preview = event.target instanceof Element ? event.target.closest('ytd-video-preview') : null;
        const media = preview?.querySelector('.ytdVideoPreviewMediaContainer');
        const board = preview?.querySelector('.ytPlayerStoryboardHost');
        if (!media || !board) return;
        const mediaRect = media.getBoundingClientRect();
        if (mediaRect.height >= 150 || mediaRect.width <= 0) return;
        const half = board.getBoundingClientRect().width / 2;
        const margin = 4;
        const min = half + margin;
        const max = mediaRect.width - half - margin;
        const x = max > min ? Math.min(max, Math.max(min, event.clientX - mediaRect.left)) : mediaRect.width / 2;
        preview.style.setProperty('--tm-sb-left', `${Math.round(x)}px`);
      };
      let trackingPreview = false;
      const setPreviewTracking = (active) => {
        if (active === trackingPreview) return;
        trackingPreview = active;
        const method = active ? 'addEventListener' : 'removeEventListener';
        document[method]('mousemove', onPreviewMove, { capture: true, passive: true });
      };

      document.addEventListener('mouseover', (event) => {
        if (!(event.target instanceof Element)) return;
        const onPreview = !!event.target.closest('ytd-video-preview');
        setPreviewTracking(onPreview);
        if (onPreview) return;
        const card = DOM.isHomePage() ? event.target.closest('ytd-rich-item-renderer') : null;
        setHoveredCard(card);
        syncPreviewRadius(card);
      }, { capture: true, passive: true });
      document.addEventListener('focusin', (event) => {
        if (!DOM.isHomePage() || !(event.target instanceof Element)) return;
        syncPreviewRadius(event.target.closest('ytd-rich-item-renderer'));
      }, true);
      document.addEventListener('yt-navigate-start', () => setHoveredCard(null), true);
      Utils.whenRootReady(() => {
        document.documentElement.addEventListener('mouseleave', () => setHoveredCard(null));
      });
    },
  };

  // ============================================================================
  // 模块15: 初始化
  // ============================================================================
  const App = {
    /**
     * 初始化应用。脚本在 document-start 运行，这时页面可能连 <html> 都还没有：
     * 样式和布局标记一有 <html> 就加上，赶在 YouTube 画出第一帧之前；依赖具体元素的部分等元素出现再做
     */
    init() {
      ThemeManager.init();
      State.grid.currentColumns = Storage.loadHomeGridColumns();
      EventListeners.startNavigation();
      EventListeners.startWindow();
      EventListeners.startInteraction();

      Utils.whenRootReady(() => {
        Router.sync();
        Router.startWatching();
        Utils.whenBodyReady(() => {
          ObserverManager.update();
          Scheduler.scheduleApply();
        });
      });
    },
  };

  // 启动应用
  App.init();
})();
