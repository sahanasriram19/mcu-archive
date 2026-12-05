//==================================================
// STORY CONNECTIONS ON THE MAP
//
// "Show on map" in a title's Story connections
// (movieDetails.js): the map dims everything else (the
// same focus mode as "Watch before this", js/upcoming.js)
// and glowing arcs join the title to each title it
// connects to (js/storyLinks.js):
//
//   • blue arcs come IN from the titles before it
//   • gold arcs go OUT to the titles that come next
//
// Light flows along each arc in story order, and each has
// a small caption: the characters that link them, and how
// they connect (the same description as on the card). The
// banner's Clear (or Esc) puts the map back.
//
// The arcs are drawn after the branch lines and before the
// posters (js/universe.js), so they run behind the posters;
// the captions are drawn after the posters, on top
// (renderStoryCaptions). Every point goes through
// projectNode (js/depth.js), so they follow the map's tilt
// and the posters' height.
//==================================================

import { graph } from "./graph.js";
import { projectNode } from "./depth.js";
import { storyLinksFor } from "./storyLinks.js";
import { focusOnMap } from "./upcoming.js";
import { escapeHtml } from "./escape.js";
import { posterSizeFor } from "./posterSize.js";
import { getCurrentView } from "./viewManager.js";

const BEFORE_RGB = "120, 190, 255";   // arcs coming in
const NEXT_RGB = "255, 196, 90";      // arcs going out

const FLOW_SPEED = 0.05;              // px of dash travel per ms

//--------------------------------------------------
// Start (from the details card)
//--------------------------------------------------

export function startStoryFocus(node){

    const { before, next } = storyLinksFor(node);

    const list = [...before, ...next].map(l => l.node);

    if(!list.length) return;

    // A caption per connected title: who links them (first
    // names, "Wanda, Vision") and how — the description from
    // the card (the hand-written note, or the automatic
    // reason).
    const labels = new Map();

    [...before, ...next].forEach(l => {

        const names = l.chars.map(c => c.replace(/\s*\(.*\)$/, "").split(" ")[0]);

        labels.set(l.node.id, {
            who: names.length > 3
                ? `${names.slice(0, 2).join(", ")} +${names.length - 2}`
                : names.join(", "),
            text: l.note || l.reason || "",
            essential: l.essential
        });

    });

    focusOnMap(node, list, count =>
        `Story connections of <b>${escapeHtml(node.title)}</b>` +
        ` <span class="story-banner-key"><i class="story-dot before"></i>before <i class="story-dot next"></i>next</span>`,
        {
            arcs: {
                before: new Set(before.map(l => l.node.id)),
                next: new Set(next.map(l => l.node.id)),
                labels
            }
        });

}

// Is there anything to draw (so the map keeps redrawing
// while the light flows, js/universe.js)?
export function storyArcsActive(){

    return !!(graph.focus && graph.focus.arcs);

}

//--------------------------------------------------
// Captions
//
// A small dark card on the arc: who links the two titles
// (in the arc's colour, with a ★ if it's essential) and,
// under it, how they connect, wrapped to at most two
// lines. It sits at the arc's middle, or slides along the
// arc if that would cover a caption already drawn or one
// of the connected posters. With no clear spot (a title
// with many connections, zoomed out), it shrinks to just
// the characters' names.
//--------------------------------------------------

const CAPTION_MAX_W = 230;     // px, text width
const CAPTION_PAD_X = 10;
const CAPTION_PAD_Y = 7;
const WHO_FONT = "700 10.5px Inter, system-ui, sans-serif";
const TEXT_FONT = "500 12px Inter, system-ui, sans-serif";
const LINE_H = 15;

// Words into at most `max` lines of `width` px (the last one
// ending in … if it's cut short).
function wrap(ctx, text, width, max){

    const words = text.split(/\s+/).filter(Boolean);

    const lines = [];

    let line = "";

    for(let i = 0; i < words.length; i++){

        const test = line ? line + " " + words[i] : words[i];

        if(ctx.measureText(test).width <= width || !line){

            line = test;

            continue;

        }

        lines.push(line);

        line = words[i];

        if(lines.length === max){

            // Out of room: end the last line with …
            let last = lines[max - 1];

            while(last && ctx.measureText(last + "…").width > width) last = last.replace(/\s*\S+$/, "");

            lines[max - 1] = last + "…";

            return lines;

        }

    }

    if(line) lines.push(line);

    return lines;

}

// Fully on screen (with a small margin).
function onScreen(r){

    return r.x >= 8 && r.y >= 8 && r.x + r.w <= window.innerWidth - 8 && r.y + r.h <= window.innerHeight - 8;

}

function overlaps(r, list){

    return list.some(o => r.x < o.x + o.w + 6 && r.x + r.w + 6 > o.x && r.y < o.y + o.h + 6 && r.y + r.h + 6 > o.y);

}

// The caption's size: full (who + description) or compact
// (who only).
function measure(ctx, who, text, compact){

    ctx.font = TEXT_FONT;

    const lines = !compact && text ? wrap(ctx, text, CAPTION_MAX_W, 2) : [];

    let textW = 0;

    lines.forEach(l => { textW = Math.max(textW, ctx.measureText(l).width); });

    ctx.font = WHO_FONT;

    if(who) textW = Math.max(textW, ctx.measureText(who).width);

    return {
        lines,
        w: textW + CAPTION_PAD_X * 2,
        h: CAPTION_PAD_Y * 2 + (who ? 13 : 0) + lines.length * LINE_H - (lines.length ? 0 : 2)
    };

}

const SPOTS = [0.5, 0.38, 0.62, 0.28, 0.72, 0.2, 0.8];

// The first clear spot for a w × h box: on the arc, then
// just above or below it, then a little further out or to
// either side, from the middle of the arc outwards.
function findSpot(pointAt, w, h, placed){

    const up = h / 2 + 14, side = w / 2 + 18;

    const shifts = [
        [0, 0], [0, -up], [0, up],
        [-side, 0], [side, 0], [0, -up * 2], [0, up * 2],
        [-side, -up], [side, -up], [-side, up], [side, up]
    ];

    for(const [sx, sy] of shifts){

        for(const t of SPOTS){

            const p = pointAt(t);

            const r = { x: p.x - w / 2 + sx, y: p.y - h / 2 + sy, w, h };

            if(onScreen(r) && !overlaps(r, placed)) return r;

        }

    }

    return null;

}

function drawCaption(ctx, { label, rgb, pointAt }, placed){

    // Header: who links them; "★ ESSENTIAL" alone for a
    // hand-written link with no shared character.
    const names = (label.who || "").toUpperCase();

    const who = label.essential ? (names ? "★ " + names : "★ ESSENTIAL") : names;

    let size = measure(ctx, who, label.text, false);

    let box = findSpot(pointAt, size.w, size.h, placed);

    // No room for the whole caption: just the names.
    if(!box && who){

        size = measure(ctx, who, "", true);

        box = findSpot(pointAt, size.w, size.h, placed);

        if(!box){

            const p = pointAt(0.5);

            box = { x: p.x - size.w / 2, y: p.y - size.h / 2, w: size.w, h: size.h };

        }

    }

    if(!box) return;

    const lines = size.lines;

    placed.push(box);

    ctx.fillStyle = "rgba(10, 14, 22, .88)";
    ctx.strokeStyle = `rgba(${rgb}, .55)`;
    ctx.lineWidth = 1;

    ctx.beginPath();
    if(ctx.roundRect) ctx.roundRect(box.x, box.y, box.w, box.h, 8);
    else ctx.rect(box.x, box.y, box.w, box.h);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.textBaseline = "top";

    let y = box.y + CAPTION_PAD_Y;

    if(who){

        ctx.font = WHO_FONT;
        ctx.fillStyle = `rgb(${rgb})`;
        ctx.fillText(who, box.x + CAPTION_PAD_X, y);

        y += 13;

    }

    ctx.font = TEXT_FONT;
    ctx.fillStyle = "rgba(255, 255, 255, .88)";

    lines.forEach(l => {

        ctx.fillText(l, box.x + CAPTION_PAD_X, y + 1);

        y += LINE_H;

    });

}

//--------------------------------------------------
// Draw
//--------------------------------------------------

// The first copy of a title that's on this map (a title in
// two worlds has a copy in each on the combined map).
function onMap(id){

    return graph.nodes.find(n => n.id === id && !n.isBranch && Math.abs(n.targetX) < 50000) || null;

}

export function renderStoryArcs(ctx, camera){

    const focus = graph.focus;

    if(!focus || !focus.arcs) return;

    const target = onMap(focus.targetId);

    if(!target) return;

    const at = projectNode(target);

    const now = performance.now();

    const { before, next, labels } = focus.arcs;

    const drawn = new Set();

    const jobs = [];

    graph.nodes.forEach(n => {

        if(n.isBranch || drawn.has(n.id) || n.id === target.id) return;

        const way = before.has(n.id) ? "before" : next.has(n.id) ? "next" : null;

        if(!way || Math.abs(n.targetX) >= 50000) return;

        drawn.add(n.id);

        jobs.push({ node: n, way });

    });

    ctx.save();

    ctx.globalCompositeOperation = "source-over";

    ctx.lineCap = "round";

    // Line width in screen px: a little thicker zoomed in.
    const width = Math.max(1.6, Math.min(4, 2 + camera.zoom * 4));

    const labelJobs = [];

    jobs.forEach(({ node, way }) => {

        const other = projectNode(node);

        // Story order: from the earlier title to the later.
        const a = way === "before" ? other : at;
        const b = way === "before" ? at : other;

        const dx = b.x - a.x, dy = b.y - a.y;

        const len = Math.hypot(dx, dy);

        if(len < 4) return;

        // Bow the arc sideways by a fifth of its length,
        // always towards the top of the screen.
        let nx = -dy / len, ny = dx / len;

        if(ny > 0){ nx = -nx; ny = -ny; }

        const bow = Math.min(260, len * 0.2);

        const cx = (a.x + b.x) / 2 + nx * bow;
        const cy = (a.y + b.y) / 2 + ny * bow;

        const rgb = way === "before" ? BEFORE_RGB : NEXT_RGB;

        // Soft glow underneath…
        ctx.setLineDash([]);
        ctx.strokeStyle = `rgba(${rgb}, .22)`;
        ctx.lineWidth = width * 3.2;
        ctx.shadowColor = `rgba(${rgb}, .6)`;
        ctx.shadowBlur = 14;

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(cx, cy, b.x, b.y);
        ctx.stroke();

        // …then light flowing along it, earlier → later.
        ctx.shadowBlur = 6;
        ctx.strokeStyle = `rgba(${rgb}, .95)`;
        ctx.lineWidth = width;
        ctx.setLineDash([14, 12]);
        ctx.lineDashOffset = -(now * FLOW_SPEED) % 26;

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(cx, cy, b.x, b.y);
        ctx.stroke();

        const label = labels.get(node.id);

        // Where along the curve a caption could sit (a
        // quadratic at t); the middle first.
        const pointAt = t => ({
            x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * cx + t * t * b.x,
            y: (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * cy + t * t * b.y
        });

        if(label && (label.who || label.text)) labelJobs.push({ label, rgb, pointAt });

    });

    ctx.restore();

    // Captions are drawn after the posters
    // (renderStoryCaptions), clear of the connected ones.
    const view = getCurrentView();

    const posterBox = (n, p) => {

        const w = posterSizeFor(n, view) * camera.zoom * (p.s || 1);

        return { x: p.x - w / 2, y: p.y - w * 0.75, w, h: w * 1.5 };

    };

    captionQueue = {
        jobs: labelJobs,
        posters: [posterBox(target, at), ...jobs.map(j => posterBox(j.node, projectNode(j.node)))]
    };

}

// What renderStoryArcs left for renderStoryCaptions (this
// frame).
let captionQueue = null;

export function renderStoryCaptions(ctx){

    if(!captionQueue || !storyArcsActive()){

        captionQueue = null;

        return;

    }

    const { jobs, posters } = captionQueue;

    captionQueue = null;

    ctx.save();

    ctx.globalCompositeOperation = "source-over";

    // Clear of the connected posters, of each other, and of
    // what sits over the map (the panel, the countdown cards,
    // the banner).
    const ui = [];

    document.querySelectorAll("#view-panel, .countdown-card, #watch-banner").forEach(el => {

        const r = el.getBoundingClientRect();

        if(r.width && r.height) ui.push({ x: r.left, y: r.top, w: r.width, h: r.height });

    });

    const placed = [...posters, ...ui];

    jobs.forEach(job => drawCaption(ctx, job, placed));

    ctx.restore();

}