const canvas = document.getElementById("canvas");
let ctx = canvas.getContext("2d");
let exporting = false;

ctx.imageSmoothingEnabled = true;
ctx.imageSmoothingQuality = "high";

function contentBounds() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (ax0, ay0, ax1, ay1) => {
        x0 = Math.min(x0, ax0); y0 = Math.min(y0, ay0);
        x1 = Math.max(x1, ax1); y1 = Math.max(y1, ay1);
    };
    for (let y = 0; y < MAP_HEIGHT; y++)
        for (let x = 0; x < MAP_WIDTH; x++)
            if (map[y][x]) add(x, y, x + 1, y + 1);
    for (const key of objects.keys()) {
        const [x, y] = key.split(":").map(Number);
        add(x, y, x + 1, y + 1);
    }
    for (const [key, state] of edges) {
        if (state === "none") continue;
        const [t, xs, ys] = key.split(":");
        const x = +xs, y = +ys;
        if (t === "h") add(x, y, x + 1, y); else add(x, y, x, y + 1);
    }
    return x0 === Infinity ? null : { x0, y0, x1, y1 };
}

function renderRegion(rx0, ry0, rx1, ry1, pxPerTile, withGrid = false) {
    const cw = Math.ceil((rx1 - rx0) * pxPerTile);
    const ch = Math.ceil((ry1 - ry0) * pxPerTile);
    if (cw > 16384 || ch > 16384 || cw * ch > 200e6) {
        alert(`${cw}×${ch}px is too large for one canvas. Lower the DPI or tile size.`);
        return null;
    }

    const off = document.createElement("canvas");
    off.width = cw;
    off.height = ch;

    const saved = {
        ctx, width, height, zoom, cx: camera.x, cy: camera.y,
        pi: previewIndex, hover: hoverEdge, sg: showGrid, sig: showInsideGrid
    };
    try {
        exporting = true;
        ctx = off.getContext("2d");
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        width = cw; height = ch;
        zoom = pxPerTile / BASE_TILE_SIZE;
        camera.x = (rx0 + rx1) / 2 + GRID_X_OFFSET;
        camera.y = (ry0 + ry1) / 2 + GRID_Y_OFFSET;
        previewIndex = null; hoverEdge = null;
        showGrid = withGrid; showInsideGrid = withGrid;
        drawGrid();
    } finally {
        exporting = false;
        ({ ctx, width, height, zoom } = saved);
        camera.x = saved.cx; camera.y = saved.cy;
        previewIndex = saved.pi; hoverEdge = saved.hover;
        showGrid = saved.sg; showInsideGrid = saved.sig;
    }
    return off;
}

function renderExport(pxPerTile, margin = 0.5, withGrid = false) {
    const b = contentBounds();
    if (!b) { alert("Nothing to export."); return null; }
    return renderRegion(b.x0 - margin, b.y0 - margin, b.x1 + margin, b.y1 + margin, pxPerTile, withGrid);
}

function askScale() {
    const dpi = parseFloat(prompt("DPI", "300"));
    const inches = parseFloat(prompt("Tile size in inches", "0.5"));
    if (!(dpi > 0) || !(inches > 0)) return null;
    return { dpi, px: dpi * inches };
}

const toBlob = c => new Promise(res => c.toBlob(res, "image/png"));

function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function printLevel() {
    const px = askScale();
    if (!px) return;
    const dpi = parseFloat(prompt("Confirm DPI", "300"));
    const c = renderExport(px);
    if (!c) return;
    c.toBlob(blob => {
        const url = URL.createObjectURL(blob);
        const w = window.open("");
        w.document.write(
            `<style>@page{margin:0}body{margin:0}</style>` +
            `<img src="${url}" style="width:${c.width / dpi}in" onload="print()">`
        );
    });
}

async function renderLevels(px, all) {
    const orig = currentLevel;
    const indexes = all ? levels.map((_, i) => i) : [orig];
    const out = [];
    try {
        for (const i of indexes) {
            switchLevel(i);
            const c = renderExport(px);
            if (!c) continue;
            out.push({ name: levels[i].name, w: c.width, blob: await toBlob(c) });
        }
    } finally {
        switchLevel(orig);
    }
    return out;
}

async function exportPNG(all) {
    const s = askScale();
    if (!s) return;
    for (const item of await renderLevels(s.px, all)) {
        download(item.blob, `${item.name}.png`);
        await new Promise(r => setTimeout(r, 300));
    }
}

function askPrint() {
    const s = askScale();
    if (!s) return null;
    const paper = (prompt("Paper: letter or a4", "letter") || "").toLowerCase();
    const dims = { letter: [8.5, 11], a4: [8.27, 11.69] }[paper];
    if (!dims) return null;
    let [pw, ph] = dims;
    if (confirm("Landscape? OK = landscape, Cancel = portrait")) [pw, ph] = [ph, pw];
    return { ...s, pw, ph, margin: 0.25 };
}

async function renderPages(p) {
    const b = contentBounds();
    if (!b) return [];
    const pad = 0.5;
    const X0 = b.x0 - pad, Y0 = b.y0 - pad, X1 = b.x1 + pad, Y1 = b.y1 + pad;

    const tileIn = p.px / p.dpi;
    const perX = Math.max(1, Math.floor((p.pw - 2 * p.margin) / tileIn));
    const perY = Math.max(1, Math.floor((p.ph - 2 * p.margin) / tileIn));

    const pages = [];
    for (let ry = Y0; ry < Y1; ry += perY) {
        for (let rx = X0; rx < X1; rx += perX) {
            const c = renderRegion(rx, ry, Math.min(rx + perX, X1), Math.min(ry + perY, Y1), p.px);
            if (!c) return pages;
            pages.push({ w: c.width, blob: await toBlob(c) });
        }
    }
    return pages;
}

async function printLevels(all) {
    const p = askPrint();
    if (!p) return;
    const w = window.open("");
    if (!w) { alert("Allow popups to print."); return; }

    const orig = currentLevel;
    const indexes = all ? levels.map((_, i) => i) : [orig];
    const pages = [];
    try {
        for (const i of indexes) {
            switchLevel(i);
            pages.push(...await renderPages(p));
        }
    } finally {
        switchLevel(orig);
    }

    const imgs = pages.map(pg =>
        `<img src="${URL.createObjectURL(pg.blob)}" style="width:${pg.w / p.dpi}in">`
    ).join("");

    w.document.write(
        `<style>
            @page { size: ${p.pw}in ${p.ph}in; margin: ${p.margin}in; }
            body { margin: 0; }
            img { display: block; break-after: page; }
            img:last-child { break-after: auto; }
        </style>${imgs}` +
        `<script>addEventListener("load",()=>print())<\/script>`
    );
    w.document.close();
}

document.getElementById("exportLevelBtn").addEventListener("click", () => exportPNG(false));
document.getElementById("exportAllBtn").addEventListener("click", () => exportPNG(true));
document.getElementById("printLevelBtn").addEventListener("click", () => printLevels(false));
document.getElementById("printAllBtn").addEventListener("click", () => printLevels(true));

const showGridInput = document.getElementById("showGrid");
const showInsideGridInput = document.getElementById("showInsideGrid");
const mapWidthInput = document.getElementById("mapWidth");
const mapHeightInput = document.getElementById("mapHeight");
const mapStyleInput = document.getElementById("mapStyle");

const resetButton = document.getElementById("resetBtn");

const levelsDiv = document.getElementById("levels");
const objectsBox = document.getElementById("objectsBox");

const tools = {
    pencil: document.getElementById("pencilTool"),
    eraser: document.getElementById("eraserTool"),
    room: document.getElementById("roomTool"),
    hole: document.getElementById("holeTool"),
    line: document.getElementById("lineTool"),
    wall: document.getElementById("wallTool"),
    door: document.getElementById("doorTool"),
    remove: document.getElementById("removeTool"),
    object: document.getElementById("objectTool"),
    unobject: document.getElementById("unobjectTool"),
};

const wrap = document.getElementById("canvas-wrap");

let width = 0, height = 0;

var showGrid = true;
var showInsideGrid = true;

const legacyShowGrid = localStorage.getItem("showGrid") !== "false";
const legacyShowInsideGrid = localStorage.getItem("showInsideGrid") !== "false";

showGrid = legacyShowGrid;
showInsideGrid = legacyShowInsideGrid;
showGridInput.checked = showGrid;
showInsideGridInput.checked = showInsideGrid;

const savedZoom = localStorage.getItem("zoom");
let zoom = savedZoom ? JSON.parse(savedZoom) : 1;

showGridInput.addEventListener("change", () => {
    showGrid = showGridInput.checked;
    levels[currentLevel].showGrid = showGrid;
    scheduleSave();
});

showInsideGridInput.addEventListener("change", () => {
    showInsideGrid = showInsideGridInput.checked;
    levels[currentLevel].showInsideGrid = showInsideGrid;
    scheduleSave();
});

var tool = "pencil";

function updateActive() {
    for (const el of Object.values(tools)) {
        el.classList.remove("active");
    }
    tools[tool].classList.add("active");
}

updateActive();

var objectsList = new Map();

const OBJECTS_DEF = "./assets/objects/objects.json";

let selectedImage = null;

function updateImageSelection() {
    for (const [name, img] of objectsList) {
        img.classList.toggle("selected", name === selectedImage);
    }
}

(async () => {
    try {
        const res = await fetch(OBJECTS_DEF);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const defs = await res.json();

        for (const [name, path] of Object.entries(defs)) {
            const img = new Image();
            img.src = "./assets/objects/" + path;
            img.alt = name;
            img.title = name;
            img.className = "object-thumb";

            img.addEventListener("click", () => {
                selectedImage = name;
                updateImageSelection();
            });

            objectsList.set(name, img);
        }

        const groups = new Map();
        for (const name of Object.keys(defs)) {
            const slash = name.indexOf("/");
            const category = slash === -1 ? "Other" : name.slice(0, slash);
            if (!groups.has(category)) groups.set(category, []);
            groups.get(category).push(name);
        }

        for (const [category, names] of groups) {
            const d = document.createElement("details");
            d.open = false;

            const summary = document.createElement("summary");
            summary.textContent = category;

            const grid = document.createElement("div");
            grid.className = "object-grid";
            for (const name of names) grid.appendChild(objectsList.get(name));

            d.append(summary, grid);
            objectsBox.appendChild(d);
        }

        selectedImage = objectsList.keys().next().value ?? null;
        updateImageSelection();
    } catch (e) {
        console.error("Couldn't load objects", e);
    }
})();

for (const [name, el] of Object.entries(tools)) {
    el.addEventListener("click", () => {
        tool = name;
        updateActive();
    });
}

function resizeCanvas() {
    width = wrap.clientWidth;
    height = wrap.clientHeight;

    canvas.width = width;
    canvas.height = height;
}

new ResizeObserver(resizeCanvas).observe(wrap);
resizeCanvas();

const MAX_MAP = 1000;

function clampSize(v, fallback) {
    v = parseInt(v);
    if (isNaN(v)) return fallback;
    return Math.min(MAX_MAP, Math.max(1, v));
}

function makeMap(w, h) {
    const m = [];
    for (let y = 0; y < h; y++) m.push(new Array(w).fill(0));
    return m;
}

function rowsToMap(rows, w, h) {
    const m = makeMap(w, h);
    for (let y = 0; y < h; y++) {
        const row = rows[y] || "";
        for (let x = 0; x < w; x++) m[y][x] = row[x] === "1" ? 1 : 0;
    }
    return m;
}

function drawHandDrawnLine(ctx, x1, y1, x2, y2, jitter = 2, rand = Math.random, segments = 8, quad = true) {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x1, y1);

    for (let i = 1; i <= segments; i++) {
        const t = i / segments;

        let x = x1 + (x2 - x1) * t;
        let y = y1 + (y2 - y1) * t;

        if (i < segments) {
            x += (rand() - 0.5) * jitter * 2;
            y += (rand() - 0.5) * jitter * 2;
        }

        const cx = x - (x2 - x1) / (segments * 2) + (rand() - 0.5) * jitter;
        const cy = y - (y2 - y1) / (segments * 2) + (rand() - 0.5) * jitter;
        if (quad) {
            ctx.quadraticCurveTo(cx, cy, x, y);
        } else {
            ctx.lineTo(x, y);
        }
    }
    ctx.stroke();
}

function mulberry32(a) {
    return function () {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

function edgeSeed(t, x, y) {
    let h = t === "h" ? 1 : 2;
    h = Math.imul(h ^ (x + 1000), 0x9E3779B1);
    h = Math.imul(h ^ (y + 1000), 0x85EBCA6B);
    return h ^ (h >>> 15);
}

function drawEdge(type, t, x, y, color, thickness, size, ox = GRID_X_OFFSET, oy = GRID_Y_OFFSET) {
    if (type === "hand") {
        let x0, y0, x1, y1;
        if (t === "h") {
            x0 = Math.round(worldToScreenX(x + ox));
            x1 = Math.round(worldToScreenX(x + 1 + ox));
            y0 = y1 = Math.round(worldToScreenY(y + oy));
        } else {
            x0 = x1 = Math.round(worldToScreenX(x + ox));
            y0 = Math.round(worldToScreenY(y + oy));
            y1 = Math.round(worldToScreenY(y + 1 + oy));
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = thickness;
        drawHandDrawnLine(ctx, x0, y0, x1, y1, size * 0.02, mulberry32(edgeSeed(t, x, y)));
    } else if (type == "cave") {
        let x0, y0, x1, y1;
        if (t === "h") {
            x0 = Math.round(worldToScreenX(x + ox));
            x1 = Math.round(worldToScreenX(x + 1 + ox));
            y0 = y1 = Math.round(worldToScreenY(y + oy));
        } else {
            x0 = x1 = Math.round(worldToScreenX(x + ox));
            y0 = Math.round(worldToScreenY(y + oy));
            y1 = Math.round(worldToScreenY(y + 1 + oy));
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = thickness;
        drawHandDrawnLine(ctx, x0, y0, x1, y1, size * 0.16, mulberry32(edgeSeed(t, x, y)), 2, false);
    } else {
        ctx.fillStyle = color;
        fillEdge(t, x, y, thickness, ox, oy);
    }
}

const styles = {
    default: {
        name: "Default",
        fill: "#FFF",
        outside: "#888",
        wallType: "color",
        wall: "black",
        doorType: "color",
        door: "brown",
        wallSize: 5,
        doorSize: 5
    },
    handDrawn: {
        name: "Hand Drawn",
        fill: "#e7e7e7",
        outside: "#e7e7e7",
        wall: "black",
        door: "brown",
        wallType: "hand",
        doorType: "hand",
        wallSize: 5,
        doorSize: 5
    },
    cave: {
        name: "Cave",
        fill: "#5c5c5c",
        outside: "#313131",
        wallType: "cave",
        wall: "#000000",
        doorType: "color",
        door: "#462605",
        wallSize: 12,
        doorSize: 5,
    }
};

for (const [key, s] of Object.entries(styles)) {
    const d = document.createElement("option");
    d.value = key;
    d.innerText = s.name;
    mapStyleInput.appendChild(d);
}

var MAP_WIDTH = 100;
var MAP_HEIGHT = 100;
let map = makeMap(MAP_WIDTH, MAP_HEIGHT);
const edges = new Map();
const objects = new Map();

let GRID_X_OFFSET = -MAP_WIDTH / 2;
let GRID_Y_OFFSET = -MAP_HEIGHT / 2;

const camera = { x: 0, y: 0 };

try {
    const sc = JSON.parse(localStorage.getItem("camera"));
    if (sc && Number.isFinite(sc.x) && Number.isFinite(sc.y)) {
        camera.x = sc.x;
        camera.y = sc.y;
    }
} catch {}

let cameraTimer = null;
function saveCamera() {
    clearTimeout(cameraTimer);
    cameraTimer = setTimeout(() => {
        localStorage.setItem("camera", JSON.stringify({ x: camera.x, y: camera.y }));
    }, 300);
}

var makingSelection = false;
var selectionStart = { x: 0, y: 0 };
var selectionTo = { x: 0, y: 0 };

var makingLine = false;
var lineStart = { x: 0, y: 0 };
var lineTo = { x: 0, y: 0 };

let hoverEdge = null;
let previewIndex = null;
let saveTimer = null;

const BASE_TILE_SIZE = 40;

const GHOST_BELOW = "#ff7a00";
const GHOST_ABOVE = "#0a84ff";

var levels = [];
var currentLevel = 0;

function toggleLevelHidden(i) {
    levels[i].hidden = !levels[i].hidden;
    updateLevels();
    scheduleSave();
}

function objectAtCursor(e, erase) {
    const c = cellAt(e.clientX, e.clientY);
    if (!c) return;
    const key = `${c.x}:${c.y}`;
    if (erase) {
        if (objects.delete(key)) scheduleSave();
    } else if (selectedImage && objects.get(key) !== selectedImage) {
        objects.set(key, selectedImage);
        scheduleSave();
    }
}

function makeLevel(name, w, h, originX = -Math.floor(w / 2), originY = -Math.floor(h / 2), style = "handDrawn") {
    return {
        name,
        width: w,
        height: h,
        rows: new Array(h).fill("0".repeat(w)),
        edges: [],
        objects: [],
        originX,
        originY,
        style,
        hidden: false,
        showGrid: legacyShowGrid,
        showInsideGrid: legacyShowInsideGrid
    };
}

function sanitizeLevel(l, fallbackName) {
    if (!l || typeof l !== "object") return null;

    const w = clampSize(l.width, 0);
    const h = clampSize(l.height, 0);
    if (!w || !h) return null;

    let rows;
    if (Array.isArray(l.rows)) {
        rows = l.rows;
    } else if (Array.isArray(l.map)) {
        rows = l.map.map(r => Array.isArray(r) ? r.map(c => (c ? 1 : 0)).join("") : "");
    } else {
        return null;
    }

    const fixedRows = [];
    for (let y = 0; y < h; y++) {
        const r = typeof rows[y] === "string" ? rows[y] : "";
        fixedRows.push(r.slice(0, w).padEnd(w, "0"));
    }

    const okStates = ["wall", "door", "none"];
    const fixedEdges = Array.isArray(l.edges)
        ? l.edges.filter(p => Array.isArray(p) && typeof p[0] === "string" && okStates.includes(p[1]))
        : [];
    const fixedObjects = Array.isArray(l.objects)
        ? l.objects.filter(p => Array.isArray(p) && typeof p[0] === "string")
        : [];

    const defaultStyle = styles[localStorage.selectedStyle] ? localStorage.selectedStyle : "handDrawn";

    return {
        name: typeof l.name === "string" && l.name.trim() ? l.name.trim() : fallbackName,
        width: w,
        height: h,
        rows: fixedRows,
        edges: fixedEdges,
        objects: fixedObjects,
        originX: Number.isFinite(l.originX)
            ? Math.round(l.originX)
            : -Math.floor(w / 2) + (Number.isFinite(l.offsetX) ? Math.round(l.offsetX) : 0),
        originY: Number.isFinite(l.originY)
            ? Math.round(l.originY)
            : -Math.floor(h / 2) + (Number.isFinite(l.offsetY) ? Math.round(l.offsetY) : 0),
        style: styles[l.style] ? l.style : defaultStyle,
        hidden: l.hidden === true,
        showGrid: typeof l.showGrid === "boolean" ? l.showGrid : legacyShowGrid,
        showInsideGrid: typeof l.showInsideGrid === "boolean" ? l.showInsideGrid : legacyShowInsideGrid
    };
}

function loadStoredLevels() {
    try {
        const raw = localStorage.getItem("levels");
        if (raw) {
            const data = JSON.parse(raw);
            if (Array.isArray(data)) {
                const out = data.map((l, i) => sanitizeLevel(l, `Level ${i + 1}`)).filter(Boolean);
                if (out.length) return out;
            }
        }

        const old = localStorage.getItem("map");
        if (old) {
            const one = sanitizeLevel(JSON.parse(old), "Main");
            if (one) return [one];
        }
    } catch (e) {
        console.warn("Couldn't read stored levels", e);
    }
    return [];
}

function currentToLevel() {
    const l = levels[currentLevel];
    if (!l) return;
    l.width = MAP_WIDTH;
    l.height = MAP_HEIGHT;
    l.originX = GRID_X_OFFSET;
    l.objects = [...objects];
    l.originY = GRID_Y_OFFSET;
    l.rows = map.map(r => r.join(""));
    l.edges = [...edges];
    l.showGrid = showGrid;
    l.showInsideGrid = showInsideGrid;
}

function levelToCurrent(l) {
    MAP_WIDTH = l.width;
    MAP_HEIGHT = l.height;
    map = rowsToMap(l.rows, l.width, l.height);

    edges.clear();
    for (const [k, v] of l.edges) edges.set(k, v);

    objects.clear();
    for (const [k, v] of l.objects) objects.set(k, v);

    GRID_X_OFFSET = l.originX;
    for (const [k, v] of l.objects) objects.set(k, v);
    GRID_Y_OFFSET = l.originY;
    mapStyleInput.value = l.style;

    mapWidthInput.value = MAP_WIDTH;
    mapHeightInput.value = MAP_HEIGHT;

    showGrid = l.showGrid;
    showInsideGrid = l.showInsideGrid;
    showGridInput.checked = showGrid;
    showInsideGridInput.checked = showInsideGrid;

    makingSelection = false;
    makingLine = false;
    hoverEdge = null;
}

function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    try {
        currentToLevel();
        localStorage.setItem("levels", JSON.stringify(levels));
        localStorage.setItem("currentLevel", String(currentLevel));
    } catch (e) {
        console.warn("Autosave failed (storage full?)", e);
    }
}

function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 300);
}

window.addEventListener("pagehide", () => { if (saveTimer) saveNow(); });

function switchLevel(i) {
    if (i === currentLevel || !levels[i]) return;
    saveNow();
    currentLevel = i;
    levelToCurrent(levels[i]);
    updateLevels();
    saveNow();
}
function addLevel() {
    saveNow();
    const l = makeLevel(`Level ${levels.length + 1}`, MAP_WIDTH, MAP_HEIGHT,
                    GRID_X_OFFSET, GRID_Y_OFFSET, levels[currentLevel].style);
    l.showGrid = showGrid;
    l.showInsideGrid = showInsideGrid;
    levels.push(l);
    currentLevel = levels.length - 1;
    levelToCurrent(l);
    updateLevels();
    saveNow();
}

function deleteLevel(i) {
    if (levels.length <= 1) return;
    if (!confirm(`Delete "${levels[i].name}"?`)) return;

    currentToLevel();
    levels.splice(i, 1);
    if (i < currentLevel) currentLevel--;
    else if (i === currentLevel) currentLevel = Math.min(i, levels.length - 1);

    levelToCurrent(levels[currentLevel]);
    updateLevels();
    saveNow();
}

function renameLevel(i) {
    const name = prompt("Level name", levels[i].name);
    if (name === null || !name.trim()) return;
    levels[i].name = name.trim();
    updateLevels();
    scheduleSave();
}

function updateLevels() {
    previewIndex = null;
    levelsDiv.innerHTML = "";

    levels.forEach((lvl, i) => {
        const row = document.createElement("div");
        row.className = "level" + (i === currentLevel ? " active" : "");
        row.addEventListener("click", () => switchLevel(i));
        row.dataset.index = i;

        if (i === currentLevel - 1) row.style.borderLeft = `4px solid ${GHOST_BELOW}`;
        if (i === currentLevel + 1) row.style.borderLeft = `4px solid ${GHOST_ABOVE}`;

        const name = document.createElement("span");
        name.className = "level-name";
        name.textContent = lvl.name;
        name.title = "Double-click to rename";
        name.addEventListener("dblclick", (e) => {
            e.stopPropagation();
            renameLevel(i);
        });
        row.appendChild(name);

        const del = document.createElement("button");
        del.type = "button";
        del.title = "Delete level";
        del.setAttribute("aria-label", `Delete ${lvl.name}`);
        del.disabled = levels.length <= 1;

        const icon = document.createElement("img");
        icon.src = "./assets/x.png";
        icon.alt = "";
        icon.width = 16;
        del.appendChild(icon);

        const showHide = document.createElement("button");
        showHide.type = "button";
        showHide.title = "Show/Hide level";
        showHide.setAttribute("aria-label", `Show/Hide ${lvl.name}`);

        showHide.addEventListener("click", (e) => {
            e.stopPropagation();
            toggleLevelHidden(i);
        });

        const sHIcon = document.createElement("img");
        sHIcon.src = lvl.hidden ? "./assets/hide-eye.png" : "./assets/eye.png";
        sHIcon.alt = "";
        sHIcon.width = 16;

        showHide.appendChild(sHIcon);

        del.addEventListener("click", (e) => {
            e.stopPropagation();
            deleteLevel(i);
        });
        row.appendChild(showHide);
        row.appendChild(del);

        row.classList.toggle("hidden-level", lvl.hidden);

        levelsDiv.appendChild(row);
    });

    const add = document.createElement("button");
    add.className = "add-level";
    add.textContent = "+ Add Level";
    add.addEventListener("click", addLevel);
    levelsDiv.appendChild(add);
}

levels = loadStoredLevels();
if (!levels.length) {
    levels.push(makeLevel(
        "Main",
        clampSize(mapWidthInput.value, 100),
        clampSize(mapHeightInput.value, 100)
    ));
}
currentLevel = Math.min(
    levels.length - 1,
    Math.max(0, parseInt(localStorage.getItem("currentLevel")) || 0)
);
levelToCurrent(levels[currentLevel]);
updateLevels();

levelsDiv.addEventListener("mouseover", (e) => {
    const row = e.target.closest(".level");
    if (row) {
        const i = Number(row.dataset.index);
        previewIndex = i === currentLevel ? null : i;
    } else if (e.target !== levelsDiv) {
        previewIndex = null;
    }
});

levelsDiv.addEventListener("mouseleave", () => { previewIndex = null; });

mapStyleInput.addEventListener("change", () => {
    levels[currentLevel].style = mapStyleInput.value;
    localStorage.selectedStyle = mapStyleInput.value;
    scheduleSave();
});

resetButton.addEventListener("click", () => {
    if (confirm("Reset this level?")) {
        edges.clear();
        objects.clear();
        map = makeMap(MAP_WIDTH, MAP_HEIGHT);
        scheduleSave();
    }
});

function defaultEdge(t, x, y) {
    const a = t === "h" ? isFilled(x, y - 1) : isFilled(x - 1, y);
    const b = isFilled(x, y);
    return !!a !== !!b ? "wall" : "none";
}

function edgeState(t, x, y) {
    return edges.get(`${t}:${x}:${y}`) ?? defaultEdge(t, x, y);
}

function setEdge(e, state) {
    const key = `${e.t}:${e.x}:${e.y}`;
    if (state === defaultEdge(e.t, e.x, e.y)) edges.delete(key);
    else edges.set(key, state);
    scheduleSave();
}

function setObject(e, state) {
    const key = `${e.t}:${e.x}:${e.y}`;
    objects.set(key, state);
    scheduleSave();
}

function edgeAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const w = screenToWorld(clientX - rect.left, clientY - rect.top);
    const gx = w.x - GRID_X_OFFSET;
    const gy = w.y - GRID_Y_OFFSET;

    const distV = Math.abs(gx - Math.round(gx));
    const distH = Math.abs(gy - Math.round(gy));

    let e;
    if (distV < distH) e = { t: "v", x: Math.round(gx), y: Math.floor(gy) };
    else               e = { t: "h", x: Math.floor(gx), y: Math.round(gy) };

    if (e.t === "v" && (e.x < 0 || e.x > MAP_WIDTH  || e.y < 0 || e.y >= MAP_HEIGHT)) return null;
    if (e.t === "h" && (e.x < 0 || e.x >= MAP_WIDTH || e.y < 0 || e.y > MAP_HEIGHT))  return null;
    return e;
}

function wallAt(e) {
    const edge = edgeAt(e.clientX, e.clientY);
    if (!edge) return;
    if (e.ctrlKey) {
        edges.delete(`${edge.t}:${edge.x}:${edge.y}`);
        scheduleSave();
    } else {
        setEdge(edge, "wall");
    }
}

function doorAt(e) {
    const edge = edgeAt(e.clientX, e.clientY);
    if (!edge) return;
    if (e.ctrlKey) {
        edges.delete(`${edge.t}:${edge.x}:${edge.y}`);
        scheduleSave();
    } else {
        setEdge(edge, "door");
    }
}

function removeAt(e) {
    const edge = edgeAt(e.clientX, e.clientY);
    if (!edge) return;
    setEdge(edge, "none");
}

canvas.addEventListener("mouseleave", () => { hoverEdge = null; });

function shiftEdges(dx, dy, newW, newH) {
    const next = [];
    for (const [key, state] of edges) {
        const [t, xs, ys] = key.split(":");
        const x = +xs + dx, y = +ys + dy;
        const ok = t === "v"
            ? x >= 0 && x <= newW && y >= 0 && y < newH
            : x >= 0 && x < newW && y >= 0 && y <= newH;
        if (ok) next.push([`${t}:${x}:${y}`, state]);
    }
    edges.clear();
    for (const [k, v] of next) edges.set(k, v);
}

function resizeMap(newW, newH) {
    const dx = Math.floor((newW - MAP_WIDTH) / 2);
    const dy = Math.floor((newH - MAP_HEIGHT) / 2);
    shiftEdges(dx, dy, newW, newH);
    const next = makeMap(newW, newH);

    for (let y = 0; y < MAP_HEIGHT; y++) {
        for (let x = 0; x < MAP_WIDTH; x++) {
            const nx = x + dx, ny = y + dy;
            if (nx >= 0 && nx < newW && ny >= 0 && ny < newH) {
                next[ny][nx] = map[y][x];
            }
        }
    }

    map = next;
    MAP_WIDTH = newW;
    MAP_HEIGHT = newH;
    GRID_X_OFFSET -= dx;
    GRID_Y_OFFSET -= dy;
    makingSelection = false;
    makingLine = false;
    scheduleSave();
}

function onSizeInput() {
    const w = clampSize(mapWidthInput.value, MAP_WIDTH);
    const h = clampSize(mapHeightInput.value, MAP_HEIGHT);

    if (w !== MAP_WIDTH || h !== MAP_HEIGHT) {
        const shrinking = w < MAP_WIDTH || h < MAP_HEIGHT;
        if (shrinking && !confirm(`Resize to ${w}x${h}?`)) {
            mapWidthInput.value = MAP_WIDTH;
            mapHeightInput.value = MAP_HEIGHT;
            return;
        }
        resizeMap(w, h);
    }

    mapWidthInput.value = MAP_WIDTH;
    mapHeightInput.value = MAP_HEIGHT;
}

mapWidthInput.addEventListener("change", onSizeInput);
mapHeightInput.addEventListener("change", onSizeInput);

function saveMap() {
    currentToLevel();
    const data = JSON.stringify({
        version: 2,
        current: currentLevel,
        levels: levels
    });
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "levels.json";
    a.click();
    URL.revokeObjectURL(url);
}

const mipCache = new Map();

function getMips(name, img) {
    let mips = mipCache.get(name);
    if (mips) return mips;

    mips = [img];
    let w = img.naturalWidth, h = img.naturalHeight;
    let src = img;

    while (w > 16 && h > 16) {
        w = Math.max(1, w >> 1);
        h = Math.max(1, h >> 1);
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const cctx = c.getContext("2d");
        cctx.imageSmoothingEnabled = true;
        cctx.imageSmoothingQuality = "high";
        cctx.drawImage(src, 0, 0, w, h);
        mips.push(c);
        src = c;
    }

    mipCache.set(name, mips);
    return mips;
}

function pickMip(mips, targetW) {
    let best = mips[0];
    for (const m of mips) {
        const mw = m.naturalWidth ?? m.width;
        if (mw >= targetW) best = m;
        else break;
    }
    return best;
}

function loadMap(file) {
    const reader = new FileReader();
    reader.onload = () => {
        try {
            const data = JSON.parse(reader.result);

            let incoming = [];
            if (Array.isArray(data.levels)) {
                incoming = data.levels.map((l, i) => sanitizeLevel(l, `Level ${i + 1}`)).filter(Boolean);
            } else {
                const one = sanitizeLevel(data, "Main");
                if (one) incoming = [one];
            }
            if (!incoming.length) throw new Error("bad file");

            if (!confirm(`Replace all levels with the ${incoming.length} from this file?`)) return;

            levels = incoming;
            currentLevel = Math.min(levels.length - 1, Math.max(0, parseInt(data.current) || 0));
            levelToCurrent(levels[currentLevel]);
            updateLevels();
            saveNow();
        } catch (err) {
            alert("Couldn't load that file.");
        }
    };
    reader.readAsText(file);
}

document.getElementById("saveBtn").addEventListener("click", saveMap);

const loadFileInput = document.getElementById("loadFile");
document.getElementById("loadBtn").addEventListener("click", () => loadFileInput.click());
loadFileInput.addEventListener("change", () => {
    if (loadFileInput.files[0]) loadMap(loadFileInput.files[0]);
    loadFileInput.value = "";
});

function worldToScreenX(wx) { return (wx - camera.x) * BASE_TILE_SIZE * zoom + width / 2; }
function worldToScreenY(wy) { return (wy - camera.y) * BASE_TILE_SIZE * zoom + height / 2; }

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 10;

function screenToWorld(sx, sy) {
    const size = BASE_TILE_SIZE * zoom;
    return {
        x: (sx - width / 2) / size + camera.x,
        y: (sy - height / 2) / size + camera.y
    };
}

canvas.addEventListener("wheel", (e) => {
    e.preventDefault();

    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    const before = screenToWorld(sx, sy);

    let delta = e.deltaY;
    if (e.deltaMode === 1) delta *= 16;
    zoom *= Math.exp(-delta * 0.001);
    zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
    localStorage.setItem("zoom", JSON.stringify(zoom));

    const size = BASE_TILE_SIZE * zoom;
    camera.x = before.x - (sx - width / 2) / size;
    camera.y = before.y - (sy - height / 2) / size;
    saveCamera();
}, { passive: false });

let dragging = false;
let dragButton = -1;
let start = { x: 0, y: 0 };
let startCamera = { x: 0, y: 0 };

canvas.addEventListener("contextmenu", (e) => e.preventDefault());

var down = false;

function paintAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const w = screenToWorld(clientX - rect.left, clientY - rect.top);
    const x = Math.floor(w.x - GRID_X_OFFSET);
    const y = Math.floor(w.y - GRID_Y_OFFSET);
    if (x < 0 || x >= MAP_WIDTH || y < 0 || y >= MAP_HEIGHT) return;
    map[y][x] = 1;
    scheduleSave();
}

function clearAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const w = screenToWorld(clientX - rect.left, clientY - rect.top);
    const x = Math.floor(w.x - GRID_X_OFFSET);
    const y = Math.floor(w.y - GRID_Y_OFFSET);
    if (x < 0 || x >= MAP_WIDTH || y < 0 || y >= MAP_HEIGHT) return;
    map[y][x] = 0;
    scheduleSave();
}

function cellAt(clientX, clientY, clamp = false) {
    const rect = canvas.getBoundingClientRect();
    const w = screenToWorld(clientX - rect.left, clientY - rect.top);
    let x = Math.floor(w.x - GRID_X_OFFSET);
    let y = Math.floor(w.y - GRID_Y_OFFSET);
    if (clamp) {
        x = Math.min(MAP_WIDTH - 1, Math.max(0, x));
        y = Math.min(MAP_HEIGHT - 1, Math.max(0, y));
    } else if (x < 0 || x >= MAP_WIDTH || y < 0 || y >= MAP_HEIGHT) {
        return null;
    }
    return { x, y };
}

canvas.addEventListener("mousedown", (e) => {
    const wantsPan = e.button === 2 || (e.button === 0 && e.shiftKey);

    if (wantsPan) {
        if (dragging) return;
        dragging = true;
        dragButton = e.button;
        start = { x: e.clientX, y: e.clientY };
        startCamera = { x: camera.x, y: camera.y };
    } else if (e.button === 0) {
        down = true;
        if (tool == "pencil") {
            if (e.ctrlKey) {
                clearAt(e.clientX, e.clientY);
            } else {
                paintAt(e.clientX, e.clientY);
            }
        } else if (tool == "eraser") {
            if (e.ctrlKey) {
                paintAt(e.clientX, e.clientY);
            } else {
                clearAt(e.clientX, e.clientY);
            }
        } else if (tool == "room" || tool == "hole") {
            const c = cellAt(e.clientX, e.clientY);
            if (!c) return;
            selectionStart = c;
            selectionTo = c;
            makingSelection = true;
        } else if (tool == "line") {
            const c = cellAt(e.clientX, e.clientY);
            if (!c) return;
            lineStart = c;
            lineTo = c;
            makingLine = true;
        } else if (tool == "wall") {
            wallAt(e);
        } else if (tool == "remove") {
            removeAt(e);
        } else if (tool == "door") {
            doorAt(e);
        } else if (tool == "object") {
            objectAtCursor(e, e.ctrlKey);
        } else if (tool == "unobject") {
            objectAtCursor(e, true);
        }
    }
});

function findCoordsInLine(x0, y0, x1, y1) {
    const points = [];

    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;

    while (true) {
        points.push({ x: x0, y: y0 });
        if (x0 === x1 && y0 === y1) break;

        const e2 = 2 * err;
        if (e2 > -dy) { err -= dy; x0 += sx; }
        if (e2 < dx)  { err += dx; y0 += sy; }
    }

    return points;
}

window.addEventListener("mouseup", (e) => {
    hoverEdge = ((tool == "wall" || tool == "door" || tool == "remove") && e.target === canvas && !dragging) ? edgeAt(e.clientX, e.clientY) : null;
    const ctrl = e.button === 0 && e.ctrlKey;
    const deleting = tool == "hole" ? !ctrl : ctrl;
    if (dragging && e.button === dragButton) {
        dragging = false;
        dragButton = -1;
    }
    if (e.button === 0) {
        if (makingSelection) {
            const x0 = Math.min(selectionStart.x, selectionTo.x);
            const x1 = Math.max(selectionStart.x, selectionTo.x);
            const y0 = Math.min(selectionStart.y, selectionTo.y);
            const y1 = Math.max(selectionStart.y, selectionTo.y);
            for (let y = y0; y <= y1; y++)
                for (let x = x0; x <= x1; x++)
                    map[y][x] = deleting ? 0 : 1;
            scheduleSave();
            makingSelection = false;
        } else if (makingLine) {
            for (const p of findCoordsInLine(lineStart.x, lineStart.y, lineTo.x, lineTo.y)) {
                map[p.y][p.x] = deleting ? 0 : 1;
            }
            scheduleSave();
            makingLine = false;
        }
        down = false;
    }
});

window.addEventListener("mousemove", (e) => {
    hoverEdge = ((tool == "wall" || tool == "door" || tool == "remove") && e.target === canvas && !dragging) ? edgeAt(e.clientX, e.clientY) : null;
    if (dragging) {
        const size = BASE_TILE_SIZE * zoom;
        camera.x = startCamera.x - (e.clientX - start.x) / size;
        camera.y = startCamera.y - (e.clientY - start.y) / size;
        saveCamera();
    } else if (down) {
        if (tool == "pencil") {
            if (e.ctrlKey) {
                clearAt(e.clientX, e.clientY);
            } else {
                paintAt(e.clientX, e.clientY);
            }
        } else if (tool == "eraser") {
            if (e.ctrlKey) {
                paintAt(e.clientX, e.clientY);
            } else {
                clearAt(e.clientX, e.clientY);
            }
        } else if ((tool == "room" || tool == "hole") && makingSelection) {
            selectionTo = cellAt(e.clientX, e.clientY, true);
        } else if (tool == "line" && makingLine) {
            lineTo = cellAt(e.clientX, e.clientY, true);
        } else if (tool == "wall") {
            wallAt(e);
        } else if (tool == "remove") {
            removeAt(e);
        } else if (tool == "door") {
            doorAt(e);
        } else if (tool == "object") {
            objectAtCursor(e, e.ctrlKey);
        } else if (tool == "unobject") {
            objectAtCursor(e, true);
        }
    }
});

window.addEventListener("blur", () => {
    dragging = false;
    dragButton = -1;
    down = false;
});

function isFilled(x, y) {
    return x >= 0 && x < MAP_WIDTH && y >= 0 && y < MAP_HEIGHT && map[y][x];
}


function fillEdge(t, x, y, b, ox = GRID_X_OFFSET, oy = GRID_Y_OFFSET) {
    const half = Math.floor(b / 2);
    if (t === "h") {
        const x0 = Math.round(worldToScreenX(x + ox));
        const x1 = Math.round(worldToScreenX(x + 1 + ox));
        const sy = Math.round(worldToScreenY(y + oy));
        ctx.fillRect(x0 - half, sy - half, x1 - x0 + b, b);
    } else {
        const sx = Math.round(worldToScreenX(x + ox));
        const y0 = Math.round(worldToScreenY(y + oy));
        const y1 = Math.round(worldToScreenY(y + 1 + oy));
        ctx.fillRect(sx - half, y0 - half, b, y1 - y0 + b);
    }
}

const GHOST_ALPHA = 0.4;
const GHOST_FILL = "rgba(0, 100, 255, 0.10)";

const ghostCache = new WeakMap();
function ghostEdges(lvl) {
    let c = ghostCache.get(lvl);
    if (!c || c.rows !== lvl.rows || c.list !== lvl.edges) {
        c = { rows: lvl.rows, list: lvl.edges, map: new Map(lvl.edges) };
        ghostCache.set(lvl, c);
    }
    return c.map;
}

function drawGhostLevel(lvl, color, view) {
    const ox = lvl.originX;
    const oy = lvl.originY;
    const ge = ghostEdges(lvl);
    const filled = (x, y) =>
        x >= 0 && x < lvl.width && y >= 0 && y < lvl.height && lvl.rows[y][x] === "1";

    const x0 = Math.max(0, Math.floor(view.left - ox) - 1);
    const x1 = Math.min(lvl.width, Math.ceil(view.right - ox) + 1);
    const y0 = Math.max(0, Math.floor(view.top - oy) - 1);
    const y1 = Math.min(lvl.height, Math.ceil(view.bottom - oy) + 1);

    const walls = new Path2D();
    const doors = new Path2D();

    const add = (path, t, x, y) => {
        const sx = worldToScreenX(x + ox);
        const sy = worldToScreenY(y + oy);
        path.moveTo(sx, sy);
        if (t === "h") path.lineTo(worldToScreenX(x + 1 + ox), sy);
        else           path.lineTo(sx, worldToScreenY(y + 1 + oy));
    };

    const auto = (t, x, y) => {
        if (!ge.has(`${t}:${x}:${y}`)) add(walls, t, x, y);
    };
    for (let j = y0; j < y1; j++) {
        for (let i = x0; i < x1; i++) {
            if (!filled(i, j)) continue;
            if (!filled(i - 1, j)) auto("v", i, j);
            if (!filled(i + 1, j)) auto("v", i + 1, j);
            if (!filled(i, j - 1)) auto("h", i, j);
            if (!filled(i, j + 1)) auto("h", i, j + 1);
        }
    }

    for (const [key, state] of ge) {
        if (state !== "wall" && state !== "door") continue;
        const [t, xs, ys] = key.split(":");
        const x = +xs, y = +ys;
        if (x < x0 - 1 || x > x1 + 1 || y < y0 - 1 || y > y1 + 1) continue;
        add(state === "door" ? doors : walls, t, x, y);
    }

    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.stroke(walls);

    ctx.setLineDash([3, 4]);
    ctx.stroke(doors);
    ctx.restore();
}

function levelView(i) {
    if (i === currentLevel) {
        return {
            w: MAP_WIDTH, h: MAP_HEIGHT,
            ox: GRID_X_OFFSET, oy: GRID_Y_OFFSET,
            filled: (x, y) => x >= 0 && x < MAP_WIDTH && y >= 0 && y < MAP_HEIGHT && map[y][x] === 1,
            edges,
            style: styles[levels[i].style],
            showGrid, showInsideGrid,
            objects,
        };
    }
    const l = levels[i];
    return {
        w: l.width, h: l.height,
        ox: l.originX, oy: l.originY,
        filled: (x, y) => x >= 0 && x < l.width && y >= 0 && y < l.height && l.rows[y][x] === "1",
        edges: ghostEdges(l),
        style: styles[l.style],
        showGrid: l.showGrid, showInsideGrid: l.showInsideGrid,
        objects: new Map(l.objects),
    };
}

function drawGrid() {
    const previewing = previewIndex !== null && previewIndex !== currentLevel && levels[previewIndex];
    const v = levelView(previewing ? previewIndex : currentLevel);
    const { ox, oy, style } = v;

    const size = BASE_TILE_SIZE * zoom;

    const left   = camera.x - width  / (2 * size);
    const right  = camera.x + width  / (2 * size);
    const top    = camera.y - height / (2 * size);
    const bottom = camera.y + height / (2 * size);

    const minX = Math.max(0, Math.floor(left   - ox));
    const maxX = Math.min(v.w, Math.ceil(right  - ox));
    const minY = Math.max(0, Math.floor(top    - oy));
    const maxY = Math.min(v.h, Math.ceil(bottom - oy));

    const screenLeft   = worldToScreenX(minX + ox);
    const screenRight  = worldToScreenX(maxX + ox);
    const screenTop    = worldToScreenY(minY + oy);
    const screenBottom = worldToScreenY(maxY + oy);

    const fx0 = Math.max(0, minX - 1), fx1 = Math.min(v.w, maxX + 1);
    const fy0 = Math.max(0, minY - 1), fy1 = Math.min(v.h, maxY + 1);

    const wallB = Math.max(1, Math.round(size * (style.wallSize / BASE_TILE_SIZE)));
    const doorB = Math.max(1, Math.round(size * (style.doorSize / BASE_TILE_SIZE)));

    ctx.fillStyle = style.outside || "#888";
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = style.fill;
    for (let j = minY; j < maxY; j++) {
        for (let i = minX; i < maxX; i++) {
            if (!v.filled(i, j)) continue;
            const x0 = Math.round(worldToScreenX(i + ox));
            const y0 = Math.round(worldToScreenY(j + oy));
            const x1 = Math.round(worldToScreenX(i + 1 + ox));
            const y1 = Math.round(worldToScreenY(j + 1 + oy));
            ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        }
    }

    for (const [key, name] of v.objects) {
        const img = objectsList.get(name);
        if (!img || !img.complete) continue;
        const [xs, ys] = key.split(":");
        const x0 = Math.round(worldToScreenX(+xs + ox));
        const y0 = Math.round(worldToScreenY(+ys + oy));
        const x1 = Math.round(worldToScreenX(+xs + 1 + ox));
        const y1 = Math.round(worldToScreenY(+ys + 1 + oy));
        if (x1 < 0 || y1 < 0 || x0 > width || y0 > height) continue;
        const tw = x1 - x0, th = y1 - y0;
        const s = Math.min(tw / img.naturalWidth, th / img.naturalHeight);
        const w = img.naturalWidth * s, h = img.naturalHeight * s;

        const nw = img.naturalWidth, nh = img.naturalHeight;
        if (!nw || !nh) continue;

        let dx = x0, dy = y0, dw = tw, dh = th;

        if (Math.abs(nw / nh - 1) > 0.02) {
            const s = Math.min(tw / nw, th / nh);
            dw = Math.round(nw * s);
            dh = Math.round(nh * s);
            dx = x0 + Math.round((tw - dw) / 2);
            dy = y0 + Math.round((th - dh) / 2);
        }

        const mip = pickMip(getMips(name, img), dw);
        ctx.drawImage(mip, dx, dy, dw, dh);
    }

    if (v.showInsideGrid && !v.showGrid) {
        ctx.strokeStyle = "#ccc";
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let j = minY; j < maxY; j++) {
            for (let i = minX; i < maxX; i++) {
                if (!v.filled(i, j)) continue;
                const x0 = Math.round(worldToScreenX(i + ox)) + 0.5;
                const x1 = Math.round(worldToScreenX(i + 1 + ox)) + 0.5;
                const y0 = Math.round(worldToScreenY(j + oy)) + 0.5;
                const y1 = Math.round(worldToScreenY(j + 1 + oy)) + 0.5;
                if (v.filled(i - 1, j) && !v.edges.has(`v:${i}:${j}`)) {
                    ctx.moveTo(x0, y0); ctx.lineTo(x0, y1);
                }
                if (v.filled(i, j - 1) && !v.edges.has(`h:${i}:${j}`)) {
                    ctx.moveTo(x0, y0); ctx.lineTo(x1, y0);
                }
            }
        }
        ctx.stroke();
    }

    const inRange = (x, y) => !(x < fx0 - 1 || x > fx1 + 1 || y < fy0 - 1 || y > fy1 + 1);

    for (const [key, state] of v.edges) {
        if (state !== "door") continue;
        const [t, xs, ys] = key.split(":");
        const x = +xs, y = +ys;
        if (!inRange(x, y)) continue;
        drawEdge(style.doorType, t, x, y, style.door, doorB, size, ox, oy);
    }

    const auto = (t, x, y) => {
        if (!v.edges.has(`${t}:${x}:${y}`)) {
            drawEdge(style.wallType, t, x, y, style.wall, wallB, size, ox, oy);
        }
    };
    for (let j = fy0; j < fy1; j++) {
        for (let i = fx0; i < fx1; i++) {
            if (!v.filled(i, j)) continue;
            if (!v.filled(i - 1, j)) auto("v", i,     j);
            if (!v.filled(i + 1, j)) auto("v", i + 1, j);
            if (!v.filled(i, j - 1)) auto("h", i, j);
            if (!v.filled(i, j + 1)) auto("h", i, j + 1);
        }
    }

    for (const [key, state] of v.edges) {
        if (state !== "wall") continue;
        const [t, xs, ys] = key.split(":");
        const x = +xs, y = +ys;
        if (!inRange(x, y)) continue;
        drawEdge(style.wallType, t, x, y, style.wall, wallB, size, ox, oy);
    }

    if (previewing) {
        ctx.font = "14px Arial";
        const label = `Preview: ${levels[previewIndex].name}`;
        const w = ctx.measureText(label).width + 16;
        ctx.fillStyle = "rgba(0, 0, 0, 0.65)";
        ctx.fillRect(10, 10, w, 26);
        ctx.fillStyle = "#fff";
        ctx.fillText(label, 18, 28);
    } else if (!exporting) {
        const view = { left, right, top, bottom };
        for (const d of [-1, 1]) {
            const lvl = levels[currentLevel + d];
            if (!lvl || lvl.hidden) continue;
            drawGhostLevel(lvl, d < 0 ? GHOST_BELOW : GHOST_ABOVE, view);
        }

        if (hoverEdge) {
            ctx.fillStyle = "rgba(0, 100, 255, 0.5)";
            fillEdge(hoverEdge.t, hoverEdge.x, hoverEdge.y, wallB);
        }

        if (makingSelection) {
            const selMinX = Math.min(selectionStart.x, selectionTo.x);
            const selMaxX = Math.max(selectionStart.x, selectionTo.x) + 1;
            const selMinY = Math.min(selectionStart.y, selectionTo.y);
            const selMaxY = Math.max(selectionStart.y, selectionTo.y) + 1;

            const sx0 = Math.round(worldToScreenX(selMinX + ox));
            const sx1 = Math.round(worldToScreenX(selMaxX + ox));
            const sy0 = Math.round(worldToScreenY(selMinY + oy));
            const sy1 = Math.round(worldToScreenY(selMaxY + oy));

            ctx.fillStyle = "rgba(0, 100, 255, 0.35)";
            ctx.fillRect(sx0, sy0, sx1 - sx0, sy1 - sy0);
        } else if (makingLine) {
            ctx.fillStyle = "rgba(0, 100, 255, 0.35)";
            for (const p of findCoordsInLine(lineStart.x, lineStart.y, lineTo.x, lineTo.y)) {
                const x0 = Math.round(worldToScreenX(p.x + ox));
                const y0 = Math.round(worldToScreenY(p.y + oy));
                const x1 = Math.round(worldToScreenX(p.x + 1 + ox));
                const y1 = Math.round(worldToScreenY(p.y + 1 + oy));
                ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
            }
        }
    }

    if (v.showGrid) {
        ctx.strokeStyle = "#ccc";
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = minX; i <= maxX; i++) {
            const sx = Math.round(worldToScreenX(i + ox)) + 0.5;
            ctx.moveTo(sx, screenTop);
            ctx.lineTo(sx, screenBottom);
        }
        for (let j = minY; j <= maxY; j++) {
            const sy = Math.round(worldToScreenY(j + oy)) + 0.5;
            ctx.moveTo(screenLeft, sy);
            ctx.lineTo(screenRight, sy);
        }
        ctx.stroke();
    }
}

function render() {
    requestAnimationFrame(render);
    ctx.clearRect(0, 0, width, height);
    drawGrid();
}

requestAnimationFrame(render);