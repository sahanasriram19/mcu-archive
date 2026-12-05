//==================================================
// STORY CONNECTIONS
//
// For any title: which titles its story connects to, and
// why — the ones just BEFORE it (where its characters were
// last seen) and the ones NEXT (where they turn up again),
// in story order (each world's `timeline`).
//
// Two sources, merged:
//
//   • AUTOMATIC, from the characters each title lists
//     (data/*.json): for every character, its previous and
//     next appearance in the same world. Titles that share
//     several characters are one connection naming them
//     all. Cartoons and documentaries don't link
//     automatically (see NO_AUTO below): a cartoon's
//     "Peter Parker (Animated)" or "Wolverine" isn't the
//     films' one, and a documentary has no story.
//
//   • HAND-WRITTEN, from data/storyNotes.json: a note on why
//     a connection matters, and whether it's essential. A
//     note can also add a connection the characters don't
//     show (a cameo, a post-credits scene), or remove a
//     wrong automatic one ("exclude": true — two actors
//     playing a same-named character in unrelated films).
//     And "separate" lists groups of titles that are
//     different continuities (the Fox Fantastic Four films
//     and the MCU's): no automatic links between groups.
//     "noAuto" lists titles (shorts, one-shots) that only
//     connect through notes, so they don't break up the
//     main chains.
//     Each one is written once, earlier title first, and
//     shows on both titles' cards. Edit that file freely:
//     it's just ids.
//
// Used by the details card (movieDetails.js, "Story
// connections") and the map's arcs (storyArcs.js).
//==================================================

import { graph, worldNodes, allNodes } from "./graph.js";

// At most this many each way (the ones sharing the most
// characters, then the closest in the story).
const MAX_EACH_WAY = 6;

// Titles that never link automatically (see above): every
// title in these sagas, plus these animated ones filed
// under a studio saga.
const NO_AUTO_SAGAS = new Set(["marvel-animation", "marvel-unscripted"]);

const NO_AUTO_IDS = new Set(["xmen97", "whatif1", "marvelzombies", "eyesofwakanda"]);

// (Plus the notes file's own "noAuto" list.)
let noAutoIds = new Set();

function noAuto(n){

    return NO_AUTO_SAGAS.has(n.saga) || NO_AUTO_IDS.has(n.id) || noAutoIds.has(n.id);

}

//--------------------------------------------------
// Hand-written notes (data/storyNotes.json)
//--------------------------------------------------

let notes = [];

// Automatic links a note has removed ("exclude": true).
let excluded = new Set();

// The same for either order.
function pairKey(a, b){

    return a < b ? a + "|" + b : b + "|" + a;

}

export const notesReady = fetch("data/storyNotes.json")
    .then(res => res.ok ? res.json() : null)
    .then(data => {

        const list = data && Array.isArray(data.links) ? data.links : [];

        notes = list.filter(l => l && l.from && l.to && l.from !== l.to);

        excluded = new Set(notes.filter(l => l.exclude).map(l => pairKey(l.from, l.to)));

        noAutoIds = new Set(Array.isArray(data && data.noAuto) ? data.noAuto : []);

        // "separate": [ [groupA ids], [groupB ids], … ] —
        // every pair across two groups is excluded.
        (Array.isArray(data && data.separate) ? data.separate : []).forEach(groups => {

            if(!Array.isArray(groups)) return;

            groups.forEach((g1, i) => groups.slice(i + 1).forEach(g2 => {

                (g1 || []).forEach(a => (g2 || []).forEach(b => excluded.add(pairKey(a, b))));

            }));

        });

    })
    .catch(() => { notes = []; });

//--------------------------------------------------

function storyOrder(n){

    return typeof n.timeline === "number" ? n.timeline : 1e9;

}

// Every title in this title's own world (falls back to the
// map on screen).
function worldTitles(node){

    return (worldNodes[node.world] || graph.nodes)
        .filter(n => !n.isBranch && n.status !== "cancelled");

}

// A title by id: this world first, then any other (a note
// can point across worlds, e.g. Deadpool & Wolverine).
function findTitle(id, own){

    const here = own.find(n => n.id === id);

    if(here) return here;

    return allNodes().find(n => !n.isBranch && n.id === id) || null;

}

// "Wanda Maximoff", "Wanda Maximoff & Vision",
// "Tony Stark, Steve Rogers & 4 more"
function nameList(names){

    const clean = names.map(n => n.replace(/\s*\(.*\)$/, ""));

    if(clean.length === 1) return clean[0];

    if(clean.length === 2) return `${clean[0]} & ${clean[1]}`;

    if(clean.length === 3) return `${clean[0]}, ${clean[1]} & ${clean[2]}`;

    return `${clean[0]}, ${clean[1]} & ${clean.length - 2} more`;

}

// The automatic reason, e.g. "Where we last saw Wanda
// Maximoff" / "Wanda Maximoff's story continues".
function autoReason(chars, way){

    if(!chars.length) return "";

    const who = nameList(chars);

    return way === "before"
        ? `Where we last saw ${who}`
        : `Where the story continues for ${who}`;

}

//--------------------------------------------------
// The connections for one title:
//
//   { before: [link…], next: [link…] }
//
//   link = { node, chars: [names], reason, note,
//            essential, withWho }
//
//   reason: the automatic description (for a link with no
//   note); withWho: just who connects them ("With Wanda
//   Maximoff"), shown under a note.
//
// Each list in story order (before: earliest first; next:
// soonest first).
//--------------------------------------------------

export function storyLinksFor(node){

    const before = new Map(), next = new Map();

    if(!node || node.isBranch) return { before: [], next: [] };

    const own = worldTitles(node);

    const t = storyOrder(node);

    const add = (map, n, char) => {

        let link = map.get(n.id);

        if(!link){

            link = { node: n, chars: [], note: "", essential: false };

            map.set(n.id, link);

        }

        if(char && !link.chars.includes(char)) link.chars.push(char);

        return link;

    };

    //----------------------------------
    // Automatic: each character's previous and next
    // appearance in this world.
    //----------------------------------

    if(!noAuto(node)){

        (node.characters || []).forEach(char => {

            let prev = null, nxt = null;

            own.forEach(n => {

                if(n.id === node.id || noAuto(n)) return;

                if(excluded.has(pairKey(n.id, node.id))) return;

                if(!(n.characters || []).includes(char)) return;

                const tn = storyOrder(n);

                if(tn < t && (!prev || tn > storyOrder(prev))) prev = n;

                if(tn > t && (!nxt || tn < storyOrder(nxt))) nxt = n;

            });

            if(prev) add(before, prev, char);

            if(nxt) add(next, nxt, char);

        });

    }

    //----------------------------------
    // Hand-written notes: written earlier title → later
    // one, shown on both.
    //----------------------------------

    notes.forEach(l => {

        if(l.exclude) return;

        let other = null, map = null;

        if(l.from === node.id){ other = findTitle(l.to, own); map = next; }

        else if(l.to === node.id){ other = findTitle(l.from, own); map = before; }

        if(!other || other.status === "cancelled") return;

        const link = add(map, other, null);

        link.note = l.note || link.note;

        link.essential = !!l.essential || link.essential;

    });

    //----------------------------------
    // Keep the strongest few each way: essential first,
    // then most characters shared, then closest in the
    // story; then put them in story order.
    //----------------------------------

    const finish = (map, way) => {

        const links = [...map.values()];

        links.forEach(l => {

            l.reason = autoReason(l.chars, way);

            l.withWho = l.chars.length ? `With ${nameList(l.chars)}` : "";

        });

        const distance = l => Math.abs(storyOrder(l.node) - t);

        return links
            .sort((a, b) =>
                (b.essential - a.essential) ||
                (b.chars.length - a.chars.length) ||
                (distance(a) - distance(b)))
            .slice(0, MAX_EACH_WAY)
            .sort((a, b) => storyOrder(a.node) - storyOrder(b.node));

    };

    return { before: finish(before, "before"), next: finish(next, "next") };

}

// True if this title has any connections at all.
export function hasStoryLinks(node){

    const { before, next } = storyLinksFor(node);

    return before.length + next.length > 0;

}