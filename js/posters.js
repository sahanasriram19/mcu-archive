//==================================================
// TMDB POSTER LOADER
//
// Marvel's own developer API only covers comics, not
// films or shows, so there's no poster art in it. TMDB
// (themoviedb.org) is the standard free source for
// this — real posters for every MCU movie and series,
// keyed by title.
//
// This fetches one poster per node and writes the
// image URL straight onto node.poster.
//==================================================

import {
    TMDB_API_KEY,
    TMDB_BASE,
    TMDB_IMAGE_BASES
} from "./tmdbConfig.js";


//--------------------------------------------------
// Remove parenthesised text from titles before searching
//--------------------------------------------------

function searchTitle(title) {

    return title.replace(/\s*\([^)]*\)\s*/g, "").trim();

}


//--------------------------------------------------
// Run one TMDB search and return the best match
//--------------------------------------------------

function normalizeTitle(s) {

    return (s || "")
        .toLowerCase()
        // "&" and "and" count as the same ("Jeff & His Super
        // Hero Friends" / "Jeff and His Super Hero Friends").
        .replace(/&/g, " and ")
        .replace(/[:.'’]/g, "")
        .replace(/[-–—]/g, " ")
        .replace(/\s+/g, " ")
        .trim();

}

// TMDB often lists Marvel's shorter titles with a studio
// prefix — "Marvel One-Shot: The Consultant", "Marvel's The
// Defenders" — that a plain equality check will never match.
// This recognizes the wanted title as either the whole title
// or the tail end of it (", the consultant" inside "marvel
// one-shot: the consultant"), so those still count as a real
// match rather than being skipped entirely.
function titleMatches(resultTitle, wanted) {

    const t = normalizeTitle(resultTitle);

    if (t === wanted) return true;

    // Catches "Marvel One-Shot: The Consultant" / "Marvel's
    // The Defenders" style prefixes. Deliberately NOT also
    // checking startsWith(wanted + " ") here — that direction
    // is what let "Blade Runner" match a search for "Blade"
    // in the first place ("blade runner" starts with "blade ").
    if (t.endsWith(" " + wanted)) return true;

    return false;

}

async function searchEndpoint(endpoint, title, year) {

    const url =
        `${TMDB_BASE}/search/${endpoint}` +
        `?api_key=${TMDB_API_KEY}` +
        `&query=${encodeURIComponent(title)}`;

    const res = await fetch(url);

    // A failed request (rate limit, TMDB down) must not look
    // like "no match", or the lookup cache would remember
    // this title as having no poster. Throwing sends it to
    // fetchPoster's catch, which caches nothing.
    if (!res.ok) throw new Error(`TMDB search failed (${res.status})`);

    const data = await res.json();

    const results = (data.results || [])
        .filter(r => r.poster_path);

    if (!results.length) return null;

    const titleField = endpoint === "tv" ? "name" : "title";

    const dateField =
        endpoint === "tv"
            ? "first_air_date"
            : "release_date";

    // Only ever accept a result whose title actually matches
    // (allowing for a studio prefix like "Marvel One-Shot: X"
    // or "Marvel's X", and punctuation/case differences) —
    // never TMDB's top search hit by popularity alone. That
    // loose fallback is how a query for "Blade" ended up
    // matching "Blade Runner": Runner is far more popular, and
    // both contain the word "blade", so a plain results[0]
    // fallback picked it every time. No match at all (a plain
    // placeholder card) is a much better outcome than a
    // confidently wrong poster.
    const wanted = normalizeTitle(title);

    const candidates = results.filter(
        r => titleMatches(r[titleField], wanted)
    );

    if (candidates.length) {

        // Year is the strongest signal available, and matters
        // more than an exact title. Several unrelated titles
        // can share the exact same name as a Marvel project
        // (e.g. "The Consultant" is also a 2023 Amazon series,
        // "The Defenders" is also a 1960s legal drama) — while
        // the real Marvel entry is sometimes only findable
        // under a longer studio-prefixed title ("Marvel
        // One-Shot: The Consultant", "Marvel's The Defenders").
        // A year-verified prefixed match is far more trustworthy
        // than an unverified exact match from a different show
        // entirely, so year gets checked first, across every
        // candidate — not just the exact-title ones.
        if (year) {

            const withYear = candidates.filter(
                r => (r[dateField] || "").slice(0, 4) === year
            );

            if (withYear.length) {

                const exactWithYear = withYear.find(
                    r => normalizeTitle(r[titleField]) === wanted
                );

                return exactWithYear || withYear[0];

            }

        }

        // No year to corroborate with — only trust an exact
        // title match at this point. A same-year-less prefixed
        // match ("Marvel One-Shot: X") without any other
        // confirmation is too easy to get wrong.
        const exact = candidates.find(
            r => normalizeTitle(r[titleField]) === wanted
        );

        if (exact) return exact;

    }

    if (year) {

        const exact = results.find(
            r => (r[dateField] || "").slice(0, 4) === year
        );

        if (exact) return exact;

    }

    return null;

}


//--------------------------------------------------
// Preload an image
//--------------------------------------------------

async function preloadImage(src) {

    if (!src) return;

    await new Promise(resolve => {

        const img = new Image();

        img.onload = async () => {

            try {

                if (img.decode) {
                    await img.decode();
                }

            } catch (err) {

                // Image loaded successfully even if decode fails.

            }

            resolve();

        };

        img.onerror = () => resolve();

        img.src = src;

    });

}


//--------------------------------------------------
// Fetch cast
//--------------------------------------------------

async function fetchCast(endpoint, id) {

    const url =
        `${TMDB_BASE}/${endpoint}/${id}/credits` +
        `?api_key=${TMDB_API_KEY}`;

    try {

        const res = await fetch(url);

        if (!res.ok) {

            console.warn(
                "Cast request failed:",
                res.status,
                res.statusText
            );

            return [];

        }

        const data = await res.json();

        const cast = (data.cast || [])
            .slice(0, 8)
            .map(c => ({

                name: c.name,

                character: c.character || "",

                photo: c.profile_path
                    ? TMDB_IMAGE_BASES.small + c.profile_path
                    : null

            }));

        return cast;

    } catch (err) {

        console.warn(
            "Cast lookup failed for id",
            id,
            err
        );

        return [];

    }

}


//--------------------------------------------------
// Fetch trailer
//--------------------------------------------------

async function fetchTrailer(endpoint, id) {

    const url =
        `${TMDB_BASE}/${endpoint}/${id}/videos` +
        `?api_key=${TMDB_API_KEY}`;

    try {

        const res = await fetch(url);

        if (!res.ok) {

            console.warn(
                "Trailer request failed:",
                res.status,
                res.statusText
            );

            return null;

        }

        const data = await res.json();

        const videos = (data.results || [])
            .filter(v => v.site === "YouTube");

        if (!videos.length) return null;

        // Prefer official trailer, then any trailer,
        // then teaser, then any YouTube video.

        const pick =
            videos.find(
                v => v.type === "Trailer" && v.official
            ) ||

            videos.find(
                v => v.type === "Trailer"
            ) ||

            videos.find(
                v => v.type === "Teaser"
            ) ||

            videos[0];

        return `https://www.youtube.com/watch?v=${pick.key}`;

    } catch (err) {

        console.warn(
            "Trailer lookup failed for id",
            id,
            err
        );

        return null;

    }

}


//--------------------------------------------------
// Where to watch (Disney+)
//
// TMDB's watch providers (data from JustWatch) say which
// services stream a title in each country, with a link to
// TMDB's "where to watch" page for it, whose service logos
// open the title on that service. (Disney+ itself has no
// public links per title, and its search page ignores a
// search passed in the address, so it can't be linked to
// directly.)
//
// The country is worked out from the browser's time zone
// first (Asia/Singapore → SG): a browser's language is often
// just "English (US)" wherever it is, which used to make it
// check what's streaming in the US. Then the language's
// country (en-SG → SG), then the US.
//--------------------------------------------------

const ZONE_COUNTRY = {
    "Asia/Singapore": "SG", "Asia/Kuala_Lumpur": "MY", "Asia/Jakarta": "ID", "Asia/Manila": "PH",
    "Asia/Bangkok": "TH", "Asia/Ho_Chi_Minh": "VN", "Asia/Saigon": "VN", "Asia/Hong_Kong": "HK",
    "Asia/Taipei": "TW", "Asia/Tokyo": "JP", "Asia/Seoul": "KR", "Asia/Shanghai": "CN",
    "Asia/Kolkata": "IN", "Asia/Calcutta": "IN", "Asia/Karachi": "PK", "Asia/Dhaka": "BD",
    "Asia/Dubai": "AE", "Asia/Riyadh": "SA", "Asia/Qatar": "QA", "Asia/Jerusalem": "IL",
    "Australia/Sydney": "AU", "Australia/Melbourne": "AU", "Australia/Brisbane": "AU",
    "Australia/Perth": "AU", "Australia/Adelaide": "AU", "Pacific/Auckland": "NZ",
    "Europe/London": "GB", "Europe/Dublin": "IE", "Europe/Paris": "FR", "Europe/Berlin": "DE",
    "Europe/Madrid": "ES", "Europe/Rome": "IT", "Europe/Amsterdam": "NL", "Europe/Brussels": "BE",
    "Europe/Zurich": "CH", "Europe/Vienna": "AT", "Europe/Stockholm": "SE", "Europe/Oslo": "NO",
    "Europe/Copenhagen": "DK", "Europe/Helsinki": "FI", "Europe/Warsaw": "PL", "Europe/Prague": "CZ",
    "Europe/Lisbon": "PT", "Europe/Athens": "GR", "Europe/Istanbul": "TR", "Europe/Bucharest": "RO",
    "Europe/Budapest": "HU", "Africa/Johannesburg": "ZA", "Africa/Lagos": "NG", "Africa/Cairo": "EG",
    "America/Toronto": "CA", "America/Vancouver": "CA", "America/Edmonton": "CA", "America/Winnipeg": "CA",
    "America/Halifax": "CA", "America/Mexico_City": "MX", "America/Sao_Paulo": "BR",
    "America/Argentina/Buenos_Aires": "AR", "America/Santiago": "CL", "America/Bogota": "CO",
    "America/Lima": "PE", "America/New_York": "US", "America/Chicago": "US", "America/Denver": "US",
    "America/Phoenix": "US", "America/Los_Angeles": "US", "America/Anchorage": "US", "Pacific/Honolulu": "US"
};

export function watchRegion() {

    try {

        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

        if (ZONE_COUNTRY[zone]) return ZONE_COUNTRY[zone];

    } catch (err) { /* no time zone: fall through */ }

    const langs = (navigator.languages && navigator.languages.length)
        ? navigator.languages
        : [navigator.language || ""];

    for (const lang of langs) {

        const m = /[-_]([A-Za-z]{2})$/.exec(lang || "");

        if (m) return m[1].toUpperCase();

    }

    return "US";

}

async function fetchWatchProviders(endpoint, id) {

    const url =
        `${TMDB_BASE}/${endpoint}/${id}/watch/providers` +
        `?api_key=${TMDB_API_KEY}`;

    try {

        const res = await fetch(url);

        if (!res.ok) {

            console.warn("Watch providers request failed:", res.status, res.statusText);

            return null;

        }

        const data = await res.json();

        const region = watchRegion();

        const here = (data.results || {})[region] || {};

        // Every service offering it where the viewer is, and how:
        // "stream" (on a subscription, with ads, or free), "rent"
        // or "buy". js/movieDetails.js turns the well-known ones
        // into buttons.
        const offers = [];

        const addAll = (list, kind) => (list || []).forEach(p => offers.push({
            id: p.provider_id,
            name: p.provider_name || "",
            kind
        }));

        addAll(here.flatrate, "stream");
        addAll(here.ads, "stream");
        addAll(here.free, "stream");
        addAll(here.rent, "rent");
        addAll(here.buy, "buy");

        return { region, link: here.link || null, offers };

    } catch (err) {

        console.warn("Watch providers lookup failed for id", id, err);

        return null;

    }

}


//--------------------------------------------------
// LOOKUP CACHE
//
// Every visit used to run a fresh TMDB search for all 77
// titles before any poster could appear. The result of a
// search (which TMDB entry a title is, and its poster path)
// almost never changes, so it's remembered in localStorage
// and reused on the next visit — posters then start loading
// immediately with no searches at all.
//
// Matches count as fresh for 14 days. After that they're
// still used straight away (so a visitor coming back after
// a long break sees posters at once, not a wait while
// everything is searched again), then quietly searched
// again in the background to pick up any changes
// (refreshLater below). "No match" results last only a day
// and aren't reused once old, so a title TMDB adds art for
// later gets picked up soon.
//
// First visit: nothing is remembered yet, so the answers
// shipped with the site in data/tmdb-seed.json (see SEED
// below) are used instead of searching.
//
// Bump CACHE_KEY's version to force everyone to re-search
// (e.g. after changing the matching rules above).
//
// Everything is wrapped in try/catch: storage can be full,
// blocked, or missing (private windows), and then this just
// quietly falls back to searching like before.
//--------------------------------------------------

const CACHE_KEY = "mcu-archive:tmdb-lookups:v2";

const HIT_TTL = 14 * 24 * 60 * 60 * 1000;
const MISS_TTL = 24 * 60 * 60 * 1000;

let lookupCache = null;

function loadCache() {

    if (lookupCache) return lookupCache;

    try {

        lookupCache = JSON.parse(localStorage.getItem(CACHE_KEY)) || {};

    } catch (err) {

        lookupCache = {};

    }

    return lookupCache;

}

let saveTimer = null;

function saveCacheSoon() {

    // Many lookups finish close together — write once
    // after they settle instead of 77 separate writes.
    clearTimeout(saveTimer);

    saveTimer = setTimeout(() => {

        try {

            localStorage.setItem(CACHE_KEY, JSON.stringify(lookupCache));

        } catch (err) { /* storage full or blocked — fine */ }

    }, 500);

}

// Keyed by id + title so renaming a title in mcu.json
// automatically triggers a fresh search for it.
function cacheKeyFor(node) {

    return node.id + "|" + node.title;

}

// What's known about a title without searching: this
// browser's own answer, or else the shipped one (seed).
// { entry, stale } — stale means "use it, but search again
// in the background". null means "search now".
function readCachedLookup(node) {

    const key = cacheKeyFor(node);

    const own = loadCache()[key];

    if (own) {

        const old = Date.now() - own.t > (own.miss ? MISS_TTL : HIT_TTL);

        // An old "no match": worth trying again now.
        if (old && own.miss) return null;

        return { entry: own, stale: old };

    }

    // Shipped with the site. (Its "no match" results aren't
    // trusted — those titles are searched.) Not refreshed in
    // the background: update the file instead (SEED below).
    const shipped = seed && seed[key];

    if (shipped && !shipped.miss) return { entry: shipped, stale: false };

    return null;

}

function writeCachedLookup(node, entry) {

    loadCache()[cacheKeyFor(node)] = { ...entry, t: Date.now() };

    saveCacheSoon();

}

//--------------------------------------------------
// DETAILS CACHE
//
// What a title's card shows from TMDB — the cast, the
// trailer and where to watch it — used to be fetched again
// every visit, the moment its card was opened. Now it's kept
// in localStorage too, so a card you've opened before fills
// in instantly:
//
//   • cast + trailer for 7 days (they rarely change)
//   • where to watch for 1 day, per country (titles come
//     and go from services)
//
// Only answers that actually came back are kept (a failed
// request is tried again next time). Only the most recently
// opened DETAILS_MAX titles are kept, so it can't grow
// without limit. Bump the key's version to clear everyone's.
//--------------------------------------------------

const DETAILS_KEY = "mcu-archive:tmdb-details:v1";

const INFO_TTL = 7 * 24 * 60 * 60 * 1000;
const WATCH_TTL = 24 * 60 * 60 * 1000;

const DETAILS_MAX = 150;

let detailsCache = null;

function loadDetailsCache() {

    if (detailsCache) return detailsCache;

    try {

        detailsCache = JSON.parse(localStorage.getItem(DETAILS_KEY)) || {};

    } catch (err) {

        detailsCache = {};

    }

    return detailsCache;

}

let detailsSaveTimer = null;

function saveDetailsSoon() {

    clearTimeout(detailsSaveTimer);

    detailsSaveTimer = setTimeout(() => {

        const cache = loadDetailsCache();

        // Oldest first out, past the limit.
        const keys = Object.keys(cache);

        if (keys.length > DETAILS_MAX) {

            keys
                .sort((a, b) => (cache[a].used || 0) - (cache[b].used || 0))
                .slice(0, keys.length - DETAILS_MAX)
                .forEach(k => delete cache[k]);

        }

        try {

            localStorage.setItem(DETAILS_KEY, JSON.stringify(cache));

        } catch (err) {

            // Full: drop the older half and try once more.
            try {

                Object.keys(cache)
                    .sort((a, b) => (cache[a].used || 0) - (cache[b].used || 0))
                    .slice(0, Math.ceil(Object.keys(cache).length / 2))
                    .forEach(k => delete cache[k]);

                localStorage.setItem(DETAILS_KEY, JSON.stringify(cache));

            } catch (err2) { /* blocked — fine, it just won't be remembered */ }

        }

    }, 400);

}

// By TMDB entry (not by our title id), so a title that's in
// two worlds shares one entry.
function detailsKeyFor(node) {

    return node.tmdbEndpoint + "/" + node.tmdbId;

}

function readCachedDetails(node) {

    const entry = loadDetailsCache()[detailsKeyFor(node)];

    if (!entry) return {};

    const now = Date.now();

    const region = watchRegion();

    const info = entry.info && now - entry.info.t < INFO_TTL ? entry.info : null;

    const w = entry.watch && entry.watch[region];

    const watch = w && now - w.t < WATCH_TTL ? w : null;

    if (info || watch) {

        entry.used = now;

        saveDetailsSoon();

    }

    return { info, watch };

}

// `info` / `watch`: what was just fetched (null = nothing new).
function writeCachedDetails(node, { info, watch }) {

    if (!info && !watch) return;

    const cache = loadDetailsCache();

    const key = detailsKeyFor(node);

    const entry = cache[key] || {};

    const now = Date.now();

    // (A failed cast or trailer request comes back as an
    // empty list / null: not kept, so it's tried again.)
    if (info && Array.isArray(info.cast) && info.cast.length) {

        entry.info = { cast: info.cast, trailer: info.trailer || null, t: now };

    }

    if (watch) {

        entry.watch = entry.watch || {};
        entry.watch[watch.region || watchRegion()] = { data: watch, t: now };

    }

    if (!entry.info && !entry.watch) return;

    entry.used = now;

    cache[key] = entry;

    saveDetailsSoon();

}

//--------------------------------------------------
// SEED: data/tmdb-seed.json
//
// The TMDB answers for every title, shipped with the site,
// so a first-time visitor's posters start loading straight
// away instead of after ~260 searches. It's simply a copy
// of a browser's lookup cache (CACHE_KEY above), made
// once all the posters have loaded, with this in the
// browser console:
//
//     copy(localStorage.getItem("mcu-archive:tmdb-lookups:v2"))
//
// then pasted into data/tmdb-seed.json. Re-make it after
// adding titles (new ones are just searched until then).
// If the file is missing, everything is searched as before.
//--------------------------------------------------

let seed = null;

const seedReady = fetch("data/tmdb-seed.json")
    .then(res => res.ok ? res.json() : null)
    .then(data => { seed = data && typeof data === "object" ? data : null; })
    .catch(() => { seed = null; });

//--------------------------------------------------
// BACKGROUND REFRESH
//
// Titles whose remembered answer is old (see LOOKUP CACHE)
// are searched again, one at a time, once things have
// settled — never holding up a poster.
//--------------------------------------------------

const REFRESH_DELAY_MS = 8000;  // after the page loads
const REFRESH_GAP_MS = 300;     // between searches

const refreshQueue = new Map();

let refreshing = false;

function refreshLater(node) {

    const key = cacheKeyFor(node);

    if (!refreshQueue.has(key)) refreshQueue.set(key, node);

    if (refreshing) return;

    refreshing = true;

    setTimeout(runRefresh, REFRESH_DELAY_MS);

}

async function runRefresh() {

    while (refreshQueue.size) {

        const [key, node] = refreshQueue.entries().next().value;

        refreshQueue.delete(key);

        const found = await searchOnce(node);

        if (found) applyMatch(node, found);

        await new Promise(r => setTimeout(r, REFRESH_GAP_MS));

    }

    refreshing = false;

}

//--------------------------------------------------

// Puts a match's details onto the node — shared by fresh
// searches and cache hits so both behave identically.
function applyMatch(node, { posterPath, overview, rating, id, endpoint }) {

    if (posterPath) {

        node.poster = {

            small: TMDB_IMAGE_BASES.small + posterPath,

            medium: TMDB_IMAGE_BASES.medium + posterPath,

            large: TMDB_IMAGE_BASES.large + posterPath

        };

    }

    if (overview) node.overview = overview;

    if (typeof rating === "number") node.rating = rating;

    node.tmdbId = id;

    node.tmdbEndpoint = endpoint;

}


//--------------------------------------------------
// Fetch poster / TMDB information
//--------------------------------------------------

async function fetchPoster(node) {

    // (The shipped answers, if they're still on their way.)
    await seedReady;

    const cached = readCachedLookup(node);

    if (cached) {

        if (!cached.entry.miss) applyMatch(node, cached.entry);

        if (cached.stale) refreshLater(node);

        return;

    }

    const found = await searchOnce(node);

    if (found) applyMatch(node, found);

}

// A title that's in two worlds (Deadpool & Wolverine, No
// Way Home…) has a copy in each, loaded at the same time:
// they share one search instead of each running their own.
const searching = new Map();

function searchOnce(node) {

    const key = cacheKeyFor(node);

    let p = searching.get(key);

    if (!p) {

        p = searchTmdb(node).finally(() => searching.delete(key));

        searching.set(key, p);

    }

    return p;

}

// Searches TMDB for a title and remembers the answer (LOOKUP
// CACHE). Resolves to what was found, or null if nothing
// was (or the search failed — then nothing is remembered).
async function searchTmdb(node) {

    const title = searchTitle(node.title);

    const year = node.release
        ? node.release.slice(0, 4)
        : "";


    // Primary endpoint based on node type.
    //
    // Special can be either a movie or TV entry,
    // so try movie first and then TV.

    const endpoints =
        node.type === "show"
            ? ["tv"]

            : node.type === "special"
                ? ["movie", "tv"]

                : ["movie"];


    try {

        let match = null;

        let matchedEndpoint = null;


        for (const endpoint of endpoints) {

            match = await searchEndpoint(
                endpoint,
                title,
                year
            );

            if (match) {

                matchedEndpoint = endpoint;

                break;

            }

        }


        //--------------------------------------------------
        // Save what was found onto the node (poster, plus
        // the TMDB id/endpoint that later cast/trailer
        // requests need), and remember it for next visit.
        //--------------------------------------------------

        if (match) {

            const found = {

                posterPath: match.poster_path || null,

                overview: match.overview || "",

                rating: typeof match.vote_average === "number"
                    ? match.vote_average
                    : null,

                id: match.id,

                endpoint: matchedEndpoint

            };

            writeCachedLookup(node, found);

            return found;

        }

        writeCachedLookup(node, { miss: true });

        return null;

    } catch (err) {

        console.warn(
            "Poster lookup failed for",
            node.title,
            err
        );

        return null;

    }

}


//--------------------------------------------------
// Cast + trailer
//
// These (and where to watch) are fetched when the movie
// details card is opened instead of upfront for every
// project.
//
// If the poster/TMDB search is already running,
// fetchDetails() reuses that existing promise.
//--------------------------------------------------

export async function fetchDetails(node) {

    //--------------------------------------------------
    // Prevent duplicate details requests.
    //--------------------------------------------------

    if (node.detailsPromise) {

        return node.detailsPromise;

    }


    node.detailsPromise = (async () => {


        //--------------------------------------------------
        // If the TMDB search has already been started by
        // loadPosters(), wait for THAT request.
        //
        // This prevents fetchDetails() from starting
        // another search for the same movie.
        //--------------------------------------------------

        if (!node.tmdbId || !node.tmdbEndpoint) {

            if (node.tmdbReady) {

                await node.tmdbReady;

            } else {

                node.tmdbReady = fetchPoster(node);

                await node.tmdbReady;

            }

        }


        //--------------------------------------------------
        // No TMDB match.
        //--------------------------------------------------

        if (!node.tmdbId || !node.tmdbEndpoint) {

            console.warn(
                "No TMDB match for:",
                node.title
            );

            return;

        }


        //--------------------------------------------------
        // Fetch cast + trailer + where to watch together —
        // or take them from the details cache (below) if
        // they were fetched recently.
        //--------------------------------------------------

        const cached = readCachedDetails(node);

        const [cast, trailer, watch] = await Promise.all([

            cached.info
                ? cached.info.cast
                : fetchCast(node.tmdbEndpoint, node.tmdbId),

            cached.info
                ? cached.info.trailer
                : fetchTrailer(node.tmdbEndpoint, node.tmdbId),

            cached.watch
                ? cached.watch.data
                : fetchWatchProviders(node.tmdbEndpoint, node.tmdbId)

        ]);

        writeCachedDetails(node, {
            info: cached.info ? null : { cast, trailer },
            watch: cached.watch ? null : watch
        });


        //--------------------------------------------------
        // Store results on the node.
        //--------------------------------------------------

        node.cast = cast;

        node.trailerUrl = trailer;

        node.watch = watch;

        node.detailsLoaded = true;


    })().catch(err => {

        console.error(
            "Details lookup failed:",
            node.title,
            err
        );


        // Allow a future click to retry.

        node.detailsPromise = null;

    });


    return node.detailsPromise;

}


//==================================================
// LOAD POSTERS
//
// A small concurrency pool is used instead of launching
// large batches with timed delays.
//
// This keeps the browser responsive and avoids flooding
// TMDB with too many requests at once.
//
// The tmdbReady promise is stored on each node so
// fetchDetails() can reuse an existing poster/TMDB search.
//==================================================

const MAX_CONCURRENT = 4;


export function loadPosters(graph) {

    if (
        TMDB_API_KEY ===
        "YOUR_TMDB_API_KEY_HERE"
    ) {

        console.warn(
            "TMDB API key not set — add yours in js/tmdbConfig.js to load real posters. " +
            "Titles will show as placeholder cards until then."
        );

        return;

    }


    const nodes = graph.nodes;

    let nextIndex = 0;


    //--------------------------------------------------
    // Worker
    //
    // Each worker handles one TMDB search at a time.
    // When it finishes, it takes the next available node.
    //--------------------------------------------------

    async function worker() {

        while (true) {

            const index = nextIndex++;

            if (index >= nodes.length) {

                return;

            }


            const node = nodes[index];


            try {

                //--------------------------------------------------
                // Store the promise on the node.
                //
                // If the user opens this card while its poster
                // is still loading, fetchDetails() can reuse
                // this exact request.
                //--------------------------------------------------

                node.tmdbReady = fetchPoster(node);

                await node.tmdbReady;

            } catch (err) {

                console.warn(
                    "Poster loading failed for:",
                    node.title,
                    err
                );

            }

        }

    }


    //--------------------------------------------------
    // Start a small number of workers.
    //--------------------------------------------------

    const workerCount = Math.min(
        MAX_CONCURRENT,
        nodes.length
    );


    for (let i = 0; i < workerCount; i++) {

        worker();

    }

}