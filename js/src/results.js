// The results, kept in this browser: numbers for data analysis, a histogram and a graph over time.
// Hidden until the button in the corner is pressed.
{
    const KEY = 'reactiontime-results';
    const $ = id => document.getElementById(id);
    const panel = $('results'), toggle = $('results-toggle');
    let data = []; // { t: seconds, at: when, out: left out of the analysis }
    let bins = 0;  // 0: as many as the square root of the results
    const shown = { average: true, median: true, semi: false, sd: true };

    try { data = JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { /* nothing saved */ }

    function save() {
        try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* only for now */ }
        draw();
    }

    /* ---- Numbers ---- */

    function analyse(values) {
        const n = values.length, sorted = [...values].sort((a, b) => a - b), half = n >> 1;
        if (!n) return { n };
        const average = values.reduce((a, b) => a + b, 0) / n, min = sorted[0], max = sorted[n - 1];
        const sd = n > 1 ? Math.sqrt(values.reduce((a, t) => a + (t - average) ** 2, 0) / (n - 1)) : NaN;
        return {
            n, min, max, average, sd,
            median: n % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2,
            semi: (max - min) / 2,
            error: sd / Math.sqrt(n)
        };
    }

    const seconds = t => Number.isFinite(t) ? t.toFixed(3) + ' s' : '–';

    /* ---- Plots ---- */

    const el = (name, attributes, text) => {
        const node = document.createElementNS('http://www.w3.org/2000/svg', name);
        for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, v);
        if (text !== undefined) node.textContent = text;
        return node;
    };

    // Round numbers for an axis, about as many as asked
    function ticks(from, to, count) {
        const raw = (to - from) / count, size = 10 ** Math.floor(Math.log10(raw));
        const step = [1, 2, 5, 10].map(k => k * size).find(k => k >= raw);
        const list = [];
        for (let i = Math.ceil(from / step - 1e-9); i * step <= to + 1e-9; i++) list.push(i * step);
        return { list, digits: Math.max(0, -Math.floor(Math.log10(step) + 1e-9)) };
    }

    // The same marks in both plots: across for the times of the histogram, along for those of the graph
    function marks(svg, s, at, box, upright) {
        const line = (kind, t) => {
            const p = at(t);
            svg.append(el('line', upright ? { class: kind, x1: p, x2: p, y1: box.top, y2: box.bottom } : { class: kind, y1: p, y2: p, x1: box.left, x2: box.right }));
        };
        const band = (kind, by) => {
            const [a, b] = [at(s.average - by), at(s.average + by)].sort((x, y) => x - y);
            const [lo, hi] = upright ? [box.left, box.right] : [box.top, box.bottom], from = Math.max(lo, a), size = Math.min(hi, b) - from;
            svg.append(el('rect', upright ? { class: kind, x: from, width: size, y: box.top, height: box.bottom - box.top } : { class: kind, y: from, height: size, x: box.left, width: box.right - box.left }));
        };
        if (shown.semi && s.n > 1) band('semi', s.semi);
        if (shown.sd && s.n > 1) band('sd', s.sd);
        return () => { // over the data
            if (shown.average) line('average', s.average);
            if (shown.median) line('median', s.median);
        };
    }

    function histogram(svg, s, values) {
        const { width: w, height: h } = svg.getBoundingClientRect(), box = { left: 26, right: w - 8, top: 8, bottom: h - 20 };
        svg.replaceChildren();
        const count = bins || Math.max(1, Math.round(Math.sqrt(s.n)));
        $('bins').textContent = s.n ? count : '–';
        if (!s.n) return;
        const width = (s.max - s.min || 0.01) / count, start = s.max === s.min ? s.min - 0.005 : s.min;
        const inside = Array(count).fill(0);
        for (const t of values) inside[Math.min(count - 1, Math.floor((t - start) / width))]++;

        const room = Math.max(width * count * 0.08, shown.sd && s.n > 1 ? s.sd * 1.05 - Math.min(s.average - s.min, s.max - s.average) : 0);
        const from = start - room, to = start + width * count + room, top = Math.max(...inside);
        const x = t => box.left + (t - from) / (to - from) * (box.right - box.left), y = n => box.bottom - n / top * (box.bottom - box.top - 4);
        const over = marks(svg, s, x, box, true);
        inside.forEach((n, i) => {
            if (!n) return;
            const a = x(start + i * width), bar = el('rect', { class: 'bar', x: a + 0.5, width: Math.max(1, x(start + (i + 1) * width) - a - 1), y: y(n), height: box.bottom - y(n) });
            bar.append(el('title', {}, `${seconds(start + i * width)} – ${seconds(start + (i + 1) * width)}: ${n}`));
            svg.append(bar);
        });
        over();
        svg.append(el('path', { class: 'axis', d: `M${box.left} ${box.bottom}H${box.right}` }));
        const across = ticks(from, to, w / 70);
        for (const t of across.list) svg.append(el('text', { x: x(t), y: h - 5, 'text-anchor': 'middle' }, t.toFixed(across.digits)));
        for (const n of ticks(0, top, Math.min(3, top)).list) if (n && Number.isInteger(n)) svg.append(el('text', { x: box.left - 6, y: y(n) + 4, 'text-anchor': 'end' }, n));
    }

    function graph(svg, s) {
        const { width: w, height: h } = svg.getBoundingClientRect(), box = { left: 38, right: w - 8, top: 8, bottom: h - 20 };
        svg.replaceChildren();
        if (!data.length) return;
        const all = data.map(d => d.t), low = Math.min(...all), high = Math.max(...all), room = (high - low) * 0.12 || 0.02;
        const from = low - room, to = high + room, gap = data.length > 1 ? (box.right - box.left - 16) / (data.length - 1) : 0;
        const x = i => box.left + 8 + i * gap, y = t => box.bottom - (t - from) / (to - from) * (box.bottom - box.top);
        const over = s.n ? marks(svg, s, y, box, false) : () => {};
        svg.append(el('polyline', { class: 'path', points: data.map((d, i) => d.out ? '' : `${x(i)},${y(d.t)}`).filter(Boolean).join(' ') }));
        over();
        svg.append(el('path', { class: 'axis', d: `M${box.left} ${box.top}V${box.bottom}H${box.right}` }));
        const up = ticks(from, to, 3);
        for (const t of up.list) svg.append(el('text', { x: box.left - 5, y: y(t) + 4, 'text-anchor': 'end' }, t.toFixed(Math.max(1, up.digits))));
        const along = ticks(1, Math.max(2, data.length), Math.min(data.length, w / 60));
        for (const n of along.list) if (Number.isInteger(n) && n <= data.length) svg.append(el('text', { x: x(n - 1), y: h - 5, 'text-anchor': 'middle' }, n));
        data.forEach((d, i) => {
            const point = el('g', { class: d.out ? 'point out' : 'point', 'data-i': i });
            point.append(el('circle', { cx: x(i), cy: y(d.t), r: 11, class: 'hold' }), el('circle', { cx: x(i), cy: y(d.t), r: data.length > 60 ? 2.5 : 4 }));
            point.append(el('title', {}, `${i + 1}: ${seconds(d.t)}${d.out ? ' (left out)' : ''}`));
            svg.append(point);
        });
    }

    /* ---- Panel ---- */

    function draw() {
        if (panel.hidden) return;
        const values = data.filter(d => !d.out).map(d => d.t), s = analyse(values);
        $('count').textContent = s.n + (s.n < data.length ? ` of ${data.length}` : '');
        for (const name of ['average', 'median', 'semi', 'sd', 'error', 'min', 'max']) $('n-' + name).textContent = seconds(s.n ? s[name] : NaN);
        for (const button of panel.querySelectorAll('[data-mark]')) button.setAttribute('aria-pressed', shown[button.dataset.mark]);
        histogram($('histogram'), s, values);
        graph($('graph'), s);
        $('list').replaceChildren(...data.map((d, i) => {
            const button = document.createElement('button');
            button.dataset.i = i;
            button.textContent = d.t.toFixed(3);
            button.title = d.out ? 'Count it again' : 'Leave it out';
            button.className = d.out ? 'out' : '';
            return button;
        }).reverse());
        panel.classList.toggle('empty', !data.length);
    }

    function open(on) {
        panel.hidden = !on;
        toggle.setAttribute('aria-pressed', on);
        document.documentElement.classList.toggle('with-results', on);
        draw();
    }

    toggle.addEventListener('click', e => {
        open(panel.hidden);
        if (e.detail) toggle.blur(); // or the space bar would press it again
    });
    panel.addEventListener('click', e => {
        const one = e.target.closest('[data-i]'), mark = e.target.closest('[data-mark]'), bin = e.target.closest('[data-bins]');
        if (one) {
            const d = data[one.dataset.i];
            d.out = !d.out;
            save();
        } else if (mark) {
            shown[mark.dataset.mark] = !shown[mark.dataset.mark];
            draw();
        } else if (bin && data.length) {
            bins = Math.min(50, Math.max(1, +$('bins').textContent + +bin.dataset.bins));
            draw();
        }
        if (e.detail) document.activeElement?.blur();
    });
    addEventListener('resize', draw);

    $('download').addEventListener('click', () => {
        const rows = data.map((d, i) => [i + 1, d.t.toFixed(3), new Date(d.at).toISOString(), d.out ? 'no' : 'yes'].join(','));
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([['n,time_s,date,counted', ...rows].join('\n') + '\n'], { type: 'text/csv' }));
        link.download = 'reaction-times.csv';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });

    // The first press asks, the second one does it
    let sure = 0;
    $('clear').addEventListener('click', () => {
        clearTimeout(sure);
        const button = $('clear'), asked = button.textContent !== 'clear';
        button.textContent = asked ? 'clear' : 'sure?';
        if (!asked) { sure = setTimeout(() => { button.textContent = 'clear'; }, 3000); return; }
        data = [];
        bins = 0;
        save();
    });

    // Called by the test (reaction-time-controller.js)
    window.saveResult = milliseconds => {
        data.push({ t: milliseconds / 1000, at: Date.now() });
        save();
    };
}
