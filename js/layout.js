//==================================================
// MCU LAYOUT ENGINE
//
// Every function here does the same thing: it sets
// targetX / targetY on each node — never node.x/y
// directly, and never anything based on Math.random()
// or a node's current position. graph.js eases nodes
// toward the target every frame (that's the "no fade,
// no reload" view swap), and a pure function of static
// data is what makes revisiting a view always land on
// exactly the same layout instead of drifting.
//==================================================

import { graph, setBranchNodes, setHubs, worldNodes } from "./graph.js";
import { storyLinksFor } from "./storyLinks.js";
import { getSelectedCharacter } from "./characters/characterJourney.js";
import { isCompact, isPortraitPhone } from "./responsive.js";
import { groupName, getWorld, ALL_WORLDS, WORLDS } from "./worlds.js";
import { PHASES_POSTER } from "./posterSize.js";
import { isWatched } from "./watched.js";
import { onWatchlist } from "./watchlist.js";
// (Only called while laying out, never as the module loads,
// so importing back from depth.js is safe.)
import { REST_PITCH, heightToMapScale } from "./depth.js";

//--------------------------------------------------
// Short era name per phase, used as the branch node's
// subtitle. The year range itself is computed from
// the actual data, not hardcoded.
//--------------------------------------------------

function phaseSubtitle(members) {

    const years = members.map(m => new Date(m.release).getFullYear());

    const min = Math.min(...years);
    const max = Math.max(...years);

    return min === max ? `${min}` : `${min}–${max}`;

}

//--------------------------------------------------
// OVERLAP RESOLUTION
//--------------------------------------------------

const POSTER_W = 320;
const POSTER_H = POSTER_W * 1.5;

const OVERLAP_MARGIN = 0;
const OVERLAP_ITERATIONS = 200;

function resolveOverlaps(nodes, margin = OVERLAP_MARGIN) {

    const minW = POSTER_W + margin;
    const minH = POSTER_H + margin;

    for (let iter = 0; iter < OVERLAP_ITERATIONS; iter++) {

        let moved = false;

        for (let i = 0; i < nodes.length; i++) {

            for (let j = i + 1; j < nodes.length; j++) {

                const a = nodes[i], b = nodes[j];

                const dx = b.targetX - a.targetX;
                const dy = b.targetY - a.targetY;

                const overlapX = minW - Math.abs(dx);
                const overlapY = minH - Math.abs(dy);

                if (overlapX > 0 && overlapY > 0) {

                    moved = true;

                    if (overlapX < overlapY) {

                        const push = overlapX / 2 + 0.5;
                        const sign = dx !== 0 ? Math.sign(dx) : (j % 2 === 0 ? 1 : -1);

                        a.targetX -= sign * push;
                        b.targetX += sign * push;

                    } else {

                        const push = overlapY / 2 + 0.5;
                        const sign = dy !== 0 ? Math.sign(dy) : (j % 2 === 0 ? 1 : -1);

                        a.targetY -= sign * push;
                        b.targetY += sign * push;

                    }

                }

            }

        }

        if (!moved) break;

    }

}

//--------------------------------------------------
// MIND MAP OVERLAP RESOLUTION
//
// resolveOverlaps() above checks the posters on the flat
// map, but the mind map is drawn tipped back (REST_PITCH in
// js/depth.js, which squashes it top to bottom by about a
// fifth) with every poster floating at its own height
// (higher ones are drawn further up the screen). So two
// posters that were clear of each other on the flat map
// could still be drawn on top of one another.
//
// This does the same job, but measures the gap top to bottom
// the way it's actually drawn: tipped back, with each
// poster's height, at both ends of the zoom range (heights
// count for more the further out you are). Posters are
// pushed apart mostly up and down, so the maps grow a little
// taller rather than wider.
//--------------------------------------------------

// The zooms to keep posters apart between (the range you
// look at a mind map in; past the far end posters are only
// a few pixels big).
const MAP_CHECK_ZOOMS = [0.07, 0.4];

// A little more tilt than the map opens with, for headroom
// (the look-around tips it a degree or so with the mouse).
const MAP_CHECK_PITCH_EXTRA = 0.09;

const MAP_OVERLAP_ITERATIONS = 600;

function resolveMindmapOverlaps(nodes, margin = 40) {

    const pitch = REST_PITCH + MAP_CHECK_PITCH_EXTRA;

    const c = Math.cos(pitch), sn = Math.sin(pitch);

    const kLo = heightToMapScale(MAP_CHECK_ZOOMS[1]) * sn;
    const kHi = heightToMapScale(MAP_CHECK_ZOOMS[0]) * sn;

    const minW = POSTER_W + margin;
    const minH = POSTER_H + margin;

    // (The mind map's posters are drawn with their float taken
    // back out of where they sit on screen — js/depth.js
    // liftOf — so only the tilt matters here, not their
    // heights.)
    const heights = nodes.map(() => 0);

    for (let iter = 0; iter < MAP_OVERLAP_ITERATIONS; iter++) {

        let moved = false;

        for (let i = 0; i < nodes.length; i++) {

            for (let j = i + 1; j < nodes.length; j++) {

                const a = nodes[i], b = nodes[j];

                const dx = b.targetX - a.targetX;

                const overlapX = minW - Math.abs(dx);

                if (overlapX <= 0) continue;

                const dy = b.targetY - a.targetY;
                const dh = heights[j] - heights[i];

                // How far apart they're drawn top to bottom
                // (in map units), at each end of the zoom range.
                const near = dy * c - dh * kLo;
                const far = dy * c - dh * kHi;

                // Which one is drawn lower: the one lower on the
                // map, unless its height carries it right past.
                const down = (near + far) !== 0
                    ? Math.sign(near + far)
                    : (dy !== 0 ? Math.sign(dy) : (j % 2 === 0 ? 1 : -1));

                const gap = Math.min(near * down, far * down);

                const short = minH - gap;

                if (short <= 0) continue;

                moved = true;

                // Back to flat map units: the tilt squashes
                // vertical distances by c.
                const pushY = short / c;

                // Mostly up and down (taller maps); sideways only
                // when that's a much smaller move.
                if (overlapX < pushY * 0.35) {

                    const push = overlapX / 2 + 0.5;
                    const sign = dx !== 0 ? Math.sign(dx) : (j % 2 === 0 ? 1 : -1);

                    a.targetX -= sign * push;
                    b.targetX += sign * push;

                } else {

                    const push = pushY / 2 + 0.5;

                    a.targetY -= down * push;
                    b.targetY += down * push;

                }

            }

        }

        if (!moved) break;

    }

}

//--------------------------------------------------
// COMPLETE MCU — a real mind map
//--------------------------------------------------

const MINDMAP_PHASE_ORDER = [1, 2, 3, 4, 5, 6, 0];

const MINDMAP_PHASE_RADIUS = 1500;
const MINDMAP_FIRST_TIER = 2500;
const MINDMAP_TIER_STEP = 1050;

// Share of each phase's wedge its posters may use (the
// rest is air between neighbouring phases).
const MINDMAP_USABLE = 0.86;

// Room a poster needs round its ring, in map units: across,
// and up and down. Up and down is more, as the map is drawn
// tipped back (squashed top to bottom) with the posters
// floating at different heights (see resolveMindmapOverlaps).
const MINDMAP_ROOM_W = POSTER_W + 120;
const MINDMAP_ROOM_H_EXTRA = 200;

// A phase with spare room fans its posters out, but never
// more than this much wider than they need.
const MINDMAP_MAX_SPREAD = 1.45;

// Each map's shape: how much wider (sx) and taller (sy)
// than round. Every map is a little taller than round
// (MINDMAP_TALL); the Animated map, the biggest after the
// Avengers, is laid out a touch wider on a wide screen.
const MINDMAP_TALL = 1.12;

const WORLD_SHAPES = {
    animated: { long: 1.12, short: 1.0 }
};

function worldShape(world, { sx, sy }) {

    const shape = WORLD_SHAPES[world];

    if (!shape) return { sx, sy: sy * MINDMAP_TALL };

    const wide = window.innerWidth >= window.innerHeight;

    return wide
        ? { sx: sx * shape.long, sy: sy * shape.short * MINDMAP_TALL }
        : { sx: sx * shape.short, sy: sy * shape.long * MINDMAP_TALL };

}

// The Avengers map: shaped a little towards the screen, but
// much taller than it used to be (it was over one and a half
// times as wide as tall on a laptop).
function mindmapStretch() {

    const aspect = Math.min(2.2, Math.max(0.5,
        window.innerWidth / Math.max(1, window.innerHeight)
    ));

    const s = Math.pow(aspect, 0.25);

    // (The extra height only on a wide screen: an upright
    // phone is tall already.)
    const tall = aspect >= 1 ? 1.38 : 1.1;

    return { sx: s, sy: (1 / s) * tall };

}

// The angle (round the ring) one poster needs at angle `a`
// on a ring of radius r, stretched by sx / sy: the room
// along the ring there, given which way the ring runs (across
// at the top and bottom, up and down at the sides).
function mindmapStep(a, r, sx, sy, roomW, roomH) {

    const tx = -sx * Math.sin(a), ty = sy * Math.cos(a);

    const len = Math.hypot(tx, ty) || 1;

    const ux = Math.abs(tx / len), uy = Math.abs(ty / len);

    const room = Math.min(
        ux > 1e-6 ? roomW / ux : Infinity,
        uy > 1e-6 ? roomH / uy : Infinity
    );

    return room / (r * len);

}

// k posters side by side round a ring, centred on angle
// `centre`: their angles (relative to the first), and the
// total angle they take up.
function mindmapRow(k, centre, r, sx, sy, roomW, roomH) {

    // Lay them out from the middle, then centre: walk
    // outwards half each way so a row is mirror-even round
    // its phase's line.
    const offsets = [];

    let span = 0;

    for (let pass = 0; pass < 2; pass++) {

        offsets.length = 0;

        let a = centre - span / 2;

        for (let i = 0; i < k; i++) {

            const half = mindmapStep(a, r, sx, sy, roomW, roomH) / 2;

            if (i > 0) a += half;

            offsets.push(a);

            a += mindmapStep(a, r, sx, sy, roomW, roomH) / 2;

        }

        span = k > 1 ? offsets[k - 1] - offsets[0] : 0;

    }

    return { angles: offsets, span };

}

// How many posters fit round a ring within an angle.
function mindmapFit(width, centre, r, sx, sy, roomW, roomH) {

    let k = 1;

    while (k < 60 && mindmapRow(k + 1, centre, r, sx, sy, roomW, roomH).span <= width) k++;

    return k;

}

// Shares n posters over `rows` rings, by how much each ring
// holds (outer rings, being longer, take a few more), never
// more than a ring holds.
function mindmapRowCounts(n, caps) {

    const sum = caps.reduce((x, y) => x + y, 0);

    const counts = caps.map(c => Math.min(c, Math.max(1, Math.floor(n * c / sum))));

    let left = n - counts.reduce((x, y) => x + y, 0);

    // Hand out what's left (or take back any extra) a ring
    // at a time, outer rings first for extra, inner first
    // for taking back.
    for (let guard = 0; left !== 0 && guard < 1000; guard++) {

        if (left > 0) {

            let i = counts.length - 1;

            while (i >= 0 && counts[i] >= caps[i]) i--;

            if (i < 0) { counts[counts.length - 1]++; left--; continue; }

            // Keep each ring no fuller than the one outside it.
            const j = counts.findIndex((c, k) => k < i && c < caps[k] && c * caps[i] < counts[i] * caps[k]);

            counts[j >= 0 ? j : i]++;
            left--;

        } else {

            const i = counts.findIndex(c => c > 1);

            if (i < 0) break;

            counts[i]--;
            left++;

        }

    }

    return counts;

}

// How many rings a phase of n posters needs in its wedge.
function mindmapRingsNeeded(n, caps) {

    let rings = 0, room = 0;

    while (room < n && rings < caps.length) room += caps[rings++];

    return Math.max(1, rings);

}

// Places one world's map as a star: every phase gets the
// same share of the circle, its branch evenly spaced round
// the logo with the first one straight up — so the map
// mirrors left to right. Each phase uses as few rings as
// its titles fit in, so they fan out side by side off the
// branch, and those rings sit at the outer end of its arm,
// so every arm reaches out the same distance (a small phase
// just has a longer stem). Each ring of a phase is centred
// on its branch.
// Writes targets onto the nodes; returns the phase branches.
const MINDMAP_MAX_RINGS = 12;

function mindmapPlace(phaseKeys, groups, start, sx, sy) {

    const roomW = MINDMAP_ROOM_W;
    const roomH = POSTER_H / Math.cos(REST_PITCH + MAP_CHECK_PITCH_EXTRA) + MINDMAP_ROOM_H_EXTRA;

    const wedge = (Math.PI * 2) / phaseKeys.length;

    const usable = wedge * MINDMAP_USABLE;

    const radii = [];

    for (let t = 0; t < MINDMAP_MAX_RINGS; t++) radii.push(MINDMAP_FIRST_TIER + t * MINDMAP_TIER_STEP);

    const plan = phaseKeys.map((phase, pi) => {

        const centre = start + pi * wedge;

        const members = [...groups[phase]].sort((a, b) => a.timeline - b.timeline);

        const caps = radii.map(r => mindmapFit(usable, centre, r, sx, sy, roomW, roomH));

        return { phase, centre, members, caps, need: mindmapRingsNeeded(members.length, caps) };

    });

    // Every arm reaches out as far as the fullest phase's: a
    // phase with fewer rings has them at the outer end, on a
    // longer stem from the logo, so the map stays round.
    const reach = Math.max(...plan.map(p => p.need));

    const branches = [];

    plan.forEach(({ phase, centre, members, caps, need }) => {

        branches.push({

            phase,
            key: "phase" + phase,
            label: "",
            subtitle: "",
            hint: groupName(phase),
            hintSubtitle: phaseSubtitle(groups[phase]),
            x: Math.cos(centre) * MINDMAP_PHASE_RADIUS * sx,
            y: Math.sin(centre) * MINDMAP_PHASE_RADIUS * sy

        });

        // As few rings as the phase needs, so its posters
        // fan out side by side off the branch rather than
        // trailing out one behind another.
        const used = need;

        const counts = mindmapRowCounts(members.length, caps.slice(0, used));

        let index = 0;

        const shift = reach - used;

        counts.forEach((k, ti) => {

            const r = radii[ti + shift];

            // Fan a row out evenly across its share of the
            // wedge, up to MINDMAP_MAX_SPREAD times the room
            // it needs.
            const tight = mindmapRow(k, centre, r, sx, sy, roomW, roomH);

            const spread = k > 1 && tight.span > 0
                ? Math.min(MINDMAP_MAX_SPREAD, Math.max(1, (usable * k / Math.max(k, caps[ti])) / tight.span))
                : 1;

            const row = mindmapRow(k, centre, r, sx, sy, roomW * spread, roomH * spread);

            row.angles.forEach(angle => {

                const node = members[index++];

                node.layout = "complete";
                node.ring = 0;
                node.tier = ti;
                node.mindmapAngle = angle;

                node.targetX = Math.cos(angle) * r * sx;
                node.targetY = Math.sin(angle) * r * sy;

            });

        });

    });

    return branches;

}

function mindmapTargets(nodes, sx, sy) {

    const groups = {};

    nodes.forEach(node => {

        groups[node.phase] = groups[node.phase] || [];
        groups[node.phase].push(node);

    });

    const phaseKeys = [
        ...MINDMAP_PHASE_ORDER.filter(p => groups[p] && groups[p].length),
        ...Object.keys(groups).map(Number).filter(p => !MINDMAP_PHASE_ORDER.includes(p)).sort((a, b) => a - b)
    ];

    if (!phaseKeys.length) return [];

    // The first phase straight up, the rest clockwise.
    const branches = mindmapPlace(phaseKeys, groups, -Math.PI / 2, sx, sy);

    resolveMindmapOverlaps(nodes, 40);

    return branches;

}

export function layoutComplete(nodes) {

    if (getWorld() === ALL_WORLDS) return layoutMultiverse(nodes);

    const currentWorld = getWorld();

    const stretch = mindmapStretch();
    const shape = currentWorld === "mcu"
        ? stretch
        : isPortraitPhone()
            ? { sx: 1, sy: 1 }
            : worldShape(currentWorld, { sx: 1, sy: 1 });

    const branches = mindmapTargets(nodes, shape.sx, shape.sy);

    setHubs([{ world: getWorld(), x: 0, y: 0 }]);

    setBranchNodes([
        { phase: null, key: "hub", label: "", subtitle: "", x: 0, y: 0 },
        ...branches
    ]);

}

//--------------------------------------------------
// COMPLETE MCU — ALL WORLDS
//--------------------------------------------------

const MULTIVERSE_ORDER = ["mcu", "xmen", "spider", "animated", "ff", "unscripted", "tv"];
const MULTIVERSE_GAP = 700;
const MULTIVERSE_STEP = 150;
const MULTIVERSE_SPREAD = 1.8;

// Spider-Man top right, Marvel TV bottom right, Marvel
// Unscripted bottom left.
const MULTIVERSE_CORNERS = {
    xmen: [-1, -1],
    spider: [1, -1],
    unscripted: [-1, 1],
    tv: [1, 1]
};

const MULTIVERSE_TOP = "ff";

// Marvel Animation sits straight below the Avengers,
// mirroring the Fantastic Four above (Marvel Unscripted
// takes the bottom-left corner).
const MULTIVERSE_BOTTOM = "animated";

function boxesOf(nodes, hubX = 0, hubY = 0) {

    const halfW = POSTER_W / 2, halfH = POSTER_H / 2;

    const boxes = nodes.map(n => ({
        minX: n.targetX - halfW, maxX: n.targetX + halfW,
        minY: n.targetY - halfH, maxY: n.targetY + halfH
    }));

    boxes.push({ minX: hubX - 450, maxX: hubX + 450, minY: hubY - 200, maxY: hubY + 200 });

    return boxes;

}

function boxesClash(a, b, dx, dy, gap) {

    for (const p of a) {

        for (const q of b) {

            if (
                p.minX + dx < q.maxX + gap && p.maxX + dx > q.minX - gap &&
                p.minY + dy < q.maxY + gap && p.maxY + dy > q.minY - gap
            ) return true;

        }

    }

    return false;

}

function cornersClash(maps, worlds, cx, cy) {

    const at = w => w === "mcu"
        ? [0, 0]
        : [MULTIVERSE_CORNERS[w][0] * cx, MULTIVERSE_CORNERS[w][1] * cy];

    for (let i = 0; i < worlds.length; i++) {

        for (let j = i + 1; j < worlds.length; j++) {

            const [ax, ay] = at(worlds[i]);
            const [bx, by] = at(worlds[j]);

            if (boxesClash(maps[worlds[i]].boxes, maps[worlds[j]].boxes, ax - bx, ay - by, MULTIVERSE_GAP)) return true;

        }

    }

    return false;

}

export function layoutMultiverse(nodes) {

    const byWorld = {};

    nodes.forEach(n => { (byWorld[n.world] = byWorld[n.world] || []).push(n); });

    const worlds = MULTIVERSE_ORDER.filter(w => byWorld[w] && byWorld[w].length);

    const stretch = mindmapStretch();

    const maps = {};

    worlds.forEach(w => {

        // (The world in the middle-bottom slot is laid out
        // round rather than wide, so it fits between the two
        // bottom corners instead of being pushed far below
        // them.)
        const shape = w === "mcu"
            ? stretch
            : isPortraitPhone()
                ? { sx: 1, sy: 1 }
                : w === MULTIVERSE_BOTTOM ? { sx: 1, sy: MINDMAP_TALL } : worldShape(w, { sx: 1, sy: 1 });

        const branches = mindmapTargets(byWorld[w], shape.sx, shape.sy);

        maps[w] = { branches, boxes: boxesOf(byWorld[w]), dx: 0, dy: 0 };

    });

    const aspect = Math.min(2.2, Math.max(0.5, window.innerWidth / Math.max(1, window.innerHeight)));

    const ax = Math.sqrt(aspect), ay = 1 / Math.sqrt(aspect);

    const cornerWorlds = worlds.filter(w => w === "mcu" || MULTIVERSE_CORNERS[w]);

    let t = 0;

    while (t < 60000 && cornersClash(maps, cornerWorlds, ax * t, ay * t)) t += MULTIVERSE_STEP;

    cornerWorlds.filter(w => w !== "mcu").forEach(w => {

        maps[w].dx = MULTIVERSE_CORNERS[w][0] * ax * t;
        maps[w].dy = MULTIVERSE_CORNERS[w][1] * ay * t;

    });

    const top = maps[MULTIVERSE_TOP];

    if (top) {

        const placed = [];

        cornerWorlds.forEach(w => maps[w].boxes.forEach(b => placed.push({
            minX: b.minX + maps[w].dx, maxX: b.maxX + maps[w].dx,
            minY: b.minY + maps[w].dy, maxY: b.maxY + maps[w].dy
        })));

        let d = 0;

        while (d < 60000 && boxesClash(top.boxes, placed, 0, -d, MULTIVERSE_GAP)) d += MULTIVERSE_STEP;

        top.dy = -d;

    }

    const bottom = maps[MULTIVERSE_BOTTOM];

    if (bottom) {

        const placed = [];

        cornerWorlds.forEach(w => maps[w].boxes.forEach(b => placed.push({
            minX: b.minX + maps[w].dx, maxX: b.maxX + maps[w].dx,
            minY: b.minY + maps[w].dy, maxY: b.maxY + maps[w].dy
        })));

        let d = 0;

        while (d < 60000 && boxesClash(bottom.boxes, placed, 0, d, MULTIVERSE_GAP)) d += MULTIVERSE_STEP;

        // As far below as the top world is above, so the map
        // stays balanced round the Avengers in the middle.
        bottom.dy = Math.max(d, top ? -top.dy : 0);

    }

    worlds.forEach(w => {

        maps[w].dx *= MULTIVERSE_SPREAD;
        maps[w].dy *= MULTIVERSE_SPREAD;

    });

    const hubs = [];
    const allBranches = [];

    worlds.forEach(w => {

        const m = maps[w];

        byWorld[w].forEach(n => { n.targetX += m.dx; n.targetY += m.dy; });

        m.branches.forEach(b => allBranches.push({ ...b, world: w, x: b.x + m.dx, y: b.y + m.dy }));

        hubs.push({ world: w, x: m.dx, y: m.dy });

    });

    setHubs(hubs);

    setBranchNodes(allBranches);

}
//--------------------------------------------------
// PHASES — rows of rings
//--------------------------------------------------

// Every phase is a ring of posters round its name. Each
// ring is just big enough for its own titles — every
// poster gets the same room round its ring (SLOT), and
// every ring the same gap to its neighbours — so the rows
// stay even and orderly without a few small phases
// spreading the whole grid out to the size of the biggest
// one (which is what made the posters tiny on screen).
//
// PHASE_RING_MIN keeps even a small phase's posters well
// clear of the name and years in the middle (the map is
// tipped back, which lifts the bottom posters towards
// them). Sized for the Phases view's bigger posters
// (PHASES_POSTER in js/posterSize.js), so they never touch.
const PHASE_RING_MIN = 1300;
const PHASE_RING_SLOT = 740;

// Air between neighbouring rings: from the outermost
// posters' centres of one ring to the next.
const PHASE_GAP_X = 1150;
const PHASE_GAP_Y = 1100;

// Worlds whose phases get more air than that (the gaps
// above × this): the Avengers and Animated worlds, with
// the most phases, read as crowded otherwise.
const PHASE_SPREAD = { mcu: 1.6, animated: 1.6 };

function phaseGap(gap) {

    return gap * (PHASE_SPREAD[getWorld()] || 1);

}

// Rings are laid out a little taller than wide: tipped back
// (js/depth.js REST_PITCH, cos ≈ 0.70, and a bit more for
// the row further away) they're squashed top
// to bottom, so this brings them back to round on screen —
// and keeps the posters down each side from stacking on
// top of one another.
// (Tuned at the old 0.66 rad tilt; scaled with REST_PITCH so
// the rings stay round if the tilt changes. A function, as
// depth.js and this file import each other.)
const phaseRingRound = () => 1.38 * Math.cos(0.66) / Math.cos(REST_PITCH);

function phaseRingRadius(n) {

    return Math.max(PHASE_RING_MIN, (n * PHASE_RING_SLOT) / (Math.PI * 2));

}

function phaseBranch(phase, groups, x, y, R) {

    return {
        phase,
        key: "phase" + phase,
        label: groupName(phase),
        wrap: true,
        subtitle: phaseSubtitle(groups[phase]),
        x, y,
        ringRadius: R
    };

}

export function layoutPhases(nodes) {

    const groups = {};

    nodes.forEach(node => {

        groups[node.phase] = groups[node.phase] || [];
        groups[node.phase].push(node);

    });

    const phaseKeys = Object.keys(groups)
        .map(Number)
        .filter(phase => groups[phase].length > 0)
        .sort((a, b) => a - b);

    const radii = phaseKeys.map(p => phaseRingRadius(groups[p].length));

    let branches;

    if (isCompact()) {

        // Phones: one column upright, one row sideways, each
        // ring its own size with the same gap between them.
        const portrait = isPortraitPhone();

        let at = 0;

        branches = phaseKeys.map((phase, i) => {

            const R = radii[i];

            const half = portrait ? R * phaseRingRound() : R;

            if (i > 0) at += half;

            const b = phaseBranch(phase, groups, portrait ? 0 : at, portrait ? at : 0, R);

            at += half + phaseGap(portrait ? PHASE_GAP_Y : PHASE_GAP_X);

            return b;

        });

    } else {

        // Computers: rows shaped like the screen (e.g. 4 + 3
        // for the MCU's seven phases, 3 + 3 + 3 for
        // Spider-Man's nine eras), each row centred.
        const rowSizes = phaseRows(phaseKeys.length);

        // A touch bigger all round where a long name needs the
        // room (see labelScale).
        const k = labelScale(phaseKeys, groups, radii, rowSizes);

        branches = phaseGrid(phaseKeys, groups, radii.map(R => R * k), rowSizes).branches;

    }

    setBranchNodes(branches);

    placePhaseRings(branches, groups);

}

// Lays the rings out in centred rows. Returns the branch
// targets and the grid's overall size.
function phaseGrid(phaseKeys, groups, radii, rowSizes) {

    const rows = [];

    let i = 0;

    rowSizes.forEach(count => {

        const ids = [];

        for (let c = 0; c < count; c++) ids.push(i++);

        const width = ids.reduce((sum, j) => sum + radii[j] * 2, 0) + (count - 1) * phaseGap(PHASE_GAP_X);

        const half = Math.max(...ids.map(j => radii[j])) * phaseRingRound();

        rows.push({ ids, width, half });

    });

    const height = rows.reduce((sum, r) => sum + r.half * 2, 0) + (rows.length - 1) * phaseGap(PHASE_GAP_Y);

    const branches = [];

    let y = -height / 2;

    rows.forEach(row => {

        y += row.half;

        let x = -row.width / 2;

        row.ids.forEach(j => {

            x += radii[j];

            branches.push(phaseBranch(phaseKeys[j], groups, x, y, radii[j]));

            x += radii[j] + phaseGap(PHASE_GAP_X);

        });

        y += row.half + phaseGap(PHASE_GAP_Y);

    });

    return {
        branches,
        width: Math.max(...rows.map(r => r.width)) + PHASES_POSTER,
        height: height + PHASES_POSTER * 1.5
    };

}

// How many rings go in each row: about as many columns as
// suit the screen's shape, with the rings shared out evenly
// (the first rows take any extra one).
function phaseRows(n) {

    if (n <= 4) return [n];

    const aspect = Math.max(0.8, Math.min(2.2,
        (window.innerWidth - 300) / Math.max(1, window.innerHeight - 60)
    ));

    const cols = Math.max(2, Math.round(Math.sqrt(n * aspect * 1.4)));

    const rows = Math.ceil(n / cols);

    const base = Math.floor(n / rows), extra = n % rows;

    return Array.from({ length: rows }, (_, r) => base + (r < extra ? 1 : 0));

}

// The phase names are drawn at a readable minimum size on
// screen however far out the map is (js/branchNodes.js),
// so a long one ("Sony's Spider-Man Universe") can be wider
// than its ring once the grid is fitted to the screen.
// Scales every ring up a little until each name (and its
// years) fits between the posters either side of it.
const LABEL_PX_PER_CHAR = 8.8;    // Bebas Neue at its 20px minimum here
const YEARS_PX = 70;              // "2016–2019" at its 13px minimum here
const LABEL_CLEAR_PX = 22;        // air between the name and a poster

// Names longer than this go on two lines in the Phases
// view (js/branchNodes.js wraps them), so they only need
// half the width.
export const PHASE_LABEL_WRAP = 14;

// The longer line of a name once wrapped.
function labelLineLength(name) {

    if (name.length <= PHASE_LABEL_WRAP || !name.includes(" ")) return name.length;

    const words = name.split(" ");

    let best = name.length;

    for (let i = 1; i < words.length; i++) {

        best = Math.min(best, Math.max(words.slice(0, i).join(" ").length, words.slice(i).join(" ").length));

    }

    return best;

}

function labelScale(phaseKeys, groups, radii, rowSizes) {

    const need = phaseKeys.map(p => Math.max(labelLineLength(groupName(p)) * LABEL_PX_PER_CHAR, YEARS_PX) / 2);

    // The space the view fits itself into (clear of the
    // panel down the left), as viewManager.js does.
    const freeW = Math.max(300, window.innerWidth - 300);
    const freeH = Math.max(300, window.innerHeight - 60);

    let k = 1;

    // (Growing the rings shrinks the whole grid to fit the
    // screen, so past a point it stops helping: at most a
    // third bigger. Long names wrap onto two lines instead.)
    for (let step = 0; step < 3; step++) {

        const grid = phaseGrid(phaseKeys, groups, radii.map(R => R * k), rowSizes);

        const zoom = Math.min(freeW / grid.width, freeH / grid.height);

        const fits = radii.every((R, i) =>
            (R * k - PHASES_POSTER / 2) * zoom - LABEL_CLEAR_PX >= need[i]
        );

        if (fits) break;

        k *= 1.1;

    }

    return k;

}

// Each phase's titles evenly round its own ring, in story
// order, starting at the top and going clockwise. (No
// overlap pass afterwards: the rings are sized and spaced
// so nothing touches, and nudging posters about is what
// made the rings look ragged.)
function placePhaseRings(branches, groups) {

    branches.forEach(branch => {

        const members = [...groups[branch.phase]].sort((a, b) => a.timeline - b.timeline);

        const n = members.length;

        const radius = branch.ringRadius;

        members.forEach((node, i) => {

            const angle = (i / n) * Math.PI * 2 - Math.PI / 2;

            node.layout = "phases";

            node.targetX = branch.x + Math.cos(angle) * radius;
            node.targetY = branch.y + Math.sin(angle) * radius * phaseRingRound();

        });

    });

}

//--------------------------------------------------
// RELEASE ORDER / CHRONOLOGICAL ORDER
//--------------------------------------------------

const TIMELINE_SPACING_X = 420;

const TIMELINE_LABEL_EVERY = 5;

const TIMELINE_BRANCH_OFFSET = 120;

// (Room enough that two posters on the same side don't
// touch once the map is tipped back — js/depth.js.)
const TIMELINE_SPACING_Y = 345;
const TIMELINE_SIDE_X = 330;

const TIMELINE_GROUP_GAP_Y = 520;

// Left-to-right timelines: how far the posters sit from the
// spine. Posters float above the tilted map (js/depth.js),
// which lifts them up the screen — towards the spine for the
// row below it — so that row sits further out, keeping the
// phase name and years on the spine clear.
const TIMELINE_ABOVE_Y = 470;
const TIMELINE_BELOW_Y = 640;

function verticalTimelineY(i) {

    return i * TIMELINE_SPACING_Y + (Math.floor(i / TIMELINE_LABEL_EVERY) + 1) * TIMELINE_GROUP_GAP_Y;

}

function releaseYears(members) {

    const years = members.map(m => new Date(m.release).getFullYear());

    const min = Math.min(...years), max = Math.max(...years);

    return min === max ? `${min}` : `${min}–${max}`;

}

export function layoutRelease(nodes) {

    layoutTimeline(

        nodes,
        (a, b) => new Date(a.release) - new Date(b.release),
        members => phaseLabel(members),
        releaseYears

    );

}

export function layoutChronology(nodes) {

    layoutTimeline(

        nodes,
        (a, b) => a.timeline - b.timeline,
        members => phaseLabel(members),
        releaseYears

    );

}

function phaseLabel(members) {

    const counts = {};

    members.forEach(m => {

        if (typeof m.phase === "number") {

            counts[m.phase] = (counts[m.phase] || 0) + 1;

        }

    });

    const phases = Object.keys(counts).map(Number);

    if (!phases.length) return "";

    phases.sort((a, b) => counts[b] - counts[a] || a - b);

    return groupName(phases[0]);

}

let timelineOrientation = "horizontal";

export function getTimelineOrientation() {

    return timelineOrientation;

}

function layoutTimeline(nodes, compareFn, labelFn, subtitleFn) {

    const sorted = [...nodes].sort(compareFn);

    sorted.forEach(node => {
        node.layout = "timeline";
        node.ring = 0;
    });

    const vertical = isPortraitPhone();

    timelineOrientation = vertical ? "vertical" : "horizontal";

    sorted.forEach((node, i) => {

        const side = i % 2 === 0 ? -1 : 1;

        if (vertical) {

            node.targetX = side * TIMELINE_SIDE_X;

            node.targetY = verticalTimelineY(i);

        } else {

            node.targetX = i * TIMELINE_SPACING_X;

            node.targetY = side < 0 ? -TIMELINE_ABOVE_Y : TIMELINE_BELOW_Y;

        }

    });

    const labels = [];

    for (let i = 0; i < sorted.length; i += TIMELINE_LABEL_EVERY) {

        const chunk = sorted.slice(i, i + TIMELINE_LABEL_EVERY);

        // Half a step along when the middle of the group is a
        // poster, so the label sits in the gap between two
        // posters instead of on top of one's stem.
        const midIndex = i + (chunk.length - 1) / 2 +
            (chunk.length > 1 && chunk.length % 2 === 1 ? 0.5 : 0);

        labels.push({

            phase: null,

            key: "era" + i,

            label: labelFn(chunk),

            subtitle: subtitleFn ? subtitleFn(chunk) : "",

            x: vertical ? 0 : midIndex * TIMELINE_SPACING_X,

            y: vertical ? verticalTimelineY(i) - (TIMELINE_SPACING_Y + TIMELINE_GROUP_GAP_Y) / 2 : 0,

            memberIds: chunk.map(movie => movie.id)

        });

    }

    setBranchNodes(labels);

    resolveOverlaps(nodes);

}

//--------------------------------------------------
// CHARACTER JOURNEYS
//--------------------------------------------------

export function layoutCharacters(nodes) {

    const character = getSelectedCharacter();

    if (!character) return;

    setBranchNodes([]);

    const movies = nodes
        .filter(node =>
            (node.characters || []).includes(character)
        )
        .sort((a, b) => a.timeline - b.timeline);

    nodes.forEach(node => {

        if (!movies.includes(node)) {

            node.targetX = 100000;
            node.targetY = 100000;

        }

    });

    const SPACING = 650;

    const vertical = isPortraitPhone();

    movies.forEach((node, i) => {

        const side = i % 2 === 0 ? -1 : 1;

        node.journeyIndex = i;

        if (vertical) {

            node.targetX = side * 230;

            node.targetY = i * 320;

        } else {

            node.targetX = i * SPACING;

            node.targetY = side * 280;

        }

    });

}

export function layoutCharacterJourney(nodes) {

    const character = getSelectedCharacter();

    if (!character) return;

    setBranchNodes([]);

    nodes.forEach(node => {

        node.targetX = 100000;
        node.targetY = 100000;

    });

    const movies = nodes
        .filter(n =>
            n.characters &&
            n.characters.includes(character)
        )
        .sort((a, b) => a.timeline - b.timeline);

    const spacing = 700;

    movies.forEach((movie, index) => {

        movie.targetX = index * spacing;
        movie.targetY = 0;

    });

}
//--------------------------------------------------
// ALL POSTERS (MCU)
//--------------------------------------------------

const SCATTER_CELL_W = 2300;
const SCATTER_CELL_H = 2900;
const SCATTER_WANDER = 0.72;

function hashOf(text) {

    let h = 2166136261;

    for (let i = 0; i < text.length; i++) {

        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619);

    }

    return (h >>> 0) / 4294967295;

}

export function layoutScatter(nodes) {

    const seen = new Set();
    const shown = [];

    nodes.forEach(node => {

        if (seen.has(node.id)) {

            node.targetX = 100000;
            node.targetY = 100000;

            return;

        }

        seen.add(node.id);
        shown.push(node);

    });

    const order = shown
        .map(n => ({ n, k: hashOf(n.id) }))
        .sort((a, b) => a.k - b.k)
        .map(o => o.n);

    const N = order.length;

    const aspect = Math.min(2.6, Math.max(0.45, window.innerWidth / Math.max(1, window.innerHeight)));

    const cols = Math.max(1, Math.min(N, Math.round(Math.sqrt(N * aspect * SCATTER_CELL_H / SCATTER_CELL_W))));
    const rows = Math.ceil(N / cols);

    order.forEach((node, i) => {

        const r = Math.floor(i / cols);
        const c = i % cols;

        const inRow = r === rows - 1 ? N - r * cols : cols;

        const shift = (r % 2 ? 0.25 : -0.25) * SCATTER_CELL_W;

        const jx = (hashOf(node.id + "x") - 0.5) * (SCATTER_CELL_W - POSTER_W) * SCATTER_WANDER;
        const jy = (hashOf(node.id + "y") - 0.5) * (SCATTER_CELL_H - POSTER_H) * SCATTER_WANDER;

        node.layout = "scatter";

        node.targetX = (c - (inRow - 1) / 2) * SCATTER_CELL_W + shift + jx;
        node.targetY = (r - (rows - 1) / 2) * SCATTER_CELL_H + jy;

    });

    // Scatter has no branch nodes, hub, or connecting lines.
    setHubs([]);
    setBranchNodes([]);

}

//--------------------------------------------------
// WATCHED (MCU)
//
// Only the titles you've ticked off (js/watched.js), in
// chronological (story) order, laid out loosely: a trail
// that winds left to right, then back right to left on the
// next row, with every poster drifting a little off the
// grid (and floating at its own height, js/depth.js), so it
// feels like a wall of things you've seen rather than a
// spreadsheet. The rest are parked out of sight (like the
// duplicates in All Posters).
//
// Each world numbers its own story (`timeline` in its data
// file), and those can't be compared across worlds, so the
// trail follows the Avengers story first, then each other
// world's in turn. A title that's in several worlds (No Way
// Home, Deadpool & Wolverine…) sits where it falls in the
// MCU's.
//--------------------------------------------------

const WATCHED_CELL_W = POSTER_W + 190;

// How far each poster may drift from its spot, as a share
// of the gap between spots (kept small enough that two
// neighbours drifting towards each other still don't touch).
const WATCHED_DRIFT_X = 0.16;
const WATCHED_DRIFT_Y = 0.12;

// How far this view is tipped back — less than the other
// maps, so the wall reads well (the same number is the
// view's `pitch` / `phonePitch` in js/views.js).
export const WATCHED_PITCH = 0.3;

// Tipping the map back squashes the gaps between rows but not
// the posters standing in them, so rows are spaced further
// apart to make up for it.
const watchedCellH = () => (POSTER_H + 190) / Math.cos(WATCHED_PITCH);

// The order worlds come in: the Avengers story first, then
// the others as the panel lists them.
const WATCHED_WORLD_ORDER = ["mcu", "xmen", "spider", "ff", "tv", "unscripted", "animated"];

function watchedWorldRank(node) {

    const i = WATCHED_WORLD_ORDER.indexOf(node.world || "mcu");

    return i < 0 ? WATCHED_WORLD_ORDER.length : i;

}

export function layoutWatched(nodes) {

    // One copy of each title: the one from the earliest world
    // in the order above (the MCU's, if it's in the MCU).
    const best = new Map();

    nodes.forEach(node => {

        if (node.isBranch || !isWatched(node.id)) return;

        const was = best.get(node.id);

        if (!was || watchedWorldRank(node) < watchedWorldRank(was)) best.set(node.id, node);

    });

    const shown = [...best.values()];

    const showing = new Set(shown);

    nodes.forEach(node => {

        if (showing.has(node)) return;

        node.targetX = 100000;
        node.targetY = 100000;

    });

    shown.sort((a, b) =>
        watchedWorldRank(a) - watchedWorldRank(b) ||
        (a.timeline ?? 1e9) - (b.timeline ?? 1e9) ||
        (a.release || "9999").localeCompare(b.release || "9999")
    );

    const N = shown.length;

    // The shape of the screen that's free: on a computer, not
    // counting the panel down the left and the countdown down
    // the right.
    const freeW = isCompact() ? window.innerWidth : Math.max(320, window.innerWidth - 640);

    const aspect = Math.min(2.6, Math.max(0.45, freeW / Math.max(1, window.innerHeight)));

    // How tall a row looks on screen (tipped back, the gap
    // shrinks but the posters don't).
    const rowOnScreen = POSTER_H + 190;

    // (At least two to a row on a phone held upright, and no
    // more than four, so they stay big enough to read.)
    const ideal = Math.round(Math.sqrt(N * aspect * rowOnScreen / WATCHED_CELL_W));

    const cols = Math.max(1, Math.min(N, isPortraitPhone() ? Math.max(2, Math.min(4, ideal)) : ideal));

    const rows = Math.ceil(N / cols);

    const cellH = watchedCellH();

    shown.forEach((node, i) => {

        const r = Math.floor(i / cols);

        // Every other row runs back the other way, so the
        // trail winds down the screen without jumping back
        // to the left edge.
        const k = i % cols;

        const inRow = r === rows - 1 ? N - r * cols : cols;

        const c = r % 2 ? inRow - 1 - k : k;

        // A steady drift per title (the same every visit).
        const dx = (hashOf(node.id + "wx") - 0.5) * 2 * WATCHED_DRIFT_X * WATCHED_CELL_W;
        const dy = (hashOf(node.id + "wy") - 0.5) * 2 * WATCHED_DRIFT_Y * cellH;

        // Alternate rows sit a little to one side, so the
        // columns don't line up.
        const stagger = (r % 2 ? 0.18 : -0.18) * WATCHED_CELL_W;

        node.layout = "watched";

        node.targetX = (c - (inRow - 1) / 2) * WATCHED_CELL_W + stagger + dx;
        node.targetY = (r - (rows - 1) / 2) * cellH + dy;

    });

    setHubs([]);
    setBranchNodes([]);

}

//--------------------------------------------------
// WATCHLIST (MCU)
//
// The titles you've added to your watchlist
// (js/watchlist.js) as a trail of what to watch next: the
// same two-row timeline as Release Order / Chronological
// Order, with its spine and branch sticks, but holding only
// your titles. However you added them, they're put in
// order:
//
//   • release — by release date
//   • chronological — in story order. Each world numbers
//     its own story (`timeline`), and those can't be
//     compared across worlds, so (as in Watched) the
//     Avengers story comes first, then each other world's
//     in turn. A title that's in several worlds sits where
//     it falls in the MCU's.
//
// The rest are parked out of sight, as in Watched.
//--------------------------------------------------

function watchlistTitles(nodes) {

    // One copy of each title (the earliest world's, as in
    // Watched).
    const best = new Map();

    nodes.forEach(node => {

        if (node.isBranch || !onWatchlist(node.id)) return;

        const was = best.get(node.id);

        if (!was || watchedWorldRank(node) < watchedWorldRank(was)) best.set(node.id, node);

    });

    const shown = [...best.values()];

    const showing = new Set(shown);

    nodes.forEach(node => {

        if (showing.has(node)) return;

        node.targetX = 100000;
        node.targetY = 100000;

    });

    setHubs([]);

    if (!shown.length) setBranchNodes([]);

    return shown;

}

export function layoutWatchlistRelease(nodes) {

    const shown = watchlistTitles(nodes);

    if (!shown.length) return;

    layoutTimeline(

        shown,
        (a, b) => (a.release || "9999").localeCompare(b.release || "9999") ||
            watchedWorldRank(a) - watchedWorldRank(b),
        // (Titles from different worlds sit side by side
        // here, so the spine is marked by year, not phase.)
        releaseYears,
        null

    );

}

// Where a title falls in story order: the MCU's place for
// it if it's in the MCU at all (the Defenders shows sit on
// the combined map as Marvel TV titles, but they're part of
// the Avengers story too), otherwise its own world's.
function storyPlace(node) {

    const mcu = (worldNodes.mcu || []).find(n => n.id === node.id);

    return mcu
        ? { rank: 0, timeline: mcu.timeline ?? 1e9 }
        : { rank: watchedWorldRank(node), timeline: node.timeline ?? 1e9 };

}

export function layoutWatchlistChronology(nodes) {

    const shown = watchlistTitles(nodes);

    if (!shown.length) return;

    const place = new Map(shown.map(n => [n, storyPlace(n)]));

    layoutTimeline(

        shown,
        (a, b) =>
            place.get(a).rank - place.get(b).rank ||
            place.get(a).timeline - place.get(b).timeline ||
            (a.release || "9999").localeCompare(b.release || "9999"),
        members => phaseLabel(members),
        releaseYears

    );

}

//--------------------------------------------------
// STORY CONNECTIONS (every world, and each world)
//
// Every story link at once (js/storyLinks.js: shared
// characters plus the hand-written notes), laid out as a
// story that flows left to right: each title sits in a
// column after every title that leads into it, and the
// titles in each column are put in the order that makes
// the fewest lines cross (moved up or down, many times
// over, towards the titles they connect to). A line that
// skips columns runs through its own gap in each column
// it passes, so lines never run behind a poster, and only
// ever bend in the open space between columns.
//
// Titles with no connection at all are parked out of
// sight, as in Watched. Separate stories (that never meet)
// are laid one under another, biggest first.
//
// The lines (connectionEdges below, drawn by storyArcs.js)
// run from the earlier title to the later.
//--------------------------------------------------

// Space between columns, and between posters in a column,
// in world units. Raise them to spread it all out.
const WEB_COLUMN = 1700;
const WEB_ROW = POSTER_H + 620;

// The room a line takes as it passes through a column.
const WEB_LANE = 330;

// Space between separate stories.
const WEB_COMPONENT_GAP = 2200;

// Passes at ordering each column (more = fewer crossings,
// slower).
const WEB_SWEEPS = 28;

// Passes at lining titles up with what they connect to
// (0 = each column simply stacked, centred).
const WEB_STRAIGHTEN = 0;

// Points per line between two columns.
const WEB_SEGMENT_STEPS = 14;

// The links of the last web laid out:
// { from, to, essential, samples: [{x, y}…] }.
let webPairs = [];

//--------------------------------------------------
// FOCUS MODE
//
// Click a poster on the full map (js/input.js) and the map
// changes to that title's own story: it moves to the
// middle, the titles just before it fan out round the left
// in story order (earliest at the top), the ones after it
// round the right, and everything else steps away. Each
// line runs straight out from the middle, so nothing
// crosses, with its full description on it. Clicking a
// title round the edge moves the focus to it; empty space
// or Esc goes back to the full map.
//--------------------------------------------------

// The title in focus (its id), and the map it's on.
let webFocus = null;
let webFocusOn = null;

// Room for each title round its half of the circle, the
// smallest circle, and how much of each half is used
// (radians; the rest is left clear at the top and
// bottom).
const FOCUS_SLOT = 1150;
const FOCUS_RADIUS = 2900;
const FOCUS_SPAN = 2.5;

export function setWebFocus(id) {

    webFocus = id;

    webFocusOn = graph.nodes;

}

// The title in focus, if any (and only on the map it was
// picked on).
export function webFocusId() {

    return webFocusOn === graph.nodes ? webFocus : null;

}

// Lays out the focus (see above); false if that title has
// no links here.
function layoutFocus(nodes, byId, near) {

    const centre = byId.get(webFocusId());

    if (!centre || !near.has(centre)) return false;

    const mine = webPairs.filter(p => p.from === centre || p.to === centre);

    const before = mine.filter(p => p.to === centre).sort((a, b) => webOrder(a.from) - webOrder(b.from));
    const next = mine.filter(p => p.from === centre).sort((a, b) => webOrder(a.to) - webOrder(b.to));

    const r = Math.max(FOCUS_RADIUS, Math.max(before.length, next.length) * FOCUS_SLOT / FOCUS_SPAN);

    const shown = new Set([centre]);

    centre.layout = "connections";
    centre.targetX = 0;
    centre.targetY = 0;

    // `side`: -1 left, 1 right. Top to bottom in order.
    const fan = (list, side, other) => {

        list.forEach((p, i) => {

            const n = other(p);

            const k = list.length > 1 ? i / (list.length - 1) : 0.5;

            const a = (k - 0.5) * Math.min(FOCUS_SPAN, list.length * FOCUS_SLOT / r);

            n.layout = "connections";
            n.targetX = side * Math.cos(a) * r;
            n.targetY = Math.sin(a) * r;

            shown.add(n);

        });

    };

    fan(before, -1, p => p.from);
    fan(next, 1, p => p.to);

    nodes.forEach(n => {

        if (n.isBranch || shown.has(n)) return;

        n.targetX = 100000;
        n.targetY = 100000;

    });

    // Straight lines, earlier title to later.
    mine.forEach(p => {

        const samples = [];

        for (let q = 0; q <= 12; q++) {

            const t = q / 12;

            samples.push({
                x: p.from.targetX + (p.to.targetX - p.from.targetX) * t,
                y: p.from.targetY + (p.to.targetY - p.from.targetY) * t
            });

        }

        p.samples = samples;

    });

    webPairs = mine;

    return true;

}


// Links as edges for the view (viewManager.js), by index
// into the map's titles.
export function connectionEdges() {

    return webPairs
        .map(p => ({
            from: graph.nodes.indexOf(p.from),
            to: graph.nodes.indexOf(p.to),
            style: "story",
            essential: p.essential,
            samples: p.samples || null
        }))
        .filter(e => e.from >= 0 && e.to >= 0);

}

function webOrder(n) {

    return typeof n.timeline === "number" ? n.timeline : 1e9;

}

// Lays one story out from (0, 0) and returns its titles'
// places (and fills in each link's line, `samples`).
function settleWeb(list, links) {

    // Story order, for ties.
    const rank = new Map(list.slice()
        .sort((a, b) => webOrder(a) - webOrder(b) || (a.id < b.id ? -1 : 1))
        .map((n, i) => [n, i]));

    //----------------------------------
    // 1. Columns: each title one after the latest title
    //    that leads into it. (A link that would loop back —
    //    titles from two worlds whose story orders can't be
    //    compared — is counted the other way round.)
    //----------------------------------

    const fwd = links.map(p => (rank.get(p.from) <= rank.get(p.to)) ? [p.from, p.to] : [p.to, p.from]);

    const col = new Map(list.map(n => [n, 0]));

    const byRank = list.slice().sort((a, b) => rank.get(a) - rank.get(b));

    byRank.forEach(n => {

        fwd.forEach(([a, b]) => { if (b === n) col.set(n, Math.max(col.get(n), col.get(a) + 1)); });

    });

    // Pull each title as far right as it can go towards the
    // titles after it, so short side stories don't hang off
    // the start with long lines.
    for (let i = byRank.length - 1; i >= 0; i--) {

        const n = byRank[i];

        const outs = fwd.filter(([a]) => a === n).map(([, b]) => col.get(b));

        if (outs.length) col.set(n, Math.max(col.get(n), Math.min(...outs) - 1));

    }

    const cols = Math.max(...list.map(n => col.get(n))) + 1;

    //----------------------------------
    // 2. A line that skips columns gets a waypoint in each
    //    one it passes through.
    //----------------------------------

    // Everything in each column: titles and waypoints.
    const columns = Array.from({ length: cols }, () => []);

    list.forEach(n => columns[col.get(n)].push({ node: n, up: [], down: [] }));

    const slotOf = new Map();

    columns.forEach(c => c.forEach(s => slotOf.set(s.node, s)));

    const chains = links.map((p, e) => {

        const [a, b] = fwd[e];

        const chain = [slotOf.get(a)];

        for (let c = col.get(a) + 1; c < col.get(b); c++) {

            const way = { node: null, up: [], down: [] };

            columns[c].push(way);

            chain.push(way);

        }

        chain.push(slotOf.get(b));

        for (let k = 0; k < chain.length - 1; k++) {

            chain[k].down.push(chain[k + 1]);
            chain[k + 1].up.push(chain[k]);

        }

        // (Drawn from the earlier title to the later.)
        return a === p.from ? chain : chain.slice().reverse();

    });

    //----------------------------------
    // 3. Order each column: each item moves towards the
    //    middle of what it connects to in the column before
    //    (then after), sweeping back and forth.
    //----------------------------------

    columns.forEach(c => {

        c.sort((s, t) => (s.node ? rank.get(s.node) : 1e9) - (t.node ? rank.get(t.node) : 1e9));

        c.forEach((s, i) => { s.pos = i; });

    });

    const crossings = () => {

        let total = 0;

        for (let c = 0; c < cols - 1; c++) {

            const segs = [];

            columns[c].forEach(s => s.down.forEach(t => segs.push([s.pos, t.pos])));

            for (let i = 0; i < segs.length; i++) {

                for (let j = i + 1; j < segs.length; j++) {

                    if ((segs[i][0] - segs[j][0]) * (segs[i][1] - segs[j][1]) < 0) total++;

                }

            }

        }

        return total;

    };

    const snapshot = () => columns.map(c => c.slice());

    let best = snapshot(), bestCross = crossings();

    for (let sweep = 0; sweep < WEB_SWEEPS; sweep++) {

        const down = sweep % 2 === 0;

        const order = down ? [...Array(cols).keys()].slice(1) : [...Array(cols).keys()].slice(0, -1).reverse();

        order.forEach(c => {

            const column = columns[c];

            column.forEach(s => {

                const near = down ? s.up : s.down;

                // The median of its neighbours' places (or stay).
                if (near.length) {

                    const ps = near.map(t => t.pos).sort((x, y) => x - y);

                    const m = ps.length >> 1;

                    s.key = ps.length % 2 ? ps[m] : (ps[m - 1] + ps[m]) / 2;

                } else s.key = s.pos;

            });

            column.sort((s, t) => s.key - t.key || s.pos - t.pos);

            column.forEach((s, i) => { s.pos = i; });

        });

        const now = crossings();

        if (now < bestCross) { bestCross = now; best = snapshot(); }

    }

    best.forEach((c, i) => { columns[i] = c; c.forEach((s, k) => { s.pos = k; }); });

    //----------------------------------
    // 4. Heights: each item drifts towards what it connects
    //    to, keeping its order and room (a poster needs
    //    WEB_ROW, a passing line WEB_LANE).
    //----------------------------------

    const room = s => s.node ? WEB_ROW : WEB_LANE;

    columns.forEach(c => {

        let y = 0;

        c.forEach((s, i) => {

            if (i) y += (room(c[i - 1]) + room(s)) / 2;

            s.y = y;

        });

        const mid = y / 2;

        c.forEach(s => { s.y -= mid; });

    });

    for (let pass = 0; pass < WEB_STRAIGHTEN; pass++) {

        const order = pass % 2 ? [...Array(cols).keys()].reverse() : [...Array(cols).keys()];

        order.forEach(c => {

            const column = columns[c];

            column.forEach(s => {

                const near = [...s.up, ...s.down];

                if (near.length) s.want = near.reduce((sum, t) => sum + t.y, 0) / near.length;
                else s.want = s.y;

            });

            // Keep order and room: place from the top, then
            // from the bottom, and meet halfway.
            const top = column.map(s => s.want);
            const bottom = column.map(s => s.want);

            for (let i = 1; i < column.length; i++) {

                top[i] = Math.max(top[i], top[i - 1] + (room(column[i - 1]) + room(column[i])) / 2);

            }

            for (let i = column.length - 2; i >= 0; i--) {

                bottom[i] = Math.min(bottom[i], bottom[i + 1] - (room(column[i + 1]) + room(column[i])) / 2);

            }

            column.forEach((s, i) => { s.y = (top[i] + bottom[i]) / 2; });

            // (Averaging can squeeze them again: one more push
            // from the top keeps the room.)
            for (let i = 1; i < column.length; i++) {

                const min = column[i - 1].y + (room(column[i - 1]) + room(column[i])) / 2;

                if (column[i].y < min) column[i].y = min;

            }

        });

    }

    //----------------------------------
    // 5. The lines: a smooth S-bend between each pair of
    //    columns, level as they pass through a column.
    //----------------------------------

    const xOf = c => c * WEB_COLUMN;

    columns.forEach((c, ci) => c.forEach(s => { s.x = xOf(ci); }));

    links.forEach((p, e) => {

        const chain = chains[e];

        const samples = [{ x: chain[0].x, y: chain[0].y }];

        for (let k = 0; k < chain.length - 1; k++) {

            const s = chain[k], t = chain[k + 1];

            const hx = (t.x - s.x) / 2;

            for (let q = 1; q <= WEB_SEGMENT_STEPS; q++) {

                const u = q / WEB_SEGMENT_STEPS, v = 1 - u;

                // Cubic with level ends.
                samples.push({
                    x: v * v * v * s.x + 3 * v * v * u * (s.x + hx) + 3 * v * u * u * (t.x - hx) + u * u * u * t.x,
                    y: v * v * v * s.y + 3 * v * v * u * s.y + 3 * v * u * u * t.y + u * u * u * t.y
                });

            }

        }

        p.samples = samples;

    });

    return list.map(n => ({ n, x: slotOf.get(n).x, y: slotOf.get(n).y }));

}

export function layoutConnections(nodes) {

    setHubs([]);
    setBranchNodes([]);

    // One copy of each title (the combined map shows a few
    // twice).
    const byId = new Map();

    nodes.forEach(node => {

        if (node.isBranch) return;

        if (!byId.has(node.id)) byId.set(node.id, node);

    });

    // Every link, once, earlier title first.
    const pairs = new Map();

    byId.forEach(node => {

        storyLinksFor(node).next.forEach(link => {

            const to = byId.get(link.node.id);

            if (!to || to === node) return;

            const key = node.id < to.id ? node.id + "|" + to.id : to.id + "|" + node.id;

            const had = pairs.get(key);

            if (had) { had.essential = had.essential || !!link.essential; return; }

            pairs.set(key, { from: node, to, essential: !!link.essential });

        });

    });

    webPairs = [...pairs.values()];

    // Who links to whom.
    const near = new Map();

    webPairs.forEach(p => {

        (near.get(p.from) || near.set(p.from, []).get(p.from)).push(p.to);
        (near.get(p.to) || near.set(p.to, []).get(p.to)).push(p.from);

    });

    // Parked: duplicates and titles with no links.
    nodes.forEach(node => {

        if (node.isBranch) return;

        if (byId.get(node.id) !== node || !near.has(node)) {

            node.targetX = 100000;
            node.targetY = 100000;

        }

    });

    if (webFocusId() && layoutFocus(nodes, byId, near)) return;

    // Separate webs.
    const seen = new Set();
    const webs = [];

    near.forEach((_, start) => {

        if (seen.has(start)) return;

        const list = [];
        const queue = [start];

        seen.add(start);

        while (queue.length) {

            const n = queue.pop();

            list.push(n);

            near.get(n).forEach(m => { if (!seen.has(m)) { seen.add(m); queue.push(m); } });

        }

        const inWeb = new Set(list);

        const links = webPairs.filter(p => inWeb.has(p.from));

        webs.push({ spots: settleWeb(list, links), links });

    });

    // Each web's box (posters included).
    const boxes = webs.map(({ spots, links }) => {

        const xs = spots.map(s => s.x), ys = spots.map(s => s.y);

        // (Lines can swing a little past the posters.)
        links.forEach(p => p.samples.forEach(q => { ys.push(q.y); }));

        const minX = Math.min(...xs) - POSTER_W / 2, maxX = Math.max(...xs) + POSTER_W / 2;
        const minY = Math.min(...ys) - POSTER_H / 2, maxY = Math.max(...ys) + POSTER_H / 2;

        return { spots, links, minX, minY, w: maxX - minX, h: maxY - minY };

    }).sort((a, b) => b.spots.length - a.spots.length);

    if (!boxes.length) return;

    // Rows of webs, about the screen's shape.
    const aspect = Math.min(2.4, Math.max(0.5, window.innerWidth / Math.max(1, window.innerHeight)));

    const area = boxes.reduce((s, b) => s + (b.w + WEB_COMPONENT_GAP) * (b.h + WEB_COMPONENT_GAP), 0);

    const rowW = Math.max(boxes[0].w, Math.sqrt(area * aspect));

    const rows = [];
    let row = null;

    boxes.forEach(b => {

        if (!row || row.w + WEB_COMPONENT_GAP + b.w > rowW) {

            row = { items: [], w: -WEB_COMPONENT_GAP, h: 0 };

            rows.push(row);

        }

        row.items.push(b);
        row.w += WEB_COMPONENT_GAP + b.w;
        row.h = Math.max(row.h, b.h);

    });

    const totalH = rows.reduce((s, r) => s + r.h, 0) + (rows.length - 1) * WEB_COMPONENT_GAP;

    let top = -totalH / 2;

    rows.forEach(r => {

        let left = -r.w / 2;

        r.items.forEach(b => {

            const ox = left - b.minX;
            const oy = top + (r.h - b.h) / 2 - b.minY;

            b.spots.forEach(s => {

                s.n.layout = "connections";
                s.n.targetX = s.x + ox;
                s.n.targetY = s.y + oy;

            });

            b.links.forEach(p => p.samples.forEach(q => { q.x += ox; q.y += oy; }));

            left += b.w + WEB_COMPONENT_GAP;

        });

        top += r.h + WEB_COMPONENT_GAP;

    });

}

//==================================================
// REGISTRY
//==================================================

export const LAYOUTS = {

    complete: layoutComplete,
    multiverse: layoutMultiverse,
    scatter: layoutScatter,
    connections: layoutConnections,
    watched: layoutWatched,
    watchlistRelease: layoutWatchlistRelease,
    watchlistChronology: layoutWatchlistChronology,
    phases: layoutPhases,
    release: layoutRelease,
    chronology: layoutChronology,
    characters: layoutCharacters,
    characterJourney: layoutCharacterJourney

};