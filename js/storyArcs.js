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
// Light flows along each arc in story order, and each is
// labelled with the characters that link them. The banner's
// Clear (or Esc) puts the map back.
//
// Drawn after the branch lines and before the posters
// (js/universe.js), so arcs run behind the posters; every
// point goes through projectNode (js/depth.js), so they
// follow the map's tilt and the posters' height.
//==================================================

import { graph } from "./graph.js";
import { projectNode } from "./depth.js";
import { storyLinksFor } from "./storyLinks.js";
import { focusOnMap } from "./upcoming.js";
import { escapeHtml } from "./escape.js";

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

    // A short label per connected title: the first names of
    // the characters that link them ("Wanda, Vision"), or
    // nothing for a hand-written link with no shared
    // character.
    const labels = new Map();

    [...before, ...next].forEach(l => {

        const names = l.chars.map(c => c.replace(/\s*\(.*\)$/, "").split(" ")[0]);

        labels.set(l.node.id, names.length > 3
            ? `${names.slice(0, 2).join(", ")} +${names.length - 2}`
            : names.join(", "));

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

        // The curve's midpoint (a quadratic at t = 0.5).
        if(label) labelJobs.push({
            text: label, rgb,
            x: 0.25 * a.x + 0.5 * cx + 0.25 * b.x,
            y: 0.25 * a.y + 0.5 * cy + 0.25 * b.y
        });

    });

    // Labels over every arc, in a small dark pill.
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;
    ctx.font = "600 12px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    labelJobs.forEach(({ text, rgb, x, y }) => {

        const w = ctx.measureText(text).width + 16;

        ctx.fillStyle = "rgba(10, 14, 22, .82)";
        ctx.strokeStyle = `rgba(${rgb}, .55)`;
        ctx.lineWidth = 1;

        ctx.beginPath();
        if(ctx.roundRect) ctx.roundRect(x - w / 2, y - 11, w, 22, 11);
        else ctx.rect(x - w / 2, y - 11, w, 22);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = `rgb(${rgb})`;
        ctx.fillText(text, x, y + 0.5);

    });

    ctx.restore();

}