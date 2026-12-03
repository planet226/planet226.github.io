/* =========================================================
   STEP 1: PASTE YOUR SUPABASE VALUES HERE
   (Supabase > Project Settings > API)
   ========================================================= */
const SUPABASE_URL = "https://gvkiawsqrqufknzxobek.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_70KWiEuHpuIjM5cOlJcXzA_EkbE8_pY";
/* ========================================================= */

let sb = null;
let setupError = "";
try {
  sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
} catch (e) {
  console.error(e);
  setupError = e && e.message ? e.message : String(e);
}

const MAX = 226;
const COOLDOWN_MS = 15000; // wait time between posts (basic spam brake)
const $ = (s) => document.querySelector(s);

const liked = new Set(JSON.parse(localStorage.getItem("ng_liked") || "[]"));

let path = [];   // levels we went into: [{id, text, returnId}]
let all = [];    // items of the current level
let ranked = []; // same items in display order
let index = 0;   // which item is shown in thread view
let ctx = null;  // what the write window is for

/* ---------- data ---------- */
function toItem(x) {
  return {
    id: x.id,
    text: x.text || "",
    likes: x.likes || 0,
    kids: x.child_count || 0,
    t: x.created_at ? new Date(x.created_at).getTime() : Date.now(),
    lastLike: x.last_like_at ? new Date(x.last_like_at).getTime() : 0
  };
}

/* Most liked first, then a mix of recently liked and low-like items */
function rank(list) {
  const byLikes = [...list].sort((a, b) => b.likes - a.likes || b.t - a.t);
  const topN = Math.max(1, Math.ceil(list.length * 0.4));
  const top = byLikes.slice(0, topN);
  const rest = byLikes.slice(topN);

  const now = Date.now();
  const DAY = 864e5;
  const trending = rest
    .filter((x) => x.lastLike && now - x.lastLike < DAY)
    .sort((a, b) => b.lastLike - a.lastLike);
  const inTrending = new Set(trending.map((x) => x.id));
  const low = rest
    .filter((x) => !inTrending.has(x.id))
    .sort((a, b) => a.likes - b.likes || b.t - a.t);

  const mixed = [];
  while (trending.length || low.length) {
    if (trending.length) mixed.push(trending.shift());
    if (low.length) mixed.push(low.shift());
  }
  return top.concat(mixed);
}

async function load(focusId) {
  const parent = path.length ? path[path.length - 1].id : null;
  try {
    let q = sb.from("nodes").select("*").limit(300);
    q = parent ? q.eq("parent_id", parent) : q.is("parent_id", null);
    const { data, error } = await q;
    if (error) throw error;
    all = data.map(toItem);
  } catch (e) {
    console.error(e);
    all = [];
    toast("Could not load: " + (setupError || (e && e.message) || "check setup"));
  }
  ranked = rank(all);
  if (focusId) {
    const i = ranked.findIndex((x) => x.id === focusId);
    index = i >= 0 ? i : 0;
  } else {
    index = 0;
  }
  render();
}

/* ---------- render ---------- */
function render() {
  const inThread = path.length > 0;
  $("#home").hidden = inThread;
  $("#thread").hidden = !inThread;
  if (inThread) renderThread();
  else renderList();
}

function renderList() {
  const term = $("#search").value.trim().toLowerCase();
  const items = term ? ranked.filter((q) => q.text.toLowerCase().includes(term)) : ranked;
  const list = $("#list");
  list.innerHTML = "";

  if (!items.length) {
    const p = document.createElement("p");
    p.className = "empty";
    p.textContent = term ? "No questions found." : "No questions yet. Tap + to ask the first one.";
    list.appendChild(p);
    return;
  }

  items.forEach((q) => {
    const card = document.createElement("div");
    card.className = "q glass";

    const p = document.createElement("p");
    p.textContent = q.text;

    const meta = document.createElement("div");
    meta.className = "meta";
    const answers = document.createElement("span");
    answers.textContent = q.kids + (q.kids === 1 ? " answer" : " answers");
    const like = likeButton(q);
    meta.append(answers, like);

    card.append(p, meta);
    card.addEventListener("click", () => openQuestion(q));
    list.appendChild(card);
  });
}

function likeButton(item) {
  const b = document.createElement("button");
  b.className = "chip" + (liked.has(item.id) ? " on" : "");
  b.innerHTML = '<span class="heart">♥</span> <span class="n"></span>';
  b.querySelector(".n").textContent = item.likes;
  b.setAttribute("aria-label", "Like");
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    likeItem(item);
  });
  return b;
}

function renderThread() {
  const parent = path[path.length - 1];
  $("#context").textContent = parent.text;

  const card = $("#card");
  const has = ranked.length > 0;
  const item = ranked[index];

  $("#cardText").textContent = has
    ? item.text
    : path.length === 1
      ? "No answers yet. Be the first."
      : "No ideas here yet. Be the first.";

  $("#cardMeta").hidden = !has;
  $("#deeper").hidden = !has;
  $("#idea").hidden = !has;
  $("#next").hidden = ranked.length < 2;
  $("#prev").hidden = ranked.length < 2;

  if (has) {
    $("#likeN").textContent = item.likes;
    $("#like").classList.toggle("on", liked.has(item.id));
    $("#ideasN").textContent = item.kids + (item.kids === 1 ? " idea" : " ideas");
    $("#pos").textContent = index + 1 + " / " + ranked.length;
  }

  card.classList.remove("swap");
  void card.offsetWidth;
  card.classList.add("swap");
}

/* ---------- navigation ---------- */
function openQuestion(q) {
  path.push({ id: q.id, text: q.text });
  load();
  window.scrollTo(0, 0);
}

function goDeeper() {
  const cur = ranked[index];
  if (!cur) return;
  path[path.length - 1].returnId = cur.id;
  path.push({ id: cur.id, text: cur.text });
  load();
}

function goBack() {
  path.pop();
  const top = path[path.length - 1];
  load(top ? top.returnId : null);
}

function goPrev() {
  if (ranked.length < 2) return;
  index = (index - 1 + ranked.length) % ranked.length;
  renderThread();
}

function goNext() {
  if (ranked.length < 2) return;
  index = (index + 1) % ranked.length;
  renderThread();
}

/* ---------- likes ---------- */
function likeItem(item) {
  if (liked.has(item.id)) return;
  liked.add(item.id);
  localStorage.setItem("ng_liked", JSON.stringify([...liked]));
  item.likes += 1;
  render();
  if (!sb) return;
  sb.rpc("like_node", { node_id: item.id }).then(({ error }) => {
    if (error) {
      console.error(error);
      toast("Could not save your like.");
    }
  });
}

/* ---------- write window ---------- */
function openComposer(kind) {
  let title, parentId = null, parentText = "";
  if (kind === "question") {
    title = "New question";
  } else if (kind === "answer") {
    title = "Your answer";
    parentId = path[path.length - 1].id;
  } else {
    title = "Your idea";
    const cur = ranked[index];
    parentId = cur.id;
    parentText = cur.text;
  }
  ctx = { kind, parentId, parentText };
  $("#composerTitle").textContent = title;
  $("#field").value = "";
  updateCount();
  $("#overlay").hidden = false;
  setTimeout(() => $("#field").focus(), 50);
}

function closeComposer() {
  $("#overlay").hidden = true;
  ctx = null;
}

function updateCount() {
  const n = $("#field").value.length;
  $("#count").textContent = n + " / " + MAX;
  $("#count").classList.toggle("near", n >= MAX - 20);
  $("#send").disabled = $("#field").value.trim().length === 0;
}

async function submit() {
  const text = $("#field").value.trim();
  if (!text || text.length > MAX || !ctx) return;

  const wait = COOLDOWN_MS - (Date.now() - Number(localStorage.getItem("ng_last") || 0));
  if (wait > 0) {
    toast("Please wait " + Math.ceil(wait / 1000) + " seconds.");
    return;
  }

  $("#send").disabled = true;
  const saved = ctx;
  try {
    const { data, error } = await sb
      .from("nodes")
      .insert({ text, parent_id: ctx.parentId })
      .select()
      .single();
    if (error) throw error;
    localStorage.setItem("ng_last", String(Date.now()));
    closeComposer();
    if (saved.kind === "idea") {
      path[path.length - 1].returnId = saved.parentId;
      path.push({ id: saved.parentId, text: saved.parentText });
    }
    await load(data.id);
    toast("Posted");
  } catch (e) {
    console.error(e);
    $("#send").disabled = false;
    toast("Could not post: " + (setupError || (e && e.message) || "try again"));
  }
}

/* ---------- small helpers ---------- */
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2600);
}

/* ---------- events ---------- */
$("#search").addEventListener("input", renderList);
$("#newQ").addEventListener("click", () => openComposer("question"));
$("#back").addEventListener("click", goBack);
$("#deeper").addEventListener("click", goDeeper);
$("#idea").addEventListener("click", () => openComposer("idea"));
$("#addAns").addEventListener("click", () => openComposer("answer"));
$("#next").addEventListener("click", goNext);
$("#prev").addEventListener("click", goPrev);
$("#like").addEventListener("click", () => ranked[index] && likeItem(ranked[index]));
$("#field").addEventListener("input", updateCount);
$("#cancel").addEventListener("click", closeComposer);
$("#send").addEventListener("click", submit);
$("#overlay").addEventListener("click", (e) => {
  if (e.target.id === "overlay") closeComposer();
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("#overlay").hidden) return closeComposer();
  if (!$("#overlay").hidden || path.length === 0) return;
  if (document.activeElement && ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
  if (e.key === "ArrowLeft") goBack();
  else if (e.key === "ArrowRight") goDeeper();
  else if (e.key === "ArrowDown") goNext();
  else if (e.key === "ArrowUp") goPrev();
});

// swipe up = next answer
let touchY = null;
document.addEventListener("touchstart", (e) => { touchY = e.touches[0].clientY; }, { passive: true });
document.addEventListener("touchend", (e) => {
  if (touchY === null || path.length === 0 || !$("#overlay").hidden) return;
  const dy = touchY - e.changedTouches[0].clientY;
  if (dy > 70) goNext();
  else if (dy < -70) goPrev();
  touchY = null;
}, { passive: true });

load();
