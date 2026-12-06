import { getCurrentView } from "./viewManager.js";
import { HIGHLIGHT_COLOURS } from "./branchNodes.js";
import { getTimelineOrientation } from "./layout.js";
import { project, nodeHeight, liftOf } from "./depth.js";

//==================================================
// CONNECTION RENDERER
//==================================================

// How far the other phases' branches fade while one phase
// is hovered on the mind map.
const HOVER_LINE_DIM = 0;   // other branches stay fully lit while one is hovered

function resolveAnchor(ref, graph){

    if(ref === "hub") return graph.hubs && graph.hubs[0] || { x:0, y:0 };

    // One world's logo on the combined map ("hub:xmen").
    if(typeof ref === "string" && ref.startsWith("hub:")){

        const world = ref.slice("hub:".length);

        return (graph.hubs || []).find(h => h.world === world) || null;

    }

    if(typeof ref === "string" && ref.startsWith("branch:")){

        const key = ref.slice("branch:".length);

        return graph.branchNodes.find(b => b.key === key) || null;

    }

    return graph.nodes[ref] || null;

}

// Control points for a mind-map branch, in world space.
// `center` is the logo the branch grows from (0,0 unless
// it's one of the side maps on the combined view).
function curveControls(from, to, center){

    const cx = center ? center.x : 0;
    const cy = center ? center.y : 0;

    const len = Math.hypot(to.x - from.x, to.y - from.y);

    const outward = (p, fallback)=>{

        const px = p.x - cx, py = p.y - cy;

        const d = Math.hypot(px, py);

        if(d < 1){

            const fx = fallback.x - cx, fy = fallback.y - cy;

            const f = Math.hypot(fx, fy) || 1;

            return [fx / f, fy / f];

        }

        return [px / d, py / d];

    };

    const [fx, fy] = outward(from, to);

    // Every line leaving the same point heads out the same
    // way, the same distance (CURVE_LEAD), before turning
    // for its own poster — so a branch's lines fan out from
    // one shared point, like spokes, and never cross. Then
    // each runs straight in to its poster (the second control
    // point lies on the way from the first one to the end),
    // rather than swinging round to arrive from the side.
    const k = Math.min(len * CURVE_LEAD_SHARE, CURVE_LEAD);

    const c1x = from.x + fx * k, c1y = from.y + fy * k;

    const rx = to.x - c1x, ry = to.y - c1y;

    return [

        c1x, c1y,
        to.x - rx * CURVE_ARRIVE, to.y - ry * CURVE_ARRIVE

    ];

}

// How far a line heads straight out before it turns (world
// units), and how much of the rest of the way it comes in
// straight.
const CURVE_LEAD = 280;
const CURVE_LEAD_SHARE = 0.2;
const CURVE_ARRIVE = 0.4;

// A line's points on screen, with depth (js/depth.js): its
// two ends at their own depths, and — for a curve — its
// two control points a third and two thirds of the way
// between them, so a branch slopes smoothly from the logo
// back to its poster.
function depthOf(anchor){

    // (Including the extra rise of a hovered poster, so its
    // line stays attached as it lifts.)
    return -nodeHeight(anchor);

}

// (No shadows under the lines: the archive has none at
// all now — posters included — so the map reads as clean,
// glowing lines and posters on the sky.)

function projectEdge(from, to, edge){

    const d0 = depthOf(from), d3 = depthOf(to);

    // A poster's end is drawn where the poster is (its float
    // taken back out, js/depth.js liftOf); the line eases into
    // that along its length.
    const l0 = from.isBranch === undefined && from.id === undefined ? null : liftOf(from);
    const l3 = liftOf(to);

    const L0 = l0 || 0, L3 = l3 || 0;

    const blend = t => (l0 === null && l3 === null) ? null : L0 + (L3 - L0) * t;

    const a = project(from.x, from.y, d0, l0);
    const b = project(to.x, to.y, d3, l3);

    if(edge.style !== "curve") return { a, b };

    const [c1x, c1y, c2x, c2y] = curveControls(from, to, edge.center);

    return {
        a, b,
        c1: project(c1x, c1y, d0 + (d3 - d0) / 3, blend(1 / 3)),
        c2: project(c2x, c2y, d0 + (d3 - d0) * 2 / 3, blend(2 / 3))
    };

}

//--------------------------------------------------
// LINE HIT TEST (Complete MCU mind map)
//
// Which connection line, if any, is under a screen point
// — so hovering the branches themselves lights them up,
// not just the posters. Samples each curve along the exact
// same shape it's drawn with, and returns the edge index
// of the nearest line within `tolerance` px, or -1.
//--------------------------------------------------

const LINE_SAMPLES = 16;

function distToSegment(px, py, ax, ay, bx, by){

    const dx = bx - ax, dy = by - ay;

    const len2 = dx*dx + dy*dy;

    let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;

    t = Math.max(0, Math.min(1, t));

    return Math.hypot(px - (ax + t*dx), py - (ay + t*dy));

}

export function edgeAtScreenPoint(px, py, camera, graph, tolerance = 7){

    let best = -1, bestD = tolerance;

    graph.edges.forEach((edge, i)=>{

        const from = resolveAnchor(edge.from, graph);
        const to = resolveAnchor(edge.to, graph);

        // (Not grown out yet — see GROWING in viewManager.js.)
        if(!from || !to || from.growHidden || to.growHidden) return;

        const pts = projectEdge(from, to, edge);

        const x0 = pts.a.x, y0 = pts.a.y;
        const x3 = pts.b.x, y3 = pts.b.y;

        // Quick reject: point nowhere near this line's box.
        if(
            px < Math.min(x0, x3) - 60 || px > Math.max(x0, x3) + 60 ||
            py < Math.min(y0, y3) - 60 || py > Math.max(y0, y3) + 60
        ) return;

        if(edge.style !== "curve"){

            const d = distToSegment(px, py, x0, y0, x3, y3);

            if(d < bestD){ bestD = d; best = i; }

            return;

        }

        const x1 = pts.c1.x, y1 = pts.c1.y, x2 = pts.c2.x, y2 = pts.c2.y;

        let lx = x0, ly = y0;

        for(let k = 1; k <= LINE_SAMPLES; k++){

            const t = k / LINE_SAMPLES, u = 1 - t;

            const bx = u*u*u*x0 + 3*u*u*t*x1 + 3*u*t*t*x2 + t*t*t*x3;
            const by = u*u*u*y0 + 3*u*u*t*y1 + 3*u*t*t*y2 + t*t*t*y3;

            const d = distToSegment(px, py, lx, ly, bx, by);

            if(d < bestD){ bestD = d; best = i; }

            lx = bx; ly = by;

        }

    });

    return best;

}

export function renderConnections(ctx, camera, graph){

    if(!graph.edges.length) return;

    ctx.save();

    ctx.globalCompositeOperation = "source-over";

    // Watch-list focus (js/upcoming.js): the lines step back
    // with the titles outside the list.
    if(graph.focus) ctx.globalAlpha = 0.25;

    const currentView = getCurrentView();

    if(currentView === "release" || currentView === "chronology" ||
        currentView === "watchlist" || currentView === "watchlistChrono"){

        renderTimeline(ctx, camera, graph);

        ctx.restore();

        return;

    }

    if(currentView === "connections"){

        renderStoryWeb(ctx, camera, graph);

        ctx.restore();

        return;

    }

    const w = window.innerWidth;
    const h = window.innerHeight;

    //----------------------------------
    // Every edge used to get its own
    // ctx.save()/shadowBlur/stroke() —
    // two full passes each. shadowBlur is
    // one of the most expensive canvas 2D
    // operations, and with ~150+ edges in
    // Complete MCU that was ~300 blurred
    // strokes every single frame, which is
    // what was actually causing the lag.
    // Building one Path2D for all edges
    // and stroking it ONCE (per pass)
    // does the same visual job for a
    // fraction of the cost — and since
    // shadowBlur now only runs twice a
    // frame total instead of per-edge, the
    // blur radius below can afford to be
    // considerably bigger for a stronger
    // glow without reintroducing the lag.
    //----------------------------------

    // Complete MCU / X-Men and Phases / Eras: each phase's
    // branches are drawn in that phase's own colour, all the
    // time (see HIGHLIGHT_COLOURS in branchNodes.js). Other
    // views (Character Journeys) keep the white lines.
    const coloured = currentView === "complete" || currentView === "phases";

    // One path per colour, so the whole map still costs only
    // a couple of strokes per colour rather than per edge.
    const paths = new Map();

    const pathFor = colour => {

        let p = paths.get(colour);

        if(!p){ p = new Path2D(); paths.set(colour, p); }

        return p;

    };

    const phaseOf = ref => {

        if(typeof ref === "number") return graph.nodes[ref] ? graph.nodes[ref].phase : null;

        if(typeof ref === "string" && ref.startsWith("branch:phase")) return Number(ref.slice("branch:phase".length));

        return null;

    };

    graph.edges.forEach(edge=>{

        const from = resolveAnchor(edge.from, graph);
        const to = resolveAnchor(edge.to, graph);

        // (Not grown out yet — see GROWING in viewManager.js.)
        if(!from || !to || from.growHidden || to.growHidden) return;

        const pts = projectEdge(from, to, edge);

        const x1 = pts.a.x, y1 = pts.a.y;

        const x2 = pts.b.x, y2 = pts.b.y;

        if(

            (x1<0 && x2<0) || (x1>w && x2>w) ||
            (y1<0 && y2<0) || (y1>h && y2>h)

        ) return;

        let colour = null;

        if(coloured){

            const phase = phaseOf(edge.to) ?? phaseOf(edge.from);

            colour = HIGHLIGHT_COLOURS[phase] || null;

        }

        const target = pathFor(colour);

        target.moveTo(x1, y1);

        if(edge.style === "curve"){

            // Mind-map branch: a soft S-curve that leaves the
            // parent heading away from the hub and arrives at
            // the child heading away from the hub too, so every
            // branch visibly "grows" outward from the centre.
            target.bezierCurveTo(

                pts.c1.x, pts.c1.y,
                pts.c2.x, pts.c2.y,
                x2, y2

            );

        } else {

            target.lineTo(x2, y2);

        }

    });

    if(!paths.size){

        ctx.restore();

        return;

    }

    // Hovering a phase on the mind map: the other phases'
    // branches step back with their posters (graph.hoverFade,
    // eased in graph.js).
    const hf = graph.hoverFade;

    const keep = hf && hf.amount > 0.001 && hf.phase !== null ? HIGHLIGHT_COLOURS[hf.phase] : undefined;

    const dimmed = keep === undefined ? 1 : 1 - HOVER_LINE_DIM * hf.amount;

    paths.forEach((path, colour)=>{

        ctx.save();

        if(keep !== undefined && colour !== keep) ctx.globalAlpha *= dimmed;

        if(colour === null) drawWhite(ctx, camera, path);

        else drawColoured(ctx, camera, path, colour);

        ctx.restore();

    });

    ctx.restore();

}

// Plain solid lines, no glow.

// White lines (Character Journeys).
function drawWhite(ctx, camera, path){

    ctx.save();

    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(225,235,250,.9)";
    // Capped: Character Journeys sits much closer in.
    ctx.lineWidth = Math.min(Math.max(2.5 * camera.zoom, 1.2), 2.2);

    ctx.stroke(path);

    ctx.restore();

}

// Phase-coloured lines, a little lighter than the phase
// colour so they read on the dark background.
function drawColoured(ctx, camera, path, colour){

    const tone = colour.split(",").map(c => Math.round(+c + (255 - +c) * 0.15)).join(",");

    ctx.save();

    ctx.lineCap = "round";
    ctx.strokeStyle = `rgb(${tone})`;
    ctx.lineWidth = Math.max(3 * camera.zoom, 1.4);

    ctx.stroke(path);

    ctx.restore();

}

//--------------------------------------------------
// STORY CONNECTIONS (layout.js layoutConnections)
//
// Each link a gentle curve from the earlier title to the
// later one, fading from blue (before) to amber (next) —
// the colours of the story arcs (storyArcs.js) — with a
// small arrow halfway along. Essential links are drawn
// thicker. Hovering a poster lights its links and fades
// the rest back.
//--------------------------------------------------

const WEB_BEFORE = "120, 190, 255";
const WEB_NEXT = "255, 196, 90";

// How far each line bows out, as a share of its length.
const WEB_BEND = 0.12;

function renderStoryWeb(ctx, camera, graph){

    const w = window.innerWidth;
    const h = window.innerHeight;

    const hover = graph.hoverPoster;

    const dim = [], lit = [];

    graph.edges.forEach(edge => {

        const from = resolveAnchor(edge.from, graph);
        const to = resolveAnchor(edge.to, graph);

        if(!from || !to || from.growHidden || to.growHidden) return;

        const { a, b } = projectEdge(from, to, {});

        if((a.x < 0 && b.x < 0) || (a.x > w && b.x > w) || (a.y < 0 && b.y < 0) || (a.y > h && b.y > h)) return;

        const on = hover === edge.from || hover === edge.to;

        (hover !== null && hover !== undefined && !on ? dim : lit).push({ edge, a, b, on });

    });

    const hovering = hover !== null && hover !== undefined;

    const base = Math.max(2.4 * camera.zoom, 1.1);

    const draw = ({ edge, a, b, on }, alpha) => {

        const dx = b.x - a.x, dy = b.y - a.y;

        const len = Math.hypot(dx, dy);

        if(len < 2) return;

        // The bend, always to the same side of the way the
        // story runs.
        const cx = (a.x + b.x) / 2 - dy * WEB_BEND;
        const cy = (a.y + b.y) / 2 + dx * WEB_BEND;

        const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);

        grad.addColorStop(0, `rgba(${WEB_BEFORE}, ${alpha})`);
        grad.addColorStop(1, `rgba(${WEB_NEXT}, ${alpha})`);

        const width = base * (edge.essential ? 1.7 : 1) * (on ? 1.5 : 1);

        ctx.strokeStyle = grad;
        ctx.lineWidth = width;

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(cx, cy, b.x, b.y);
        ctx.stroke();

        // The arrow, halfway along, pointing to the later title.
        if(len < 40) return;

        const mx = 0.25 * a.x + 0.5 * cx + 0.25 * b.x;
        const my = 0.25 * a.y + 0.5 * cy + 0.25 * b.y;

        const tx = b.x - a.x, ty = b.y - a.y;

        const tl = Math.hypot(tx, ty) || 1;

        const ux = tx / tl, uy = ty / tl;

        const s = Math.min(Math.max(width * 3.2, 6), 16);

        ctx.beginPath();
        ctx.moveTo(mx + ux * s * 0.6, my + uy * s * 0.6);
        ctx.lineTo(mx - ux * s * 0.5 - uy * s * 0.55, my - uy * s * 0.5 + ux * s * 0.55);
        ctx.lineTo(mx - ux * s * 0.5 + uy * s * 0.55, my - uy * s * 0.5 - ux * s * 0.55);
        ctx.closePath();

        ctx.fillStyle = `rgba(255, 225, 170, ${alpha})`;
        ctx.fill();

    };

    ctx.lineCap = "round";

    dim.forEach(item => draw(item, 0.1));

    lit.forEach(item => draw(item, hovering ? 1 : (item.edge.essential ? 0.85 : 0.55)));

}

function renderTimeline(ctx, camera, graph){

    // Left to right normally; top to bottom on an upright
    // phone (see layoutTimeline in layout.js).
    const vertical = getTimelineOrientation() === "vertical";

    const along = vertical ? "targetY" : "targetX";

    //------------------------------------
    // The spine
    //------------------------------------

    // (Titles parked out of sight — the Watchlist trails
    // leave out everything not on your list — aren't part
    // of it.)
    const movies = [...graph.nodes]
        .filter(n => !n.isBranch && Math.abs(n.targetX) < 50000)
        .sort((a,b)=>a[along]-b[along]);

    if(!movies.length) return;

    const first = movies[0], last = movies[movies.length-1];

    // The spine lies on the map's surface (depth 0); with the
    // map tilted (js/depth.js) it's still a straight line,
    // just seen in perspective.
    const start = vertical ? project(0, first.targetY, 0) : project(first.targetX, 0, 0);
    const end = vertical ? project(0, last.targetY, 0) : project(last.targetX, 0, 0);

    const x1 = start.x, y1 = start.y, x2 = end.x, y2 = end.y;

    const spine = new Path2D();

    spine.moveTo(x1, y1);
    spine.lineTo(x2, y2);

    ctx.save();

    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(220,235,255,.9)";
    ctx.lineWidth = Math.max(4 * camera.zoom, 1.8);

    ctx.stroke(spine);
    ctx.restore();

    //------------------------------------
    // One branch per poster, from the
    // spine straight out to it — batched
    // into a single path for the same
    // reason as the main edges above.
    //------------------------------------

    const branchPath = new Path2D();

    movies.forEach(node=>{

        // (Not grown out yet — see GROWING in viewManager.js.)
        if(node.growHidden) return;

        // From the spine, straight back to the poster at
        // its own depth.
        const foot = vertical ? project(0, node.y, 0) : project(node.x, 0, 0);
        const at = project(node.x, node.y, -nodeHeight(node));

        branchPath.moveTo(foot.x, foot.y);

        branchPath.lineTo(at.x, at.y);

    });

    ctx.save();

    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(220,235,255,.75)";
    ctx.lineWidth = Math.max(2 * camera.zoom,1);

    ctx.stroke(branchPath);
    ctx.restore();

}