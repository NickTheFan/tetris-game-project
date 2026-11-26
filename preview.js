/* ============================================================
   ThemePreview — превью темы оформления для меню и gameover.
   Используется одинаково в обоих файлах.
   ============================================================ */
window.ThemePreview = (function () {
  'use strict';

  const FONT_FAMILY = '"Press Start 2P", "Courier New", monospace';
  const GLYPH = '[]';

  const SAMPLE_COLORS = [
    '#00e5ff', '#ffe600', '#d500f9', '#00e676',
    '#ff1744', '#ff9100', '#2979ff'
  ];

  // Пара фигур, чтобы сразу было видно и форму, и цвет
  const PATTERN = [
    [0, 1, 1, 0, 0],
    [1, 1, 0, 1, 0],
    [0, 0, 1, 1, 1]
  ];

  function fitFont(ctx, cellW, cellH) {
    ctx.save();
    ctx.font = '100px ' + FONT_FAMILY;
    const w = ctx.measureText(GLYPH).width || 200;
    ctx.restore();
    const byWidth  = cellW * 0.94 * 100 / w;
    const byHeight = cellH * 0.80;
    return Math.max(6, Math.floor(Math.min(byWidth, byHeight))) + 'px ' + FONT_FAMILY;
  }

  function drawBlock(ctx, x, y, w, h, color, theme) {
    const cx = x + w / 2;
    const cy = y + h / 2;

    if (theme === 'ascii-color' || theme === 'ascii-bw') {
      ctx.fillStyle = (theme === 'ascii-bw') ? '#ffffff' : color;
      ctx.fillText(GLYPH, cx, cy);
      return;
    }

    const pad = 2;
    const rx = x + pad, ry = y + pad;
    const rw = w - pad * 2, rh = h - pad * 2;

    if (theme === 'block-color') {
      ctx.fillStyle = color;
      ctx.fillRect(rx, ry, rw, rh);
    } else if (theme === 'block-neon') {
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur  = 12;
      ctx.fillStyle   = color;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.restore();
    } else if (theme === 'rainbow') {
      const hue = (Date.now() / 40 + (x + y) * 3) % 360;
      const grd = ctx.createLinearGradient(rx, ry, rx + rw, ry + rh);
      grd.addColorStop(0, 'hsl(' + hue + ', 100%, 55%)');
      grd.addColorStop(1, 'hsl(' + ((hue + 60) % 360) + ', 100%, 55%)');
      ctx.fillStyle = grd;
      ctx.fillRect(rx, ry, rw, rh);
    }
  }

  function draw(ctx, canvas, w, h, theme) {
    const DPR = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * DPR) ||
        canvas.height !== Math.round(h * DPR)) {
      canvas.width  = Math.round(w * DPR);
      canvas.height = Math.round(h * DPR);
      canvas.style.width  = w + 'px';
      canvas.style.height = h + 'px';
    }
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);

    const rows = PATTERN.length;
    const cols = PATTERN[0].length;
    const cellW = Math.floor(w / (cols + 1));
    const cellH = Math.floor(h / (rows + 0.5));
    const offsetX = (w - cols * cellW) / 2;
    const offsetY = (h - rows * cellH) / 2;

    // Фоновая сетка точками
    ctx.fillStyle = '#2e2e2e';
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillRect(
          offsetX + (c + 0.5) * cellW - 1,
          offsetY + (r + 0.5) * cellH - 1,
          2, 2
        );
      }
    }

    ctx.font = fitFont(ctx, cellW, cellH);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    let colorIdx = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!PATTERN[r][c]) continue;
        drawBlock(
          ctx,
          offsetX + c * cellW,
          offsetY + r * cellH,
          cellW, cellH,
          SAMPLE_COLORS[colorIdx % SAMPLE_COLORS.length],
          theme
        );
        colorIdx++;
      }
    }
  }

  /* attach — привязывает canvas к функции getTheme().
     Если тема совпадает с animateFor (rainbow) — включает анимацию.
     Возвращает { update } — можно вызывать для принудительной перерисовки. */
  function attach(canvas, width, height, getTheme, animateFor) {
    const ctx = canvas.getContext('2d');
    let rafId = null;

    function render() {
      draw(ctx, canvas, width, height, getTheme());
      if (getTheme() === animateFor) {
        rafId = requestAnimationFrame(render);
      } else {
        rafId = null;
      }
    }

    function update() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      render();
    }

    update();
    return { update: update };
  }

  return { draw: draw, attach: attach };
})();