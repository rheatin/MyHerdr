// nightglass: the sidebar (expanded and rail), its New popup and the rail's spaces popup.
import { div, image, PathBuilder, Background } from "gpui-kit";
import { h_flex, v_flex, Input, Textarea } from "gpui-base";
import { run, openOverlay, closeOverlay, setAgentOrder, props, focused, shared, setShared, knownAgents, window, hc, exec } from "herdr";
import { spaces, settings, layout, panes } from "./live.js";
import { C, M, MONO, CLEAR, alpha, mix, nearBlack, darkOf, lightOf, revealMotion, dur, ico, prog, mark, level, stop, nodePx, findNode,
  anchorBelow, anchorAbove, anchorRight, setPressed, getPressed, bindingOf, machineColor, machineGlyph, COLORS_KEY,
  shownPalette, paletteSwatches, pickOf, over, popupFrame, hiText } from "./lib.js";
import { snapshot, LOCAL, ALL, mkey, mArg, onArg, lastSeen, upText, statsMachine, paneTitle } from "./data.js";
import { usageParts, syncPanels, syncPaneTint, changesKey, CHANGES_KEY } from "./header.js";
import { boardShown, boardEnabled, showBoard, showTerminals } from "./board.js";
import { attention, summary, EMPTY_KEY } from "./strip.js";
import { windowButtons } from "./winbuttons.js";
import { syncSeam } from "./seam.js";
import { EMU_LIVE_KEY, emuLive } from "./emu.js";
import { DEVICES_KEY } from "./leases.js";
import { heldBy, isUnused } from "./devices.js";
import { devicesBtn } from "./deviceui.js";

const MOD = "nightglass";

// ---- acting on a row ----
// The terminals back on screen: from the board or the empty view (a machine with no spaces).
function showMain() {
  if (shared(EMPTY_KEY) != null) setShared(EMPTY_KEY, null);
  showTerminals();
}
export function focusRow(r) {
  if (boardShown()) showTerminals(); // picking a terminal leaves the board for it
  if (r.agent) return run("agent.focus", { terminal: r.address });
  if (!r.spaceActive) run("space.select", { id: r.space });
  if (!r.spaceActive || !r.tabActive) run("tab.select", { id: r.tab });
  run("pane.focus", { terminal: r.address });
}

// ---- agents a machine can start (cached per machine; popups are separate copies, so also via shared) ----
const agentCache = new Map();
const cachedAgents = (key) => agentCache.get(key) ?? shared("new-menu.agents")?.[mArg(key)] ?? [];
const storeAgents = (key, list) => {
  agentCache.set(key, list);
  setShared("new-menu.agents", { ...(shared("new-menu.agents") ?? {}), [mArg(key)]: list });
};
export function loadAgents(view, key, cx) {
  view.agents = cachedAgents(key);
  view.agentsFailed = false;
  cx.spawn(async (cx) => {
    try {
      const list = await knownAgents({ on: onArg(key) });
      storeAgents(key, list); view.agents = list; view.agentsFailed = false;
    } catch { view.agentsFailed = true; }
    cx.notify();
  });
}
// Warm every connected machine's list so the Agent flyout is usually instant.
export function prefetchAgents(cx) {
  for (const m of snapshot().machines) {
    if (m.offline) continue;
    cx.spawn(async () => {
      try { storeAgents(m.key, await knownAgents({ on: onArg(m.key) })); } catch { /* the flyout reports it */ }
    });
  }
}

// ---- popup sizes: New (every connected machine, each with its create options) and its Agent flyout ----
const NM_W = 260, NM_HEAD = 26, NM_ROW = 30, NM_SEP = 9, NM_PAD = 12;
const FLY_W = 220, FLY_MAX = 8;
const flyHeight = (n) => NM_PAD + Math.min(FLY_MAX, Math.max(1, n)) * NM_ROW;
// Where "New terminal tab" goes on a machine: the focused space if it is there, else the last visited, else the first.
function targetSpace(snap, key, last) {
  const mine = snap.spaces.filter(s => s.machine === key);
  const f = snap.foc?.space;
  return (mine.find(s => s.id === f) ?? mine.find(s => s.id === last?.[key]) ?? mine[0])?.id ?? null;
}
const menuMachines = (snap) => snap.machines.filter(m => !m.offline);
function newMenuHeight(snap, last) {
  const ms = menuMachines(snap);
  const rows = ms.reduce((n, m) => n + 2 + (targetSpace(snap, m.key, last) ? 1 : 0), 0);
  return NM_PAD + ms.length * NM_HEAD + rows * NM_ROW + Math.max(0, ms.length - 1) * NM_SEP;
}

export function openNewMenu(snap, last) {
  const h = Math.min(640, Math.max(NM_PAD + NM_ROW, newMenuHeight(snap, last)));
  openOverlay({ mod: MOD, kind: "popup", frame: "none", width: NM_W, height: h, at: getPressed(), props: { role: "newmenu", h, last } });
}

// ---- shared pieces ----
const iconBtn = (id, name, size, color, bg, tip, w, h, onPress) => h_flex().id(id).w(w).h(h).flex_none().justify_center().items_center().rounded(9)
  .bg(bg).cursor_pointer().hover(s => s.bg(C.raisedHi)).tooltip(tip)
  .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); setPressed(anchorBelow(e)); })
  .on_click((e, cx) => onPress(e, cx))
  .child(ico(name, size, color));

// The corner light of a machine tile / rail button.
function light(m, top, right) {
  const slot = h_flex().absolute().top(top).right(right);
  if (m.light === "offline") return slot.child(ico("wifi-off", 11, C.amber));
  if (!m.light) return null;
  return slot.child(mark(m.light));
}
const machineIcon = (m, size, color) => ico(m.key === LOCAL ? "monitor" : "server", size, color);
// Right-click on a machine opens the color picker.
const pickColor = (m) => (_e, cx) => {
  cx.stop_propagation();
  openOverlay({ mod: MOD, kind: "popup", frame: "none", width: 252, height: colorsHeight(), at: "pointer", props: { role: "colors", machine: m.key, name: m.name } });
};
// The most urgent light over all machines; offline only counts when every machine is offline.
function allLight(snap) {
  const lights = snap.machines.map(m => m.light);
  for (const k of ["waiting", "working", "idle"]) if (lights.includes(k)) return k;
  return lights.length && lights.every(l => l === "offline") ? "offline" : null;
}

// ---- capsules ----
// Hover close: a full-height button laid over the right end of a relative() row. It fades in place (opacity
// only, no delay) while what it covers fades out (fadeUnder), so nothing moves under the pointer. Hidden, it
// takes no presses: they go to the row. Shown, it stops the press so the row isn't picked.
// White mark on a strong red fill: a red mark on a faint red fill vanished on a red-tinted row.
// view: records which close button is under the pointer (view.xHover), so its row can drop its own tooltip there.
const closeSlot = (id, shown, radius, tip, act, view) => h_flex().id(id).absolute().top(0).right(0).w(30).h_full()
  .justify_center().items_center().rounded_r(radius).bg(alpha(C.red, 0.62))
  .when(!!view, el => el.on_hover((h, cx) => {
    const v = h ? id : view.xHover === id ? null : view.xHover;
    if (v !== view.xHover) { view.xHover = v; cx.notify(); }
  }))
  .opacity(shown ? 1 : 0).transition("opacity", revealMotion(shown))
  .when(shown, el => el.hover(s => s.bg(alpha(C.red, 0.85))).cursor_pointer().tooltip(tip)
    .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); act(); }))
  .child(ico("win-close", 10, "#ffffff"));
// The "+" (new terminal tab) beside the close slot: the same fade, solid (`base`, the capsule's own colour flattened
// onto what is under it) so the name doesn't show through it. On glass a frost fill would stack on the band's and let
// the name show, so the slot is smoked instead: the canvas colour at 85%, a dark button beside the red one.
const plusSlot = (id, shown, tip, act, base) => h_flex().id(id).absolute().top(0).right(30).w(28).h_full()
  .justify_center().items_center().bg(C.frost ? alpha(C.wall, 0.85) : base)
  .opacity(shown ? 1 : 0).transition("opacity", revealMotion(shown))
  .when(shown, el => el.hover(s => s.bg(C.frost ? alpha(mix("#ffffff", C.wall, 0.16), 0.9) : over(C.raisedHi, base))).cursor_pointer().tooltip(tip)
    .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); act(); }))
  .child(ico("plus", 12, C.muted));
// What the close button covers fades out under it on the same clock.
const fadeUnder = (el, shown) => el.opacity(shown ? 0 : 1).transition("opacity", revealMotion(!shown));
const fadeIn = (el, shown) => el.opacity(shown ? 1 : 0).transition("opacity", revealMotion(shown));

// Inline sidebar filter and per-terminal attention mute (both local to this app).
const MUTE_KEY = "nightglass.muted";
const mutedSet = () => shared(MUTE_KEY) ?? {};
const toggleMute = (addr) => { const m = { ...mutedSet() }; if (m[addr]) delete m[addr]; else m[addr] = 1; setShared(MUTE_KEY, m); };
const copyText = (text) => exec("sh", ["-c", 'printf %s "$1" | (wl-copy 2>/dev/null || xclip -selection clipboard 2>/dev/null || clip.exe)', "sh", String(text ?? "")]).catch(() => {});
const matches = (r, q) => !q || [r.title, r.short, r.branch, r.cwd, r.machineName, r.spaceName, r.now].some(v => String(v ?? "").toLowerCase().includes(q));

// A small amber "Needs you" pill, as on a helper or waiting row in the tree.
const needBadge = () => h_flex().flex_none().h(14).px(5).items_center().rounded(4)
  .bg(alpha(C.amber, 0.16)).text_size(9.5).font_medium().text_color(C.amber).child("Needs you");

// A helper / sub-agent nested under its parent's row, on the tree's elbow rail.
function treeChild(k) {
  return h_flex().id(`tn-kid-${k.address}`).w_full().h(20).flex_none().gap(5).px(5).items_center().rounded(5)
    .cursor_pointer().hover(s => s.bg(C.raised))
    .on_mouse_down("left", stop).on_click(() => run("terminal.peek", { terminal: k.address }))
    .child(ico("terminal", 10, C.amber))
    .child(div().flex_1().min_w(0).truncate().text_size(10).text_color(C.fg).child(k.title))
    .when(k.kind === "waiting", el => el.child(needBadge()))
    .child(div().flex_none().font_family(MONO).text_size(9.5).text_color(C.muted).child(dur(k.ms)));
}

function rowEl(view, r, compact, onPick) {
  const q = view.filterText ?? "";
  if (q && !matches(r, q)) return null;
  const hover = view.hover === r.address;
  const waiting = r.kind === "waiting";
  const mc = machineColor(r.machine);
  // Focused row: solid machine color, dark-of-hue text.
  const t1 = nearBlack(mc), t2 = darkOf(mc);
  const showNow = !compact && !!r.now && (r.focused || waiting);
  const closable = !compact && r.kind !== "offline";
  const held = heldBy(shared(DEVICES_KEY), r.address);
  const sub = [r.branch ? `${r.branch}` : null, r.cwd ?? null].filter(Boolean).join(" · ");
  const main = h_flex().id(`tn-row-${r.address}`).w_full().min_w(0).h(ROW_H).flex_none().relative().items_stretch().rounded(6).overflow_hidden()
    .bg(r.focused ? mc : waiting ? alpha(C.red, 0.18) : CLEAR).cursor_pointer().text_size(11).text_color(r.focused ? t1 : C.muted)
    .when(!compact && !showNow && !!r.now && view.xHover !== `tn-row-x-${r.address}`, el => el.tooltip(r.now))
    .hover(s => s.bg(r.focused ? mc : waiting ? alpha(C.red, 0.26) : C.raised))
    .on_hover((hv, cx) => { if (hv) view.hover = r.address; else if (view.hover === r.address) view.hover = null; cx.notify(); })
    .when(!!mutedSet()[r.address], el => el.opacity(0.62))
    .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); onPick?.(); focusRow(r); })
    // Right-click opens the menu of the pane header's "⋯" (Rename, Split, Close pane, ...).
    .on_mouse_down("right", (_e, cx) => {
      cx.stop_propagation();
      openOverlay({ mod: "menu", kind: "popup", width: 220, props: { tab: "pane", target: { pane: r.pane, terminal: r.address } } });
    })
    .child(v_flex().flex_1().min_w(0).pl(6).pr(5).py(2).gap(1).justify_center()
      .child(h_flex().w_full().h(16).gap(6).items_center()
        .child(mark(r.kind, 10, !!view.pulseOn && (r.kind === "working" || r.kind === "waiting")))
        .child(prog(r.program, 11, r.focused ? t2 : C.muted))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(r.focused ? t1 : C.fg).when(r.focused, el => el.font_bold())
          .child(hiText(r.title, q, r.focused ? t1 : C.fg)))
        .when(waiting, el => el.child(needBadge()))
        .when(held.length > 0 || emuLive(shared(EMU_LIVE_KEY), r.address), el => {
          const color = r.focused ? t2 : held.some(isUnused) ? C.amber : C.teal;
          return el.child(h_flex().flex_none().gap(1).items_center().child(ico("phone", 11, color))
            .when(held.length > 1, e => e.child(div().font_family(MONO).text_size(9.5).text_color(color).child(String(held.length)))));
        })
        .child(div().flex_none().font_family(MONO).text_size(10).font_medium().text_color(r.focused ? t2 : mix(C.fg, C.muted, 0.15)).child(r.kind === "offline" ? "" : dur(r.ms)))
        .child(fadeUnder(h_flex().id(`tn-row-c-${r.address}`).flex_none().h(16).px(5).rounded(5).items_center().font_family(MONO).text_size(9.5)
          .bg(r.focused ? t1 : C.raised).text_color(r.focused ? lightOf(mc) : C.muted).child(r.short), closable && hover)))
      .child(h_flex().w_full().h(15).gap(5).items_center()
        .when(hover && !compact, el => {
          const muted = !!mutedSet()[r.address];
          const fg = r.focused ? lightOf(mc) : C.fg;
          const bg = r.focused ? nearBlack(mc) : C.raisedHi;
          const pill = (icon, label, tip, act, hot) => h_flex().h(15).px(5).gap(3).items_center().rounded(4)
            .bg(hot ? alpha(C.amber, 0.35) : bg).cursor_pointer().tooltip(tip)
            .hover(s => s.bg(hot ? alpha(C.amber, 0.5) : r.focused ? mix(mc, C.ink, 0.22) : C.raisedHi)
              .opacity(1))
            .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); act(); cx.notify(); })
            .child(ico(icon, 9, hot ? C.amber : fg))
            .child(div().text_size(9).font_medium().text_color(hot ? C.amber : fg).child(label));
          return el.child(pill("copy", "Copy", "Copy terminal address", () => copyText(r.address), false))
            .child(pill("wifi-off", muted ? "Unmute" : "Mute", muted ? "Unmute attention" : "Mute attention", () => toggleMute(r.address), muted));
        })
        .when(!(hover && !compact), el => el.child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(10).font_medium().text_color(r.focused ? t2 : mix(C.fg, C.muted, 0.2))
          .child(hiText(showNow ? r.now : sub, q, r.focused ? t2 : C.dim))))))
    .when(closable, el => el.child(closeSlot(`tn-row-x-${r.address}`, hover, 6, "Close terminal",
      () => r.pane ? run("pane.close", { pane: r.pane }) : run("terminal.kill", { terminal: r.address }), view)));
  // Helpers this agent started, nested under the row on their own elbow rail.
  const kids = !compact && r.children?.length ? v_flex().w_full().flex_none().pl(20)
    .children(r.children.map((k, i) => h_flex().w_full().h(20).flex_none().items_center()
      .child(treeRail(i === r.children.length - 1, 20, waiting ? alpha(C.red, 0.45) : alpha(C.muted, 0.42), 9))
      .child(treeChild(k).flex_1().min_w(0))))
    : null;
  return kids ? v_flex().w_full().flex_none().gap(1).child(main).child(kids) : main;
}

const STAT_TEXT_W = 82; // fits "15.4 / 63 GB", "881 GB free", "58% · 12c" in 9.5 px mono

// The space's terminal rows, one group per tab (data.js lists a tab's panes together, tabs in order). Every pane is
// drawn as its own row on the tree: no extra box around split tabs, the tree rail carries the hierarchy.
function tabGroups(sp) {
  const groups = [];
  for (const r of sp.rows) {
    const g = groups[groups.length - 1];
    if (g && g.tab === r.tab) g.rows.push(r); else groups.push({ tab: r.tab, rows: [r] });
  }
  return groups;
}

// A curved tree connector for one child row: the vertical rail continues for non-last rows (`├`) and bends smoothly
// into the horizontal elbow (`╰`) at the row's middle, closing off on the last child.
const treeRail = (last, rowH, color, width = 10) => {
  const r = 5, mid = rowH / 2, x = 0.75;
  const bend = (p) => p.cubic_bezier_to(r, mid, x, mid - r * 0.45, r * 0.45, mid).line_to(width, mid);
  const paths = [PathBuilder.stroke(1.5).move_to(x, 0)];
  if (last) bend(paths[0].line_to(x, mid - r));
  else {
    paths[0].line_to(x, rowH);
    paths.push(bend(PathBuilder.stroke(1.5).move_to(x, mid - r)));
  }
  return div().relative().w(width).h(rowH).flex_none()
    .children(paths.map(p => globalThis.window.paint_path(p.build(), color).absolute().top(0).left(0).size_full()));
};

const SPACE_HEAD = 22; // compact header row
const ROW_H = 38;      // terminal row height (tree rail matches it)
const FOLD_KEY = "nightglass.spaceFold"; // { spaceId: true | false }: manual fold overrides
const foldMap = () => { try { return JSON.parse(localStorage.getItem(FOLD_KEY) ?? "{}") ?? {}; } catch { return {}; } };
// By default inactive, calm spaces are folded so a long list stays short; the active space and spaces with an
// agent waiting or done stay open. A manual toggle is remembered per space across restarts.
function isFolded(sp, wants) {
  const m = foldMap();
  return m[sp.id] === undefined ? !(sp.active || wants) : !!m[sp.id];
}
function toggleFold(sp) {
  const m = foldMap();
  m[sp.id] = !isFolded(sp, null);
  try { localStorage.setItem(FOLD_KEY, JSON.stringify(m)); } catch { /* storage unavailable */ }
}

// A space is drawn directly on the sidebar surface (no enclosing card): a slim header row followed by its terminal
// rows under a vertical tree rail, indented so the parent/child structure reads like a file tree. Waiting/done tints
// the header and the rail; folding keeps the header and hides the children.
function capsule(view, sp, m, compact, onPick, under) {
  const q = view.filterText ?? "";
  const seenAt = lastSeen(m.key);
  const hover = view.spHover === sp.id;
  // A space with a terminal waiting on you turns red; one with an unseen finished agent, green.
  const wants = sp.rows.some(r => r.kind === "waiting") ? C.red : sp.rows.some(r => r.kind === "done") ? C.green : null;
  const strong = wants === C.red;
  const entries = [
    ...tabGroups(sp).flatMap(g => g.rows).map(r => ({ el: rowEl(view, r, compact, onPick), focus: r.focused, active: false })),
    ...(m.offline ? [] : modTabs(sp).map(t => ({ el: modTabRow(view, sp, t, onPick), focus: false, active: !!(t.active && sp.active) })))
  ].filter(x => x.el);
  const rows = entries.map(x => x.el);
  if (q && !rows.length && ![sp.name, sp.branch, m.name].some(v => String(v ?? "").toLowerCase().includes(q))) return null;
  const folded = rows.length > 0 && !q && isFolded(sp, wants);
  const shownRows = folded ? 0 : rows.length;
  const flip = () => { toggleFold(sp); onPick?.(); };
  const mc = machineColor(m.key);
  const headBg = wants ? alpha(wants, strong ? 0.16 : 0.10) : sp.active ? alpha(mc, 0.08) : C.frost ? alpha(C.wall, 0.85) : under;
  // The branch on the header: muted text alone fell to about 3:1 on a tinted band; 45% toward the text keeps ~5:1.
  const branchTone = mix(C.fg, C.muted, 0.25);
  return v_flex().id(`tn-sp-${sp.id}`).w_full().flex_none().gap(1)
    .child(h_flex().id(`tn-sph-${sp.id}`).w_full().h(SPACE_HEAD).flex_none().relative().items_center().gap(5).px(5).rounded(6)
      .bg(headBg).when(wants, e => e.border_b(1).border_color(alpha(wants, strong ? 0.4 : 0.28)))
      .when(rows.length > 0, el => el.cursor_pointer().tooltip(folded ? "Unfold space" : "Fold space")
        .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); flip(); cx.notify(); }))
      .on_hover((h, cx) => { const id = h ? sp.id : view.spHover === sp.id ? null : view.spHover; if (id !== view.spHover) { view.spHover = id; cx.notify(); } })
      .child(ico("folder", 11, sp.active ? mc : C.muted))
      // The name shrinks first, so the branch sits right after it and keeps enough room to be read.
      .child(div().flex_shrink(100).min_w(30).truncate().text_size(12).font_bold().text_color(C.fg).child(hiText(sp.name, q, C.fg)))
      .when(!m.offline && !!sp.branch && !folded, el => el.child(fadeUnder(h_flex().id(`tn-spb-${sp.id}`).flex_none().min_w(15).max_w(130).justify_start().gap(3).items_center()
        .child(ico("branch", 9, branchTone))
        .child(hiText(sp.branch, q, branchTone)), hover)))
      .child(div().flex_none().ml_auto().px(4).rounded(4).bg(C.raised).font_family(MONO).text_size(9.5)
        .text_color(C.muted).child(String(sp.rows.length)))
      .when(m.offline, el => el.child(div().flex_none().ml_auto().font_family(MONO).text_size(9.5).text_color(C.amber).whitespace_nowrap()
        .child(seenAt ? `last seen ${dur(Date.now() - seenAt)}` : "offline")))
      // space.close asks first, so a stray click can't take a whole space.
      .when(!m.offline, el => el.child(plusSlot(`tn-sp-n-${sp.id}`, hover, "New terminal tab", () => {
        if (!sp.active) run("space.select", { id: sp.id });
        run("tab.new", { space: sp.id });
        showMain(); // from the board or the empty view too, whether or not the space was the active one
        onPick?.();
      }, headBg)))
      .when(!m.offline, el => el.child(closeSlot(`tn-sp-x-${sp.id}`, hover, 6, "Close space", () => run("space.close", { id: sp.id }))))
      // 2 px status bar at the left edge when something wants you
      .when(!!wants, el => el.child(div().absolute().left(0).top(4).bottom(4).w(2).rounded(1).bg(wants))))
    // Curved tree rail drops from the space's folder icon (x=5..16) and closes off (`╰─`) at the last child.
    .when(shownRows > 0, el => el.child(v_flex().w_full().flex_none().pl(compact ? 10 : 16).pt(1).gap(1)
      .children(rows.map((row, i) => {
        // The focused branch's rail lights up in its machine colour; the active space's rail stays softly tinted.
        const e = entries[i];
        const color = e.focus ? alpha(mc, 0.9) : e.active ? alpha(mc, 0.45) : wants ? alpha(wants, 0.5) : alpha(C.muted, 0.42);
        return h_flex().w_full().h(ROW_H).flex_none().items_center()
          .child(treeRail(i === rows.length - 1, ROW_H, color))
          .child(row.flex_1().min_w(0));
      }))));
}

// Tabs with no terminal (a mod's tab: Files, a browser, ...) get a row of their own: a lone pane's title and menu, as a
// terminal's row has (its header says and renames the same); with several panes the tab's name and menu.
function modTabs(sp) {
  const withTerm = new Set(panes().filter(p => p.terminal).map(p => p.tab));
  const tabs = spaces().find(s => s.id === sp.id)?.tabs ?? [];
  return tabs.filter(t => (!t.settled || t.active) && !withTerm.has(t.id));
}
function modTabRow(view, sp, t, onPick) {
  const on = !!(t.active && sp.active);
  const own = panes().filter(p => p.tab === t.id), pane = own.length === 1 ? own[0] : null;
  return h_flex().id(`tn-tab-${t.id}`).w_full().min_w(0).h(26).flex_none().px(7).gap(6).items_center().rounded(6)
    .bg(on ? C.raisedHi : CLEAR).cursor_pointer().text_size(11).text_color(on ? C.fg : C.muted)
    .hover(s => s.bg(on ? C.raisedHi : C.raised))
    .on_mouse_down("left", stop).on_click((_e, cx) => {
      cx.stop_propagation(); onPick?.();
      if (!sp.active) run("space.select", { id: sp.id });
      run("tab.select", { id: t.id });
      showMain();
    })
    .on_mouse_down("right", (_e, cx) => {
      cx.stop_propagation();
      openOverlay({ mod: "menu", kind: "popup", width: pane ? 220 : 200, props: pane ? { tab: "pane", target: { pane: pane.pane, terminal: null } }
        : { tab: "tab", target: { id: t.id, space: sp.id } } });
    })
    .child(ico("panel", 12, on ? C.fg : C.muted))
    .child(div().flex_1().min_w(0).truncate().when(on, el => el.font_bold()).child(pane ? paneTitle(pane) : String(t.name ?? "Tab")));
}

// What the stats line says about a machine: how it is reached and how long it has been up (or how stale it is).
function metaText(view, m) {
  const st = view.stats?.[m.key];
  return m.offline ? `stale · ${dur(Date.now() - (st?.at ?? lastSeen(m.key) ?? Date.now()))}`
    : [m.key === LOCAL ? "" : "ssh", upText(st?.data?.up)].filter(Boolean).join(" · ");
}
// The selected machine's heading under the tiles: name, connection · uptime, and the counts at the right
// (waiting red and done teal only when there are any).
function sectionTitle(view, snap, m) {
  const mono = (s, c) => div().flex_none().font_family(MONO).text_size(10).text_color(c ?? C.muted).child(s);
  const n = m.count;
  const w = (view.width ?? nodePx("sidebar") ?? 232) / zoom();
  const tight = w < 180, tiny = w < 160;
  const dot = m.offline ? C.amber : m.light === "waiting" ? C.red : m.light === "working" ? C.green : C.idle;
  return h_flex().w_full().h(20).flex_none().gap(6).px(4).items_center()
    .child(div().size(6).flex_none().rounded(3).bg(dot))
    .child(div().flex_shrink(1).min_w(0).max_w(120).whitespace_nowrap().truncate().text_size(13).font_bold().text_color(C.fg).child(hiText(m.name, view.filterText ?? "", C.fg)))
    .child(div().flex_1().min_w(0).whitespace_nowrap().truncate().text_size(10.5).font_medium().text_color(mix(C.fg, C.muted, 0.2)).child(tight ? "" : metaText(view, m)))
    .when(m.offline, el => el.child(mono("offline", C.amber)))
    .when(!m.offline && !m.total, el => el.child(mono("no terminals")))
    .when(!m.offline && m.total > 0, el => el.child(h_flex().flex_none().gap(4).items_center()
      .when(n.waiting > 0, e => e.child(mono(String(n.waiting), C.red)).child(mono("·")))
      .child(mono(String(n.working), C.green)).when(!tiny || n.done > 0, e => e.child(mono("·")))
      .when(n.done > 0, e => e.child(mono(String(n.done), C.teal ?? C.green)).when(!tiny, e2 => e2.child(mono("·"))))
      .when(!tiny, e => e.child(mono(String(n.idle))))
      .tooltip(`${n.waiting ? `${n.waiting} waiting · ` : ""}${n.working} working · ${n.done ? `${n.done} done · ` : ""}${n.idle} idle`)))
    // The Board button sits right after the counts (the All view has it in the attention row).
    .when(boardEnabled(), el => el.child(boardBtn(snap, 24, 20, true)));
}

const newSpaceRow = (id, m, h, label) => h_flex().id(id).w_full().h(h).flex_none().px(9).gap(6).items_center().rounded(7)
  .text_size(11).font_medium().text_color(mix(C.fg, C.muted, 0.2)).cursor_pointer()
  .hover(s => s.bg(C.raised))
  .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: mArg(m.key) }); })
  .child(ico("folder", 11, C.muted)).child(div().truncate().child(label));

// The "All" view: one card per machine, tinted in its color, with its capsules inside.
// onHead is null in the rail popup (it has no sidebar state to open a machine in).
function allGroups(view, snap, compact, onHead, onPick, under) {
  return snap.machines.map(m => {
    const color = machineColor(m.key);
    // A machine with no spaces is one row: its name, and a New space button where the summary would say "no
    // terminals". An unreachable machine is one row too, saying "offline": its spaces are its last known state, and
    // clicking the row opens the machine to see them.
    const empty = m.spaces.length === 0;
    const newBtn = empty && !m.offline;
    const collapsed = empty || m.offline;
    return v_flex().id(`tn-all-${m.key}`).w_full().flex_none().gap(2).pt(4)
      .border_t(1).border_color(C.rim).opacity(m.offline ? 0.62 : 1)
      .child(h_flex().id(`tn-all-h-${m.key}`).w_full().h(24).flex_none().gap(6).px(5).items_center().rounded(6)
        .bg(alpha(color, 0.08))
        .when(!!onHead, el => el.cursor_pointer().hover(s => s.bg(alpha(color, 0.14))).on_mouse_down("left", stop).on_click((_e, cx) => onHead(m, cx)))
        .on_mouse_down("right", pickColor(m))
        .child(div().size(6).flex_none().rounded(3).bg(m.offline ? C.amber : m.light === "waiting" ? C.red : m.light === "working" ? C.green : C.idle))
        .child(machineIcon(m, 14, color))
        // The name keeps its width; a long summary is what gets cut (it has no width of its own to keep), and beside
        // the New space button a long name truncates rather than push the button out. 15 px bold, above its spaces'
        // 14 px names.
        .child(div().flex_shrink(1).min_w(0).max_w(130).truncate().text_size(13).font_bold().text_color(C.fg).child(hiText(m.name, view.filterText ?? "", C.fg)))
        .when(!newBtn, el => el.child(div().flex_1().min_w(0).truncate().text_right().text_size(10.5).font_medium()
          .text_color(m.offline ? C.amber : m.count.waiting ? C.red : mix(C.fg, C.muted, 0.2)).child(m.summary)))
        .when(newBtn, el => el.child(div().flex_1())
          .child(h_flex().id(`tn-all-new-${m.key}`).h(20).flex_none().px(7).gap(5).items_center().rounded(6)
            .bg(alpha(color, 0.14)).hover(s => s.bg(alpha(color, 0.26))).cursor_pointer().tooltip(`New space on ${m.name}`)
            .on_mouse_down("left", stop)
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: mArg(m.key) }); })
            .child(ico("folder", 11, C.fg))
            .child(div().text_size(11).text_color(C.fg).child("New space")))))
      .when(!collapsed, el => el.children(m.spaces.map(sp => capsule(view, sp, m, compact, onPick, over(alpha(color, 0.09), under))).filter(Boolean))
        .child(newSpaceRow(`tn-all-new-${m.key}`, m, 24, "New space")));
  });
}

// ---- stats (inside the dock) ----
// Labelled bars with right-aligned mono values. The machine's name and meta are the sidebar heading's; the All
// view has no heading, so its stats keep a small one (head).
const bar = (label, pct, text) => h_flex().w_full().h(11).flex_none().gap(8).items_center()
  .child(div().w(48).flex_none().whitespace_nowrap().overflow_hidden().text_size(10).text_color(C.muted).child(label))
  .child(div().flex_1().min_w(0).h(2).rounded(1).bg(C.well).overflow_hidden()
    .child(div().h(2).rounded(1).w(`${Math.max(2, Math.min(100, pct))}%`).bg(level(pct, C.fg))))
  .child(div().w(STAT_TEXT_W).flex_none().text_right().whitespace_nowrap().truncate().font_family(MONO).text_size(9.5).text_color(C.fg).child(text));
function statsBlock(view, m, head) {
  const st = view.stats?.[m.key];
  const data = st?.data;
  const mini = (label, pct, value, tip) => h_flex().flex_1().min_w(0).h(12).gap(3).items_center().tooltip(tip)
    .child(div().flex_none().font_family(MONO).text_size(8.5).font_medium().text_color(mix(C.fg, C.muted, 0.2)).child(label))
    .child(div().flex_1().min_w(0).h(2).rounded(1).bg(C.well).overflow_hidden()
      .child(div().h(2).rounded(1).w(`${Math.max(2, Math.min(100, pct))}%`).bg(level(pct, C.fg))))
    .child(div().flex_none().font_family(MONO).text_size(8.5).font_medium().text_color(C.fg).child(value));
  return v_flex().id("tn-stats").w_full().flex_none().gap(4).opacity(m.offline ? 0.6 : 1)
    .when(head, el => el.child(h_flex().w_full().h(13).gap(5).items_center()
      .child(machineIcon(m, 11, C.muted))
      .child(div().flex_1().min_w(0).truncate().text_size(11).font_semibold().text_color(C.fg).child(m.name))
      .child(div().flex_none().font_family(MONO).text_size(9.5).text_color(m.offline ? C.amber : C.muted).child(metaText(view, m)))))
    .when(!!data, el => el.child(h_flex().w_full().h(12).gap(8).items_center()
      .child(mini("CPU", data.cpu ?? 0, `${data.cpu == null ? "–" : `${data.cpu}%`}`, `CPU ${data.cpu == null ? "–" : `${data.cpu}%`} · ${data.cores} cores`))
      .child(mini("MEM", data.memPct ?? 0, `${data.memPct == null ? "–" : `${data.memPct}%`}`, `Memory ${data.memText ?? "–"}`))
      .child(mini("DSK", diskUsed(data), `${diskUsed(data)}%`, `Disk ${diskFreeText(data)} free`))))
    .when(!data, el => el.child(div().font_family(MONO).text_size(9.5).text_color(C.muted)
      .child(st?.fail ? "stats unavailable" : "reading…")));
}

const FINISHED_KEY = "nightglass.justFinished";
const FINISHED_LIST_KEY = "nightglass.justFinishedList";
const FINISHED_TTL = 5 * 60 * 1000; // extra entries fade after 5 min; the latest finished agent stays until it works again
let prevStatus = new Map();
// Remember recently finished agents even after Herdr turns their "done" status into "idle" as soon as they are viewed.
export function trackFinished(snap) {
  const nowMs = Date.now();
  const now = new Map();
  const cur = new Map();
  for (const r of snap.rows) {
    if (!r.agent) continue;
    now.set(r.address, r.kind);
    cur.set(r.address, r);
  }
  const list = { ...(shared(FINISHED_LIST_KEY) ?? {}) };
  let latest = shared(FINISHED_KEY);
  let changed = false;
  for (const [addr, e] of Object.entries(list)) {
    if (!e || nowMs - e.at > FINISHED_TTL || !cur.has(addr)) { delete list[addr]; changed = true; }
  }
  for (const [addr, r] of cur) {
    const prev = prevStatus.get(addr);
    const kind = r.kind;
    if (prev === "working" && (kind === "done" || kind === "idle")) {
      list[addr] = { at: nowMs, title: r.title, short: r.short };
      latest = { address: addr, title: r.title, short: r.short, at: nowMs };
      changed = true;
      setShared(FINISHED_KEY, latest);
    }
    if ((kind === "working" || kind === "waiting") && list[addr]) { delete list[addr]; changed = true; }
    if (kind === "working" && latest?.address === addr) {
      latest = null;
      setShared(FINISHED_KEY, null);
    }
  }
  if (changed) setShared(FINISHED_LIST_KEY, list);
  prevStatus = now;
}

// Clickable rows in the dock: which agents are working, and a jump to the one that just finished.
function jumpRow(id, r, iconEl, label, tint, tip) {
  return h_flex().id(id).w_full().h(20).flex_none().gap(5).px(5).items_center().rounded(6)
    .bg(alpha(tint, 0.12)).cursor_pointer().hover(s => s.bg(alpha(tint, 0.22))).tooltip(tip)
    .on_mouse_down("left", stop).on_click(() => goAgent(r))
    .child(iconEl)
    .child(div().flex_1().min_w(0).whitespace_nowrap().truncate().text_size(10).text_color(C.fg).child(label))
    .child(div().flex_none().px(4).rounded(4).bg(tint).font_family(MONO).text_size(9.5).font_medium().text_color(C.ink).child(r.short));
}
function workWidget(view, snap) {
  const working = snap.rows.filter(r => r.agent && r.kind === "working").sort((a, b) => a.ms - b.ms);
  const fin = shared(FINISHED_KEY);
  const finRow = fin && snap.rows.find(r => r.address === fin.address);
  if (!working.length && !finRow) return null;
  const items = [];
  if (finRow) items.push(jumpRow("tn-finished", finRow, ico("check", 10, C.teal),
    `Just finished: ${finRow.title}`, C.teal, `Jump to the just-finished agent · ${finRow.short}`));
  for (const r of working.slice(0, 3)) items.push(jumpRow(`tn-working-${r.short}`, r, mark("working"),
    r.title, C.green, `Working · ${r.machineName} › ${r.spaceName}`));
  const more = working.length - 3;
  return v_flex().id("tn-work").w_full().flex_none().gap(3)
    .when(working.length > 0, el => el.child(h_flex().w_full().h(13).gap(5).items_center()
      .child(mark("working")).child(div().flex_none().font_family(MONO).text_size(9.5).text_color(C.muted)
        .child(`${working.length} working`))))
    .children(items)
    .when(more > 0 && boardEnabled(), el => el.child(h_flex().id("tn-work-more").w_full().h(16).flex_none().gap(5).px(5).items_center().rounded(6)
      .cursor_pointer().hover(s => s.bg(C.raised)).text_size(9.5).text_color(C.muted).tooltip("Every agent on one board")
      .on_mouse_down("left", stop).on_click(() => showBoard())
      .child(div().child(`+${more} more working · Board`))));
}

const hairline = () => div().w_full().h(1).flex_none().bg(C.rim);

// Top and bottom feather over the sidebar's scroll area, which scrolls without a bar (overflow_y_scroll).
// The gradient fades into the backdrop colour so content reaches the edge softly instead of being clipped hard.
const FEATHER_RECT = () => PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();
const feather = (top) => div().absolute().left(0).right(0).h(16).when(top, e => e.top(0)).when(!top, e => e.bottom(0))
  .child(globalThis.window.paint_path(FEATHER_RECT(),
    Background.linear_gradient(180, top ? C.wall : `${C.wall}00`, top ? `${C.wall}00` : C.wall))
    .absolute().top(0).left(0).size_full());

// The dock at the sidebar's bottom: collapsed it is the usage pills + stats; expanded, the usage panel stacks above the
// pills and the dock grows upward.
// The dock (usage row + stats) stays in the sidebar's flow at the bottom, a fixed size; only the
// expanded usage list floats, absolutely placed just above the dock and over the space list.
// The sidebar is two boxes in one block, flush on the backdrop (no fill, rim or shadow): the list box (flex) and,
// under it with a gap and a hairline, the widget box (usage + stats). Expanding usage grows the widget box upward and
// the list box shrinks and scrolls, so the two never touch.
const floatBox = (el) => el.rounded(16).overflow_hidden();
function dock(view, usage, stats, work) {
  return (floatBox(v_flex().id("tn-dock").w_full().flex_none().p(8).gap(8))).rounded_t(0).border_t(1).border_color(C.rim)
    .when(!!usage?.panel, el => el.child(usage.panel).child(hairline()))
    .when(!!usage, el => el.child(usage.head))
    .when(!!usage?.spend, el => el.child(bar(usage.spend.label, usage.spend.pct, usage.spend.text).id("tn-usage-spend")
      .opacity(usage.spend.stale ? 0.6 : 1).on_mouse_down("left", stop).tooltip(usage.spend.tip)))
    .when(!!work, el => el.child(work).child(hairline()))
    .when(!!stats, el => el.child(stats))
    .when(!!usage || !!stats || !!work, el => el.child(hairline()))
    .child(settingsRow((view.width ?? nodePx("sidebar") ?? 232) / zoom() < 180, view));
}

// Disk: a used bar like cpu/ram, and what's free as the text (df's Available, so the two agree).
const diskUsed = (data) => data.diskTotal > 0 ? Math.round(100 - data.diskFree / data.diskTotal * 100) : 0;
const diskFreeText = (data) => `${data.diskFree >= 100 ? Math.round(data.diskFree) : data.diskFree.toFixed(1)} GB free`;

// ---- tiles ----
// Tiles fill their row (flex), so they never depend on a measured width: the measured width can
// disagree with the laid-out one (zoom), which left a gap at the right or wrapped too early.
function tile(view, m, open) {
  const sel = open === m.key;
  const mc = machineColor(m.key);
  return v_flex().id(`tn-m-${m.key}`).flex_1().min_w(0).h(46).relative().items_center().justify_center().gap(4).px(5).rounded(9)
    .bg(sel ? C.raisedHi : C.raised).border(1).border_color(sel ? alpha(mc, 0.55) : CLEAR)
    .when(sel, el => el.shadow_md())
    .opacity(m.offline ? 0.62 : 1).cursor_pointer().tooltip(`${m.name} · ${m.summary}`)
    .hover(s => s.bg(C.raisedHi))
    .on_mouse_down("left", stop).on_click((_e, cx) => { view.goMachine(m.key); view.pollStats(cx, true); cx.notify(); })
    .on_mouse_down("right", pickColor(m))
    .child(machineGlyph(m.key, 20))
    .child(div().max_w_full().truncate().text_size(10).font_medium().when(sel, el => el.font_bold()).text_color(sel ? C.fg : mix(C.fg, C.muted, 0.15)).child(m.name))
    .when(!!m.light, el => el.child(light(m, 6, 6)));
}
// The All tile: no machine, so no color to pick; clicking it only changes what the sidebar lists.
// Herdr's ram ("sheep") tile, full color: the All tile's icon.
const sheep = (size) => image(`${M}/herdr.png`).size(size).rounded(Math.round(size / 4)).flex_none();

function allTile(view, snap, open) {
  const sel = open === ALL;
  const l = allLight(snap);
  return v_flex().id("tn-m-all").flex_1().min_w(0).h(46).relative().items_center().justify_center().gap(4).px(5).rounded(9)
    .bg(sel ? C.raisedHi : C.raised).border(1).border_color(sel ? alpha(C.hi, 0.4) : CLEAR)
    .when(sel, el => el.shadow_md())
    .cursor_pointer().tooltip("All machines")
    .hover(s => s.bg(C.raisedHi))
    .on_mouse_down("left", stop).on_click((_e, cx) => { view.setOpen(ALL); view.pollStats(cx, true); cx.notify(); })
    .child(sheep(20))
    .child(div().max_w_full().truncate().text_size(10).font_medium().when(sel, el => el.font_bold()).text_color(sel ? C.fg : mix(C.fg, C.muted, 0.15)).child("All"))
    .when(!!l, el => el.child(light({ light: l }, 6, 6)));
}

// Unreachable machines: a note under the tiles. Its x hides it until the set of unreachable machines changes; the
// dismissal is kept in shared state, so it survives a restart.
const OFFLINE_KEY = "nightglass.offlineDismissed";
const offlineKey = (snap) => snap.offline.map(m => m.key).sort().join(",");
function offlineNote(view, snap) {
  const off = snap.offline;
  const n = snap.rows.filter(r => r.agent && off.some(m => m.key === r.machine)).length;
  const one = off.length === 1;
  return h_flex().id("tn-offline").w_full().flex_none().pl(10).pr(4).py(6).gap(8).items_center().rounded(9)
    .bg(alpha(C.amber, 0.08)).border(1).border_color(alpha(C.amber, 0.35))
    .child(ico("wifi-off", 13, C.amber))
    .child(v_flex().flex_1().min_w(0).gap(1)
      .child(div().w_full().truncate().text_size(12).font_medium().text_color(C.fg)
        .child(`${off.map(m => m.name).join(", ")} ${one ? "is" : "are"} unreachable`))
      .when(n > 0, el => el.child(div().w_full().truncate().text_size(11).text_color(C.muted)
        .child(`${one ? "its" : "their"} ${n} agent${n === 1 ? "" : "s"} show the last known state`))))
    .child(h_flex().id("tn-offline-x").size(22).flex_none().justify_center().items_center().rounded(6)
      .cursor_pointer().hover(s => s.bg(C.raisedHi)).tooltip("Dismiss")
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); setShared(OFFLINE_KEY, offlineKey(snap)); cx.notify(); })
      .child(ico("win-close", 9, C.muted)));
}

// ---- the sidebar's chrome: the toggle and Settings at the bottom, the Board button by the counts ----
// The toggle is the last item at the sidebar's bottom-left corner in both states, same size and same place (the rail
// gives its row the box's 10 px padding, as the dock has), so a second click without moving the pointer undoes the first.
const toggleBtn = (isFull) => iconBtn("tn-toggle", "panel", 12, C.muted, CLEAR, isFull ? "Collapse sidebar" : "Expand sidebar", 26, 26,
  () => run("layout.resize", { id: "sidebar", px: isFull ? 56 : 264 }));
const newBtn = (view, snap, w, h) => iconBtn("tn-new", "plus", 12, C.accent, C.raised, "New", w, h, () => openNewMenu(snap, view.lastSpaces()));
// Files / Changes: the right column (layout node "panel"), kept per space by the sidebar role (header.js syncPanels). They sit
// by Settings, so they are there whatever the main area shows (the board, the empty view, a mod's pane).
function panelBtns(w, h, compact) {
  const root = layout();
  const panel = findNode(root, "panel"), body = findNode(root, "panel-body");
  if (!panel || !body) return [];
  const ck = changesKey(), c = shared(CHANGES_KEY);
  const changes = ck && c?.key === ck.key ? Number(c.n) || 0 : 0;
  const btn = (id, label, icon, extra) => {
    const on = !panel.hidden && body.active === id;
    return h_flex().id(`tn-panel-${id}`).h(h).min_w(w).px(extra && !compact ? 6 : 0).gap(4).flex_none().justify_center().items_center().rounded(8)
      .bg(on ? C.raised : CLEAR).cursor_pointer().hover(s => s.bg(on ? C.raisedHi : C.raised)).tooltip(compact && extra ? `${label} ${extra}` : label)
      .on_mouse_down("left", stop)
      .on_click(() => {
        if (on) run("layout.hide", { id: "panel" });
        else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
      })
      .child(ico(icon, 12, on ? C.fg : C.muted))
      .when(!!extra && !compact, el => el.child(div().font_family(MONO).text_size(9.5).text_color(C.amber).child(extra)));
  };
  // Git is a large floating dialog: fuller view, and a click beside it (or Esc) closes it at once.
  const git = h_flex().id("tn-panel-git").h(h).min_w(w).flex_none().justify_center().items_center().rounded(8)
    .bg(CLEAR).cursor_pointer().hover(s => s.bg(C.raised)).tooltip("Git graph (floating)")
    .on_mouse_down("left", stop)
    .on_click(() => openOverlay({ mod: "git-graph", kind: "dialog", modal: false, width: 820, height: 600 }))
    .child(ico("branch", 12, C.muted));
  return [btn("files", "Files", "file"), git, btn("changes", "Changes", "changes", changes > 0 ? `+${changes}` : "")];
}
// The settings icon button (its key in the tooltip), beside the toggle.
const settingsBtn = () => {
  const key = bindingOf("app.settings");
  return iconBtn("tn-settings", "settings", 12, C.muted, CLEAR, key ? `Settings (${key})` : "Settings", 26, 26, () => run("app.settings"));
};
// The dock's last row, the very bottom of the sidebar: the toggle and Settings, then the Android devices, Files and Changes at the right.
// `narrow`: under 200 px there is no room for the numbers beside their icons, once the devices button is there.
const QUEUE_H = 300, RECENT_H = 300;
const settingsRow = (narrow, view) => {
  const devices = devicesBtn(narrow ? 24 : 26, 26, narrow), tight = narrow && devices.length > 0;
  // Lift both popups above the dock and stats, so they never clip at the window bottom.
  const act = (id, name, tip, height, role) => iconBtn(id, name, 12, C.muted, CLEAR, tip, 26, 26, (e, cx) => {
    cx.stop_propagation();
    const y = Math.max(40, Math.round((view.height ?? 844) - height - 140));
    openOverlay({ mod: MOD, kind: "popup", frame: "none", width: 300, height, at: { x: 20, y }, props: { role } });
  });
  return h_flex().id("tn-dockrow").w_full().h(26).flex_none().gap(tight ? 0 : 2).items_center()
    .child(toggleBtn(true)).child(settingsBtn())
    .child(act("tn-queue", "send", "Queue a prompt for the focused agent", QUEUE_H, "queue"))
    .child(div().flex_1().min_w(0).h(1))
    .children(devices).children(panelBtns(tight ? 24 : 26, 26, tight));
};

// ---- popup: queue a prompt to the focused agent without switching to its terminal ----
export function renderQueue(view) {
  const p = props();
  const snap = snapshot();
  const target = view.qTarget?.() ?? snap.rows.find(r => r.focused && r.agent);
  const label = (k) => k === "waiting" ? "Needs you" : k === "working" ? "Working" : k === "done" ? "Done" : "Idle";
  const files = view.qFiles ?? [];
  const mention = /@([a-z0-9]*)$/i.exec(String(view.qInput?.value() ?? ""));
  const agents = snap.rows.filter(r => r.agent);
  const chipBtn = (txt, tip, act) => h_flex().h(20).px(6).items_center().rounded(5).bg(C.raised).cursor_pointer()
    .tooltip(tip).hover(s => s.bg(C.raisedHi)).on_mouse_down("left", stop).on_click(act)
    .child(div().font_family(MONO).text_size(11).text_color(C.fg).child(txt));
  return popupFrame("tn-queue").w_full().h(QUEUE_H).p(10).gap(6)
    .on_drop(e => view.qAttach?.(e.paths))
    .child(h_flex().w_full().h(20).gap(6).items_center()
      .child(mark(target?.kind ?? "idle"))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_semibold().text_color(C.fg)
        .child(target ? `Queue to ${target.title}` : "No agent focused"))
      .when(!!target, el => el.child(div().flex_none().text_size(9.5).text_color(C.muted).child(label(target.kind)))))
    .child(Textarea.new(view.qInput).w_full().flex_1().min_h(0).p(9).rounded(9).border_1().border_color(C.popupRim).bg(C.well).text_size(12).text_color(C.fg))
    // `@` mentions redirect the queued prompt to another agent without changing the current focus.
    .when(!!mention, el => el.child(h_flex().w_full().h(28).flex_none().gap(5).items_center().overflow_x_scroll()
      .child(div().flex_none().text_size(9.5).text_color(C.muted).child("@"))
      .children(agents.filter(a => a.short.toLowerCase().startsWith(mention[1].toLowerCase())).slice(0, 8)
        .map(a => h_flex().h(20).flex_none().px(6).gap(4).items_center().rounded(6).cursor_pointer()
          .bg(alpha(machineColor(a.machine), 0.18)).hover(s => s.bg(alpha(machineColor(a.machine), 0.34)))
          .on_mouse_down("left", stop).on_click(() => view.qMention?.(a.short))
          .child(div().font_family(MONO).text_size(10).font_medium().text_color(C.fg).child(a.short))
          .child(div().max_w(90).truncate().text_size(9.5).text_color(C.muted).child(a.title))))))
    // Attachment previews: images get a real thumbnail, other files a type tile; × removes one.
    .when(files.length > 0, el => el.child(h_flex().w_full().h(32).flex_none().gap(5).items_center().overflow_x_scroll()
      .children(files.map(f => {
        const thumb = view.qThumbs?.[f];
        return h_flex().h(30).flex_none().gap(5).px(5).items_center().rounded(7).bg(C.raised)
          .child(h_flex().relative().size(22).flex_none().rounded(4).bg(alpha(C.accent, 0.18)).justify_center().items_center()
            .child(ico("file", 11, C.accent))
            .when(!!thumb, e => e.child(image(`queue-thumb/${thumb}`).absolute().top(0).left(0).size(22).rounded(4))))
          .child(div().max_w(150).truncate().text_size(10).text_color(C.fg).child(f.split(/[\\/]/).pop()))
          .child(h_flex().h(16).px(3).items_center().rounded(4).cursor_pointer().hover(s => s.bg(C.raisedHi))
            .tooltip("Remove attachment").on_mouse_down("left", stop).on_click(() => view.qRemove?.(f))
            .child(ico("win-close", 7, C.muted)));
      }))))
    .child(h_flex().w_full().h(24).gap(6).items_center()
      .child(ico("file", 11, C.muted))
      .child(div().flex_1().min_w(0).truncate().text_size(10).text_color(C.muted)
        .child(files.length ? `${files.length} file${files.length > 1 ? "s" : ""} attached` : "Drop or attach images / files"))
      .child(h_flex().h(22).px(7).gap(4).items_center().rounded(6).bg(C.raised).cursor_pointer().hover(s => s.bg(C.raisedHi))
        .on_mouse_down("left", stop).on_click(() => view.qPick?.())
        .child(ico("plus", 10, C.fg))
        .child(div().text_size(10).font_medium().text_color(C.fg).child("Attach"))))
    .child(h_flex().w_full().h(24).flex_none().items_center().justify_between()
      .child(h_flex().gap(4).items_center()
        .child(chipBtn("↑", "Previous prompt", () => view.qHistory?.(1)))
        .child(chipBtn("↓", "Next prompt", () => view.qHistory?.(-1)))
        .child(div().ml(3).text_size(9.5).text_color(C.dim).child("Ctrl+Enter · Esc")))
      .child(h_flex().h(24).px(10).items_center().rounded(7).bg(C.accent).cursor_pointer().hover(s => s.bg(mix(C.accent, C.ink, 0.15)))
        .on_mouse_down("left", stop).on_click(() => view.qSend?.())
        .child(div().text_size(10.5).font_semibold().text_color(C.onAccent).child("Send"))));
}

// ---- popup: the five most recently active agents, with their true status and time ----
export function renderRecent() {
  const p = props();
  const snap = snapshot();
  const recent = snap.rows.filter(r => r.agent).sort((a, b) => a.ms - b.ms).slice(0, 5);
  const close = () => closeOverlay(p.overlay);
  const label = (k) => k === "waiting" ? "Needs you" : k === "working" ? "Working" : k === "done" ? "Done" : "Idle";
  const color = (k) => k === "waiting" ? C.red : k === "working" ? C.green : k === "done" ? C.teal : C.idle;
  return popupFrame("tn-recent").w_full().h(RECENT_H).p(10).gap(3)
    .child(h_flex().w_full().h(22).gap(6).px(6).items_center()
      .child(ico("clock", 12, C.muted))
      .child(div().flex_1().min_w(0).truncate().text_size(11).font_semibold().text_color(C.fg).child("Recent agents"))
      .child(div().flex_none().font_family(MONO).text_size(9.5).text_color(C.dim).child("by time")))
    .children(recent.map(r => h_flex().id(`tn-rec-${r.short}`).w_full().h(55).flex_none().gap(7).px(7).items_center().rounded(9)
      .cursor_pointer().hover(s => s.bg(C.raised))
      .on_mouse_down("left", stop).on_click(() => { close(); goAgent(r); })
      .child(mark(r.kind))
      .child(v_flex().flex_1().min_w(0).gap(0)
        .child(div().w_full().truncate().line_height("14px").text_size(11).text_color(C.fg).child(r.title))
        .child(h_flex().w_full().gap(6).items_center().line_height("12px")
          .child(div().flex_none().text_size(9.5).font_medium().text_color(color(r.kind)).child(label(r.kind)))
          .child(div().flex_none().font_family(MONO).text_size(9.5).text_color(C.dim).child(dur(r.ms)))
          .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(9.5).text_color(C.muted).child(r.machineName)))
        .child(div().w_full().truncate().line_height("12px").text_size(9.5).text_color(C.dim).child(r.report || r.now || "")))
      .child(div().flex_none().px(5).rounded(4).bg(machineColor(r.machine)).font_family(MONO).text_size(9.5).font_medium().text_color(C.ink).child(r.short))));
}
// ---- popup: layout update available (fingerprint mismatch with the latest MyHerdr release) ----
export function renderUpdate(view) {
  const u = shared("nightglass.update.pending") ?? {};
  const changes = u.changes ?? [];
  const st = view.upd ?? {};
  const btn = (label, primary, onPress, disabled) => h_flex().h(28).px(12).items_center().rounded(7).cursor_pointer()
    .bg(primary ? C.accent : C.raised).opacity(disabled ? 0.5 : 1)
    .hover(s => s.bg(primary ? mix(C.accent, C.ink, 0.15) : C.raisedHi))
    .on_mouse_down("left", stop).on_click(() => { if (!disabled) onPress?.(); })
    .child(div().text_size(11).font_semibold().text_color(primary ? C.onAccent : C.fg).child(label));
  return popupFrame("tn-update").w_full().h(280).p(14).gap(8)
    .child(h_flex().w_full().h(24).gap(7).items_center()
      .child(ico("changes", 14, C.accent))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_semibold().text_color(C.fg).child("Layout update available"))
      .child(div().flex_none().px(6).py(2).rounded(5).bg(C.raised).font_family(MONO).text_size(9.5).text_color(C.muted).child(String(u.version ?? "new"))))
    .child(div().w_full().text_size(10.5).text_color(C.muted)
      .child("GitHub Release 上有新版本，本地指纹与发布版本不一致。一键更新 layout、themes 和 mods："))
    .child(v_flex().w_full().flex_1().min_h(0).gap(3).overflow_y_scroll()
      .children(changes.slice(0, 12).map(rel => h_flex().w_full().h(18).flex_none().gap(5).px(6).items_center().rounded(4).bg(C.well)
        .child(ico("file", 10, C.muted))
        .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(9.5).text_color(C.fg).child(rel))))
      .when(changes.length > 12, el => el.child(div().px(6).text_size(9.5).text_color(C.dim).child(`+${changes.length - 12} more files`))))
    .when(!!st.msg, el => el.child(div().w_full().truncate().text_size(10).text_color(st.ok ? C.green : C.amber).child(st.msg)))
    .child(h_flex().w_full().h(30).flex_none().justify_end().gap(8)
      .child(btn("Later", false, () => view.updLater?.(), !!st.busy))
      .child(btn(st.busy ? "Updating…" : "Update now", true, () => view.updApply?.(), !!st.busy)));
}

// A press that no control takes drags the window (the layout's window_drag on the sidebar block): any empty part of the
// sidebar, as the title row. Every control stops its own left press (`.on_mouse_down("left", stop)`), so pressing a row,
// tile, capsule or button never moves the window. (The window buttons are the title row's, winbuttons.js.)
// macOS draws its own traffic lights at the layout's traffic_lights; the first row starts below them.
const macInset = () => window()?.platform === "macos" ? 18 : 0;
const zoom = () => Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1;

// The brand row: logo, "herdr", "+". It drags the window (the sidebar block's window_drag); the toggle and the window
// buttons are elsewhere (the dock's last row, the title row).
function brand(view, snap) {
  const wins = ownButtons();
  return h_flex().id("tn-brand").w_full().h(26).flex_none().gap(4).items_center()
    .child(h_flex().size(20).flex_none().ml(2).rounded(6).bg(C.accent).justify_center().items_center().child(ico("logo", 12, C.onAccent)))
    .child(div().flex_1().min_w(0).pl(5).text_size(13).font_semibold().text_color(C.fg).truncate().child("herdr"))
    .when(boardEnabled(), el => el.child(boardBtn(snap, 24, 24, false)))
    .child(newBtn(view, snap, 26, 26))
    // A layout without the title row (an older saved one with these mods): the window buttons stay here.
    .when(wins.length > 0, el => el.child(div().w(1).h(14).flex_none().mx(2).bg(C.rim)).children(wins));
}
const hasTitlebar = () => { const n = findNode(layout(), "titlebar"); return !!n && !n.hidden; };
const ownButtons = () => hasTitlebar() ? [] : windowButtons(20);

const sampleTerm = (snap) => snap.rows.map(r => r.short).filter(Boolean)
  .sort((a, b) => (parseInt(a.slice(1)) || 0) - (parseInt(b.slice(1)) || 0))[0] ?? "t1";
const searchHint = (snap) => `Jump to an agent, ${sampleTerm(snap)}, or a command`;
const waitingCount = (snap) => snap.rows.filter(r => r.agent && r.kind === "waiting").length;
// The Board toggle: its icon and the waiting count (a tooltip says the rest).
function boardBtn(snap, w, h, label) {
  const on = boardShown(), n = waitingCount(snap);
  // With a count it grows to fit it (min_w keeps the icon-only size): the badge never spills out of the button.
  return h_flex().id("tn-board-pill").min_w(w).when(label || n > 0, el => el.px(7)).when(!label && !n, el => el.w(w)).h(h).flex_none().gap(5).justify_center().items_center().rounded(h >= 30 ? 15 : h >= 26 ? 9 : 7)
    .bg(on ? C.raised : CLEAR).when(on, el => el.shadow_md())
    .cursor_pointer().hover(s => s.bg(on ? C.raisedHi : C.raised)).tooltip(on ? "Back to the terminals" : "Every agent on one board")
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => { cx.stop_propagation(); if (on) showTerminals(); else showBoard(); cx.notify(); })
    .child(ico("board", 12, on ? C.fg : C.muted))
    .when(label, el => el.child(div().text_size(10).font_medium().text_color(on ? C.fg : C.muted).child("Board")))
    .when(n > 0, el => el.child(div().px(4).rounded(4).bg(C.red).font_family(MONO).text_size(9.5).font_medium().text_color(C.ink).child(String(n))));
}
function searchRow(view, snap) {
  const key = bindingOf("app.palette");
  const hint = searchHint(snap);
  const wide = (view.width ?? nodePx("sidebar") ?? 232) / zoom() >= 210;
  const has = !!(view.filterText ?? "");
  return h_flex().w_full().h(26).flex_none().gap(6).items_center()
    .child(h_flex().id("tn-search").flex_1().min_w(0).h(26).pl(10).pr(5).gap(6).items_center().rounded(13).overflow_hidden()
      .bg(C.well).border(1).border_color(has ? alpha(C.accent, 0.55) : C.rim).text_size(11)
      .tooltip(key ? `${hint} (${key})` : hint)
      .on_mouse_down("left", stop)
      .on_click(() => view.searchInput?.focus())
      .child(ico("search", 12, has ? C.accent : C.muted))
      .child(Input.new(view.searchInput).flex_1().min_w(0).h(22).text_size(11).text_color(C.fg))
      .when(has, el => el.child(h_flex().h(18).px(4).items_center().rounded(5).cursor_pointer().tooltip("Clear search")
        .hover(s => s.bg(C.raised)).on_mouse_down("left", stop).on_click((e, cx) => { cx.stop_propagation(); view.clearSearch?.(); })
        .child(ico("win-close", 8, C.muted))))
      .when(!has && !!key && wide, el => el.child(h_flex().h(18).px(5).items_center().rounded(5).bg(C.raised)
        .font_family(MONO).text_size(9.5).text_color(C.muted).cursor_pointer().tooltip("Open command palette")
        .on_mouse_down("left", stop).on_click((e, cx) => { cx.stop_propagation(); run("app.palette"); }).child(key))));
}

// What needs you, on any machine (the tiles and spaces below show only the open one). Calm: nothing does, with the
// counts. Otherwise the first agent by today's order (waiting first, then newest) by title and id, "+N" for the
// others; a click focuses it and leaves the board. 32 high either way, so nothing shifts when an agent starts waiting.
function attentionTip(snap, att) {
  if (!att.length) return `Nothing needs you · ${summary(snap)}`;
  const r = att[0], more = att.length - 1;
  return [r.title, `${r.kind === "waiting" ? "Waiting on you" : "Finished"} · ${r.machineName} › ${r.spaceName}`, r.report || r.program?.name || "",
    more > 0 ? `${more} more need${more === 1 ? "s" : ""} you` : ""].filter(Boolean).join("\n");
}
const goAgent = (r) => { run("agent.focus", { terminal: r.address }); if (boardShown()) showTerminals(); };
function attentionRow(view, snap, withBoard) {
  const att = attention(snap);
  const wide = (view.width ?? nodePx("sidebar") ?? 232) / zoom() >= 205;
  const base = h_flex().id("tn-chip").w_full().h(27).flex_none().gap(6).items_center().rounded(9).on_mouse_down("left", stop);
  const board = withBoard && boardEnabled() ? boardBtn(snap, 24, 22, true) : null; // the All view has no heading to hold it
  if (!att.length) {
    return base.pl(8).pr(8).bg(C.well).border(1).border_color(C.rim).tooltip(attentionTip(snap, att))
      .child(ico("check-circle", 12, C.green))
      .child(div().flex_1().min_w(0).whitespace_nowrap().truncate().text_size(11).text_color(C.fg).child("All clear"))
      .when(wide, el => el.child(div().flex_none().whitespace_nowrap().font_family(MONO).text_size(9.5).text_color(C.muted).child(summary(snap))))
      .when(!!board, el => el.pr(3).child(board));
  }
  const r = att[0], more = att.length - 1;
  const waiting = r.kind === "waiting";
  const tint = waiting ? C.red : C.green;
  return base.pl(8).pr(5).bg(alpha(tint, waiting ? 0.16 : 0.12)).border(1).border_color(alpha(tint, waiting ? 0.45 : 0.35))
    .cursor_pointer().hover(s => s.bg(alpha(tint, waiting ? 0.24 : 0.18)).border_color(alpha(tint, waiting ? 0.6 : 0.5)))
    .tooltip(attentionTip(snap, att))
    .on_mouse_down("left", stop).on_click(() => goAgent(r))
    .child(waiting ? mark("waiting") : ico("check", 12, C.green))
    .child(div().flex_1().min_w(0).whitespace_nowrap().truncate().text_size(11).text_color(C.fg).child(r.title))
    .child(div().flex_none().px(5).py(1).rounded(5).bg(waiting ? C.red : machineColor(r.machine)).font_family(MONO).text_size(9.5)
      .font_medium().text_color(C.ink).child(r.short))
    .when(more > 0 && wide, el => el.child(div().flex_none().font_family(MONO).text_size(9.5).text_color(C.muted).child(`+${more}`)))
    .when(!!board, el => el.child(board));
}

// ---- sidebar dashboard: Needs you / Working / Just finished, with everything idle folded away ----
const SEC_KEY = "nightglass.sidebarSections";
const secMap = () => { try { return JSON.parse(localStorage.getItem(SEC_KEY) ?? "{}") ?? {}; } catch { return {}; } };
const secOpen = (key, def) => { const m = secMap(); return m[key] === undefined ? def : !!m[key]; };
const toggleSec = (key, def, cx) => {
  const m = secMap(); m[key] = !secOpen(key, def);
  try { localStorage.setItem(SEC_KEY, JSON.stringify(m)); } catch { /* storage unavailable */ }
  cx.notify();
};

function sectionLabel(label, count) {
  return h_flex().w_full().h(18).flex_none().gap(6).px(4).items_center()
    .child(div().font_family(MONO).text_size(10).font_bold().text_color(mix(C.fg, C.muted, 0.15)).child(label))
    .when(count > 0, el => el.child(div().font_family(MONO).text_size(10).font_medium().text_color(C.muted).child(`· ${count}`)))
    .child(div().flex_1().h(1).bg(C.rim));
}

const agentLabel = (k) => k === "waiting" ? "等你" : k === "working" ? "工作中" : k === "done" ? "已完成" : "空闲";
const agentTint = (k) => k === "waiting" ? C.red : k === "working" ? C.green : k === "done" ? C.teal : C.muted;
const barTint = (k) => k === "waiting" ? C.amber : k === "working" ? C.green : k === "done" ? C.teal : C.idle;

function compactAgentRow(view, r, kind, scope) {
  const k = kind ?? r.kind;
  const done = k === "done";
  const waiting = k === "waiting";
  const baseBg = done ? (C.light ? "#dff2ef" : "#244241") : CLEAR;
  const hoverBg = done ? (C.light ? "#d3ebe6" : "#2b4e4c") : waiting ? alpha(C.amber, 0.10) : C.raised;
  const chip = div().flex_none().px(5).rounded(4).bg(machineColor(r.machine)).font_family(MONO).text_size(9.5).font_medium().text_color(C.ink).child(r.short);
  const sep = () => div().flex_none().font_family(MONO).text_size(10).text_color(C.muted).child("·");
  const metaTone = mix(C.fg, C.muted, 0.18);
  return h_flex().id(`tn-${scope}-${r.address}`).w_full().h(34).flex_none().gap(7).pl(10).pr(8).items_center().rounded(8)
    .bg(baseBg).hover(s => s.bg(hoverBg)).cursor_pointer()
    .tooltip(`${r.title} · ${r.machineName} · ${r.short}${r.report ? ` · ${r.report}` : ""}`)
    .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); goAgent(r); })
    .when(k === "idle", el => el.child(div().size(8).flex_none().rounded(4).border(1.5).border_color(C.idle)))
    .when(k !== "idle", el => el.child(div().size(7).flex_none().rounded(4).bg(agentTint(k))))
    .child(v_flex().flex_1().min_w(0).gap(1)
      .child(div().w_full().truncate().line_height("14px").text_size(12).font_bold().text_color(C.fg).child(r.title))
      .child(h_flex().w_full().gap(4).items_center().line_height("12px")
        .child(div().flex_none().font_family(MONO).text_size(10).font_bold().text_color(agentTint(k)).child(agentLabel(k)))
        .child(sep())
        .child(div().flex_none().font_family(MONO).text_size(10).font_medium().text_color(metaTone).child(dur(r.ms)))
        .child(sep())
        .child(div().min_w(0).truncate().font_family(MONO).text_size(10).font_medium().text_color(metaTone).child(r.machineName))
        .when(done, el => el.child(div().flex_none().font_family(MONO).text_size(10).text_color(C.teal).child("· 查看结果 →")))))
    .child(h_flex().flex_none().gap(4).items_center()
      .when(r.focused, el => el.child(div().size(5).flex_none().rounded(3).bg(C.fg)))
      .child(chip));
}
const chevron = (open) => div().relative().size(10).flex_none()
  .child(ico("chevron-right", 9, C.muted).absolute().top(0).left(0).opacity(open ? 0 : 1).transition("opacity", { duration: 140, easing: "ease-out" }))
  .child(ico("chevron-down", 9, C.muted).absolute().top(0).left(0).opacity(open ? 1 : 0).transition("opacity", { duration: 140, easing: "ease-out" }));

const foldRow = (id, label, countText, open, onToggle) => h_flex().id(id).w_full().h(27).flex_none().gap(6).px(6).items_center().rounded(6)
  .bg(CLEAR).cursor_pointer().hover(s => s.bg(C.raised))
  .on_mouse_down("left", stop).on_click(onToggle)
  .child(div().text_size(11).font_bold().text_color(mix(C.fg, C.muted, 0.15)).child(label))
  .when(!!countText, el => el.child(div().font_family(MONO).text_size(10).font_medium().text_color(C.muted).child(countText)))
  .child(div().flex_1())
  .child(chevron(open));

function full(base, view, snap, open, w) {
  const all = open === ALL;
  const m = open && !all ? snap.mBy.get(open) : null;
  const sm = all ? statsMachine(snap, open) : m;
  // At most 3 per row, as few rows as that allows, spread evenly (4 tiles: 2 x 2); each row fills the width.
  const tiles = [allTile(view, snap, open), ...snap.machines.map(mm => tile(view, mm, open))];
  const cols = Math.ceil(tiles.length / Math.ceil(tiles.length / 3));
  const tileRows = [];
  for (let i = 0; i < tiles.length; i += cols) tileRows.push(h_flex().w_full().flex_none().gap(4).children(tiles.slice(i, i + cols)));
  const usage = usageParts(view);
  const stats = sm ? statsBlock(view, sm, all) : null;
  const spacer = div().w_full().h(4).flex_none();
  const waiting = snap.rows.filter(r => r.agent && r.kind === "waiting").sort((a, b) => a.ms - b.ms);
  const working = snap.rows.filter(r => r.agent && r.kind === "working").sort((a, b) => a.ms - b.ms);
  const finStore = shared(FINISHED_LIST_KEY) ?? {};
  const latestFin = shared(FINISHED_KEY);
  const nowMs = Date.now();
  const finSeen = new Set();
  const finished = snap.rows.filter(r => r.agent).map(r => {
    const tr = finStore[r.address];
    const latest = latestFin?.address === r.address ? latestFin : null;
    const fresh = tr && nowMs - tr.at <= FINISHED_TTL;
    const at = latest?.at ?? tr?.at;
    if (r.kind === "done") {
      finSeen.add(r.address);
      return { ...r, ms: at && at > nowMs - r.ms ? Math.max(0, nowMs - at) : r.ms };
    }
    if (r.kind === "idle" && (fresh || latest)) {
      finSeen.add(r.address);
      return { ...r, ms: Math.max(0, nowMs - at) };
    }
    return null;
  }).filter(Boolean).sort((a, b) => a.ms - b.ms).slice(0, 5);
  const idleCount = snap.rows.filter(r => r.kind === "idle").length;
  const restOpen = secOpen("rest", false);
  const recentOpen = secOpen("recent", false);
  const recentRows = snap.rows.filter(r => r.agent && !["waiting", "working", "done"].includes(r.kind) && !finSeen.has(r.address))
    .sort((a, b) => a.ms - b.ms).slice(0, 5);
  const recentBlock = !recentRows.length ? null : v_flex().id("tn-recent5").w_full().flex_none().gap(4)
    .child(foldRow("tn-sec-recent", "最近 agents", String(recentRows.length), recentOpen, (_e, cx) => toggleSec("recent", false, cx)))
    .when(recentOpen, el => el.child(v_flex().w_full().flex_none().gap(2).children(recentRows.map(r => compactAgentRow(view, r, r.kind, "recent")))));
  const restBlock = v_flex().w_full().flex_none().gap(5)
    .child(foldRow("tn-rest-toggle", "Workspace", `${idleCount} 个 idle`, restOpen, (_e, cx) => toggleSec("rest", false, cx)))
    .when(restOpen, el => el.child(v_flex().w_full().flex_none().gap(6)
      .child(v_flex().w_full().flex_none().gap(3).children(tileRows))
      .when(snap.offline.length > 0 && shared(OFFLINE_KEY) !== offlineKey(snap), e => e.child(offlineNote(view, snap)))
      .when(all, e => e.child(v_flex().id("tn-caps").w_full().flex_none().gap(4)
        .children(allGroups(view, snap, false, (mm, cx) => { view.goMachine(mm.key); view.pollStats(cx, true); cx.notify(); }, null, C.wall))))
      .when(!!m, e => e.child(v_flex().id("tn-caps").w_full().flex_none().gap(2)
        .child(sectionTitle(view, snap, m))
        .children(m.spaces.map(sp => capsule(view, sp, m, false, undefined, C.wall)).filter(Boolean))
        .child(newSpaceRow("tn-newspace", m, 24, `New space on ${m.name}`))))));
  const footer = v_flex().w_full().flex_none().gap(0).pt(2).pb(0)
    .when(!!recentBlock, el => el.child(recentBlock))
    .when(!restOpen, el => el.child(restBlock));
  return base.gap(2)
    .child(floatBox(v_flex().w_full().flex_1().min_h(0).relative().px(8).pt(8 + macInset()).pb(1).gap(6))
      .child(brand(view, snap))
      .child(v_flex().w_full().flex_1().min_h(0).relative()
        .child(v_flex().id("tn-body").w_full().h_full().min_h(0).gap(8).pt(10).pb(14).overflow_y_scroll()
          .child(v_flex().w_full().flex_none().gap(4).child(searchRow(view, snap)))
          .when(restOpen, el => el.child(restBlock))
          .when(waiting.length > 0, wrap => wrap.child(v_flex().w_full().flex_none().gap(4)
            .child(sectionLabel("WAITING", waiting.length))
            .children(waiting.map(r => compactAgentRow(view, r, "waiting", "waiting")))))
          .when(working.length > 0, wrap => wrap.child(v_flex().w_full().flex_none().gap(4)
            .child(sectionLabel("WORKING", working.length))
            .children(working.map(r => compactAgentRow(view, r, "working", "working")))))
          .when(finished.length > 0, wrap => wrap.child(v_flex().w_full().flex_none().gap(4)
            .child(sectionLabel("JUST FINISHED", finished.length))
            .children(finished.map(r => compactAgentRow(view, r, "done", "done")))))
          .child(div().w_full().flex_1().min_h(6)))
        .child(feather(true)).child(feather(false)))
      .child(footer)
    )
    .child(dock(view, usage, stats, null));
}

// ---- rail ----
function rail(base, view, snap) {
  const att = attention(snap);
  const waiting = att[0]?.kind === "waiting";
  const btn = (id, tip, press, child, on) => h_flex().id(id).w(36).h(32).flex_none().justify_center().items_center().rounded(9)
    .bg(on ? C.raised : CLEAR).cursor_pointer().hover(s => s.bg(C.raisedHi)).tooltip(tip)
    .on_mouse_down("left", stop).on_click(press).child(child);
  const board = boardShown();
  const wins = ownButtons();
  return floatBox(base).items_center().pt(10 + macInset()).pb(10).gap(8)
    // the middle scrolls (short windows); Files / Changes / Settings and the toggle below stay
    .child((v_flex().id("tn-rail-mid").w_full().flex_1().min_h(0).items_center().gap(8).overflow_y_scroll())
      .when(wins.length > 0, el => el.child(v_flex().flex_none().gap(2).items_center().children(wins)))
      .child(h_flex().size(28).flex_none().rounded(8).bg(C.accent).justify_center().items_center().child(ico("logo", 16, C.onAccent)))
      .child(newBtn(view, snap, 36, 32))
      .child(btn("tn-search", `${searchHint(snap)}${bindingOf("app.palette") ? ` (${bindingOf("app.palette")})` : ""}`, () => run("app.palette"), ico("search", 14, C.muted)))
      .when(boardEnabled(), el => el.child(h_flex().id("tn-board-pill").w(36).h(32).flex_none().relative().justify_center().items_center().rounded(9)
        .bg(board ? C.raised : CLEAR).cursor_pointer().hover(s => s.bg(board ? C.raisedHi : C.raised))
        .tooltip(board ? "Back to the terminals" : "Every agent on one board")
        .on_mouse_down("left", stop).on_click((_e, cx) => { if (board) showTerminals(); else showBoard(); cx.notify(); })
        .child(ico("board", 14, board ? C.fg : C.muted))
        .when(waitingCount(snap) > 0, e => e.child(div().absolute().top(1).right(1).px(4).rounded(5).bg(C.red).font_family(MONO).text_size(9.5)
          .font_medium().text_color(C.ink).child(String(waitingCount(snap)))))))
      .child(btn("tn-chip", attentionTip(snap, att), () => { if (att[0]) goAgent(att[0]); },
        att.length ? (waiting ? mark("waiting") : ico("check", 14, C.green)) : ico("check-circle", 14, C.green)))
      .child(div().w(24).h(1).flex_none().my(2).bg(C.rim))
      .child(v_flex().id("tn-rail-machines").w_full().flex_none().items_center().gap(8)
        .child(h_flex().id("tn-rm-all").w(40).h(40).flex_none().relative().justify_center().items_center().rounded(10)
          .bg(C.raised).cursor_pointer().tooltip("All machines")
          .hover(s => s.bg(C.raisedHi))
          .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); setPressed(anchorRight(e)); })
          .on_click(() => openSpaces(snap, ALL))
          .child(sheep(24))
          .when(!!allLight(snap), el => el.child(light({ light: allLight(snap) }, 4, 4))))
        .children(snap.machines.map(m => h_flex().id(`tn-rm-${m.key}`).w(40).h(40).flex_none().relative().justify_center().items_center().rounded(10)
          .bg(C.raised).opacity(m.offline ? 0.62 : 1).cursor_pointer().tooltip(`${m.name} · ${m.summary}`)
          .hover(s => s.bg(C.raisedHi))
          .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); setPressed(anchorRight(e)); })
          .on_mouse_down("right", pickColor(m))
          .on_click(() => openSpaces(snap, m.key))
          .child(machineIcon(m, 16, machineColor(m.key)))
          .when(!!m.light, el => el.child(light(m, 4, 4))))))
    )
    .child((v_flex().w_full().flex_none().items_center().gap(4))
      .children(devicesBtn(36, 32, true)).children(panelBtns(36, 32, true))
      .child(btn("tn-settings", bindingOf("app.settings") ? `Settings (${bindingOf("app.settings")})` : "Settings", () => run("app.settings"), ico("settings", 15, C.muted)))
      // the toggle is last, in a row with the full sidebar's 10 px padding: it sits where it does in the dock
      .child(h_flex().w_full().flex_none().pl(10).child(toggleBtn(false))));
}

export function renderSidebar(view) {
  const snap = snapshot();
  syncPanels(view); // the Files / Changes panel per space: one per window, kept here (the dock holds its buttons)
  syncSeam(view); // the seamless look for an agent and its emulator alone in a tab (seam.js)
  syncPaneTint(view); // opt-in: the terminal cards in the active machine's colour
  setAgentOrder(snap.rows.filter(r => r.agent).map(r => r.address));
  const w = view.width ?? nodePx("sidebar") ?? 232;
  const base = v_flex().id("tn-sidebar").size_full().overflow_hidden()
    .on_size_change((size, cx) => {
      if (Math.abs((view.width ?? 0) - size.width) >= 1 || Math.abs((view.height ?? 0) - size.height) >= 1) { view.width = size.width; view.height = size.height; cx.notify(); }
    });
  return w < 160 ? rail(base, view, snap) : full(base, view, snap, view.openKey(snap), w);
}

// ---- popup: New ----
const popRow = (id, lead, label, trail, onPick) => h_flex().id(id).w_full().h(NM_ROW).flex_none().px(8).gap(8).items_center().rounded(4)
  .text_size(12).text_color(C.fg).cursor_pointer().hover(s => s.bg(C.raised))
  .on_click(onPick).child(lead).child(div().flex_1().min_w(0).truncate().child(label)).when(!!trail, el => el.child(trail));
const dimText = (t) => div().px(8).py(6).text_size(12).text_color(C.muted).child(t);

export function renderNewMenu(view) {
  const p = props();
  const snap = snapshot();
  const ms = menuMachines(snap);
  const h = p.h ?? newMenuHeight(snap, p.last);
  const closeFly = () => { if (view.fly) { closeOverlay(view.fly.id); view.fly = null; } };
  const pick = (fn) => () => { closeFly(); closeOverlay(p.overlay); fn(); };
  // Open the flyout beside this row (replacing another machine's); one at a time.
  const openFly = (m, target, e) => {
    if (view.fly?.key === m.key) return;
    closeFly();
    const id = openOverlay({ mod: MOD, kind: "popup", frame: "none", width: FLY_W, height: flyHeight(cachedAgents(m.key).filter(a => a.installed).length || 3),
      at: anchorRight(e), props: { role: "agentmenu", machine: m.key, name: m.name, target, parent: p.overlay } });
    view.fly = { key: m.key, id };
  };
  const hint = bindingOf("tab.new");
  const sections = ms.map((m, i) => {
    const target = targetSpace(snap, m.key, p.last);
    return v_flex().w_full().flex_none()
      .when(i > 0, el => el.child(div().w_full().h(1).flex_none().mx(2).my(4).bg(C.rim)))
      .child(h_flex().w_full().h(NM_HEAD).flex_none().px(8).gap(6).items_center()
        .child(machineIcon(m, 12, machineColor(m.key)))
        .child(div().flex_1().min_w(0).truncate().text_size(12).font_semibold().text_color(C.muted).child(m.name)))
      .child(popRow(`nm-space-${m.key}`, ico("folder", 14, C.muted), "New space", null, pick(() => run("space.new", { machine: mArg(m.key) })))
        .on_hover((hv) => { if (hv) closeFly(); }))
      .when(!!target, el => el.child(popRow(`nm-term-${m.key}`, ico("terminal", 14, C.muted), "New terminal tab",
        i === 0 && hint ? div().flex_none().font_family(MONO).text_size(10.5).text_color(C.muted).child(hint) : null,
        pick(() => run("tab.new", { space: target })))
        .on_hover((hv) => { if (hv) closeFly(); })))
      .child(popRow(`nm-agent-${m.key}`, ico("cpu", 14, C.muted), "Agent", div().flex_none().text_size(15).text_color(C.muted).child("›"), () => {})
        .on_mouse_move((e) => openFly(m, target, e))
        .on_mouse_down("left", (e) => openFly(m, target, e))); // touch: no hover
  });
  return popupFrame("tn-newmenu").w_full().h(h)
    .overflow_y_scrollbar().p(6)
    .children(sections)
    .when(ms.length === 0, el => el.child(dimText("No machines connected")));
}

// ---- popup: the agents installed on one machine (flyout of New) ----
export function renderAgentMenu(view) {
  const p = props();
  const all = view.agents ?? [];
  const list = all.filter(a => a.installed);
  const pick = (a) => () => {
    closeOverlay(p.overlay); closeOverlay(p.parent);
    if (p.target) run("tab.new", { space: p.target, argv: a.run });
    else run("space.new", { machine: mArg(p.machine), argv: a.run });
  };
  return popupFrame("tn-agentmenu").w_full().h(flyHeight(list.length))
    .overflow_y_scrollbar().p(6)
    .children(list.map(a => popRow(`am-${a.key}`, prog(a, 14, C.fg), a.name, null, pick(a))))
    .when(list.length === 0, el => el.child(dimText(view.agentsFailed ? `Couldn't check ${p.name ?? p.machine}`
      : all.length ? "No agents installed" : "Looking for agents…")));
}

// ---- popup: a machine's spaces (or all machines), from the rail ----
function spacesHeight(snap, key) {
  // a capsule: 2 px rim, the 34 px header band and the 8 px gap after it; its rows (30 px + 1 px gap) in 7 px of
  // padding, and per split tab its box (the label, 2 px border, 2 px padding, 6 px margin)
  const group = (m) => m.spaces.reduce((n, s) => {
    const wants = s.rows.some(r => r.kind === "waiting") ? C.red : s.rows.some(r => r.kind === "done") ? C.green : null;
    const open = s.rows.length > 0 && !isFolded(s, wants);
    return n + 2 + SPACE_HEAD + 6 + (open ? 3 + s.rows.length * (ROW_H + 1) : 0);
  }, 0);
  if (key === ALL) {
    const body = snap.machines.reduce((n, m) => n + 12 + 28 + 6 + group(m) + (m.spaces.length ? 0 : 20) + 28 + 6, 0);
    return Math.min(520, 16 + 22 + 8 + Math.max(body, 40));
  }
  return Math.min(640, 16 + 22 + 8 + Math.max(group(snap.mBy.get(key)), 40));
}
function openSpaces(snap, key) {
  const h = spacesHeight(snap, key);
  openOverlay({ mod: MOD, kind: "popup", frame: "none", width: 236, height: h, at: getPressed(), props: { role: "spaces", machine: key, h } });
}
export function renderSpacesPopup(view) {
  const p = props();
  const snap = snapshot();
  const all = p.machine === ALL;
  const m = all ? null : snap.mBy.get(p.machine) ?? snap.machines[0];
  const h = p.h ?? spacesHeight(snap, all ? ALL : m.key);
  const close = () => closeOverlay(p.overlay);
  return popupFrame("tn-spaces").w_full().h(h).p(8).gap(8)
    .child(h_flex().w_full().h(22).flex_none().gap(8).px(6).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(12).font_semibold().text_color(C.fg).child(all ? "All machines" : m.name))
      .when(!all, el => el.child(div().flex_none().text_size(11).text_color(m.count.waiting ? C.red : C.muted).child(m.summary))))
    .child(v_flex().id("tn-spaces-list").w_full().h(h - 16 - 22 - 8).gap(6).overflow_y_scroll()
      .when(all, el => el.children(allGroups(view, snap, true, null, close, C.popup)))
      .when(!all, el => el.children(m.spaces.map(sp => capsule(view, sp, m, true, close, C.popup)).filter(Boolean))));
}

// ---- popup: the colour of a machine ----
const COLORS_H = 10 + 16 + 8 + 26 + 10;
const colorsHeight = () => COLORS_H;
export function renderColorsPopup() {
  const p = props();
  const cur = shared(COLORS_KEY) ?? {};
  const set = (c) => {
    const next = { ...cur };
    if (c) next[p.machine] = c; else delete next[p.machine];
    setShared(COLORS_KEY, next);
    closeOverlay(p.overlay);
  };
  const pal = shownPalette(), picked = pickOf(p.machine, pal);
  return popupFrame("tn-colors").w_full().h(COLORS_H).p(10).gap(8)
    .child(div().w_full().h(16).flex_none().truncate().text_size(11).font_semibold().text_color(C.muted).child(`Colour for ${String(p.name ?? p.machine)}`))
    .child(h_flex().w_full().h(26).flex_none().gap(3).items_center()
      .children(paletteSwatches(pal).map(sw => h_flex().id(`tn-sw-${sw.slot}`).size(22).flex_none().rounded(11).bg(sw.color).cursor_pointer()
        .border(2).border_color(picked === sw.slot ? C.fg : CLEAR).tooltip(sw.label)
        .on_click(() => set(sw.key)))));
}
