(() => {
  const charts = {
    chinext: {
      file: "./data/chinext-pe.json",
      sample: "周",
      source: "https://guzhi.suilang.net/i/399006/",
      sourceName: "数据及口径",
      note: "周频快照。每周取最后一个可用交易日，PE（TTM）由公开的股权风险溢价和国债收益率还原。",
    },
    "300308.SZ": {
      file: "./data/300308-pe.json",
      sample: "交易日",
      fullHistory: true,
      source: "https://data.eastmoney.com/gzfx/detail/300308.html",
      sourceName: "东方财富估值分析",
      note: "采用日频 PE（TTM），盈利口径为过去四季已披露的归母净利润。无有效正 PE 的日期留空，不参与分位计算。",
    },
  };
  const markup = `
  <p data-pe="load-status" role="status">正在读取历史估值…</p>
  <section hidden class="card" aria-label="市盈率历史分位">
    <div class="toolbar">
      <dl class="metrics" aria-live="polite">
        <div class="metric"><dt>最新市盈率（TTM）</dt><dd data-pe="latest"></dd></div>
        <div class="metric"><dt data-pe="rank-label">近 5 年百分位</dt><dd data-pe="rank"></dd></div>
      </dl>
      <label class="range">历史区间
        <select data-pe="years">
          <option value="1">1 年</option>
          <option value="3">3 年</option>
          <option value="5" selected>5 年</option>
          <option value="10">10 年</option>
        </select>
      </label>
    </div>
    <div class="chart">
      <canvas tabindex="0" aria-label="PE 历史曲线。可用左右方向键查看历史估值。"></canvas>
      <output data-pe="point" hidden aria-live="polite"></output>
    </div>
    <ul class="legend">
      <li style="--series: var(--pe)">PE（TTM）</li>
      <li style="--series: var(--low)">30% 分位线 <strong data-pe="p30"></strong></li>
      <li style="--series: var(--high)">70% 分位线 <strong data-pe="p70"></strong></li>
    </ul>
    <div class="notes">
      <p>估值截至 <time data-pe="as-of"></time> <span data-pe="sample"></span></p>
      <p>百分位表示当前 PE 在所选区间的位置。同值取并列中位秩。</p>
      <p data-pe="pe-source"></p>
    </div>
  </section>
  `;

  function mount(root, config) {
    root.innerHTML = markup;
    const byId = (id) => root.querySelector('[data-pe="' + id + '"]');
    const card = root.querySelector(".card");
    const status = byId("load-status");
    const period = byId("years");
    if (config.fullHistory) {
      period.lastElementChild.value = "0";
      period.lastElementChild.textContent = "全部历史";
    }
    const sourceLink = document.createElement("a");
    sourceLink.href = config.source;
    sourceLink.textContent = config.sourceName;
    byId("pe-source").append(config.note + " ", sourceLink);
    const tip = byId("point");
    const canvas = root.querySelector("canvas");
    const context = canvas.getContext("2d");
    const time = (iso) => Date.parse(iso + "T00:00:00Z");
    const multiples = (value) => value.toFixed(2) + " 倍";
    let history, latest, points, low, high, active, plot;

    function quantile(sorted, fraction) {
      const position = (sorted.length - 1) * fraction;
      const from = Math.floor(position);
      return sorted[from] + (sorted[Math.ceil(position)] - sorted[from]) * (position - from);
    }

    function update() {
      const years = Number(period.value);
      const cutoff = new Date(time(latest[0]));
      cutoff.setUTCFullYear(cutoff.getUTCFullYear() - years);
      points = years ? history.filter(([day]) => time(day) >= cutoff.getTime()) : history;
      const values = points.map(([, pe]) => pe).filter(pe => pe !== null).sort((a, b) => a - b);
      low = values.length ? quantile(values, .3) : null;
      high = values.length ? quantile(values, .7) : null;
      const below = values.filter((pe) => pe < latest[1]).length;
      const equal = values.filter((pe) => pe === latest[1]).length;
      byId("latest").textContent = latest[1] === null ? "暂无有效 PE" : multiples(latest[1]);
      byId("rank-label").textContent = years ? "近 " + years + " 年百分位" : "全部历史百分位";
      byId("rank").textContent = latest[1] === null ? "—" : ((below + equal / 2) / values.length * 100).toFixed(1) + "%";
      byId("as-of").textContent = latest[0];
      byId("as-of").dateTime = latest[0];
      byId("p30").textContent = values.length ? multiples(low) : "—";
      byId("p70").textContent = values.length ? multiples(high) : "—";
      byId("sample").textContent = "· " + points[0][0] + " 至 " + latest[0] + " · " + values.length + " 个有效" + config.sample + "样本";
      selectPoint(null);
    }

    function draw() {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const c = context;
      const left = 43, right = width - 10, top = 15, bottom = height - 31;
      const start = time(points[0][0]), end = time(latest[0]);
      const highest = Math.max(1, ...points.map(([, pe]) => pe ?? 0));
      const power = 10 ** Math.floor(Math.log10(highest / 5));
      const step = [1, 2, 2.5, 5, 10].find(tick => tick * power >= highest / 5) * power;
      const ceiling = Math.ceil(highest / step) * step;
      const x = (day) => left + (time(day) - start) / (end - start || 1) * (right - left);
      const y = (pe) => bottom - pe / ceiling * (bottom - top);
      plot = { x, y, left, right, top, bottom, width };
      function rule(level, color, dash = []) {
        c.beginPath();
        c.strokeStyle = color;
        c.lineWidth = 1;
        c.setLineDash(dash);
        c.moveTo(left, level);
        c.lineTo(right, level);
        c.stroke();
        c.setLineDash([]);
      }

      c.font = "12px system-ui";
      c.fillStyle = "#536861";
      c.textAlign = "right";
      for (let i = 0; i <= Math.round(ceiling / step); i++) {
        const pe = i * step;
        rule(y(pe), "#e6eeea");
        c.fillText(String(Number(pe.toPrecision(5))), left - 8, y(pe) + 4);
      }
      c.textAlign = "left";
      c.fillText(points[0][0], left, bottom + 22);
      c.textAlign = "right";
      c.fillText(latest[0], right, bottom + 22);

      const segments = [];
      let segment = [];
      for (const [day, pe] of points) {
        if (pe !== null) {
          segment.push([x(day), y(pe)]);
        } else if (segment.length) {
          segments.push(segment);
          segment = [];
        }
      }
      if (segment.length) segments.push(segment);

      function trace(coordinates) {
        c.beginPath();
        c.moveTo(...coordinates[0]);
        for (const point of coordinates.slice(1)) c.lineTo(...point);
      }

      for (const coordinates of segments) {
        trace(coordinates);
        c.lineTo(coordinates.at(-1)[0], bottom);
        c.lineTo(coordinates[0][0], bottom);
        c.closePath();
        c.fillStyle = "#edf6ff";
        c.fill();
      }
      if (segments.length) {
        rule(y(low), "#11785d", [5, 4]);
        rule(y(high), "#b34c51", [5, 4]);
      }
      c.strokeStyle = "#176cb0";
      c.lineWidth = 2;
      c.lineJoin = "round";
      for (const coordinates of segments) {
        trace(coordinates);
        c.stroke();
      }

      const [day, pe] = points[active ?? points.length - 1];
      if (active !== null) {
        c.beginPath();
        c.moveTo(x(day), top);
        c.lineTo(x(day), bottom);
        c.strokeStyle = "#7892a0";
        c.lineWidth = 1;
        c.stroke();
      }
      if (pe === null) return;
      c.beginPath();
      c.arc(x(day), y(pe), 3.5, 0, Math.PI * 2);
      c.fillStyle = "#176cb0";
      c.fill();
    }

    function selectPoint(index) {
      active = index;
      draw();
      tip.hidden = index === null;
      if (index === null) return;
      const [day, pe] = points[index];
      tip.textContent = day + " · " + (pe === null ? "暂无有效 PE" : multiples(pe));
      tip.style.left = Math.max(0, Math.min(plot.x(day) + 8, plot.width - tip.offsetWidth)) + "px";
    }

    function inspectPoint(event) {
      const location = event.clientX - canvas.getBoundingClientRect().left;
      const index = points.reduce((nearest, [day], i) =>
        Math.abs(plot.x(day) - location) < Math.abs(plot.x(points[nearest][0]) - location) ? i : nearest, 0);
      if (index !== active) selectPoint(index);
    }
    canvas.addEventListener("pointermove", inspectPoint);
    canvas.addEventListener("pointerdown", inspectPoint);
    canvas.addEventListener("pointerleave", () => selectPoint(null));
    canvas.addEventListener("blur", () => selectPoint(null));
    canvas.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const change = event.key === "ArrowLeft" ? -1 : 1;
      selectPoint(Math.max(0, Math.min(points.length - 1, (active ?? points.length - 1) + change)));
    });
    period.addEventListener("change", update);
    async function loadHistory() {
      try {
        const response = await fetch(config.file, { cache: "no-cache" });
        if (!response.ok) throw new Error("HTTP " + response.status);
        history = await response.json();
        if (!Array.isArray(history) || history.length < 2 ||
            !history.every(([day, pe], i) => Number.isFinite(time(day)) &&
              (pe === null || (Number.isFinite(pe) && pe > 0)) && (i === 0 || day > history[i - 1][0]))) {
          throw new Error("Invalid PE history");
        }
        latest = history[history.length - 1];
        card.hidden = false;
        status.hidden = true;
        update();
        new ResizeObserver(() => selectPoint(active)).observe(canvas);
      } catch (error) {
        card.hidden = true;
        status.hidden = false;
        status.textContent = "暂时无法读取历史估值数据，请稍后刷新。";
        console.error(error);
      }
    }

    loadHistory();
  }

  const index = document.querySelector('[data-pe-chart="chinext"]');
  if (index) mount(index, charts.chinext);
  document.addEventListener("stock-ready", ({ detail }) => {
    const root = document.querySelector('[data-pe-chart="' + CSS.escape(detail.symbol) + '"]');
    if (!root) return;
    document.querySelector("#stock-pe-section").hidden = false;
    document.querySelector("#stock-pe-nav").hidden = false;
    mount(root, charts[detail.symbol]);
  });
})();
