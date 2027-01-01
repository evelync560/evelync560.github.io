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

  function equityChart(canvas, rows, settings) {
    return chartFrame(canvas, ({ ctx, width, height, color, active }) => {
      const { drawdown, showBenchmark } = settings();
      const column = drawdown ? 2 : 1;
      const alternate = column + 2;
      const formatValue = drawdown ? number : signed;
      const left = 48, right = width - 19, top = 12, bottom = height - 25;
      const layout = seriesGeometry(rows, left, right, (row) => ({
        title: row[0],
        rows: [
          [drawdown ? 'Pair drawdown' : 'Pair net return', formatValue(row[column]) + '%'],
          ...(showBenchmark ? [[drawdown ? 'A-share drawdown' : 'A-share return', formatValue(row[alternate]) + '%']] : []),
        ],
      }));
      const x = layout.x;
      const values = rows.flatMap((row) => showBenchmark ? [row[column], row[alternate]] : [row[column]]);
      const step = showBenchmark ? 10 : drawdown ? .5 : 1;
      const min = Math.floor(Math.min(0, ...values) / step) * step;
      const max = drawdown ? 0 : Math.ceil(Math.max(step, ...values) / step) * step;
      const y = plotGrid(ctx, { left, right, top, bottom }, [min || -step, max], color,
        (value) => number(value, showBenchmark ? 0 : 1) + '%');
      series(ctx, rows, column, x, y, color.accent, { area: drawdown });
      if (showBenchmark) series(ctx, rows, alternate, x, y, color.muted, { dash: [5, 4] });

      ctx.fillStyle = color.muted;
      ctx.textAlign = 'center';
      const ticks = width < 460 ? 4 : 6;
      for (let i = 0; i < ticks; i++) {
        const index = Math.round(i * (rows.length - 1) / (ticks - 1));
        ctx.fillText(dateLabel(rows[index][0]), x(index), bottom + 15);
      }
      if (active >= 0) {
        stroke(ctx, x(active), top, x(active), bottom, color.muted, [3, 3]);
        dot(ctx, x(active), y(rows[active][column]), color.accent, color.bg);
        if (showBenchmark) dot(ctx, x(active), y(rows[active][alternate]), color.muted, color.bg);
      }
      return layout;
    });
  }

  function performanceChart(figure, nav, attribution) {
    const daily = figure.querySelector('[data-backtest-chart="nav"]');
    const waterfall = figure.querySelector('[data-backtest-chart="waterfall"]');
    const benchmark = figure.querySelector('[data-cxmt-benchmark]');
    const legend = figure.querySelector('[data-cxmt-benchmark-legend]');
    const details = figure.querySelector('[data-performance-details]');
    const controls = [...figure.querySelectorAll('[data-performance-view]')];
    const description = {
      returns: 'Daily cumulative net return · Combined notional',
      drawdown: 'Daily drawdown from the running peak',
      attribution: 'Contribution to net return · Percentage points',
    };
    let view = 'returns';
    let showBenchmark = false;
    const dailyRender = equityChart(daily, nav, () => ({ drawdown: view === 'drawdown', showBenchmark }));
    const breakdownRender = attributionChart(waterfall, attribution);

    controls.forEach((button) => button.addEventListener('click', () => {
      view = button.dataset.performanceView;
      const showAttribution = view === 'attribution';
      for (const control of controls) control.setAttribute('aria-pressed', String(control === button));
      daily.parentElement.hidden = showAttribution;
      waterfall.parentElement.hidden = !showAttribution;
      benchmark.hidden = showAttribution;
      legend.hidden = showAttribution || !showBenchmark;
      daily.setAttribute('aria-label', view === 'drawdown' ? 'Daily drawdown' : 'Daily cumulative net return');
      details.textContent = description[view];
      if (showAttribution) breakdownRender();
      else dailyRender();
    }));
    benchmark.addEventListener('click', () => {
      showBenchmark = !showBenchmark;
      benchmark.setAttribute('aria-pressed', String(showBenchmark));
      legend.hidden = !showBenchmark;
      dailyRender();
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
    return chartFrame(canvas, ({ ctx, width, height, color, active }) => {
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

  function tradeZChart(canvas, timeline) {
    const { rows, entrySignal, entryFill, exitSignal, exitFill } = timeline;
    const signals = new Map([[entrySignal, 'Entry'], [exitSignal, 'Exit']]);
    const fills = new Map([[entryFill, 'Entry'], [exitFill, 'Exit']]);
    const nextDay = rows.findIndex((row) => row[0].slice(0, 10) !== rows[0][0].slice(0, 10));
    const scores = rows.map((row) => row[2]);
    const limits = [Math.floor(Math.min(0, ...scores)), Math.ceil(Math.max(3, ...scores))];
    return chartFrame(canvas, ({ ctx, width, height, color, active }) => {
      const left = 35, right = width - 11, top = 12, bottom = height - 55;
      const lane = bottom + 18;
      const layout = seriesGeometry(rows, left, right, ([start, end, z, basis], i) => {
        const signal = signals.get(i);
        const fill = fills.get(i);
        return {
          title: start + '–' + end.slice(11) + ' Beijing',
          rows: [
            ...(signal ? [[signal + ' signal at close', end.slice(11)]] : []),
            ...(fill ? [[fill + ' fill at open', start.slice(11)], ['Signal Z from prior bar', number(rows[i - 1][2])]] : []),
            ['Z at this bar’s close', number(z)],
            ['Price basis at close', signed(basis) + '%'],
          ],
        };
      });
      const x = layout.x;
      const slot = x(1) - x(0);
      const y = plotGrid(ctx, { left, right, top, bottom }, limits, color, (value) => number(value, 1));
      [1.2, 3].forEach((level) => stroke(ctx, left, y(level), right, y(level), color.positive, [4, 3]));
      fills.forEach((_, i) => {
        ctx.fillStyle = color['accent-soft'];
        ctx.fillRect(x(i) - slot / 2, top, slot, bottom - top);
        stroke(ctx, x(i), bottom, x(i), lane, color.accent, [2, 3]);
      });
      stroke(ctx, x(nextDay - .5), top, x(nextDay - .5), bottom, color.muted, [2, 4]);
      series(ctx, rows, 2, x, y, color.accent, { breakAt: (a, b) => sessionKey(a[0]) !== sessionKey(b[0]) });
      stroke(ctx, left, lane, right, lane, color.line);
      if (active >= 0) {
        stroke(ctx, x(active), top, x(active), bottom, color.muted, [3, 3]);
        dot(ctx, x(active), y(rows[active][2]), color.accent, color.bg);
      }
      signals.forEach((_, i) => dot(ctx, x(i), y(rows[i][2]), color.ink, color.bg, 4.3));
      fills.forEach((label, i) => {
        const point = x(i);
        const before = point > width / 2;
        ctx.fillStyle = color.accent;
        ctx.fillRect(point - 3.5, lane - 3.5, 7, 7);
        ctx.textAlign = before ? 'right' : 'left';
        ctx.fillText(label + ' fill ' + rows[i][0].slice(11), point + (before ? -7 : 7), lane);
      });
      ctx.textAlign = 'center';
      ctx.fillStyle = color.muted;
      ctx.fillText(dateLabel(rows[0][0]), x((nextDay - 1) / 2), bottom + 40);
      ctx.fillText(dateLabel(rows[nextDay][0]), x((nextDay + rows.length - 1) / 2), bottom + 40);
      return layout;
    });
  }

  function tradeChart(figure, trade) {
    const controls = [...figure.querySelectorAll('[data-trade-view]')];
    const zView = figure.querySelector('[data-trade-z-view]');
    const priceView = figure.querySelector('[data-trade-price-view]');
    const zRender = tradeZChart(zView.querySelector('canvas'), trade.timeline);
    const units = figure.querySelector('[data-trade-units]');
    const legs = {
      stock: { column: 1, digits: 2, unit: 'CNY', name: 'CXMT A-share' },
      perp: { column: 5, digits: 4, unit: 'USD', name: 'Hyperliquid perpetual' },
    };
    let leg = 'stock';

    const renderers = [...figure.querySelectorAll('[data-trade-phase]')].map((canvas) => {
      const { rows, signal, fill, z } = trade[canvas.dataset.tradePhase];
      return chartFrame(canvas, ({ ctx, width, height, color, active }) => {
        const { column, digits, unit } = legs[leg];
        const left = leg === 'stock' ? 44 : 53, right = width - 7, top = 12, bottom = height - 40;
        const step = (right - left) / rows.length;
        const x = (i) => left + (i + .5) * step;
        const high = Math.max(...rows.map((row) => row[column + 1]));
        const low = Math.min(...rows.map((row) => row[column + 2]));
        const padding = (high - low) * .11;
        const signalColor = color.ink;
        const fillColor = color.accent;
        ctx.save();
        ctx.globalAlpha = .06;
        ctx.fillStyle = signalColor;
        ctx.fillRect(x(signal) - step / 2, top, step, bottom - top);
        ctx.restore();
        ctx.fillStyle = color['accent-soft'];
        ctx.fillRect(x(fill) - step / 2, top, step, bottom - top);
        const y = plotGrid(ctx, { left, right, top, bottom }, [low - padding, high + padding], color, (v) => number(v, digits));
        const bodyWidth = Math.min(19, step * .44);
        rows.forEach((row, i) => {
          const [open, high, low, close] = row.slice(column, column + 4);
          const ink = close > open ? color.positive : close < open ? color.negative : color.muted;
          stroke(ctx, x(i), y(high), x(i), y(low), ink);
          ctx.fillStyle = ink;
          ctx.fillRect(x(i) - bodyWidth / 2, Math.min(y(open), y(close)), bodyWidth, Math.max(2, Math.abs(y(open) - y(close))));
          ctx.fillStyle = color.muted;
          ctx.textAlign = 'center';
          ctx.fillText(row[0].slice(11), x(i), bottom + 13);
        });
        if (active >= 0) stroke(ctx, x(active), top, x(active), bottom, color.muted, [2, 4]);

        const closeY = y(rows[signal][column + 3]);
        const openY = y(rows[fill][column]);
        dot(ctx, x(signal), closeY, signalColor, color.bg, 4);
        ctx.fillStyle = fillColor;
        ctx.fillRect(x(fill) - 4, openY - 4, 8, 8);
        ctx.strokeStyle = color.bg;
        ctx.strokeRect(x(fill) - 4, openY - 4, 8, 8);
        ctx.textAlign = 'center';
        ctx.fillStyle = signalColor;
        ctx.fillText('Signal', x(signal), bottom + 28);
        ctx.fillStyle = fillColor;
        ctx.fillText('Fill', x(fill), bottom + 28);

        return {
          count: rows.length,
          pick: (offset) => offset < left || offset >= right ? -1 : Math.floor((offset - left) / step),
          describe: (i) => {
            const [time] = rows[i];
            const close = new Date(Date.parse(time.replace(' ', 'T') + ':00Z') + 5 * 60 * 1000).toISOString().slice(11, 16);
            const priceRows = ['Open', 'High', 'Low', 'Close'].map((label, j) =>
              [label, number(rows[i][column + j], digits) + ' ' + unit]);
            const action = i === signal ? [['Signal at close', close], ['Pair Z at close', number(z)]] :
              i === fill ? [['Next-bar fill at open', time.slice(11)]] : [];
            return { title: time + '–' + close + ' Beijing', x: x(i), rows: [...action, ...priceRows] };
          },
        };
      });
    });
    controls.forEach((button) => button.addEventListener('click', () => {
      const view = button.dataset.tradeView;
      for (const control of controls) control.setAttribute('aria-pressed', String(control === button));
      const showZ = view === 'z';
      zView.hidden = !showZ;
      priceView.hidden = showZ;
      if (showZ) {
        units.textContent = 'Log-basis Z-score at each bar’s close';
        zRender();
      } else {
        leg = view;
        units.textContent = legs[leg].name + ' · ' + legs[leg].unit;
        renderers.forEach((render) => render());
      }
    }));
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
    .then(({ nav, attribution, trade, research }) => {
      performanceChart(section.querySelector('[data-cxmt-performance]'), nav, attribution);
      tradeChart(section.querySelector('[data-cxmt-trade-example]'), trade);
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
