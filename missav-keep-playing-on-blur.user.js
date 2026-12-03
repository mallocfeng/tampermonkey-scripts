// ==UserScript==
// @name         MissAV Keep Playing On Blur
// @namespace    local.missav
// @version      1.5
// @description  Prevent MissAV from pausing video when tab/window loses focus, widen layout to 2000px, and block ads/popunders
// @match        https://missav.ai/*
// @match        https://missav.ws/*
// @run-at       document-start
// @grant        none
// @downloadURL https://update.greasyfork.org/scripts/571961/MissAV%20Keep%20Playing%20On%20Blur.user.js
// @updateURL https://update.greasyfork.org/scripts/571961/MissAV%20Keep%20Playing%20On%20Blur.meta.js
// ==/UserScript==

(function () {
  'use strict';

  const MAX_WIDTH = 'min(2000px, 100vw)';

  // ==========================================================================
  // 广告屏蔽
  // ==========================================================================

  // 广告 iframe / 跳转链接用到的域名（实测 2026-12）
  const AD_HOSTS = [
    'mayzaent.com',       // 顶部横幅 / 播放器下方横幅 / 角落浮窗
    'myavlive.com',       // Stripchat 白标：直播小窗、播放器下方直播条、导航 Live Sex
    'greentrafsa.com',    // 角落直播小窗跳转
    'mavrtracktor.com',   // 播放页右侧 300x250
    'snaptrckr',          // 播放页右侧 300x250（域名会换后缀）
    'rallytrck',          // 角落浮窗（域名会换后缀）
    'tsyndicate.com',     // TrafficStars 300x250 / popunder
  ];

  // 站点广告位统一写法：<div class="lg:hidden|hidden lg:block"><div class="mx-auto" style="width: 300px; height: 100px;">...
  const AD_SLOT = 'div.mx-auto:is([style*="width: 300px"],[style*="width: 728px"],[style*="width: 468px"],[style*="width: 160px"])';

  // 这些选择器既用于 CSS 隐藏，也用于 JS 删除节点
  const AD_SELECTORS = [
    // 横幅广告位外层（加 body 前缀提高优先级，压过下面 4. 里强制显示 .hidden.lg:block 的规则）
    `body div:has(> ${AD_SLOT} iframe)`,
    `body div:has(> ${AD_SLOT} [id^="ts_"])`,
    `body div:has(> ${AD_SLOT} > script[data-ts-spot])`,
    ...AD_HOSTS.map((h) => `iframe[src*="${h}"]`),
    // 播放器下方的直播条
    '[x-ref="stripchat"]',
    // 右下角直播小窗（Stripchat Spot，class 带 hash 后缀）
    'body > div[class*="root--"][class*="slideAnimation--"]',
    'body > div[class*="root--"][class*="bottomRight--"]',
    'body > div[class*="root--"][class*="bottomLeft--"]',
    // 右下角 300x100 浮窗（站点自己拼的 fixed right-2 bottom-2）
    'body > div.fixed.right-2.bottom-2',
    // 简介下方的 sponsored 推广链接列表（bit.ly）
    'ul:has(> li > a[rel~="sponsored"])',
    // 导航 / 页脚里的直播和合作站外链
    'li:has(> a[href*="myavlive.com"])',
    'a[href*="myavlive.com"]',
    'li:has(> a[href*="theporndude.com"])',
    'li:has(> a[href*="jerkdolls.com"])',
  ];

  function injectAdCSS() {
    if (document.getElementById('__missav_adblock_style')) return;
    const style = document.createElement('style');
    style.id = '__missav_adblock_style';
    style.textContent = `${AD_SELECTORS.join(',\n')} { display: none !important; }`;
    (document.head || document.documentElement).appendChild(style);
  }

  // 真正删掉广告节点：只隐藏的话直播 iframe 仍会在后台拉流、占带宽和 CPU
  function removeAds() {
    const slots = new Set();
    document.querySelectorAll(
      `${AD_SLOT} iframe, ${AD_SLOT} [id^="ts_"], ${AD_SLOT} > script[data-ts-spot]`
    ).forEach((el) => {
      const slot = el.closest('div.mx-auto');
      if (slot) slots.add(slot.parentElement || slot);
    });
    slots.forEach((el) => removeWithEmptyParents(el));

    document.querySelectorAll(AD_SELECTORS.join(',')).forEach((el) => {
      if (el.isConnected) removeWithEmptyParents(el);
    });
  }

  // 删掉节点后，如果父容器只剩空白（比如右侧栏的 .space-y-6.mb-6），一起删掉
  function removeWithEmptyParents(el) {
    let parent = el.parentElement;
    el.remove();
    for (let i = 0; i < 2 && parent && parent !== document.body; i++) {
      if (parent.children.length > 0 || parent.textContent.trim()) break;
      const next = parent.parentElement;
      parent.remove();
      parent = next;
    }
  }

  // 播放器外层 <div @click="pop()" @keyup.space.window="pop()">：第一次点播放器
  // 或按空格就会 window.open('/pop?url=tsyndicate...') 弹出 popunder。
  // document-start 阶段在 Alpine 初始化前把这两个属性去掉。
  const POP_ATTRS = ['@click', '@keyup.space.window', 'x-on:click', 'x-on:keyup.space.window'];

  function stripPopHandlers(root) {
    const nodes = root.querySelectorAll
      ? root.querySelectorAll(POP_ATTRS.map((a) => `[${CSS.escape(a)}]`).join(','))
      : [];
    const list = root.nodeType === 1 ? [root, ...nodes] : [...nodes];
    list.forEach((el) => {
      POP_ATTRS.forEach((a) => {
        const v = el.getAttribute(a);
        if (v && /\bpop\(\)/.test(v)) el.removeAttribute(a);
      });
    });
  }

  // 兜底：Alpine 已经绑定了 pop() 的话，拦掉 window.open
  function blockPopunderOpen() {
    const realOpen = window.open;
    window.open = function (url, ...rest) {
      const s = String(url || '');
      if (/^\/pop\?|\/pop\?url=|tsyndicate\.com/.test(s)) {
        console.debug('[MissAV] blocked popunder:', s);
        return null;
      }
      return realOpen.call(this, url, ...rest);
    };
  }

  // 让 Stripchat Spot（右下角直播小窗）变成空实现，不再挂载和拉流
  function stubStripchatSpot() {
    const Noop = function () {
      return { mount() {}, unmount() {}, destroy() {} };
    };
    try {
      Object.defineProperty(window, 'StripchatSpot', {
        configurable: false,
        get: () => Noop,
        set: () => {},
      });
    } catch {}
  }

  blockPopunderOpen();
  stubStripchatSpot();
  injectAdCSS();

  let adTimer = 0;
  const adObserver = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const n of m.addedNodes) {
        if (n.nodeType === 1) stripPopHandlers(n);
      }
    }
    if (!adTimer) {
      adTimer = setTimeout(() => {
        adTimer = 0;
        removeAds();
      }, 200);
    }
  });
  adObserver.observe(document.documentElement, { childList: true, subtree: true });

  // ==========================================================================
  // 页面加宽
  // ==========================================================================

  function injectWidthCSS() {
    if (document.getElementById('__missav_widen_style')) return;
    const style = document.createElement('style');
    style.id = '__missav_widen_style';
    style.textContent = `
      /* 1. 只放大"页面级"大容器，且容器里不能包含 form（避免搜索框被撑大） */
      .max-w-6xl:not(:has(form)),
      .max-w-7xl:not(:has(form)),
      .max-w-screen-xl:not(:has(form)),
      .max-w-screen-2xl:not(:has(form)),
      .container:not(:has(form)) {
        max-width: ${MAX_WIDTH} !important;
        margin-left: auto !important;
        margin-right: auto !important;
      }

      /* 2. 布局根节点 */
      #app, #__nuxt, #__next, main, [role="main"] {
        max-width: ${MAX_WIDTH} !important;
        margin-left: auto !important;
        margin-right: auto !important;
      }

      /* 3. 视频播放器主区域 */
      .player, .plyr, .video-player, [class*="video-container"] {
        max-width: ${MAX_WIDTH} !important;
        margin-left: auto !important;
        margin-right: auto !important;
      }

      /* 4. 强制显示窄屏被折叠的顶部导航菜单
         MissAV 用 Tailwind 的 hidden + (md|lg|xl):flex/block 做响应式折叠，
         这里把 hidden 在所有宽度下都恢复为对应的 display。 */
      .hidden.md\\:flex,        .hidden.lg\\:flex,        .hidden.xl\\:flex,        .hidden.\\32 xl\\:flex        { display: flex !important; }
      .hidden.md\\:inline-flex, .hidden.lg\\:inline-flex, .hidden.xl\\:inline-flex, .hidden.\\32 xl\\:inline-flex { display: inline-flex !important; }
      .hidden.md\\:block,       .hidden.lg\\:block,       .hidden.xl\\:block,       .hidden.\\32 xl\\:block       { display: block !important; }
      .hidden.md\\:inline-block,.hidden.lg\\:inline-block,.hidden.xl\\:inline-block,.hidden.\\32 xl\\:inline-block{ display: inline-block !important; }
      .hidden.md\\:grid,        .hidden.lg\\:grid,        .hidden.xl\\:grid,        .hidden.\\32 xl\\:grid        { display: grid !important; }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function isInsideOverlay(el) {
    // 跳过弹窗/对话框/抽屉等：自身或祖先是 fixed/sticky，或带有 modal/dialog/drawer/popup 关键字
    let node = el;
    let depth = 0;
    while (node && node !== document.body && depth < 12) {
      const cs = getComputedStyle(node);
      if (cs.position === 'fixed' || cs.position === 'sticky') return true;
      const cls = (node.className && typeof node.className === 'string') ? node.className.toLowerCase() : '';
      if (/modal|dialog|drawer|popup|overlay|backdrop|toast/.test(cls)) return true;
      const role = node.getAttribute && node.getAttribute('role');
      if (role && /dialog|alertdialog/.test(role)) return true;
      node = node.parentElement;
      depth++;
    }
    return false;
  }

  function applyMaxWidthInline() {
    // 兜底：只放大"页面级"容器（max-width >= 1000px 且 < 2000px），跳过弹窗里的元素
    const all = document.body?.querySelectorAll('*');
    if (!all) return;
    all.forEach((el) => {
      const cs = getComputedStyle(el);
      const mw = parseFloat(cs.maxWidth);
      // 只挑"页面级"容器（≥1150px），跳过弹窗、跳过含 form 的容器（搜索/登录等）
      if (mw >= 1150 && mw < 2000 && !isInsideOverlay(el) && !el.querySelector('form')) {
        el.style.setProperty('max-width', MAX_WIDTH, 'important');
        el.style.setProperty('margin-left', 'auto', 'important');
        el.style.setProperty('margin-right', 'auto', 'important');
      }
    });
  }

  injectWidthCSS();
  // DOM 渲染完后扫一遍，再用 MutationObserver 持续盯防
  const runInline = () => {
    applyMaxWidthInline();
  };
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    runInline();
  } else {
    document.addEventListener('DOMContentLoaded', runInline);
  }
  window.addEventListener('load', runInline);

  // 防抖：document-start 起解析期间变动非常多，合并成一次全量扫描
  let widenTimer = 0;
  const mo = new MutationObserver(() => {
    if (widenTimer) return;
    widenTimer = setTimeout(() => {
      widenTimer = 0;
      applyMaxWidthInline();
    }, 150);
  });
  mo.observe(document.documentElement, { childList: true, subtree: true });
  // 30 秒后停止持续观察，避免一直消耗性能
  setTimeout(() => mo.disconnect(), 30000);

  // 页面级补丁（伪装可见、拦截失焦事件）只需要做一次
  let globalsPatched = false;
  function patchGlobals() {
    if (globalsPatched) return;
    globalsPatched = true;

    try {
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        get: () => false,
      });
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'visible',
      });
      Object.defineProperty(document, 'webkitHidden', {
        configurable: true,
        get: () => false,
      });
      Object.defineProperty(document, 'webkitVisibilityState', {
        configurable: true,
        get: () => 'visible',
      });
    } catch {}

    const stopBlurPause = (event) => {
      event.stopImmediatePropagation();
    };

    document.addEventListener('visibilitychange', stopBlurPause, true);
    document.addEventListener('blur', stopBlurPause, true);
    window.addEventListener('blur', stopBlurPause, true);
  }

  // 失焦时忽略 pause()，页面有焦点时正常暂停
  function guardPause(target) {
    const realPause = target.pause?.bind(target);
    target.pause = (...args) => {
      if (document.hidden || !document.hasFocus()) {
        return;
      }
      return realPause?.(...args);
    };
  }

  // 播放器和 <video> 各自独立打补丁：播放器晚于 30 秒才创建、
  // 或之后被重建（window.player / <video> 被替换），新实例也会被补上
  function patchPlayer() {
    const player = window.player;
    const video = player?.media || document.querySelector('video');

    if (!player || !video) {
      return;
    }

    patchGlobals();

    if (!player.__keepPlayingPatched) {
      player.__keepPlayingPatched = true;
      try {
        if (player.config) {
          player.config.autopause = false;
        }
      } catch {}
      guardPause(player);
    }

    if (!video.__keepPlayingPatched) {
      video.__keepPlayingPatched = true;
      guardPause(video);
    }
  }

  // 持续检查（开销只是两次属性读取），不再 30 秒后放弃
  patchPlayer();
  setInterval(patchPlayer, 500);
})();
