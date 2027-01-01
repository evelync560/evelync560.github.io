(() => {
  const section = document.querySelector('[data-cxmt-backtest]');
  if (!section) return;

  const number = (value, digits = 2) => value.toFixed(digits).replace('-', '−');
  const signed = (value, digits = 2) => (value > 0 ? '+' : '') + number(value, digits);
  const dateLabel = (value) => value.slice(5, 10).replace('-', '/');

  const sessionKey = (time) => time.slice(0, 10) + (time.slice(11) <= '11:30' ? ' morning' : ' afternoon');

  function chartFrame(canvas, draw) {
    const stage = canvas.parentElement;
    const tooltip = stage.querySelector('.chart-tooltip');
    const keyboardValue = document.createElement('span');
    keyboardValue.className = 'backtest-sr';
    keyboardValue.setAttribute('role', 'status');
    stage.append(keyboardValue);
    let active = -1;
    let geometry;

    const render = () => {
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      if (!width || !height) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2.5);
      const pixelWidth = Math.round(width * ratio);
      const pixelHeight = Math.round(height * ratio);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const theme = getComputedStyle(canvas);
      const color = Object.fromEntries(['ink', 'muted', 'line', 'accent', 'accent-soft', 'positive', 'negative', 'bg']
        .map((key) => [key, theme.getPropertyValue('--' + key).trim()]));
      ctx.font = '10px Inter, system-ui, sans-serif';
      ctx.textBaseline = 'middle';

      geometry = draw({ ctx, width, height, color, active });
      if (active < 0) {
        tooltip.hidden = true;
        return;
      }
      const { title, rows, x } = geometry.describe(active);
      const heading = document.createElement('strong');
      heading.textContent = title;
      const values = rows.map(([key, value]) => {
        const line = document.createElement('span');
        const label = document.createElement('span');
        const amount = document.createElement('b');
        label.textContent = key;
        amount.textContent = value;
        line.append(label, amount);
        return line;
      });
      tooltip.replaceChildren(heading, ...values);
      tooltip.hidden = false;
      const side = x < width / 2 ? x + 10 : x - tooltip.offsetWidth - 10;
      tooltip.style.left = Math.max(0, Math.min(width - tooltip.offsetWidth, side)) + 'px';
      tooltip.style.top = '12px';
    };

    const pointer = (event) => {
      if (!geometry) return;
      const bounds = canvas.getBoundingClientRect();
      active = geometry.pick(event.clientX - bounds.left);
      render();
    };
    canvas.addEventListener('pointermove', pointer);
    canvas.addEventListener('pointerdown', pointer);
    canvas.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'touch' || document.activeElement === canvas) return;
      active = -1;
      render();
    });
    canvas.addEventListener('blur', () => { active = -1; render(); });
    canvas.addEventListener('keydown', (event) => {
      if (!geometry || !['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape'].includes(event.key)) return;
      event.preventDefault();
      const last = geometry.count - 1;
      if (event.key === 'Escape') active = -1;
      else if (event.key === 'Home') active = 0;
      else if (event.key === 'End') active = last;
      else active = Math.max(0, Math.min(last, active + (event.key === 'ArrowRight' ? 1 : -1)));
      render();
      const reading = active >= 0 && geometry.describe(active);
      keyboardValue.textContent = reading ? [reading.title, ...reading.rows.map((pair) => pair.join(' '))].join('. ') : '';
    });
    new ResizeObserver(render).observe(stage);
    new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    render();
    return render;
  }

  function stroke(ctx, x1, y1, x2, y2, color, dash = []) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  function plotGrid(ctx, bounds, values, color, format) {
    const [min, max] = values;
    const { left, right, top, bottom } = bounds;
    const y = (value) => bottom - (value - min) / (max - min) * (bottom - top);
    ctx.fillStyle = color.muted;
    ctx.textAlign = 'right';
    for (let i = 0; i <= 4; i++) {
      const tick = min + (max - min) * i / 4;
      stroke(ctx, left, y(tick), right, y(tick), color.line);
      ctx.fillText(format(tick), left - 6, y(tick));
    }
    if (min < 0 && max > 0) stroke(ctx, left, y(0), right, y(0), color.muted, [3, 4]);
    return y;
  }

  function series(ctx, rows, column, x, y, ink, { area, dash, breakAt } = {}) {
    ctx.save();
    ctx.beginPath();
    rows.forEach((row, i) => {
      if (!Number.isFinite(row[column])) return;
      if (i === 0 || !Number.isFinite(rows[i - 1][column]) || breakAt?.(row, rows[i - 1])) ctx.moveTo(x(i), y(row[column]));
      else ctx.lineTo(x(i), y(row[column]));
    });
    ctx.lineWidth = 1.85;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = ink;
    ctx.setLineDash(dash || []);
    ctx.stroke();
    if (area) {
      ctx.lineTo(x(rows.length - 1), y(0));
      ctx.lineTo(x(0), y(0));
      ctx.closePath();
      ctx.globalAlpha = .14;
      ctx.fillStyle = ink;
      ctx.fill();
    }
    ctx.restore();
  }

  function dot(ctx, x, y, fill, outline, radius = 3.7) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = outline;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.lineWidth = 1;
  }

  function seriesGeometry(rows, left, right, describe) {
    const x = (i) => left + i * (right - left) / (rows.length - 1);
    return {
      x, count: rows.length,
      pick: (offset) => offset < left || offset > right ? -1 : Math.round((offset - left) / (right - left) * (rows.length - 1)),
      describe: (i) => ({ ...describe(rows[i], i), x: x(i) }),
    };
  }

  function equityChart(canvas, rows, overlap) {
    const benchmark = section.querySelector('[data-cxmt-benchmark]');
    let showBenchmark = false;
    const render = chartFrame(canvas, ({ ctx, width, height, color, active }) => {
      const left = 49, right = width - 12, top = 30, lower = Math.round(height * .71), bottom = height - 26;
      const layout = seriesGeometry(rows, left, right, (r) => ({
        title: r[0],
        rows: [['Pair net return', signed(r[1]) + '%'], ['Pair drawdown', number(r[2]) + '%'],
          ...(showBenchmark ? [['A-share return', signed(r[3]) + '%'], ['A-share drawdown', number(r[4]) + '%']] : [])],
      }));
      const x = layout.x;
      const priorStart = rows.findIndex((r) => r[0] === overlap[0]);
      const priorEnd = rows.findIndex((r) => r[0] === overlap[1]);
      ctx.fillStyle = color['accent-soft'];
      ctx.fillRect(x(priorStart), top, x(priorEnd) - x(priorStart), bottom - top);
      const scale = (col, alt, maxPad, step) => {
        const values = rows.flatMap((r) => showBenchmark ? [r[col], r[alt]] : [r[col]]);
        return [Math.floor(Math.min(0, ...values) / step) * step || -step,
          maxPad ? Math.ceil(Math.max(step, ...values) / step) * step : 0];
      };
      const step = showBenchmark ? 10 : 1;
      const yNet = plotGrid(ctx, { left, right, top, bottom: lower - 39 }, scale(1, 3, true, step), color,
        (v) => number(v, showBenchmark ? 0 : 1) + '%');
      const yDd = plotGrid(ctx, { left, right, top: lower, bottom }, scale(2, 4, false, showBenchmark ? 10 : .5), color,
        (v) => number(v, showBenchmark ? 0 : 1) + '%');
      series(ctx, rows, 1, x, yNet, color.accent);
      series(ctx, rows, 2, x, yDd, color.accent, { area: true });
      if (showBenchmark) {
        series(ctx, rows, 3, x, yNet, color.muted, { dash: [5, 4] });
        series(ctx, rows, 4, x, yDd, color.muted, { dash: [5, 4] });
      }

      ctx.fillStyle = color.muted;
      ctx.textAlign = 'left';
      ctx.fillText('CUMULATIVE NET RETURN', left, top - 16);
      ctx.fillText('DRAWDOWN', left, lower - 17);
      const ticks = width < 460 ? 4 : 6;
      ctx.textAlign = 'center';
      for (let i = 0; i < ticks; i++) {
        const index = Math.round(i * (rows.length - 1) / (ticks - 1));
        ctx.fillText(dateLabel(rows[index][0]), x(index), bottom + 15);
      }
      if (active >= 0) {
        const point = rows[active];
        stroke(ctx, x(active), top, x(active), bottom, color.muted, [3, 3]);
        dot(ctx, x(active), yNet(point[1]), color.accent, color.bg);
        dot(ctx, x(active), yDd(point[2]), color.accent, color.bg);
        if (showBenchmark) {
          dot(ctx, x(active), yNet(point[3]), color.muted, color.bg);
          dot(ctx, x(active), yDd(point[4]), color.muted, color.bg);
        }
      }
      return layout;
    });

    benchmark.addEventListener('click', () => {
      showBenchmark = !showBenchmark;
      benchmark.setAttribute('aria-pressed', String(showBenchmark));
      benchmark.textContent = showBenchmark ? 'Hide A-share buy and hold' : 'Show A-share buy and hold';
      section.querySelector('[data-cxmt-benchmark-legend]').hidden = !showBenchmark;
      render();
    });
  }

  function attributionChart(canvas, rows) {
    let running = 0;
    const steps = rows.map(([label, short, delta], i) => {
      const total = i === rows.length - 1;
      const from = total ? 0 : running;
      running = total ? delta : running + delta;
      return { label, short, delta, from, to: running, total };
    });
    chartFrame(canvas, ({ ctx, width, height, color, active }) => {
      const left = 38, right = width - 8, top = 22, bottom = height - 34;
      const band = (right - left) / steps.length;
      const center = (i) => left + (i + .5) * band;
      const max = Math.ceil(Math.max(...steps.flatMap((step) => [step.from, step.to])) + 1);
      const y = plotGrid(ctx, { left, right, top, bottom }, [0, max], color, (n) => number(n, 1));
      const bar = band * .55;
      steps.forEach((step, i) => {
        const x = center(i);
        const upperY = y(Math.max(step.from, step.to));
        const lowerY = y(Math.min(step.from, step.to));
        const ink = step.total ? color.accent : step.delta >= 0 ? color.positive : color.negative;
        ctx.fillStyle = ink;
        ctx.globalAlpha = active < 0 || active === i ? 1 : .52;
        ctx.fillRect(x - bar / 2, upperY, bar, Math.max(2, lowerY - upperY));
        ctx.globalAlpha = 1;
        if (i < steps.length - 1) stroke(ctx, x + bar / 2, y(step.to), center(i + 1) - bar / 2, y(step.to), color.muted, [3, 3]);
        ctx.textAlign = 'center';
        ctx.fillStyle = color.ink;
        const labelY = step.delta < 0 && lowerY - upperY < 14 ? lowerY + 10 : upperY - 9;
        ctx.fillText(signed(step.delta), x, labelY);
        ctx.fillStyle = color.muted;
        ctx.fillText(step.short, x, bottom + 18);
      });
      return {
        count: steps.length,
        pick: (x) => x < left || x >= right ? -1 : Math.floor((x - left) / band),
        describe: (i) => ({ title: steps[i].label, x: center(i), rows: [
          [steps[i].total ? 'Net return' : 'Contribution', signed(steps[i].delta) + (steps[i].total ? '%' : ' pp')],
          ...(!steps[i].total ? [['Subtotal', signed(steps[i].to) + '%']] : []),
        ] }),
      };
    });
  }

  function tradeChart(canvas, trade) {
    const { rows, entry, exit } = trade;
    const startOfBar = (timestamp) => {
      const close = Date.parse(timestamp.replace(' ', 'T') + ':00Z');
      return new Date(close - 5 * 60 * 1000).toISOString().slice(11, 16);
    };
    chartFrame(canvas, ({ ctx, width, height, color, active }) => {
      const left = 34, right = width - 12, top = 22, bottom = height - 72;
      const fillLane = bottom + 20;
      const layout = seriesGeometry(rows, left, right, (row, i) => {
        const time = row[0].slice(11);
        const action = i === entry ? 'entry' : i === exit ? 'exit' : null;
        return {
          title: row[0] + ' Beijing',
          rows: [['Signal bar', startOfBar(row[0]) + '–' + time],
            ['Z-score at close', number(row[1])], ['Price basis at close', signed(row[2]) + '%'],
            ...(action ? [['Simulated ' + action, time + ' next-bar open']] : []),
            ...(i === exit ? [['Exit rule', '90-minute limit']] : [])],
        };
      });
      const x = layout.x;
      const z = rows.map((r) => r[1]);
      ctx.fillStyle = color['accent-soft'];
      ctx.fillRect(x(entry), top, x(exit) - x(entry), bottom - top);
      const y = plotGrid(ctx, { left, right, top, bottom }, [Math.floor(Math.min(-1, ...z)), Math.ceil(Math.max(3.3, ...z))],
        color, (v) => number(v, 1));
      [[0, 'Reversion exit 0'], [1.2, 'Entry floor 1.2'], [3, 'Entry ceiling 3']].forEach(([limit, label]) => {
        stroke(ctx, left, y(limit), right, y(limit), color.muted, [3, 4]);
        ctx.fillStyle = color.muted;
        ctx.textAlign = 'right';
        ctx.fillText(label, right - 2, y(limit) - 8);
      });
      series(ctx, rows, 1, x, y, color.accent, { breakAt: (a, b) => sessionKey(a[0]) !== sessionKey(b[0]) });
      stroke(ctx, left, fillLane, right, fillLane, color.line);
      [[entry, 'Entry', color.positive], [exit, 'Exit', color.accent]].forEach(([i, label, ink]) => {
        const pointX = x(i);
        const signalY = y(rows[i][1]);
        const alignRight = pointX > width * .7;
        const textX = pointX + (alignRight ? -8 : 8);
        stroke(ctx, pointX, signalY, pointX, fillLane, ink, [2, 4]);
        dot(ctx, pointX, signalY, ink, color.bg, 4.5);
        ctx.fillStyle = color.bg;
        ctx.fillRect(pointX - 3.5, fillLane - 3.5, 7, 7);
        ctx.strokeStyle = ink;
        ctx.strokeRect(pointX - 3.5, fillLane - 3.5, 7, 7);
        ctx.fillStyle = ink;
        ctx.textAlign = alignRight ? 'right' : 'left';
        ctx.fillText(label + ' signal', textX, signalY + 12);
        ctx.fillText(label + ' fill ' + rows[i][0].slice(11), textX, fillLane);
      });
      const nextDay = rows.findIndex((row) => row[0].slice(0, 10) !== rows[0][0].slice(0, 10));
      stroke(ctx, x(nextDay - .5), top, x(nextDay - .5), bottom, color.muted, [2, 4]);
      ctx.fillStyle = color.muted;
      ctx.textAlign = 'center';
      ctx.fillText(dateLabel(rows[0][0]), x((nextDay - 1) / 2), fillLane + 23);
      ctx.fillText(dateLabel(rows[nextDay][0]), x((nextDay + rows.length - 1) / 2), fillLane + 23);
      if (active >= 0) {
        stroke(ctx, x(active), top, x(active), bottom, color.muted, [3, 3]);
        dot(ctx, x(active), y(rows[active][1]), color.accent, color.bg);
      }
      return layout;
    });
  }

  function researchChart(canvas, research, first, last) {
    const rows = research.rows.slice(first, last);
    const positions = research.positions.filter((trade) => trade.entry < last && trade.exit >= first);
    const signals = new Map(positions.flatMap((trade) => [
      [trade.entrySignal, { trade, label: 'Entry', fill: trade.entry }],
      [trade.exitSignal, { trade, label: trade.reason, fill: trade.exit }],
    ]));
    const days = rows.flatMap((row, i) => i === 0 || row[0].slice(0, 10) !== rows[i - 1][0].slice(0, 10) ? [i] : []);
    const levels = rows.flatMap((row) => row.slice(1, 5).filter(Number.isFinite));

    chartFrame(canvas, ({ ctx, width, height, color, active }) => {
      const left = 42, right = width - 12, top = 14, bottom = height - 26;
      const layout = seriesGeometry(rows, left, right, (row, i) => {
        const signal = signals.get(first + i);
        return {
          title: row[0] + ' Beijing',
          rows: [
            ['Log basis at close', signed(row[1]) + '%'],
            ...(row[2] === null ? [] : [
              ['Rolling mean', signed(row[2]) + '%'],
              ['Entry band', signed(row[3]) + '% to ' + signed(row[4]) + '%'],
              ['Z-score at close', number(row[5])],
            ]),
            ...(signal ? [
              ['Signal', '#' + signal.trade.id + ' ' + signal.label],
              ['Next-bar fill', research.rows[signal.fill][0]],
              ...(signal.label === 'Entry' ? [] : [['Trade net', signed(signal.trade.net) + '%']]),
            ] : []),
          ],
        };
      });
      const x = layout.x;
      const y = plotGrid(ctx, { left, right, top, bottom },
        [Math.floor(Math.min(...levels)), Math.ceil(Math.max(...levels))], color, (v) => number(v, 1));
      positions.forEach((trade) => {
        const start = x(Math.max(0, trade.entry - first));
        const end = x(Math.min(rows.length - 1, trade.exit - first));
        ctx.save();
        ctx.globalAlpha = .12;
        ctx.fillStyle = trade.net >= 0 ? color.positive : color.negative;
        ctx.fillRect(start, top, end - start, bottom - top);
        ctx.restore();
      });
      ctx.fillStyle = color.muted;
      ctx.textAlign = 'center';
      days.forEach((start, i) => {
        if (i > 0) stroke(ctx, x(start - .5), top, x(start - .5), bottom, color.line);
        const end = (days[i + 1] ?? rows.length) - 1;
        ctx.fillText(dateLabel(rows[start][0]), x((start + end) / 2), bottom + 14);
      });
      const breakAt = (a, b) => sessionKey(a[0]) !== sessionKey(b[0]);
      series(ctx, rows, 2, x, y, color.muted, { breakAt });
      series(ctx, rows, 3, x, y, color.positive, { dash: [5, 3], breakAt });
      series(ctx, rows, 4, x, y, color.positive, { dash: [2, 4], breakAt });
      series(ctx, rows, 1, x, y, color.ink, { breakAt });
      signals.forEach(({ label }, index) => {
        const i = index - first;
        if (i < 0 || i >= rows.length) return;
        const pointX = x(i), pointY = y(rows[i][1]);
        if (label === 'Entry') {
          ctx.beginPath();
          ctx.moveTo(pointX, pointY - 5);
          ctx.lineTo(pointX + 5, pointY + 4);
          ctx.lineTo(pointX - 5, pointY + 4);
          ctx.closePath();
          ctx.fillStyle = color.positive;
          ctx.fill();
        } else if (label === 'Time exit') {
          ctx.fillStyle = color.negative;
          ctx.fillRect(pointX - 4, pointY - 4, 8, 8);
        } else {
          dot(ctx, pointX, pointY, color.accent, color.bg, 4.5);
        }
      });
      if (active >= 0) {
        stroke(ctx, x(active), top, x(active), bottom, color.muted, [3, 3]);
        dot(ctx, x(active), y(rows[active][1]), color.ink, color.bg);
      }
      return layout;
    });
  }

  fetch(section.dataset.source, { cache: 'no-cache' })
    .then((response) => {
      if (!response.ok) throw new Error('Backtest data request failed: ' + response.status);
      return response.json();
    })
    .then(({ nav, overlap, attribution, trade, research }) => {
      const get = (type) => section.querySelector('[data-backtest-chart="' + type + '"]');
      equityChart(get('nav'), nav, overlap);
      attributionChart(get('waterfall'), attribution);
      tradeChart(get('trade'), trade);
      document.querySelectorAll('[data-research-bars]').forEach((canvas) => {
        const [first, last] = canvas.dataset.researchBars.split(':').map(Number);
        researchChart(canvas, research, first, last);
      });
    })
    .catch((error) => {
      console.warn(error);
      document.querySelectorAll('#backtest .interactive-chart-stage, #in-sample .interactive-chart-stage').forEach((stage) => {
        const fallback = document.createElement('p');
        fallback.className = 'method-note';
        fallback.textContent = 'Interactive data temporarily unavailable.';
        stage.replaceChildren(fallback);
      });
    });
})();
