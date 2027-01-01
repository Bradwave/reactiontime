// The results, kept in this browser: numbers for data analysis, a histogram over a line of numbers, a graph over time.
// Hidden until the button in the corner is pressed.
{
    const KEY = 'reactiontime-results';
    const $ = id => document.getElementById(id);
    const panel = $('results'), toggle = $('results-toggle');
    let data = []; // { t: seconds, at: when, on: 'press' or 'release', out: hidden, it does not count }
    let bins = 0;  // 0: as many as the square root of the results
    const shown = { average: true, median: true, semi: false, sd: true };
    const LEVEL = 40; // where the line of numbers is, in its picture: the results have room above it
    const places = new Map(); // where the results are in each plot: { i, x, y }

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
            n, min, max, average, sd, count: n, fast: min, slow: max,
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

    const icon = name => {
        const svg = el('svg', { class: 'ic', 'aria-hidden': true });
        svg.append(el('use', { href: '#i-' + name }));
        return svg;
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

    // The histogram and, right below with the same scale, every result on a line
    function histogram(svg, line, s, values) {
        const { width: w, height: h } = svg.getBoundingClientRect(), box = { left: 22, right: w - 8, top: 6, bottom: h };
        svg.replaceChildren();
        line.replaceChildren();
        places.set(line, []);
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
            const a = x(start + i * width), name = `${(start + i * width).toFixed(3)} – ${seconds(start + (i + 1) * width)}: ${n}`;
            svg.append(el('rect', { class: 'bar', 'data-name': name, x: a + 0.5, width: Math.max(1, x(start + (i + 1) * width) - a - 1), y: y(n), height: box.bottom - y(n) }));
        });
        over();
        for (const n of ticks(0, top, Math.min(3, top)).list) if (n && Number.isInteger(n)) svg.append(el('text', { x: box.left - 6, y: y(n) + 4, 'text-anchor': 'end' }, n));

        // The line
        const level = LEVEL, across = ticks(from, to, w / 70);
        marks(line, { ...s, n: 1 }, x, { top: 0, bottom: level }, true)();
        const spots = data.map((d, i) => ({ i, x: Math.min(box.right, Math.max(box.left, x(d.t))), beyond: x(d.t) > box.right ? 1 : x(d.t) < box.left ? -1 : 0 }));
        line.append(el('path', { class: 'axis', d: `M${box.left} ${level}H${box.right}` + across.list.map(t => `M${x(t)} ${level}v9`).join('') }));
        for (const t of across.list) line.append(el('text', { x: Math.min(w - 15, x(t)), y: level + 21, 'text-anchor': 'middle' }, t.toFixed(across.digits)));
        points(line, apart(spots, level));
    }

    // Results with almost the same time go one over the other. The height is always the same:
    // the more they are, the closer they get
    function apart(spots, level) {
        const columns = [];
        for (const spot of [...spots].sort((a, b) => a.x - b.x)) {
            const last = columns[columns.length - 1];
            if (last && spot.x - last[0].x < 2 * radius()) last.push(spot);
            else columns.push([spot]);
        }
        const most = Math.max(...columns.map(column => column.length));
        const gap = Math.min(2 * radius() + 0.5, (level - radius() - 1) / Math.max(1, most - 1));
        for (const column of columns) {
            column.sort((a, b) => a.i - b.i).forEach((spot, k) => { spot.y = level - k * gap; });
        }
        return spots;
    }

    const radius = () => data.length > 60 ? 2.5 : 4;

    // The hidden ones are empty. One beyond the end of the line is an arrow
    function points(svg, list) {
        places.set(svg, list);
        const r = radius();
        for (const { i, x, y, beyond } of [...list].sort((a, b) => !!data[b.i].out - !!data[a.i].out)) {
            const attributes = { class: data[i].out ? 'point out' : 'point', 'data-at': i };
            svg.append(beyond ? el('path', { ...attributes, d: `M${x - 3 * beyond} ${y - 4.5}L${x + 4 * beyond} ${y}L${x - 3 * beyond} ${y + 4.5}Z` }) : el('circle', { ...attributes, cx: x, cy: y, r }));
        }
    }

    function graph(svg, s) {
        const { width: w, height: h } = svg.getBoundingClientRect(), box = { left: 38, right: w - 8, top: 8, bottom: h - 20 };
        svg.replaceChildren();
        places.set(svg, []);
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
        points(svg, data.map((d, i) => ({ i, x: x(i), y: y(d.t) })));
    }

    /* ---- Panel ---- */

    function draw() {
        if (panel.hidden) return;
        const values = data.filter(d => !d.out).map(d => d.t), s = analyse(values);
        for (const name of ['average', 'median', 'semi', 'sd', 'error', 'fast', 'slow']) $('n-' + name).textContent = seconds(s.n ? s[name] : NaN);
        $('n-count').textContent = s.n + (s.n < data.length ? ` of ${data.length}` : '');
        for (const button of panel.querySelectorAll('[data-mark]')) button.setAttribute('aria-pressed', shown[button.dataset.mark]);
        for (const button of panel.querySelectorAll('[data-when]')) button.setAttribute('aria-pressed', button.dataset.when === takesTimeOn());
        $('show-all').hidden = s.n === data.length;
        $('hidden-count').textContent = data.length - s.n;
        histogram($('histogram'), $('line'), s, values);
        graph($('graph'), s);
        $('list').replaceChildren(...data.map((d, i) => {
            const button = document.createElement('button');
            button.dataset.i = button.dataset.at = i;
            button.append(d.t.toFixed(3), icon(d.out ? 'hidden' : 'shown'));
            button.setAttribute('aria-pressed', !d.out);
            button.setAttribute('aria-label', `${d.t.toFixed(3)} s, ${d.out ? 'hidden' : 'counted'}`);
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
        const i = resultAt(e), svg = e.target.closest('svg'), mark = e.target.closest('[data-mark]'), bin = e.target.closest('[data-bins]'), when = e.target.closest('[data-when]');
        if (i !== undefined) {
            data[i].out = !data[i].out;
            save();
            if (!e.detail) panel.querySelector(`[data-i="${i}"]`).focus(); // still there, with the keyboard
        } else if (mark) {
            shown[mark.dataset.mark] = !shown[mark.dataset.mark];
            draw();
        } else if (bin && data.length) {
            bins = Math.min(50, Math.max(1, +$('bins').textContent + +bin.dataset.bins));
            draw();
        } else if (when) {
            takeTimeOn(when.dataset.when);
            draw();
        }
        if (e.detail) document.activeElement?.blur();
        name(e, i, svg);
    });
    $('show-all').addEventListener('click', () => {
        for (const d of data) d.out = false;
        save();
    });

    // The result under the pointer: its button in the list, or the closest point of a plot
    function resultAt(e) {
        const button = e.target.closest('[data-i]');
        if (button) return +button.dataset.i;
        const svg = e.target.closest('svg'), list = places.get(svg);
        if (!list) return;
        const { left, top } = svg.getBoundingClientRect();
        let closest = 14, found;
        for (const { i, x, y } of list) {
            const distance = Math.hypot(e.clientX - left - x, e.clientY - top - y);
            if (distance < closest) [closest, found] = [distance, i];
        }
        return found;
    }

    /* ---- What has no words says its name under the pointer, or the finger ---- */

    const tip = $('tip');
    let away = 0;

    // After a press the result is drawn again: what was pressed is not in the page any more
    function name(e, i = resultAt(e), svg = e.target.closest('svg')) {
        const named = e.target.closest('[data-name]');
        for (const one of panel.querySelectorAll('.hot')) one.classList.remove('hot');
        tip.hidden = i === undefined && !named;
        if (tip.hidden) return;

        // A result is the same one in the plots and in the list
        if (i !== undefined) for (const one of panel.querySelectorAll(`[data-at="${i}"]`)) one.classList.add('hot');
        tip.textContent = i === undefined ? named.dataset.name : `${i + 1}: ${seconds(data[i].t)}${data[i].out ? ', hidden' : ''}`;

        const box = svg?.id ? { left: e.clientX, width: 0, top: e.clientY - 8 } : (i === undefined ? named : $('list').querySelector(`[data-i="${i}"]`)).getBoundingClientRect();
        const width = tip.offsetWidth;
        tip.style.left = Math.max(6, Math.min(innerWidth - width - 6, box.left + box.width / 2 - width / 2)) + 'px';
        tip.style.top = Math.max(6, box.top - tip.offsetHeight - 4) + 'px';

        clearTimeout(away);
        if (e.pointerType === 'touch') away = setTimeout(noName, 1500);
    }

    function noName() {
        tip.hidden = true;
        for (const one of panel.querySelectorAll('.hot')) one.classList.remove('hot');
    }

    panel.addEventListener('pointermove', e => { if (e.pointerType !== 'touch') name(e); });
    panel.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') noName(); });
    panel.addEventListener('scroll', noName);
    addEventListener('resize', draw);

    $('download').addEventListener('click', () => {
        const rows = data.map((d, i) => [i + 1, d.t.toFixed(3), new Date(d.at).toISOString(), d.on || 'press', d.out ? 'no' : 'yes'].join(','));
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([['n,time_s,date,taken_on,counted', ...rows].join('\n') + '\n'], { type: 'text/csv' }));
        link.download = 'reaction-times.csv';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });

    // The first press asks, the second one does it
    let sure = 0;
    $('clear').addEventListener('click', () => {
        clearTimeout(sure);
        const button = $('clear'), asked = button.classList.contains('sure');
        button.classList.toggle('sure', !asked);
        button.dataset.name = asked ? 'delete them all' : 'press again to delete them all';
        if (!asked) {
            sure = setTimeout(() => {
                button.classList.remove('sure');
                button.dataset.name = 'delete them all';
            }, 3000);
            return;
        }
        data = [];
        bins = 0;
        save();
    });

    // Called by the test (reaction-time-controller.js)
    window.saveResult = milliseconds => {
        data.push({ t: milliseconds / 1000, at: Date.now(), on: takesTimeOn() });
        save();
    };
}
