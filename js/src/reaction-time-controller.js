const pageContainer = document.getElementById("page-container");
const reactionTimeText = document.getElementById("reaction-time-text");
const resultBackground = document.getElementById("result-background");
const runningTestText = document.getElementById("running-test-text");
const startTestText = document.getElementById("start-test-text");

let randomWaitTimeout;
const baseWaitTime = 1500;

let startTime = null;
let reactionTime;

let testRunning = false;

// When the time is taken: on "press" (the finger, the mouse or the space bar goes down) or on "release"
const takesTimeKey = "reactiontime-when";
let isOnRelease = false;
try { isOnRelease = localStorage.getItem(takesTimeKey) === "release"; } catch (e) { /* nothing saved */ }

const takesTimeOn = () => isOnRelease ? "release" : "press";

function takeTimeOn(when) {
    isOnRelease = when === "release";
    try { localStorage.setItem(takesTimeKey, when); } catch (e) { /* only for now */ }
    document.getElementById("press-or-release").textContent = isOnRelease ? "Release" : "Press";
}

takeTimeOn(takesTimeOn());

// A release counts only if the press was on the page too, and not on a button
let isPressed = false;

const isForTest = (e) => e.isPrimary && !e.button && !e.target.closest("button, #results");

document.onpointerdown = (e) => {
    if (!isForTest(e)) return;
    isPressed = true;
    if (!isOnRelease) toggleReactionTest();
}

document.onpointerup = (e) => {
    if (!e.isPrimary || e.button) return;
    if (isPressed && isOnRelease) toggleReactionTest();
    isPressed = false;
}

document.onpointercancel = () => { isPressed = false; }

const themeColorMeta = document.querySelector('meta[name="theme-color"]');

function updateThemeColor() {
    if (!themeColorMeta) return;
    themeColorMeta.content = document.documentElement.dataset.theme === "dark" ? "#0c0c0c" : "#ffffff";
}

updateThemeColor();
window.addEventListener("themechange", updateThemeColor);

// The buttons have their own use of the space bar
let spacePressed = false;
const isSpace = (e) => e.code === "Space" && !e.target.closest("button");

document.onkeydown = (e) => {
    if (e.repeat || !isSpace(e)) return;
    spacePressed = true;
    if (!isOnRelease) toggleReactionTest();
}

document.onkeyup = (e) => {
    if (e.code !== "Space") return;
    if (spacePressed && isOnRelease) toggleReactionTest();
    spacePressed = false;
}

window.addEventListener("blur", () => {
    isPressed = false;
    spacePressed = false;
});

function toggleReactionTest() {
    if (testRunning) {
        if (startTime != null) {
            reactionTime = performance.now() - startTime;

            pageContainer.style.transition = "all .05s";
            pageContainer.style.backgroundColor = "var(--background)";
            delete document.documentElement.dataset.test;

            reactionTimeText.innerHTML = "reaction time: " + (reactionTime / 1000).toFixed(3) + " s";
            testRunning = false;
            saveResult(reactionTime);
        } else {
            clearTimeout(randomWaitTimeout);

            reactionTimeText.innerHTML = "too early";
            testRunning = false;
        }

        resultBackground.style.opacity = 1;
        runningTestText.style.display = "none";
        startTestText.style.display = "inline";
    } else {
        clearTimeout(randomWaitTimeout);
        randomWaitTimeout = setTimeout(() => {
            startTime = performance.now();

            pageContainer.style.transition = "all 0s";
            pageContainer.style.backgroundColor = "#d82000";
            document.documentElement.dataset.test = "red";
        }, baseWaitTime + Math.random() * baseWaitTime);

        resultBackground.style.opacity = 0;
        reactionTimeText.innerHTML = "...";

        runningTestText.style.display = "inline";
        startTestText.style.display = "none";

        startTime = null;
        testRunning = true;
    }
}