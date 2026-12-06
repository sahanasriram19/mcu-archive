import { camera, updateCamera } from "./camera.js";
import { initialiseUniverse, renderUniverse } from "./universe.js";

import {

    graph,

    allNodes,

    initialiseGraph,

    updateGraph,

    resetToStart

} from "./graph.js";

import { updateArchive } from "./archive.js";
import { setView, setWorldView, getCurrentView, getWorld, focusStory, webFocusId } from "./viewManager.js";
import { ALL_WORLDS } from "./worlds.js";

import "./input.js";
import { initialisePanel } from "../ui/panel.js";
import { initCharacterPanel } from "./characters/panel.js";
import { initUpcoming } from "./upcoming.js";
import { initIntro, setIntroActive } from "./intro.js";
import { initTilt } from "./tilt.js";
import { warmPosters } from "./nodes.js";
import { canWarp, playWarp } from "./warp.js";
import { captureStars, setStarsHidden } from "./universe/stars.js";
import { captureShootingStars } from "./universe/shootingStars.js";
import { updateSway, swayOffset } from "./sway.js";
import { updateDepth } from "./depth.js";
import { readLink, onLinkChange, applyingLink } from "./links.js";
import { showMovieDetails, hideMovieDetails, openDetailsId } from "./movieDetails.js";
import { setSelectedCharacter } from "./characters/characterJourney.js";
import { initTour } from "./tour.js";
import { canonicalId } from "./watched.js";
import "./watchedView.js";
import "./watchlistView.js";
import "./viewTitle.js";
import "./controls.js";

//==========================================
// LANDING
//==========================================

const landing = document.getElementById("landing");
const viewport = document.getElementById("viewport");
const button = document.getElementById("enterButton");

let entered = false;

// True while the landing page is showing after having
// entered once (via the "MCU Archive" title). The mind map
// isn't drawn then — the landing page is see-through, so
// it would otherwise show behind it.
let onLanding = false;

// Hide archive until Enter
viewport.style.display = "none";

// The map is only drawn once it has been set up for this
// entry — never during the hyperspace jump, where the map
// left from last time would show through behind the jump's
// logo.
let mapShown = false;

let panelReady = false;

//----------------------------------

const graphReady = initialiseGraph();

//----------------------------------
// Landing stats — worked out from
// data/mcu.json, so they stay right
// as titles are added.
//----------------------------------

const statsEl = document.getElementById("landing-stats");

// Countdown to the next release (top-right card inside
// the archive) needs the titles loaded first.
graphReady.then(initUpcoming);

// Cards lean towards the mouse (js/tilt.js).
initTilt();

// The welcome tour for first-time visitors (js/tour.js).
initTour();

// The landing page's 3D scroll fly-through (js/intro.js),
// built from the MCU titles once they've loaded.
graphReady.then(() => initIntro(allNodes(), () => enter("complete")));

// Also warm the map's posters a few seconds after load, for
// anyone who skips the flight (see warmPosters in nodes.js).
graphReady.then(() => setTimeout(() => warmPosters(allNodes(), 40), 3000));

graphReady.then(() => {

    if(!statsEl) return;

    const movies = graph.nodes.filter(n => !n.isBranch);

    const count = type => movies.filter(n => n.type === type).length;

    const years = movies
        .map(n => new Date(n.release).getFullYear())
        .filter(y => !isNaN(y));

    // The Defenders shows (data's "phase 0") aren't a
    // numbered phase, so they don't count here.
    const phases = new Set(movies.map(n => n.phase).filter(p => p !== 0)).size;

    const plural = (n, word) => `<b>${n}</b> ${word}${n === 1 ? "" : "s"}`;

    const stats = [
        plural(count("movie"), "film"),
        `<b>${count("show")}</b> series`,
        plural(count("special"), "special"),
        plural(phases, "phase"),
        years.length ? `<b>${Math.min(...years)}–${Math.max(...years)}</b>` : ""
    ].filter(Boolean);

    statsEl.innerHTML = stats
        .map(html => `<span class="landing-stat">${html}</span>`)
        .join("");

    statsEl.classList.add("ready");

});

//----------------------------------
// The branch preview now sits at the
// end of the fly-through, centred on
// the logo there by CSS (.end-logo).
//----------------------------------

// Matches the fade length in css/landing.css (#landing.leaving).
const LANDING_FADE_MS = 500;

// The map's logo is drawn 900 x 400 world units at world
// (0, 0) — see js/hub.js.
const HUB_WIDTH = 900;
const HUB_HEIGHT = 400;

// Where the map's logo is on screen right now (for the
// jump's logo to ride along with as it fades), or null when
// this view doesn't have one.
function hubOnScreen(){

    if(getCurrentView() !== "complete") return null;

    const shift = swayOffset("map");

    return {
        x: window.innerWidth / 2 - camera.x * camera.zoom + shift.x,
        y: window.innerHeight / 2 - camera.y * camera.zoom + shift.y,
        width: HUB_WIDTH * camera.zoom,
        height: HUB_HEIGHT * camera.zoom
    };

}

// opts.world: open this world's view rather than the
// combined map. opts.instant: no hyperspace jump (opening a
// shared link goes straight in).
async function enter(viewKey, opts = {}){

    if(landing.classList.contains("leaving")) return;   // already on the way in

    // Fade the landing out while the archive appears behind
    // it, instead of cutting straight across.
    landing.classList.add("leaving");

    onLanding = false;

    // Entering from the landing page (the Enter button, Skip,
    // or the end of the trail) is the same every time: the
    // jump, then the map opening out of the logo onto
    // Complete MCU. Only following a link or Back / Forward
    // (instant) goes straight to a view instead.
    const opening = !entered || !opts.instant;

    mapShown = false;

    // The fly-through stops steering the camera.
    setIntroActive(false);

    if(canWarp() && !opts.instant){

        // Hyperspace jump (js/warp.js): the landing rushes
        // away under the streaks, and the archive is set up
        // at the moment of the flash, hidden by the light.
        landing.classList.add("warping");

        // Jumping from the end of the trail: the Marvel logo
        // it ended on stays on screen through the jump, and
        // the map opens out of it on the other side.
        const endEl = document.getElementById("intro-end");

        const endLogo = endEl && endEl.classList.contains("arrived")
            ? endEl.querySelector(".end-logo-img")
            : null;

        if(endLogo) landing.classList.add("from-logo");

        const nextView = opening ? viewKey : getCurrentView();

        // The stars on screen become the jump's first streaks:
        // find where they all are, then hide the starfield's
        // own copies while the jump draws them rushing past.
        const stars = await captureStars();

        // ...and any shooting stars crossing the screen carry
        // on as part of the jump, with a shower of new ones.
        const meteors = captureShootingStars();

        setStarsHidden(true);

        const at = await playWarp({ logo: endLogo, followTo: hubOnScreen, stars, meteors }).peak;

        // Behind the full flash: the archive's own stars back.
        setStarsHidden(false);

        if(landing.classList.contains("leaving")) landing.style.display = "none";

        // Put the map's own logo exactly where the jump's
        // logo is, same size, so as the light fades it's
        // already there — then setView() below eases the
        // camera out from it while the posters branch out.
        // (Only Complete MCU has the logo in the middle.)
        if(at && nextView === "complete"){

            camera.zoom = at.width / HUB_WIDTH;
            // (Allowing for the map's little mouse shift.)
            const shift = swayOffset("map");

            camera.x = (window.innerWidth / 2 + shift.x - at.x) / camera.zoom;
            camera.y = (window.innerHeight / 2 + shift.y - at.y) / camera.zoom;

        }

    } else if(opts.instant){

        landing.style.display = "none";

    } else {

        setTimeout(() => {

            if(landing.classList.contains("leaving")) landing.style.display = "none";

        }, LANDING_FADE_MS);

    }

    viewport.style.display = "block";

    if (opening) {

        await graphReady;

        // Been in before: put every title back at the centre,
        // so they fly out from the hub just like the first time.
        if(entered) resetToStart();

        entered = true;

        // Let the view choose its own camera. The default,
        // "MCU", is every world's mind map together.
        if(opts.world) setWorldView(opts.world, viewKey);
        else if(viewKey === "complete") setWorldView(ALL_WORLDS, "complete");
        else setView(viewKey);

        if(!panelReady){

            panelReady = true;

            initialisePanel();

        }

    } else {

        // Back / Forward into the archive from the landing
        // page: frame the current view again (the fly-through
        // moved the camera).
        setView(getCurrentView());

    }

    mapShown = true;

    // First visit: the welcome tour starts once the map has
    // opened out (js/tour.js).
    window.dispatchEvent(new Event("mcu:archive-entered"));

    // The map opens tipped back (js/depth.js) — setView()
    // above sets each view's own angle. It starts flat, so
    // the jump's logo lines up exactly with the map's, and
    // eases back as the camera pulls out.

}

button.addEventListener("click", () => enter("complete"));

// Pressing Enter on the landing page does the same as the
// button (the hint under it says so).
window.addEventListener("keydown", e => {

    if(e.key !== "Enter") return;

    if(landing.style.display === "none" || landing.classList.contains("leaving")) return;

    // A focused button already fires click on Enter.
    if(document.activeElement && document.activeElement.tagName === "BUTTON") return;

    e.preventDefault();

    enter("complete");

});

//----------------------------------
// Manual way back to landing (see
// ui/panel.js — the "MCU Archive"
// title is clickable). A custom event
// rather than an export, since panel.js
// is already imported BY this file —
// exporting something back the other
// way would be a circular import.
//----------------------------------

window.addEventListener("mcu:go-to-landing", () => {

    landing.classList.remove("leaving", "warping", "from-logo");

    onLanding = true;

    landing.style.display = "block";

    // Start the fly-through again from the top.
    setIntroActive(true);

    viewport.style.display = "none";

});

//==========================================
// SHARED LINKS + TAB HISTORY (js/links.js)
//
// Opened with a link like #/xmen/release?title=x2: skip the
// landing page, go straight to that view, and open the
// title's card once the map has settled.
//
// Back / Forward step through the views and cards you've
// opened (and back out to the landing page).
//==========================================

const TITLE_OPEN_DELAY = 900;   // ms, after the view has framed itself

function findTitle(id){

    // (An old link to a season that's now part of its show.)
    id = canonicalId(id);

    return graph.nodes.find(n => n.id === id && !n.isBranch) ||
        allNodes().find(n => n.id === id);

}

function openLinkedTitle(id){

    if(!id) return;

    const node = findTitle(id);

    if(node) setTimeout(() => showMovieDetails(node), TITLE_OPEN_DELAY);

}

async function followLink(link){

    if(link.character) setSelectedCharacter(link.character);

    if(!entered){

        await enter(link.view, { world: link.world, instant: true });

    } else {

        setWorldView(link.world, link.view);

    }

    // Story Connections focused on a title (its own entry,
    // so Back goes to the whole map).
    if(link.focus) focusStory(link.focus);

    openLinkedTitle(link.title);

}

// Back / Forward (or an edited address) while the site is
// already open: go there without adding history entries.
async function followHistory(link){

    await graphReady;

    // The landing page's own entry.
    if(!link){

        if(entered && !onLanding){

            applyingLink(() => {

                hideMovieDetails();

                window.dispatchEvent(new Event("mcu:go-to-landing"));

            });

        }

        return;

    }

    // First time in, or back in from the landing page.
    if(link.character) setSelectedCharacter(link.character);

    if(!entered){

        await enter(link.view, { world: link.world, instant: true });

    } else if(onLanding){

        // (Runs straight through when already entered, so
        // its view change doesn't add an entry either.)
        applyingLink(() => enter(link.view, { world: link.world, instant: true }));

    }

    applyingLink(() => {

        if(link.character) setSelectedCharacter(link.character);

        // Only re-frame the map if the view itself changed
        // (not when just a card opened or closed).
        const sameView = getWorld() === link.world && getCurrentView() === link.view &&
            (link.view !== "characters" || !link.character);

        if(!sameView) setWorldView(link.world, link.view);

        // Story Connections: in or out of focus on a title.
        if(link.view === "connections" && (webFocusId() || null) !== (link.focus || null)) focusStory(link.focus || null);

        if(link.title){

            if(openDetailsId() !== link.title){

                const node = findTitle(link.title);

                if(node) showMovieDetails(node);

            }

        } else {

            hideMovieDetails();

        }

    });

}

const startLink = readLink();

if(startLink){

    // Hidden straight away, so the landing page doesn't
    // flash up first.
    landing.style.display = "none";

    graphReady.then(() => followLink(startLink));

}

onLinkChange(followHistory);

//==========================================
// INITIALISE
//==========================================

initialiseUniverse();

initCharacterPanel();

//==========================================
// LOOP
//==========================================

function loop(){

    // Asked for first, so one bad frame (an error while
    // drawing) can't stop the animation for good.
    requestAnimationFrame(loop);

    updateCamera();

    updateSway();

    updateGraph();

    // Each node eases to its depth for the current view
    // (js/depth.js).
    updateDepth();

    updateArchive();

    renderUniverse(camera, entered && !onLanding && mapShown);

}

loop();