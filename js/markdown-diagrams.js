const mermaidUrl = 'https://cdn.jsdelivr.net/npm/mermaid@11.17.2/dist/mermaid.esm.min.mjs';
const renderedThemes = new WeakMap();
let nextDiagramId = 0;
let renderQueue = Promise.resolve();

function showSource(figure) {
  if (figure.querySelector('.markdown-diagram-output, .markdown-diagram-message')) return;

  const message = document.createElement('div');
  message.className = 'markdown-diagram-message';
  message.setAttribute('role', 'status');
  message.textContent = '图表暂时无法显示，以下是原始内容。';
  figure.prepend(message);
}

async function renderDiagrams() {
  const figures = [...document.querySelectorAll('.markdown-diagram')];
  if (!figures.length) return;

  const dark = document.documentElement.dataset.theme === 'dark' || document.body.dataset.theme === 'dark';
  const theme = dark ? 'dark' : 'default';
  const pending = figures.filter(figure => renderedThemes.get(figure) !== theme);
  if (!pending.length) return;

  let mermaid;
  try {
    ({ default: mermaid } = await import(mermaidUrl));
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
      source.hidden = true;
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
