/**
 * Results panel: statistics, histogram, number line, history graph, and CSV export.
 * Stored in localStorage and hidden until the toggle button is pressed.
 */
let resultsPanel = new function () {

    const STORAGE_KEY = "reactiontime-results";
    const SVG_NS = "http://www.w3.org/2000/svg";
    const LINE_LEVEL = 40; // Baseline y-position of the number line; stacked points grow upward
    const HIT_RADIUS_SQ = 196; // 14px squared hit radius for SVG points

    const byId = function (id) {
        return document.getElementById(id);
    };

    const panel = byId("results");
    const toggleButton = byId("results-toggle");
    const histogramSvg = byId("histogram");
    const lineSvg = byId("line");
    const graphSvg = byId("graph");
    const listContainer = byId("list");
    const binsOutput = byId("bins");
    const tooltip = byId("tip");

    // Stored entries: { t: seconds, at: timestampMs, on: "press" | "release", out?: boolean }
    let results = [];
    let binCount = 0; // 0 means automatic (rounded square root of counted results)
    const visibleMarks = { average: true, median: true, semi: false, sd: true };
    const plotPoints = new Map(); // Maps an SVG element to [{ i, x, y }]

    let lastTipTarget = null;
    let cachedTipWidth = 0;
    let cachedTipHeight = 0;
    let tooltipTimeoutId = 0;
    let resizeFrameId = 0;
    let clearConfirmTimeoutId = 0;

    try {
        results = JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
    } catch (err) {
        results = [];
    }

    /**
     * Persists results to localStorage and redraws the panel if open.
     */
    function saveAndDraw() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(results));
        } catch (err) {
            // Storage unavailable; keep results for this session only
        }
        draw();
    }

    /* ---- Statistics ---- */

    /**
     * Computes summary statistics for an array of reaction times (in seconds).
     */
    function computeStats(values) {
        let n = values.length;
        if (!n) return { n: 0 };

        let sorted = values.slice().sort(function (a, b) { return a - b; });
        let half = n >> 1;
        let sum = 0;
        for (let i = 0; i < n; i++) sum += values[i];

        let average = sum / n;
        let min = sorted[0];
        let max = sorted[n - 1];
        let sd = NaN;
        if (n > 1) {
            let sqDiffSum = 0;
            for (let i = 0; i < n; i++) {
                let diff = values[i] - average;
                sqDiffSum += diff * diff;
            }
            sd = Math.sqrt(sqDiffSum / (n - 1));
        }

        return {
            n: n,
            min: min,
            max: max,
            average: average,
            sd: sd,
            count: n,
            fast: min,
            slow: max,
            median: n % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2,
            semi: (max - min) / 2,
            error: sd / Math.sqrt(n)
        };
    }

    /**
     * Returns the array of counted (non-hidden) reaction times and their summary stats.
     */
    function getCountedStats() {
        let values = [];
        for (let i = 0; i < results.length; i++) {
            if (!results[i].out) values.push(results[i].t);
        }
        return { values: values, stats: computeStats(values) };
    }

    /**
     * Formats a time in seconds to 3 decimal places, or an en-dash if non-finite.
     */
    function formatSeconds(t) {
        return Number.isFinite(t) ? t.toFixed(3) + " s" : "–";
    }

    /* ---- SVG Helpers ---- */

    /**
     * Creates an SVG element with the given attributes and optional text content.
     */
    function createSvgElement(tagName, attributes, text) {
        let node = document.createElementNS(SVG_NS, tagName);
        let keys = Object.keys(attributes);
        for (let i = 0; i < keys.length; i++) {
            node.setAttribute(keys[i], attributes[keys[i]]);
        }
        if (text !== undefined) node.textContent = text;
        return node;
    }

    /**
     * Creates an inline SVG symbol icon reference.
     */
    function createIcon(name) {
        let svg = createSvgElement("svg", { class: "ic", "aria-hidden": true });
        svg.append(createSvgElement("use", { href: "#i-" + name }));
        return svg;
    }

    /**
     * Computes clean axis tick positions and label decimal places for a range.
     */
    function computeTicks(from, to, targetCount) {
        let raw = (to - from) / targetCount;
        let magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
        let multipliers = [1, 2, 5, 10];
        let step = 10 * magnitude;
        for (let i = 0; i < multipliers.length; i++) {
            if (multipliers[i] * magnitude >= raw) {
                step = multipliers[i] * magnitude;
                break;
            }
        }
        let list = [];
        for (let i = Math.ceil(from / step - 1e-9); i * step <= to + 1e-9; i++) {
            list.push(i * step);
        }
        return {
            list: list,
            digits: Math.max(0, -Math.floor(Math.log10(step) + 1e-9))
        };
    }

    /**
     * Draws dispersion bands behind the data and returns a callback to draw average/median lines on top.
     */
    function drawReferenceMarks(svg, stats, scaleFn, box, isVertical) {
        function drawLine(kind, value) {
            let pos = scaleFn(value);
            svg.append(createSvgElement("line", isVertical
                ? { class: kind, x1: pos, x2: pos, y1: box.top, y2: box.bottom }
                : { class: kind, y1: pos, y2: pos, x1: box.left, x2: box.right }));
        }

        function drawBand(kind, halfWidth) {
            let p1 = scaleFn(stats.average - halfWidth);
            let p2 = scaleFn(stats.average + halfWidth);
            let a = Math.min(p1, p2);
            let b = Math.max(p1, p2);
            let lo = isVertical ? box.left : box.top;
            let hi = isVertical ? box.right : box.bottom;
            let from = Math.max(lo, a);
            let size = Math.min(hi, b) - from;
            svg.append(createSvgElement("rect", isVertical
                ? { class: kind, x: from, width: size, y: box.top, height: box.bottom - box.top }
                : { class: kind, y: from, height: size, x: box.left, width: box.right - box.left }));
        }

        if (visibleMarks.semi && stats.n > 1) drawBand("semi", stats.semi);
        if (visibleMarks.sd && stats.n > 1) drawBand("sd", stats.sd);

        return function () {
            if (visibleMarks.average) drawLine("average", stats.average);
            if (visibleMarks.median) drawLine("median", stats.median);
        };
    }

    /**
     * Returns the point radius used in plots (smaller when many results are present).
     */
    function getPointRadius() {
        return results.length > 60 ? 2.5 : 4;
    }

    /**
     * Computes the shared horizontal domain [from, to] for the histogram and number line.
     */
    function computeTimeDomain(stats) {
        let span = stats.max - stats.min || 0.01;
        let start = stats.max === stats.min ? stats.min - 0.005 : stats.min;
        let sdRoom = visibleMarks.sd && stats.n > 1
            ? stats.sd * 1.05 - Math.min(stats.average - stats.min, stats.max - stats.average)
            : 0;
        let room = Math.max(span * 0.08, sdRoom);
        return {
            start: start,
            span: span,
            from: start - room,
            to: start + span + room
        };
    }

    /**
     * Draws the histogram bars and vertical frequency ticks.
     */
    function drawHistogram(svg, stats, values) {
        let rect = svg.getBoundingClientRect();
        let w = rect.width;
        let h = rect.height;
        let box = { left: 22, right: w - 8, top: 6, bottom: h };

        svg.replaceChildren();
        let count = binCount || Math.max(1, Math.round(Math.sqrt(stats.n)));
        binsOutput.textContent = stats.n ? count : "–";
        if (!stats.n) return;

        let domain = computeTimeDomain(stats);
        let binWidth = domain.span / count;
        let counts = new Array(count).fill(0);
        for (let i = 0; i < values.length; i++) {
            let idx = Math.min(count - 1, Math.floor((values[i] - domain.start) / binWidth));
            counts[idx]++;
        }

        let topCount = 0;
        for (let i = 0; i < counts.length; i++) {
            if (counts[i] > topCount) topCount = counts[i];
        }

        let scaleX = function (t) {
            return box.left + (t - domain.from) / (domain.to - domain.from) * (box.right - box.left);
        };
        let scaleY = function (n) {
            return box.bottom - n / topCount * (box.bottom - box.top - 4);
        };

        let drawLinesOnTop = drawReferenceMarks(svg, stats, scaleX, box, true);
        for (let i = 0; i < counts.length; i++) {
            let n = counts[i];
            if (!n) continue;
            let binStart = domain.start + i * binWidth;
            let binEnd = domain.start + (i + 1) * binWidth;
            let xLeft = scaleX(binStart);
            let label = binStart.toFixed(3) + " – " + formatSeconds(binEnd) + ": " + n;
            svg.append(createSvgElement("rect", {
                class: "bar",
                "data-name": label,
                x: xLeft + 0.5,
                width: Math.max(1, scaleX(binEnd) - xLeft - 1),
                y: scaleY(n),
                height: box.bottom - scaleY(n)
            }));
        }
        drawLinesOnTop();

        let yTicks = computeTicks(0, topCount, Math.min(3, topCount)).list;
        for (let i = 0; i < yTicks.length; i++) {
            let n = yTicks[i];
            if (n && Number.isInteger(n)) {
                svg.append(createSvgElement("text", {
                    x: box.left - 6,
                    y: scaleY(n) + 4,
                    "text-anchor": "end"
                }, n));
            }
        }
    }

    /**
     * Draws every result along the number line beneath the histogram, using the same x-scale.
     */
    function drawNumberLine(svg, stats) {
        let rect = svg.getBoundingClientRect();
        let w = rect.width;
        let box = { left: 22, right: w - 8, top: 0, bottom: LINE_LEVEL };

        svg.replaceChildren();
        plotPoints.set(svg, []);
        if (!stats.n) return;

        let domain = computeTimeDomain(stats);
        let scaleX = function (t) {
            return box.left + (t - domain.from) / (domain.to - domain.from) * (box.right - box.left);
        };

        let xTicks = computeTicks(domain.from, domain.to, w / 70);
        drawReferenceMarks(svg, Object.assign({}, stats, { n: 1 }), scaleX, box, true)();

        let spots = [];
        for (let i = 0; i < results.length; i++) {
            let px = scaleX(results[i].t);
            spots.push({
                i: i,
                x: Math.min(box.right, Math.max(box.left, px)),
                beyond: px > box.right ? 1 : (px < box.left ? -1 : 0)
            });
        }

        let tickPath = "M" + box.left + " " + LINE_LEVEL + "H" + box.right;
        for (let i = 0; i < xTicks.list.length; i++) {
            tickPath += "M" + scaleX(xTicks.list[i]) + " " + LINE_LEVEL + "v9";
        }
        svg.append(createSvgElement("path", { class: "axis", d: tickPath }));

        for (let i = 0; i < xTicks.list.length; i++) {
            let t = xTicks.list[i];
            svg.append(createSvgElement("text", {
                x: Math.min(w - 15, scaleX(t)),
                y: LINE_LEVEL + 21,
                "text-anchor": "middle"
            }, t.toFixed(xTicks.digits)));
        }

        drawPlotPoints(svg, spreadOverlappingPoints(spots, LINE_LEVEL));
    }

    /**
     * Stacks results with nearly identical times vertically above the number line.
     */
    function spreadOverlappingPoints(spots, level) {
        let r = getPointRadius();
        let columns = [];
        let sorted = spots.slice().sort(function (a, b) { return a.x - b.x; });

        for (let i = 0; i < sorted.length; i++) {
            let spot = sorted[i];
            let last = columns[columns.length - 1];
            if (last && spot.x - last[0].x < 2 * r) {
                last.push(spot);
            } else {
                columns.push([spot]);
            }
        }

        let maxColumnLength = 1;
        for (let i = 0; i < columns.length; i++) {
            if (columns[i].length > maxColumnLength) {
                maxColumnLength = columns[i].length;
            }
        }

        let gap = Math.min(2 * r + 0.5, (level - r - 1) / Math.max(1, maxColumnLength - 1));
        for (let i = 0; i < columns.length; i++) {
            let column = columns[i];
            column.sort(function (a, b) { return a.i - b.i; });
            for (let k = 0; k < column.length; k++) {
                column[k].y = level - k * gap;
            }
        }
        return spots;
    }

    /**
     * Renders data points (circles, or arrows for out-of-range points) into an SVG.
     */
    function drawPlotPoints(svg, list) {
        plotPoints.set(svg, list);
        let r = getPointRadius();
        let ordered = list.slice().sort(function (a, b) {
            return (results[b.i].out ? 1 : 0) - (results[a.i].out ? 1 : 0);
        });

        for (let k = 0; k < ordered.length; k++) {
            let item = ordered[k];
            let className = results[item.i].out ? "point out" : "point";
            if (item.beyond) {
                let d = "M" + (item.x - 3 * item.beyond) + " " + (item.y - 4.5)
                    + "L" + (item.x + 4 * item.beyond) + " " + item.y
                    + "L" + (item.x - 3 * item.beyond) + " " + (item.y + 4.5) + "Z";
                svg.append(createSvgElement("path", {
                    class: className,
                    "data-at": item.i,
                    d: d
                }));
            } else {
                svg.append(createSvgElement("circle", {
                    class: className,
                    "data-at": item.i,
                    cx: item.x,
                    cy: item.y,
                    r: r
                }));
            }
        }
    }

    /**
     * Draws the sequential history graph of all recorded reaction times.
     */
    function drawHistoryGraph(svg, stats) {
        let rect = svg.getBoundingClientRect();
        let w = rect.width;
        let h = rect.height;
        let box = { left: 38, right: w - 8, top: 8, bottom: h - 20 };

        svg.replaceChildren();
        plotPoints.set(svg, []);
        if (!results.length) return;

        let low = results[0].t;
        let high = results[0].t;
        for (let i = 1; i < results.length; i++) {
            if (results[i].t < low) low = results[i].t;
            if (results[i].t > high) high = results[i].t;
        }
        let room = (high - low) * 0.12 || 0.02;
        let from = low - room;
        let to = high + room;
        let gap = results.length > 1 ? (box.right - box.left - 16) / (results.length - 1) : 0;

        let scaleX = function (i) { return box.left + 8 + i * gap; };
        let scaleY = function (t) { return box.bottom - (t - from) / (to - from) * (box.bottom - box.top); };

        let drawLinesOnTop = stats.n ? drawReferenceMarks(svg, stats, scaleY, box, false) : function () {};

        let polylinePoints = [];
        let graphSpots = [];
        for (let i = 0; i < results.length; i++) {
            let px = scaleX(i);
            let py = scaleY(results[i].t);
            if (!results[i].out) polylinePoints.push(px + "," + py);
            graphSpots.push({ i: i, x: px, y: py });
        }

        svg.append(createSvgElement("polyline", {
            class: "path",
            points: polylinePoints.join(" ")
        }));
        drawLinesOnTop();
        svg.append(createSvgElement("path", {
            class: "axis",
            d: "M" + box.left + " " + box.top + "V" + box.bottom + "H" + box.right
        }));

        let yTicks = computeTicks(from, to, 3);
        let yDigits = Math.max(1, yTicks.digits);
        for (let i = 0; i < yTicks.list.length; i++) {
            let t = yTicks.list[i];
            svg.append(createSvgElement("text", {
                x: box.left - 5,
                y: scaleY(t) + 4,
                "text-anchor": "end"
            }, t.toFixed(yDigits)));
        }

        let xTicks = computeTicks(1, Math.max(2, results.length), Math.min(results.length, w / 60));
        for (let i = 0; i < xTicks.list.length; i++) {
            let n = xTicks.list[i];
            if (Number.isInteger(n) && n <= results.length) {
                svg.append(createSvgElement("text", {
                    x: scaleX(n - 1),
                    y: h - 5,
                    "text-anchor": "middle"
                }, n));
            }
        }

        drawPlotPoints(svg, graphSpots);
    }

    /* ---- Panel Rendering ---- */

    /**
     * Updates the press/release mode toggle buttons.
     */
    function updateModeButtons() {
        let currentMode = takesTimeOn();
        let buttons = panel.querySelectorAll("[data-when]");
        for (let i = 0; i < buttons.length; i++) {
            buttons[i].setAttribute("aria-pressed", buttons[i].dataset.when === currentMode);
        }
    }

    /**
     * Updates the aria-pressed state of statistical mark toggles.
     */
    function updateMarkButtons() {
        let buttons = panel.querySelectorAll("[data-mark]");
        for (let i = 0; i < buttons.length; i++) {
            buttons[i].setAttribute("aria-pressed", visibleMarks[buttons[i].dataset.mark]);
        }
    }

    /**
     * Redraws only the histogram SVG (used when changing bin count).
     */
    function drawHistogramOnly() {
        if (panel.hidden) return;
        let summary = getCountedStats();
        drawHistogram(histogramSvg, summary.stats, summary.values);
    }

    /**
     * Redraws all three plot SVGs without rebuilding the results list.
     */
    function drawPlots() {
        if (panel.hidden) return;
        let summary = getCountedStats();
        drawHistogram(histogramSvg, summary.stats, summary.values);
        drawNumberLine(lineSvg, summary.stats);
        drawHistoryGraph(graphSvg, summary.stats);
    }

    /**
     * Redraws statistics, plots, and the full results list.
     */
    function draw() {
        if (panel.hidden) return;
        let summary = getCountedStats();
        let stats = summary.stats;

        let statNames = ["average", "median", "semi", "sd", "error", "fast", "slow"];
        for (let i = 0; i < statNames.length; i++) {
            let name = statNames[i];
            byId("n-" + name).textContent = formatSeconds(stats.n ? stats[name] : NaN);
        }
        byId("n-count").textContent = stats.n + (stats.n < results.length ? " of " + results.length : "");

        updateMarkButtons();
        updateModeButtons();

        byId("show-all").hidden = stats.n === results.length;
        byId("hidden-count").textContent = results.length - stats.n;

        drawHistogram(histogramSvg, stats, summary.values);
        drawNumberLine(lineSvg, stats);
        drawHistoryGraph(graphSvg, stats);

        let listButtons = [];
        for (let i = results.length - 1; i >= 0; i--) {
            let item = results[i];
            let button = document.createElement("button");
            button.dataset.i = i;
            button.dataset.at = i;
            button.append(item.t.toFixed(3), createIcon(item.out ? "hidden" : "shown"));
            button.setAttribute("aria-pressed", !item.out);
            button.setAttribute("aria-label", item.t.toFixed(3) + " s, " + (item.out ? "hidden" : "counted"));
            button.className = item.out ? "out" : "";
            listButtons.push(button);
        }
        listContainer.replaceChildren.apply(listContainer, listButtons);
        panel.classList.toggle("empty", !results.length);
    }

    /**
     * Opens or closes the results panel.
     */
    function setOpen(isOpen) {
        panel.hidden = !isOpen;
        toggleButton.setAttribute("aria-pressed", isOpen);
        document.documentElement.classList.toggle("with-results", isOpen);
        if (isOpen) {
            draw();
        } else {
            hideTooltip();
        }
    }

    /* ---- Hit Testing & Tooltips ---- */

    /**
     * Returns the index of the result under the pointer (from the list or nearest plot point).
     */
    function findResultAt(event) {
        let button = event.target.closest("[data-i]");
        if (button) return Number(button.dataset.i);

        let svg = event.target.closest("svg");
        let list = plotPoints.get(svg);
        if (!list) return undefined;

        let rect = svg.getBoundingClientRect();
        let closestDistSq = HIT_RADIUS_SQ;
        let foundIndex;
        for (let k = 0; k < list.length; k++) {
            let pt = list[k];
            let dx = event.clientX - rect.left - pt.x;
            let dy = event.clientY - rect.top - pt.y;
            let distSq = dx * dx + dy * dy;
            if (distSq < closestDistSq) {
                closestDistSq = distSq;
                foundIndex = pt.i;
            }
        }
        return foundIndex;
    }

    /**
     * Clears any highlighted points/buttons and hides the tooltip.
     */
    function hideTooltip() {
        tooltip.hidden = true;
        lastTipTarget = null;
        let hotElements = panel.querySelectorAll(".hot");
        for (let i = 0; i < hotElements.length; i++) {
            hotElements[i].classList.remove("hot");
        }
    }

    /**
     * Positions the tooltip near the given anchor box using cached tooltip dimensions.
     */
    function positionTooltip(box) {
        tooltip.style.left = Math.max(6, Math.min(window.innerWidth - cachedTipWidth - 6, box.left + box.width / 2 - cachedTipWidth / 2)) + "px";
        tooltip.style.top = Math.max(6, box.top - cachedTipHeight - 4) + "px";
    }

    /**
     * Shows and positions the tooltip for a hovered or tapped control/result without layout thrashing.
     */
    function showTooltip(event, resultIndex, svg) {
        if (resultIndex === undefined) resultIndex = findResultAt(event);
        if (svg === undefined) svg = event.target.closest("svg");

        let named = event.target.closest("[data-name]");
        if (resultIndex !== undefined && !results[resultIndex]) {
            resultIndex = undefined;
        }
        if (resultIndex === undefined && !named) {
            if (lastTipTarget !== null || !tooltip.hidden) hideTooltip();
            return;
        }

        let targetEl = resultIndex === undefined ? named : null;
        let text = resultIndex === undefined
            ? named.dataset.name
            : (resultIndex + 1) + ": " + formatSeconds(results[resultIndex].t) + (results[resultIndex].out ? ", hidden" : "");

        let isSameTarget = lastTipTarget !== null
            && lastTipTarget.index === resultIndex
            && lastTipTarget.element === targetEl
            && lastTipTarget.text === text;

        let isSvgPoint = Boolean(svg && svg.id);

        if (!isSameTarget) {
            let hotElements = panel.querySelectorAll(".hot");
            for (let i = 0; i < hotElements.length; i++) {
                hotElements[i].classList.remove("hot");
            }

            if (resultIndex !== undefined) {
                let matching = panel.querySelectorAll('[data-at="' + resultIndex + '"]');
                for (let i = 0; i < matching.length; i++) {
                    matching[i].classList.add("hot");
                }
            }

            let anchorBox = null;
            if (!isSvgPoint) {
                let anchorEl = resultIndex === undefined
                    ? named
                    : listContainer.querySelector('[data-i="' + resultIndex + '"]');
                if (!anchorEl) {
                    hideTooltip();
                    return;
                }
                anchorBox = anchorEl.getBoundingClientRect();
                if (anchorBox.width === 0 && anchorBox.height === 0) {
                    hideTooltip();
                    return;
                }
            }

            tooltip.textContent = text;
            tooltip.hidden = false;
            cachedTipWidth = tooltip.offsetWidth;
            cachedTipHeight = tooltip.offsetHeight;
            lastTipTarget = { index: resultIndex, element: targetEl, text: text };

            if (!isSvgPoint) {
                positionTooltip(anchorBox);
            }
        }

        if (isSvgPoint) {
            positionTooltip({ left: event.clientX, width: 0, top: event.clientY - 8 });
        }

        clearTimeout(tooltipTimeoutId);
        if (event.pointerType === "touch") {
            tooltipTimeoutId = setTimeout(hideTooltip, 1500);
        }
    }

    /* ---- Event Listeners ---- */

    toggleButton.addEventListener("click", function (event) {
        setOpen(panel.hidden);
        if (event.detail) toggleButton.blur(); // Avoid space bar re-triggering the button
    });

    panel.addEventListener("click", function (event) {
        let resultIndex = findResultAt(event);
        let svg = event.target.closest("svg");
        let markButton = event.target.closest("[data-mark]");
        let binButton = event.target.closest("[data-bins]");
        let whenButton = event.target.closest("[data-when]");

        if (resultIndex !== undefined) {
            results[resultIndex].out = !results[resultIndex].out;
            saveAndDraw();
            if (!event.detail) {
                let focusButton = panel.querySelector('[data-i="' + resultIndex + '"]');
                if (focusButton) focusButton.focus();
            }
        } else if (markButton) {
            visibleMarks[markButton.dataset.mark] = !visibleMarks[markButton.dataset.mark];
            updateMarkButtons();
            drawPlots();
        } else if (binButton && results.length) {
            let currentBins = Number(binsOutput.textContent);
            if (Number.isFinite(currentBins)) {
                binCount = Math.min(50, Math.max(1, currentBins + Number(binButton.dataset.bins)));
                drawHistogramOnly();
            }
        } else if (whenButton) {
            takeTimeOn(whenButton.dataset.when);
            updateModeButtons();
        }

        if (event.detail && document.activeElement) {
            document.activeElement.blur();
        }
        showTooltip(event, resultIndex, svg);
    });

    byId("show-all").addEventListener("click", function () {
        for (let i = 0; i < results.length; i++) {
            results[i].out = false;
        }
        saveAndDraw();
    });

    panel.addEventListener("pointermove", function (event) {
        if (event.pointerType !== "touch") showTooltip(event);
    });

    panel.addEventListener("pointerleave", function (event) {
        if (event.pointerType !== "touch") hideTooltip();
    });

    panel.addEventListener("scroll", hideTooltip);

    window.addEventListener("resize", function () {
        if (resizeFrameId || panel.hidden) return;
        resizeFrameId = requestAnimationFrame(function () {
            resizeFrameId = 0;
            drawPlots();
        });
    });

    byId("download").addEventListener("click", function () {
        let rows = ["n,time_s,date,taken_on,counted"];
        for (let i = 0; i < results.length; i++) {
            let d = results[i];
            rows.push([i + 1, d.t.toFixed(3), new Date(d.at).toISOString(), d.on || "press", d.out ? "no" : "yes"].join(","));
        }
        let link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([rows.join("\n") + "\n"], { type: "text/csv" }));
        link.download = "reaction-times.csv";
        link.click();
        setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
    });

    // Two-step confirmation before deleting all results
    byId("clear").addEventListener("click", function () {
        clearTimeout(clearConfirmTimeoutId);
        let button = byId("clear");
        let isConfirmed = button.classList.contains("sure");
        button.classList.toggle("sure", !isConfirmed);
        button.dataset.name = isConfirmed ? "delete them all" : "press again to delete them all";

        if (!isConfirmed) {
            clearConfirmTimeoutId = setTimeout(function () {
                button.classList.remove("sure");
                button.dataset.name = "delete them all";
            }, 3000);
            return;
        }

        results = [];
        binCount = 0;
        hideTooltip();
        saveAndDraw();
    });

    /**
     * Records a new reaction time measurement (in milliseconds).
     * Called by reaction-time-controller.js.
     */
    window.saveResult = function (milliseconds) {
        results.push({ t: milliseconds / 1000, at: Date.now(), on: takesTimeOn() });
        saveAndDraw();
    };
};
