const mermaidUrl = new URL('./vendor/mermaid.min.js', import.meta.url);
const renderedThemes = new WeakMap();
let mermaidLibrary;
let nextDiagramId = 0;
let renderQueue = Promise.resolve();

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
  message.textContent = '图表暂时无法显示。';
  figure.prepend(message);
}

async function renderDiagrams() {
  const figures = [...document.querySelectorAll('.markdown-diagram')];
  if (!figures.length) return;

  const dark = document.documentElement.dataset.theme === 'dark' || document.body.dataset.theme === 'dark';
  const theme = dark ? 'dark' : 'neutral';
  const pending = figures.filter(figure => renderedThemes.get(figure) !== theme);
  if (!pending.length) return;

  let mermaid;
  try {
    mermaid = await loadMermaid();
    mermaid.initialize({
      theme,
      startOnLoad: false,
      securityLevel: 'strict',
      htmlLabels: false,
      suppressErrorRendering: true
    });
  } catch (error) {
    pending.filter(figure => figure.isConnected).forEach(showSource);
    console.warn('Mermaid 加载失败', error);
    return;
  }

  for (const figure of pending) {
    if (!figure.isConnected) continue;
    const source = figure.querySelector('.markdown-diagram-source');
    const fallback = source.closest('.markdown-diagram-fallback') ?? source;

    try {
      const { svg, bindFunctions } = await mermaid.render(`markdown-diagram-${++nextDiagramId}`, source.textContent);
      if (!figure.isConnected) continue;

      let output = figure.querySelector('.markdown-diagram-output');
      if (!output) {
        output = document.createElement('div');
        output.className = 'markdown-diagram-output';
        output.tabIndex = 0;
        output.setAttribute('role', 'region');
        output.setAttribute('aria-label', 'Mermaid 图表');
        figure.append(output);
      }
      output.innerHTML = svg;

      const drawing = output.querySelector('svg');
      const width = drawing?.viewBox.baseVal.width;
      if (width > 0) {
        drawing.style.width = `${Math.ceil(width)}px`;
        drawing.style.maxWidth = 'none';
      }

      bindFunctions?.(output);
      figure.querySelector('.markdown-diagram-message')?.remove();
      fallback.hidden = true;
      renderedThemes.set(figure, theme);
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

const themeObserver = new MutationObserver(scheduleRender);
const themeAttributes = { attributeFilter: ['data-theme'] };
themeObserver.observe(document.documentElement, themeAttributes);
themeObserver.observe(document.body, themeAttributes);
