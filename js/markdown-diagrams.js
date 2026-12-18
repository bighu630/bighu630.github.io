const mermaidUrl = new URL('./vendor/mermaid.min.js', import.meta.url);
const renderedThemes = new WeakMap();
const boundFigures = new WeakSet();
let mermaidLibrary;
let nextDiagramId = 0;
let renderQueue = Promise.resolve();

const FONT_STACK = '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, sans-serif';

const THEME_CONFIG = {
  light: {
    theme: 'base',
    themeVariables: {
      darkMode: false,
      background: '#ffffff',
      fontFamily: FONT_STACK,
      fontSize: '14px',
      primaryColor: '#edf7f4',
      primaryTextColor: '#1b2832',
      primaryBorderColor: '#2c8a7b',
      secondaryColor: '#f2f6fa',
      secondaryTextColor: '#1e2c3a',
      secondaryBorderColor: '#7b95ad',
      tertiaryColor: '#f8fafc',
      tertiaryTextColor: '#314254',
      tertiaryBorderColor: '#cbd7e3',
      lineColor: '#587085',
      textColor: '#1e2a35',
      mainBkg: '#edf7f4',
      nodeBorder: '#2c8a7b',
      clusterBkg: '#f7fafb',
      clusterBorder: '#cfe0e3',
      defaultLinkColor: '#587085',
      titleColor: '#1b2832',
      edgeLabelBackground: '#ffffff',
      actorBkg: '#edf7f4',
      actorBorder: '#2c8a7b',
      actorTextColor: '#1b2832',
      actorLineColor: '#7a90a3',
      signalColor: '#486075',
      signalTextColor: '#1b2832',
      labelBoxBkgColor: '#f5f8fa',
      labelBoxBorderColor: '#cbd7e3',
      labelTextColor: '#273847',
      noteBkgColor: '#fef9e7',
      noteBorderColor: '#d9a441',
      noteTextColor: '#4a3810'
    }
  },
  dark: {
    theme: 'base',
    themeVariables: {
      darkMode: true,
      background: '#1e222a',
      fontFamily: FONT_STACK,
      fontSize: '14px',
      primaryColor: '#1a3335',
      primaryTextColor: '#e6f1f5',
      primaryBorderColor: '#48c2ad',
      secondaryColor: '#232a36',
      secondaryTextColor: '#dce6f0',
      secondaryBorderColor: '#6b8299',
      tertiaryColor: '#1a1f28',
      tertiaryTextColor: '#c7d4e2',
      tertiaryBorderColor: '#3a4657',
      lineColor: '#8ba2b8',
      textColor: '#e2ebf4',
      mainBkg: '#1a3335',
      nodeBorder: '#48c2ad',
      clusterBkg: '#191d25',
      clusterBorder: '#344154',
      defaultLinkColor: '#8ba2b8',
      titleColor: '#eef4fa',
      edgeLabelBackground: '#1e222a',
      actorBkg: '#1a3335',
      actorBorder: '#48c2ad',
      actorTextColor: '#e6f1f5',
      actorLineColor: '#6e8499',
      signalColor: '#a2b8cc',
      signalTextColor: '#e6f1f5',
      labelBoxBkgColor: '#232934',
      labelBoxBorderColor: '#3f4d61',
      labelTextColor: '#dbe5f0',
      noteBkgColor: '#322b1b',
      noteBorderColor: '#cfa246',
      noteTextColor: '#f5e6c4'
    }
  }
};

function isDarkMode() {
  const root = document.documentElement;
  const scheme = root.getAttribute('color-scheme');
  if (scheme === 'dark') return true;
  if (scheme === 'light') return false;

  const dataTheme = root.dataset.theme || document.body?.dataset?.theme;
  if (dataTheme === 'dark') return true;
  if (dataTheme === 'light') return false;

  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function loadMermaid() {
  mermaidLibrary ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = mermaidUrl.href;
    script.onload = () => {
      if (typeof window.mermaid?.render === 'function') {
        resolve(window.mermaid);
      } else {
        reject(new Error('Mermaid 未成功初始化'));
      }
    };
    script.onerror = () => reject(new Error('无法读取站点的 Mermaid 文件'));
    document.head.append(script);
  }).catch(error => {
    mermaidLibrary = undefined;
    throw error;
  });
  return mermaidLibrary;
}

function showSource(figure) {
  if (figure.querySelector('.markdown-diagram-output, .markdown-diagram-message')) return;

  const message = document.createElement('div');
  message.className = 'markdown-diagram-message';
  message.setAttribute('role', 'status');
  message.textContent = '图表暂时无法显示，可展开下方源码查看。';
  const fallback = figure.querySelector('.markdown-diagram-fallback');
  if (fallback) {
    fallback.hidden = false;
    figure.insertBefore(message, fallback);
  } else {
    figure.prepend(message);
  }
}

let modalState = null;

function ensureModal() {
  if (modalState) return modalState;

  const overlay = document.createElement('div');
  overlay.className = 'markdown-diagram-modal';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', '图表放大预览');
  overlay.hidden = true;

  overlay.innerHTML = `
    <div class="markdown-diagram-modal-card">
      <div class="markdown-diagram-modal-bar">
        <span class="markdown-diagram-modal-title"></span>
        <div class="markdown-diagram-modal-controls">
          <button type="button" class="markdown-diagram-btn" data-zoom="out" aria-label="缩小">−</button>
          <button type="button" class="markdown-diagram-btn" data-zoom="reset" aria-label="重置缩放">100%</button>
          <button type="button" class="markdown-diagram-btn" data-zoom="in" aria-label="放大">+</button>
          <button type="button" class="markdown-diagram-btn markdown-diagram-btn-close" data-zoom="close" aria-label="关闭">关闭</button>
        </div>
      </div>
      <div class="markdown-diagram-modal-viewport">
        <div class="markdown-diagram-modal-canvas"></div>
      </div>
    </div>
  `;

  const titleEl = overlay.querySelector('.markdown-diagram-modal-title');
  const viewport = overlay.querySelector('.markdown-diagram-modal-viewport');
  const canvas = overlay.querySelector('.markdown-diagram-modal-canvas');
  const resetBtn = overlay.querySelector('[data-zoom="reset"]');

  let scale = 1;
  let tx = 0;
  let ty = 0;
  let dragging = false;
  let startX = 0;
  let startY = 0;

  function applyTransform() {
    canvas.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    resetBtn.textContent = `${Math.round(scale * 100)}%`;
  }

  function setScale(next) {
    scale = Math.min(3.5, Math.max(0.4, next));
    applyTransform();
  }

  function close() {
    overlay.hidden = true;
    document.body.classList.remove('markdown-modal-open');
    canvas.innerHTML = '';
  }

  overlay.addEventListener('click', event => {
    if (event.target === overlay) {
      close();
      return;
    }
    const btn = event.target.closest('[data-zoom]');
    if (!btn) return;
    const action = btn.dataset.zoom;
    if (action === 'close') close();
    else if (action === 'in') setScale(scale + 0.25);
    else if (action === 'out') setScale(scale - 0.25);
    else if (action === 'reset') {
      tx = 0;
      ty = 0;
      setScale(1);
    }
  });

  viewport.addEventListener('wheel', event => {
    event.preventDefault();
    const delta = event.deltaY < 0 ? 0.15 : -0.15;
    setScale(scale + delta);
  }, { passive: false });

  viewport.addEventListener('pointerdown', event => {
    dragging = true;
    startX = event.clientX - tx;
    startY = event.clientY - ty;
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add('is-dragging');
  });

  viewport.addEventListener('pointermove', event => {
    if (!dragging) return;
    tx = event.clientX - startX;
    ty = event.clientY - startY;
    applyTransform();
  });

  function stopDrag() {
    dragging = false;
    viewport.classList.remove('is-dragging');
  }

  viewport.addEventListener('pointerup', stopDrag);
  viewport.addEventListener('pointercancel', stopDrag);

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !overlay.hidden) close();
  });

  document.body.append(overlay);

  modalState = {
    open(svgEl, title) {
      const vb = svgEl.viewBox?.baseVal;
      const rect = svgEl.getBoundingClientRect();
      const naturalW = (vb && vb.width > 0) ? vb.width : (rect.width || 800);
      const naturalH = (vb && vb.height > 0) ? vb.height : (rect.height || 500);

      titleEl.textContent = title || '图表预览';
      overlay.hidden = false;
      document.body.classList.add('markdown-modal-open');

      const maxW = Math.max(320, viewport.clientWidth - 48);
      const maxH = Math.max(240, viewport.clientHeight - 48);
      const fitRatio = Math.min(maxW / naturalW, maxH / naturalH, 1.5);
      const targetW = Math.max(120, Math.round(naturalW * fitRatio));
      const targetH = Math.max(80, Math.round(naturalH * fitRatio));

      const oldId = svgEl.id;
      const markup = oldId
        ? svgEl.outerHTML.replaceAll(oldId, `${oldId}-modal`)
        : svgEl.outerHTML;
      canvas.innerHTML = markup;

      const clone = canvas.querySelector('svg');
      if (clone) {
        clone.removeAttribute('style');
        clone.setAttribute('width', String(targetW));
        clone.setAttribute('height', String(targetH));
        clone.style.width = `${targetW}px`;
        clone.style.height = `${targetH}px`;
        clone.style.maxWidth = 'none';
        clone.style.maxHeight = 'none';
      }

      scale = 1;
      tx = 0;
      ty = 0;
      applyTransform();
    }
  };
  return modalState;
}

function bindFigureActions(figure) {
  if (boundFigures.has(figure)) return;
  boundFigures.add(figure);

  figure.addEventListener('click', event => {
    const btn = event.target.closest('[data-diagram-action]');
    if (!btn) return;

    const action = btn.dataset.diagramAction;
    if (action === 'zoom') {
      const svg = figure.querySelector('.markdown-diagram-output svg');
      if (!svg) return;
      const title = figure.dataset.diagramTitle || figure.querySelector('.markdown-diagram-title')?.textContent || '图表预览';
      ensureModal().open(svg, title);
    } else if (action === 'source') {
      const fallback = figure.querySelector('.markdown-diagram-fallback');
      if (!fallback) return;
      const willShow = fallback.hidden;
      fallback.hidden = !willShow;
      fallback.open = willShow;
      btn.setAttribute('aria-expanded', String(willShow));
      btn.classList.toggle('is-active', willShow);
    }
  });
}

function fitDiagramSvg(output, drawing) {
  if (!drawing) return;
  const viewBox = drawing.viewBox?.baseVal;
  const intrinsicWidth = viewBox && viewBox.width > 0 ? viewBox.width : drawing.getBoundingClientRect().width;
  const availableWidth = Math.max(320, output.clientWidth - 24);

  if (intrinsicWidth > 0 && intrinsicWidth > availableWidth * 1.65) {
    // 特别宽的图避免被缩得过小，允许舒适横向滚动
    drawing.style.width = `${Math.ceil(Math.min(intrinsicWidth, availableWidth * 1.65))}px`;
    drawing.style.maxWidth = 'none';
  } else if (intrinsicWidth > 0) {
    drawing.style.width = `${Math.ceil(intrinsicWidth)}px`;
    drawing.style.maxWidth = '100%';
  }
  drawing.style.height = 'auto';
}

async function renderDiagrams() {
  const figures = [...document.querySelectorAll('.markdown-diagram')];
  if (!figures.length) return;

  const mode = isDarkMode() ? 'dark' : 'light';
  const pending = figures.filter(figure => renderedThemes.get(figure) !== mode);
  if (!pending.length) return;

  let mermaid;
  try {
    mermaid = await loadMermaid();
    const palette = THEME_CONFIG[mode];
    mermaid.initialize({
      theme: palette.theme,
      themeVariables: palette.themeVariables,
      startOnLoad: false,
      securityLevel: 'strict',
      htmlLabels: false,
      suppressErrorRendering: true,
      flowchart: {
        curve: 'basis',
        padding: 14,
        nodeSpacing: 36,
        rankSpacing: 40,
        useMaxWidth: true
      },
      sequence: {
        useMaxWidth: true,
        diagramMarginX: 16,
        diagramMarginY: 16,
        actorMargin: 48,
        boxMargin: 10,
        messageMargin: 36
      }
    });
  } catch (error) {
    pending.filter(figure => figure.isConnected).forEach(showSource);
    console.warn('Mermaid 加载失败', error);
    return;
  }

  for (const figure of pending) {
    if (!figure.isConnected) continue;
    bindFigureActions(figure);
    const source = figure.querySelector('.markdown-diagram-source');
    const fallback = source?.closest('.markdown-diagram-fallback') ?? source;
    if (!source) continue;

    try {
      const { svg, bindFunctions } = await mermaid.render(`markdown-diagram-${++nextDiagramId}`, source.textContent);
      if (!figure.isConnected) continue;

      let output = figure.querySelector('.markdown-diagram-output');
      if (!output) {
        output = document.createElement('div');
        output.className = 'markdown-diagram-output';
        output.tabIndex = 0;
        output.setAttribute('role', 'region');
        output.setAttribute('aria-label', figure.dataset.diagramTitle || 'Mermaid 图表');
        if (fallback) {
          figure.insertBefore(output, fallback);
        } else {
          figure.append(output);
        }
      }
      output.innerHTML = svg;

      const drawing = output.querySelector('svg');
      fitDiagramSvg(output, drawing);

      bindFunctions?.(output);
      figure.querySelector('.markdown-diagram-message')?.remove();
      const sourceBtn = figure.querySelector('[data-diagram-action="source"]');
      if (fallback && sourceBtn?.getAttribute('aria-expanded') !== 'true') {
        fallback.hidden = true;
      }
      renderedThemes.set(figure, mode);
    } catch (error) {
      showSource(figure);
      console.warn('Mermaid 图表渲染失败', error);
    }
  }
}

function scheduleRender() {
  renderQueue = renderQueue.then(renderDiagrams);
}

scheduleRender();
document.addEventListener('pjax:complete', scheduleRender);
window.volantis?.pjax?.push?.(scheduleRender);
window.volantis?.dark?.push?.(scheduleRender);

const themeObserver = new MutationObserver(scheduleRender);
const themeAttributes = { attributeFilter: ['color-scheme', 'data-theme'] };
themeObserver.observe(document.documentElement, themeAttributes);
if (document.body) themeObserver.observe(document.body, themeAttributes);

const colorSchemeMedia = window.matchMedia('(prefers-color-scheme: dark)');
if (typeof colorSchemeMedia.addEventListener === 'function') {
  colorSchemeMedia.addEventListener('change', scheduleRender);
} else if (typeof colorSchemeMedia.addListener === 'function') {
  colorSchemeMedia.addListener(scheduleRender);
}
