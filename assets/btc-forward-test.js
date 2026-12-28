(() => {
  const card = document.querySelector('[data-forward-chart]');
  if (!card) return;
  const stage = card.querySelector('.forward-stage');
  const canvas = stage.querySelector('canvas');
  const context = canvas.getContext('2d');
  const detail = card.querySelector('[data-forward-detail]');
  const slider = detail.querySelector('input');
  const output = detail.querySelector('output');
  const dateLabel = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const fullDate = new Intl.DateTimeFormat('en', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const returnLabel = new Intl.NumberFormat('en', {
    style: 'percent', signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2,
  });
  const priceLabel = new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const zoneNames = { low: 'Low', mid: 'Mid', high: 'High' };
  const scoreZone = (score) => score < 40 ? 'low' : score < 70 ? 'mid' : 'high';
  const oneDayMs = 86400000;
  let plot;
  let selected;
  let rows;
  let zoneRuns;
  let fills;
  let minimum;
  let maximum;

  function draw() {
    const width = stage.clientWidth;
    const height = stage.clientHeight;
    if (width < 180 || height < 100) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);

    const styles = getComputedStyle(card);
    const color = (name) => styles.getPropertyValue(name).trim();
    const ink = color('--ink');
    const muted = color('--muted');
    const grid = color('--line');
    const blue = color('--forward-blue');
    const benchmark = color('--forward-btc');
    const bg = color('--bg');

    const left = 39;
    const right = width - 17;
    const top = 24;
    const bottom = height - 40;
    const stepX = (right - left) / (rows.length - 1);
    plot = { left, right, stepX };
    const xAt = (index) => left + index * stepX;

    const yAt = (value) => bottom - (value - minimum) / (maximum - minimum) * (bottom - top);
    zoneRuns.forEach(({ zone, start, end }) => {
      const from = Math.max(left, xAt(start - 0.5));
      const to = Math.min(right, xAt(end - 0.5));
      context.fillStyle = color('--zone-' + zone + '-bg');
      context.fillRect(from, top, to - from, bottom - top);
      context.globalAlpha = 0.7;
      context.fillStyle = color('--zone-' + zone + '-ink');
      context.fillRect(from, bottom + 3, to - from, 7);
      context.globalAlpha = 1;
    });

    context.font = '11px Inter, system-ui, sans-serif';
    context.textBaseline = 'middle';
    context.textAlign = 'right';
    context.lineWidth = 1;
    for (let tick = minimum; tick <= maximum; tick += 10) {
      const y = yAt(tick);
      context.strokeStyle = tick === 100 ? muted : grid;
      context.setLineDash(tick === 100 ? [3, 4] : []);
      context.beginPath();
      context.moveTo(left, y);
      context.lineTo(right, y);
      context.stroke();
      context.fillStyle = muted;
      context.fillText(String(tick), left - 7, y);
    }
    context.setLineDash([]);

    const drawLine = (key, stroke, pattern, weight) => {
      context.strokeStyle = stroke;
      context.setLineDash(pattern);
      context.lineWidth = weight;
      context.lineJoin = 'round';
      context.lineCap = 'round';
      context.beginPath();
      rows.forEach((point, index) => {
        const x = xAt(index);
        const y = yAt(point[key]);
        if (index === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });
      context.stroke();
      context.setLineDash([]);
    };
    drawLine('benchmark', benchmark, [5, 4], 1.75);
    drawLine('strategy', blue, [], 2.5);

    const point = rows[selected];
    const cursor = xAt(selected);
    context.strokeStyle = muted;
    context.lineWidth = 1;
    context.setLineDash([2, 3]);
    context.beginPath();
    context.moveTo(cursor, top);
    context.lineTo(cursor, bottom);
    context.stroke();
    context.setLineDash([]);
    [[point.strategy, blue], [point.benchmark, benchmark]].forEach(([value, fill]) => {
      context.beginPath();
      context.arc(cursor, yAt(value), 3.8, 0, Math.PI * 2);
      context.fillStyle = fill;
      context.fill();
    });

    context.font = '600 10px Inter, system-ui, sans-serif';
    context.textAlign = 'left';
    fills.forEach((fill, date) => {
      const index = rows.findIndex((row) => row.date === date);
      if (index < 0) return;
      const x = xAt(index);
      const y = yAt(rows[index].strategy);
      context.fillStyle = blue;
      context.strokeStyle = bg;
      context.lineWidth = 1.5;
      context.beginPath();
      context.arc(x, y, 4.4, 0, Math.PI * 2);
      context.fill();
      context.stroke();
      context.fillStyle = ink;
      context.fillText(fill.side === 'buy' ? 'Buy' : 'Sell', x + 7, y - 11);
    });

    context.fillStyle = muted;
    context.font = '11px Inter, system-ui, sans-serif';
    const count = width < 480 ? 4 : 6;
    for (let tick = 0; tick < count; tick += 1) {
      const index = Math.round(tick * (rows.length - 1) / (count - 1));
      context.textAlign = tick === 0 ? 'left' : tick === count - 1 ? 'right' : 'center';
      context.fillText(dateLabel.format(rows[index].time), xAt(index), height - 11);
    }
  }

  function select(index) {
    selected = Math.min(rows.length - 1, Math.max(0, index));
    const point = rows[selected];
    slider.value = String(selected);
    const fill = fills.get(point.date);
    const details = [
      fullDate.format(point.time),
      'Strategy ' + returnLabel.format(point.strategy / 100 - 1),
      'BTC ' + returnLabel.format(point.benchmark / 100 - 1),
      zoneNames[point.zone] + ' zone (' + point.score + '/100)',
      point.invested ? 'Holding BTC' : 'In cash',
    ];
    if (fill) details.push((fill.side === 'buy' ? 'Buy ' : 'Sell ') + priceLabel.format(fill.price) + ' USDT');
    output.textContent = details.join(' · ');
    slider.setAttribute('aria-valuetext', details.join(', '));
    draw();
  }

  function inspect(event) {
    if (!plot) return;
    const x = event.clientX - canvas.getBoundingClientRect().left;
    if (x >= plot.left && x <= plot.right) select(Math.round((x - plot.left) / plot.stepX));
  }

  async function start() {
    const response = await fetch(card.dataset.source, { cache: 'no-cache' });
    if (!response.ok || !context) throw new Error('Chart unavailable');
    const payload = await response.json();
    rows = payload.rows.map(([date, strategy, benchmark, zone, invested, score]) => ({
      date, time: new Date(date + 'T00:00:00Z'), strategy, benchmark, zone, invested, score,
    }));
    if (rows.length < 2 || rows.some((row, index) => (
      ![row.time.valueOf(), row.strategy, row.benchmark].every(Number.isFinite)
      || (index > 0 && row.time - rows[index - 1].time !== oneDayMs)
      || !Number.isInteger(row.score) || row.score < 0 || row.score > 100
      || row.zone !== scoreZone(row.score)
    ))) throw new Error('Chart contains incomplete or misaligned values');

    zoneRuns = [];
    rows.forEach(({ zone }, index) => {
      const previous = zoneRuns[zoneRuns.length - 1];
      if (previous && previous.zone === zone) previous.end = index + 1;
      else zoneRuns.push({ zone, start: index, end: index + 1 });
    });

    const values = rows.flatMap((point) => [point.strategy, point.benchmark]);
    minimum = Math.floor(Math.min(...values) / 10) * 10;
    maximum = Math.max(minimum + 10, Math.ceil(Math.max(...values) / 10) * 10);
    fills = new Map(payload.trades.map((trade) => [trade.date, trade]));
    slider.max = String(rows.length - 1);
    slider.addEventListener('input', () => select(Number(slider.value)));
    canvas.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'touch') inspect(event);
    });
    canvas.addEventListener('pointerup', inspect);
    detail.hidden = false;
    select(rows.length - 1);
    new ResizeObserver(draw).observe(stage);
    new MutationObserver(draw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }

  start().catch(() => {
    stage.replaceChildren(Object.assign(document.createElement('p'), {
      className: 'forward-chart-error', textContent: 'Interactive chart unavailable.',
    }));
    stage.style.height = 'auto';
  });
})();
