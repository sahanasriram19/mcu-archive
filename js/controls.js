//==================================================
// CONTROLS
//
// A small bar along the bottom of the map with the main
// controls for the view you're on ("Drag to move · Scroll
// to zoom…", or on Story Connections "Click a poster to
// see its connections…"), and a Controls button that
// opens the full list: mouse and keyboard on a computer,
// touch on a phone or tablet, plus what's special about
// this view. On phones the bar is just the button, at the
// top. Esc, a click outside, or the button closes the list.
//==================================================

import { getCurrentView } from "./viewManager.js";

const viewport = document.getElementById("viewport");

// A finger rather than a mouse.
const touch = () => window.matchMedia("(pointer: coarse)").matches;

//--------------------------------------------------
// What each control does
//--------------------------------------------------

const MOUSE = [
    ["Drag", "Move around the map"],
    ["Scroll", "Zoom in and out"],
    ["Right-drag", "Tilt and turn the map (or Shift + drag)"],
    ["T", "Lay the map flat, or tip it back"],
    ["Click a poster", "Open its details"],
    ["Ctrl / ⌘ + K", "Search for a title or character"],
    ["Esc", "Close a card, or clear what's highlighted"],
    ["↺ in the panel", "Back to how this view opened"]
];

const TOUCH = [
    ["Drag", "Move around the map"],
    ["Pinch", "Zoom in and out"],
    ["Two fingers up / down", "Tilt the map"],
    ["Twist two fingers", "Turn the map"],
    ["Tap a poster", "Open its details"],
    ["↺ in the panel", "Back to how this view opened"]
];

// Extra lines for particular views (they replace the
// general line with the same control).
const VIEW_EXTRAS = {

    complete: {
        mouse: [
            ["Hover a branch", "Light up that phase"],
            ["Click a branch point", "Zoom in on that phase"],
            ["Click a logo", "Zoom in on that world (again to zoom out)"]
        ],
        touch: [
            ["Tap a branch point", "Zoom in on that phase"],
            ["Tap a logo", "Zoom in on that world (again to zoom out)"]
        ]
    },

    connections: {
        mouse: [
            ["Click a poster", "Focus on its story: what comes before (left) and after (right)"],
            ["Click a title round the edge", "Move the focus to it"],
            ["Click the poster in the middle", "Open its details"],
            ["Click empty space", "Back to every connection (or Esc)"],
            ["Zoom in", "Read how the titles connect"],
            ["Click a caption ending in …", "Read all of it"]
        ],
        touch: [
            ["Tap a poster", "Focus on its story: what comes before (left) and after (right)"],
            ["Tap a title round the edge", "Move the focus to it"],
            ["Tap the poster in the middle", "Open its details"],
            ["Tap empty space", "Back to every connection"],
            ["Zoom in", "Read how the titles connect"],
            ["Tap a caption ending in …", "Read all of it"]
        ]
    }

};

// The short version in the bar.
function hintFor(view){

    if(view === "connections"){

        return touch()
            ? "Tap a poster to focus on its story · Tap the middle one for details"
            : "Click a poster to focus on its story · Click the middle one for details · Esc to go back";

    }

    return touch()
        ? "Drag to move · Pinch to zoom · Two fingers to tilt"
        : "Drag to move · Scroll to zoom · Right-drag to tilt · Click a poster for details";

}

function listFor(view){

    const base = touch() ? TOUCH : MOUSE;

    const extra = (VIEW_EXTRAS[view] || {})[touch() ? "touch" : "mouse"] || [];

    // This view's own lines first, then the rest (without
    // any the view's lines replace).
    const own = new Set(extra.map(([k]) => k));

    return {
        extra,
        general: base.filter(([k]) => !own.has(k))
    };

}

//--------------------------------------------------
// The bar and the list
//--------------------------------------------------

const bar = document.createElement("div");

bar.id = "controls-bar";

bar.innerHTML = `
    <span class="controls-hint"></span>
    <button class="controls-btn" type="button" aria-expanded="false" aria-controls="controls-card" title="All controls">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="5.5"/><path d="M12 6.5v4"/></svg>
        <span>Controls</span>
    </button>
`;

const card = document.createElement("div");

card.id = "controls-card";
card.setAttribute("role", "dialog");
card.setAttribute("aria-label", "Controls");

viewport.appendChild(bar);
viewport.appendChild(card);

const hint = bar.querySelector(".controls-hint");
const btn = bar.querySelector(".controls-btn");

function row([key, what]){

    const r = document.createElement("div");

    r.className = "controls-row";

    const k = document.createElement("span");
    k.className = "controls-key";
    k.textContent = key;

    const w = document.createElement("span");
    w.className = "controls-what";
    w.textContent = what;

    r.append(k, w);

    return r;

}

function fillCard(){

    const view = getCurrentView();

    const { extra, general } = listFor(view);

    card.innerHTML = "";

    const head = document.createElement("div");
    head.className = "controls-head";
    head.innerHTML = `<span>${touch() ? "Touch controls" : "Mouse & keyboard"}</span>`;

    const close = document.createElement("button");
    close.type = "button";
    close.className = "controls-close";
    close.setAttribute("aria-label", "Close");
    close.textContent = "×";
    close.addEventListener("click", () => setOpen(false));

    head.appendChild(close);
    card.appendChild(head);

    if(extra.length){

        const label = document.createElement("div");
        label.className = "controls-section";
        label.textContent = "In this view";
        card.appendChild(label);

        extra.forEach(r => card.appendChild(row(r)));

        const label2 = document.createElement("div");
        label2.className = "controls-section";
        label2.textContent = "Everywhere";
        card.appendChild(label2);

    }

    general.forEach(r => card.appendChild(row(r)));

}

function setOpen(open){

    if(open) fillCard();

    card.classList.toggle("open", open);

    btn.setAttribute("aria-expanded", open ? "true" : "false");

}

function refresh(){

    hint.textContent = hintFor(getCurrentView());

    if(card.classList.contains("open")) fillCard();

}

btn.addEventListener("click", e => {

    e.stopPropagation();

    setOpen(!card.classList.contains("open"));

});

// A click anywhere else closes it.
document.addEventListener("pointerdown", e => {

    if(card.classList.contains("open") && !card.contains(e.target) && !bar.contains(e.target)) setOpen(false);

});

// Esc closes it (before anything else Esc does).
window.addEventListener("keydown", e => {

    if(e.key === "Escape" && card.classList.contains("open")){

        e.stopImmediatePropagation();

        setOpen(false);

        btn.focus();

    }

}, true);

window.addEventListener("mcu:view-changed", refresh);

refresh();