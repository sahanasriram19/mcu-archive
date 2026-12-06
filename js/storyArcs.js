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
// they connect (the same description as on the card). A
// caption that's cut short (ending in …) opens on a click
// to show the whole description; clicking it again, or
// anywhere else, closes it (js/input.js). The banner's
// Clear (or Esc) puts the map back.
//
// The arcs are drawn after the branch lines and before the
// posters (js/universe.js), so they run behind the posters;
// the captions are drawn after the posters, on top
// (renderStoryCaptions). Every point goes through
// projectNode (js/depth.js), so they follow the map's tilt
// and the posters' height.
//
// The Story Connections view (views.js "connections") draws
// every link this way at once (renderWeb below): each arc
// fades from blue at the earlier title to gold at the later
// one, and captions show wherever there's room for them —
// more as you zoom in. Clicking a poster focuses on it
// (layout.js FOCUS MODE): its arcs lit (blue in, gold out,
// as above), each with its whole description.
//==================================================

import { graph } from "./graph.js";
import { project, projectNode } from "./depth.js";
import { storyLinksFor } from "./storyLinks.js";
import { focusOnMap } from "./upcoming.js";
import { escapeHtml } from "./escape.js";
import { posterSizeFor } from "./posterSize.js";
import { getCurrentView } from "./viewManager.js";
import { webFocusId } from "./layout.js";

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

// The Story Connections view, with no "Show on map" focus
// over it.
function webActive(){

    return !graph.focus && getCurrentView() === "connections" && graph.edges.length > 0;

}

// Is there anything to draw (so the map keeps redrawing
// while the light flows, js/universe.js)?
export function storyArcsActive(){

    return !!(graph.focus && graph.focus.arcs) || webActive();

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
// ending in … if it's cut short). Sets wrap.cut to say
// whether it was.
function wrap(ctx, text, width, max){

    wrap.cut = false;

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

            wrap.cut = true;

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
function measure(ctx, who, text, compact, maxLines = 2){

    ctx.font = TEXT_FONT;

    const lines = !compact && text ? wrap(ctx, text, CAPTION_MAX_W, maxLines) : [];

    // Is part of the description hidden (cut short, or not
    // shown at all)?
    const cut = !!text && (compact || wrap.cut);

    let textW = 0;

    lines.forEach(l => { textW = Math.max(textW, ctx.measureText(l).width); });

    ctx.font = WHO_FONT;

    if(who) textW = Math.max(textW, ctx.measureText(who).width);

    return {
        lines,
        cut,
        w: textW + CAPTION_PAD_X * 2,
        h: CAPTION_PAD_Y * 2 + (who ? 13 : 0) + lines.length * LINE_H - (lines.length ? 0 : 2)
    };

}

const SPOTS = [0.5, 0.38, 0.62, 0.28, 0.72, 0.2, 0.8];

// The first clear spot for a w × h box: on the arc, then
// just above or below it, then a little further out or to
// either side, from the middle of the arc outwards.
function findSpot(pointAt, w, h, placed, onArc = false, spots = null){

    const up = h / 2 + 14, side = w / 2 + 18;

    // (On the web, only right on the arc, so it's always
    // clear which arc a caption belongs to.)
    const shifts = onArc ? [[0, 0]] : [
        [0, 0], [0, -up], [0, up],
        [-side, 0], [side, 0], [0, -up * 2], [0, up * 2],
        [-side, -up], [side, -up], [-side, up], [side, up]
    ];

    for(const [sx, sy] of shifts){

        for(const t of spots || SPOTS){

            const p = pointAt(t);

            const r = { x: p.x - w / 2 + sx, y: p.y - h / 2 + sy, w, h };

            if(onScreen(r) && !overlaps(r, placed)) return r;

        }

    }

    return null;

}

function drawCaption(ctx, { id, label, rgb, pointAt, optional, full, lines = 2, spots = null }, placed){

    // Header: who links them; "★ ESSENTIAL" alone for a
    // hand-written link with no shared character.
    const names = (label.who || "").toUpperCase();

    let who = label.essential ? (names ? "★ " + names : "★ ESSENTIAL") : names;

    let size = measure(ctx, who, label.text, false, lines);

    let box = findSpot(pointAt, size.w, size.h, placed, optional, spots);

    // No room for the whole caption: just the names (and …,
    // to say there's more on a click).
    if(!box && who && !full){

        who += "  …";

        size = measure(ctx, who, label.text, true);

        box = findSpot(pointAt, size.w, size.h, placed, optional, spots);

        // (On the web, a caption with no room just waits for
        // you to zoom in.)
        if(!box && !optional){

            const p = pointAt(0.5);

            box = { x: p.x - size.w / 2, y: p.y - size.h / 2, w: size.w, h: size.h };

        }

    }

    if(!box && optional) return;

    if(!box) return;

    placed.push(box);

    // Remember where it is, for clicks (captionAt).
    hits.push({ id, box: toScreen(ctx, box), cut: size.cut });

    // Opened: drawn last, over everything (drawOpen).
    if(id === openId){

        openJob = { who: who.replace(/\s+…$/, ""), text: label.text, rgb, box };

        return;

    }

    paintCaption(ctx, who, size.lines, rgb, box, size.cut);

}

// The caption card itself.
function paintCaption(ctx, who, lines, rgb, box, cut){
    ctx.fillStyle = "rgba(10, 14, 22, .88)";
    ctx.strokeStyle = `rgba(${rgb}, ${cut ? .8 : .55})`;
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

    if(webActive()){

        renderWeb(ctx, camera);

        return;

    }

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

        if(label && (label.who || label.text)) labelJobs.push({ id: node.id, label, rgb, pointAt });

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

//--------------------------------------------------
// The whole web (Story Connections view)
//--------------------------------------------------

// Each link's caption, worked out once per set of lines
// (graph.edges changes whenever the view is laid out).
let webLabelsFor = null;
let webLabels = [];

function labelsForEdges(){

    if(webLabelsFor === graph.edges) return webLabels;

    webLabelsFor = graph.edges;

    webLabels = graph.edges.map(edge => {

        const from = graph.nodes[edge.from], to = graph.nodes[edge.to];

        if(!from || !to) return null;

        const link = storyLinksFor(from).next.find(l => l.node.id === to.id)
            || storyLinksFor(to).before.find(l => l.node.id === from.id);

        if(!link) return null;

        const names = link.chars.map(c => c.replace(/\s*\(.*\)$/, "").split(" ")[0]);

        return {
            who: names.length > 3 ? `${names.slice(0, 2).join(", ")} +${names.length - 2}` : names.join(", "),
            text: link.note || link.reason || "",
            essential: link.essential
        };

    });

    return webLabels;

}

// How far an arc bows, and how bright: the rest, and the
// ones of a hovered poster (the others step back).
const WEB_ALPHA = 0.7;

// Where captions go along a line in focus mode (share of
// the way from the earlier title): near the title round
// the edge.
const FOCUS_SPOTS_IN = [0.3, 0.24, 0.36, 0.18, 0.42];
const FOCUS_SPOTS_OUT = [0.7, 0.76, 0.64, 0.82, 0.58];

// How far in from the opening view (×) before every
// line's caption shows.
const WEB_CAPTION_ZOOM = 1.8;
const WEB_DIM = 0.12;

function renderWeb(ctx, camera){

    const now = performance.now();

    // Focus mode (a click, js/input.js, laid out in
    // layout.js): the title in the middle, whose arcs are
    // lit — blue in, gold out.
    const focusId = webFocusId();

    const centre = focusId ? graph.nodes.findIndex(n => n.id === focusId && !n.isBranch && Math.abs(n.targetX) < 50000) : -1;

    const hover = centre >= 0 ? centre : null;

    const hovering = hover !== null && hover !== undefined;

    const labels = labelsForEdges();

    const W = window.innerWidth, H = window.innerHeight;

    const width = Math.max(1.4, Math.min(3.6, 1.6 + camera.zoom * 4));

    const arcs = [];

    graph.edges.forEach((edge, i) => {

        const from = graph.nodes[edge.from], to = graph.nodes[edge.to];

        if(!from || !to || from.growHidden || to.growHidden) return;

        const a = projectNode(from), b = projectNode(to);

        // The line the layout drew between the posters
        // (layout.js settleWeb), laid on the map and raised at
        // each end to its poster's height. It's laid out for
        // where the posters will settle, so it's moved along
        // with them while they're still on their way.
        const line = edge.samples;

        if(!line || line.length < 2) return;

        const ga = project(from.x, from.y), gb = project(to.x, to.y);

        const first = line[0], last = line[line.length - 1];

        const moveA = { x: from.x - first.x, y: from.y - first.y };
        const moveB = { x: to.x - last.x, y: to.y - last.y };

        const pts = line.map((q, k) => {

            const t = k / (line.length - 1);

            const g = project(q.x + moveA.x * (1 - t) + moveB.x * t, q.y + moveA.y * (1 - t) + moveB.y * t);

            return {
                x: g.x + (a.x - ga.x) * (1 - t) + (b.x - gb.x) * t,
                y: g.y + (a.y - ga.y) * (1 - t) + (b.y - gb.y) * t
            };

        });

        // A point along it (for its caption).
        const pointAt = t => {

            const f = t * (pts.length - 1), k = Math.min(pts.length - 2, Math.floor(f)), u = f - k;

            return { x: pts[k].x + (pts[k + 1].x - pts[k].x) * u, y: pts[k].y + (pts[k + 1].y - pts[k].y) * u };

        };

        const xs = pts.map(p => p.x), ys = pts.map(p => p.y);

        if(Math.max(...xs) < 0 || Math.min(...xs) > W || Math.max(...ys) < 0 || Math.min(...ys) > H) return;

        if(Math.hypot(b.x - a.x, b.y - a.y) < 4) return;

        // Hovered: blue for the links in, gold for the links
        // out — as with "Show on map".
        const role = !hovering ? "all"
            : edge.to === hover ? "in"
            : edge.from === hover ? "out"
            : "dim";

        arcs.push({ i, a, b, pts, pointAt, role, edge });

    });

    ctx.save();

    ctx.globalCompositeOperation = "source-over";

    ctx.lineCap = "round";

    const stroke = (arc, style, w) => {

        ctx.strokeStyle = style;
        ctx.lineWidth = w;

        ctx.beginPath();
        arc.pts.forEach((p, k) => k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
        ctx.stroke();

    };

    // The dimmed ones first, so the lit ones sit on top.
    arcs.sort((p, q) => (p.role === "dim" ? 0 : 1) - (q.role === "dim" ? 0 : 1));

    arcs.forEach(arc => {

        const lit = arc.role === "in" || arc.role === "out";

        const alpha = arc.role === "dim" ? WEB_DIM : lit ? 1 : WEB_ALPHA;

        const w = width * (arc.edge.essential ? 1.3 : 1) * (lit ? 1.25 : 1);

        let glow, line;

        if(lit){

            const rgb = arc.role === "in" ? BEFORE_RGB : NEXT_RGB;

            glow = `rgba(${rgb}, .22)`;
            line = `rgba(${rgb}, .95)`;

            // (A real glow only on the few lit arcs: blurring
            // every arc each frame would slow the map down.)
            ctx.shadowColor = `rgba(${rgb}, .6)`;

        } else {

            const grad = (k) => {

                const g = ctx.createLinearGradient(arc.a.x, arc.a.y, arc.b.x, arc.b.y);

                g.addColorStop(0, `rgba(${BEFORE_RGB}, ${k})`);
                g.addColorStop(1, `rgba(${NEXT_RGB}, ${k})`);

                return g;

            };

            glow = grad(0.18 * alpha);
            line = grad(0.95 * alpha);

        }

        // Soft glow underneath…
        ctx.setLineDash([]);
        ctx.shadowBlur = lit ? 14 : 0;

        stroke(arc, glow, w * 3.2);

        // …then light flowing along it, earlier → later.
        ctx.shadowBlur = lit ? 6 : 0;
        ctx.setLineDash([14, 12]);
        ctx.lineDashOffset = -(now * FLOW_SPEED) % 26;

        stroke(arc, line, w);

    });

    ctx.restore();

    // Captions: the focused poster's first, then the
    // essential links, then the rest from the middle of the
    // screen outwards — each only where it fits.
    const view = getCurrentView();

    const mid = (arc) => Math.hypot((arc.a.x + arc.b.x) / 2 - W / 2, (arc.a.y + arc.b.y) / 2 - H / 2);

    const rank = arc => (arc.role === "in" || arc.role === "out" ? 0 : arc.role === "dim" ? 2e6 : 1e6) - (arc.edge.essential ? 5e5 : 0) + mid(arc);

    // Fully zoomed out, only the focused poster's captions:
    // the rest show once you zoom in on an area.
    const zoomedIn = camera.zoom >= (camera.openZoom || 0) * WEB_CAPTION_ZOOM;

    const jobs = arcs
        .filter(arc => labels[arc.i] && (labels[arc.i].who || labels[arc.i].text))
        // In focus mode, all of them (they're all its own).
        .filter(arc => hovering ? arc.role === "in" || arc.role === "out" : zoomedIn)
        .sort((p, q) => rank(p) - rank(q))
        .map(arc => {

            const { pointAt } = arc;

            const rgb = arc.role === "in" ? BEFORE_RGB : arc.role === "out" ? NEXT_RGB : NEXT_RGB;

            return {
                id: graph.nodes[arc.edge.from].id + "|" + graph.nodes[arc.edge.to].id,
                label: labels[arc.i],
                rgb,
                optional: true,
                // Just the names (no room for the description):
                // only for the focused poster's links, so the
                // zoomed-out web isn't covered in name tags.
                full: arc.role !== "in" && arc.role !== "out",
                pointAt,
                // In focus mode: the whole description (a few
                // lines), out near the title round the edge,
                // where the lines are furthest apart.
                lines: hovering ? 4 : 2,
                spots: !hovering ? null
                    : arc.role === "in" ? FOCUS_SPOTS_IN : FOCUS_SPOTS_OUT
            };

        });

    // Clear of every poster on screen.
    const posters = [];

    graph.nodes.forEach(n => {

        if(n.isBranch || n.growHidden || Math.abs(n.targetX) >= 50000) return;

        const p = projectNode(n);

        if(p.x < -200 || p.x > W + 200 || p.y < -200 || p.y > H + 200) return;

        const w = posterSizeFor(n, view) * camera.zoom * (p.s || 1);

        posters.push({ x: p.x - w / 2, y: p.y - w * 0.75, w, h: w * 1.5 });

    });

    captionQueue = { jobs, posters };

}

//--------------------------------------------------
// Opening a caption (clicks come from js/input.js)
//--------------------------------------------------

// Which caption is open (the connected title's id), and
// for which focus — a new one, or Clear, closes it.
let openId = null;
let openFor = null;

// This frame's captions, in screen px, for clicks.
let hits = [];

// The open caption, drawn last (renderStoryCaptions).
let openJob = null;

// A box on the canvas → where it is on the screen (the
// canvas may be scaled for the screen's pixel density, and
// is shifted with the mouse sway).
function toScreen(ctx, b){

    const m = ctx.getTransform();

    const rect = ctx.canvas.getBoundingClientRect();

    const k = rect.width ? ctx.canvas.width / rect.width : 1;

    return {
        x: (m.a * b.x + m.c * b.y + m.e) / k + rect.left,
        y: (m.b * b.x + m.d * b.y + m.f) / k + rect.top,
        w: (m.a * b.w) / k,
        h: (m.d * b.h) / k
    };

}

// The caption under a screen point, if any:
// { id, cut, open }. `cut`: part of it is hidden, so a
// click opens it.
export function captionAt(x, y){

    if(!storyArcsActive()) return null;

    // The open one is on top.
    for(let i = hits.length - 1; i >= 0; i--){

        const h = hits[i];

        const b = h.open || h.box;

        if(x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h){

            return { id: h.id, cut: h.cut, open: h.id === openId };

        }

    }

    return null;

}

// Open a caption, or close it if it's the open one.
export function toggleCaption(id){

    openId = openId === id ? null : id;

    openFor = graph.focus || getCurrentView();

}

// Close whichever caption is open.
export function closeCaption(){

    openId = null;

}

export function captionOpen(){

    return openId !== null;

}

// The open caption: the whole description, as many lines
// as it takes, at the same spot (moved up or left if it
// would run off the screen), over everything else.
function drawOpen(ctx){

    if(!openJob) return;

    const { who, text, rgb, box } = openJob;

    openJob = null;

    const size = measure(ctx, who, text, false, 12);

    const b = { x: box.x, y: box.y, w: Math.max(size.w, box.w), h: size.h };

    // Keep it on screen.
    const tl = toScreen(ctx, { x: 0, y: 0, w: 0, h: 0 });

    const maxX = window.innerWidth - 8 - tl.x, maxY = window.innerHeight - 8 - tl.y;

    if(b.x + b.w > maxX) b.x = maxX - b.w;
    if(b.y + b.h > maxY) b.y = maxY - b.h;

    ctx.save();

    ctx.shadowColor = "rgba(0, 0, 0, .55)";
    ctx.shadowBlur = 18;

    paintCaption(ctx, who, size.lines, rgb, b, false);

    ctx.restore();

    // Clicks on it close it.
    const hit = hits.find(h => h.id === openId);

    if(hit) hit.open = toScreen(ctx, b);

}

export function renderStoryCaptions(ctx){

    hits = [];

    openJob = null;

    // A new focus, or another view: nothing open.
    if(openFor !== (graph.focus || getCurrentView())) openId = null;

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

    drawOpen(ctx);

    ctx.restore();

}