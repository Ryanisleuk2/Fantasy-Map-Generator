import { pointer } from "d3";
import { Controllers } from "@/controllers";
import { Pack } from "@/model/graph/pack-generator";
import { Burgs } from "@/model/political/burgs-generator";
import { Provinces } from "@/model/political/provinces-generator";
import { States } from "@/model/political/states-generator";
import { getPeople } from "@/model/units";
import { redrawEmblem } from "@/renderers/draw-emblems";
import { type LayerId, Layers } from "@/renderers/layers";
import { setPerformanceSetting } from "@/renderers/performance";
import { is3dView } from "@/renderers/view-mode";
import { Dialog } from "@/ui/dialog/dialog";
import { refreshEditors } from "@/ui/dialog/dialog-helpers";
import { stopMapPlacement } from "@/ui/map/map-placement";
import { changeMapZoom, resetZoom } from "@/ui/map/zoom";
import { StatusLine } from "@/ui/status-line";
import { toast } from "@/ui/toasts";
import { ensureEl } from "@/utils/node-utils";
import { errorText } from "@/utils/string-utils";
import { openTab } from "./chrome/options-panel";
import { MAP_COMMANDS } from "./map-commands";
import "./studio.css";

const settlements = { hamlet: 60, village: 500, town: 3000, city: 15000 };
type Kind = "settlement" | "state" | "province";
type Tool = keyof typeof settlements | "state" | "province" | "inspect";
const hints: Record<Tool, string> = {
  inspect: "Select a place or territory on the map.",
  hamlet: "Click land to place a hamlet.",
  village: "Click land to place a village.",
  town: "Click land to place a town.",
  city: "Click land to place a city.",
  state: "Click land or a settlement to found a state and choose its capital.",
  province: "Click inside a state to create a province."
};
const icons: Record<Tool, string> = {
  inspect: "M4 3l15 9-7 1-3 7z",
  hamlet: "M6 12l6-5 6 5v7H6z",
  village: "M3 11l6-5 6 5v9H3z M15 10l2-2 4 4v8h-6 M8 20v-5h2v5",
  town: "M3 20V9l4-4 4 4v11M11 20V11h9v9M2 20h20M6 12h2m6 2h3",
  city: "M3 20V9h6V4h6v9h6v7z M6 13v3m6-9v3m0 3v3m6 0v1",
  state: "M5 21V4m0 1c6-5 8 4 15 0v9c-7 4-9-5-15 0",
  province: "M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z M9 3v15m6-12v15"
};
function button(tool: Tool) {
  return `<button data-tool="${tool}" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[tool]}"/></svg>${tool[0].toUpperCase() + tool.slice(1)}</button>`;
}

// show draws newly enabled layers itself.
function reveal(...ids: LayerId[]) {
  const visible = ids.filter(id => Layers.isOn(id));
  Layers.show(...ids);
  if (visible.length) Layers.draw(...visible);
}

export function initStudio() {
  const root = document.createElement("section");
  root.id = "atlasStudio";
  root.innerHTML = `<header><strong>Atlas <em>Studio</em></strong><button data-command="newMap">New map</button><button data-command="loadFromFile">Open</button><button data-command="saveToMachine">Save</button>
 <button id="atlasSpeed" title="Delay label and icon redraw until you finish zooming">Smooth zoom</button>
 <button id="atlasAdvanced">Advanced</button><button id="atlasFold" aria-label="Collapse studio">−</button></header>
 <nav aria-label="Map tools">${button("inspect")}<small>Settlements</small>${button("hamlet")}${button("village")}${button("town")}${button("city")}
 <small>Territories</small>${button("state")}${button("province")}
 <small>World</small><button data-command="editHeightmapButton">Terrain</button><button data-command="editCulturesButton">Cultures</button><button data-command="editReligions">Religions</button><button id="atlasLayers">Layers</button></nav>
 <div class="atlasZoom"><button id="atlasPlus" aria-label="Zoom in">+</button><button id="atlasFit">Fit</button><button id="atlasMinus" aria-label="Zoom out">−</button></div>
 <aside hidden></aside><output hidden></output>`;
  document.body.append(root);
  ensureEl("atlasPlus").onclick = () => changeMapZoom(1.4);
  ensureEl("atlasMinus").onclick = () => changeMapZoom(1 / 1.4);
  ensureEl("atlasFit").onclick = () => resetZoom(250);
  const panel = root.querySelector("aside")!;
  const hint = root.querySelector("output")!;
  const speed = ensureEl("atlasSpeed");
  const syncSpeed = () =>
    speed.setAttribute("aria-pressed", String(options.app.performance.viewportRedraw === "settled"));
  const view = ensureEl<SVGGElement>("viewbox");
  let tool: Tool | null = null;
  function choose(next: Tool | null) {
    tool = next;
    for (const el of root.querySelectorAll<HTMLElement>("[data-tool]"))
      el.setAttribute("aria-pressed", String(el.dataset.tool === tool));
    hint.hidden = !tool;
    hint.textContent = tool ? `${hints[tool]}  ·  Shift to repeat  ·  Esc to stop` : "";
    view.classList.toggle("atlasTarget", !!tool);
  }
  function reset() {
    choose(null);
    panel.hidden = true;
    panel.replaceChildren();
  }
  function sync() {
    root.hidden =
      options.map.viewOnly ||
      is3dView() ||
      ensureEl("options").style.display === "block" ||
      ensureEl("heightmapMenu").style.display === "block" ||
      Dialog.isOpen("paintEditor");
    if (root.hidden) reset();
    syncSpeed();
  }
  const observer = new MutationObserver(sync);
  for (const id of ["options", "heightmapMenu"])
    observer.observe(ensureEl(id), { attributes: true, attributeFilter: ["style"] });
  window.addEventListener("map:generated", () => {
    reset();
    sync();
  });
  sync();
  const fold = ensureEl("atlasFold");
  fold.onclick = () => {
    reset();
    const closed = root.classList.toggle("folded");
    fold.textContent = closed ? "Atlas Studio" : "−";
    fold.setAttribute("aria-label", closed ? "Expand studio" : "Collapse studio");
  };
  speed.onclick = () => {
    setPerformanceSetting(
      "viewportRedraw",
      options.app.performance.viewportRedraw === "settled" ? "continuous" : "settled"
    );
    syncSpeed();
  };
  ensureEl("atlasAdvanced").onclick = () => openTab("toolsTab");
  ensureEl("atlasLayers").onclick = () => openTab("layersTab");
  for (const el of root.querySelectorAll<HTMLButtonElement>("[data-command]"))
    el.onclick = () => {
      reset();
      MAP_COMMANDS.find(c => c.id === el.dataset.command)?.run();
    };
  for (const el of root.querySelectorAll<HTMLButtonElement>("[data-tool]"))
    el.onclick = () => {
      if (options.app.mode || options.map.viewOnly || is3dView())
        return toast("Finish the current edit first.", "warn");
      const next = el.dataset.tool as Tool;
      const repeat = tool === next;
      reset();
      if (repeat) return;
      stopMapPlacement();
      Dialog.closeAll();
      StatusLine.unpin("firstVisit");
      choose(next);
    };
  document.addEventListener("keyup", event => {
    if (event.key === "Escape" && !root.hidden) reset();
  });
  view.addEventListener(
    "click",
    event => {
      if (!tool || root.hidden || event.defaultPrevented) return;
      if (options.app.mode || is3dView() || options.map.viewOnly) {
        reset();
        return;
      }
      event.stopImmediatePropagation();
      const [x, y] = pointer(event, view);
      try {
        const cell = Pack.requireCell(x, y);
        if (tool === "inspect") {
          const { burg, province, state } = pack.cells;
          if (burg[cell]) details("settlement", burg[cell]);
          else if (province[cell]) details("province", province[cell]);
          else if (state[cell]) details("state", state[cell]);
          else throw new Error("No settlement or territory here.");
          return;
        }
        if (tool === "state") {
          const id = States.add(x, y);
          Layers.hide("provinces");
          reveal("states", "borders", "burgIcons", "labels");
          Layers.draw("routes", "emblems");
          details("state", id);
        } else if (tool === "province") {
          const id = Provinces.add(x, y);
          reveal("provinces", "borders");
          Layers.draw("labels");
          redrawEmblem("province", id);
          details("province", id);
        } else {
          const group = tool;
          if (!options.map.burgs.groups.some(g => !g.removed && g.name === group))
            throw new Error("This map lacks that settlement group. Check Advanced settings.");
          const id = Burgs.add(x, y);
          Burgs.setPopulation(id, settlements[group]);
          Burgs.setGroup(id, group);
          reveal("burgIcons", "labels");
          Layers.draw("routes");
          redrawEmblem("burg", id);
          details("settlement", id);
        }
        refreshEditors();
        if (!event.shiftKey) choose(null);
      } catch (error) {
        toast(errorText(error), "error");
      }
    },
    true
  );

  function details(kind: Kind, id: number) {
    const source = pack;
    function canEdit() {
      if (source !== pack || options.map.viewOnly || options.app.mode || is3dView()) {
        reset();
        return false;
      }
      return true;
    }
    const burg = kind === "settlement" ? pack.burgs[id] : undefined;
    const entity = burg ?? (kind === "state" ? pack.states[id] : pack.provinces[id]);
    const cell =
      kind === "settlement"
        ? pack.burgs[id].cell
        : kind === "state"
          ? pack.states[id].center
          : pack.provinces[id].center;
    const state = pack.cells.state[cell],
      province = pack.cells.province[cell];
    panel.hidden = false;
    panel.innerHTML = `<button id="atlasClose" aria-label="Close details">×</button><small></small>
  <form><label>Name<input required maxlength="100" id="atlasName"></label>
  ${burg ? '<label>Population<input id="atlasPopulation" required min="0" step="1" type="number"></label>' : ""}
  <button class="primary">Apply changes</button></form>
  <button id="atlasEdit">${burg ? "Full settlement editor" : "Paint borders"}</button>`;
    panel.querySelector("small")!.textContent = burg?.group || kind;
    const name = ensureEl<HTMLInputElement>("atlasName");
    name.value = entity.name ?? "";

    if (burg) ensureEl<HTMLInputElement>("atlasPopulation").value = String(getPeople(0, burg.population));
    ensureEl("atlasClose").onclick = reset;
    panel.querySelector("form")!.onsubmit = event => {
      event.preventDefault();
      if (!canEdit()) return;
      try {
        if (!name.value.trim()) throw new Error("Enter a name.");
        if (burg) {
          Burgs.rename(id, name.value.trim());
          Burgs.setPopulation(id, ensureEl<HTMLInputElement>("atlasPopulation").valueAsNumber);
          Layers.draw("burgIcons");
        } else if (kind === "state") States.rename(id, name.value.trim());
        else Provinces.rename(id, name.value.trim());
        Layers.draw("labels");
        refreshEditors();
        toast("Changes applied");
      } catch (error) {
        toast(errorText(error), "error");
      }
    };
    ensureEl("atlasEdit").onclick = () => {
      if (!canEdit()) return;
      reset();
      if (kind === "settlement") void Controllers.BurgEditor.open(id);
      else paint(kind, id);
    };
    function link(target: Kind, key: number, label: string) {
      if (!key || target === kind) return;
      const el = document.createElement("button");
      el.textContent = `${label} ›`;
      el.onclick = () => details(target, key);
      panel.append(el);
    }
    if (state) link("state", state, pack.states[state].name);
    if (province) link("province", province, pack.provinces[province].name);
    if (kind === "state") link("settlement", pack.states[id].capital, "Edit capital");
    if (burg && !burg.capital) {
      const el = document.createElement("button");
      el.textContent = "Found state here";
      el.onclick = () => {
        try {
          if (!canEdit()) return;
          choose(null);
          const stateId = States.add(...pack.cells.p[burg.cell]);
          Layers.hide("provinces");
          reveal("states", "borders", "burgIcons", "labels");
          Layers.draw("emblems");
          details("state", stateId);
        } catch (error) {
          toast(errorText(error), "error");
        }
      };
      panel.append(el);
    }
  }
  function paint(kind: "state" | "province", id: number) {
    const isState = kind === "state";
    const entity = isState ? pack.states[id] : pack.provinces[id];
    Layers.show(isState ? "states" : "provinces", "borders");
    if (isState) Layers.hide("provinces");
    root.hidden = true;
    void Controllers.PaintEditor.open({
      title: "Paint borders",
      parentDialogId: "atlasDetails",
      onClose: () => {
        root.hidden = false;
        sync();
      },
      items: [{ id, name: entity.name, color: entity.color || "#487e76" }],
      keepOrder: true,
      getValue: cell => pack.cells[kind][cell],
      filterCell: (cell, current) =>
        pack.cells.h[cell] >= 20 &&
        (isState
          ? !pack.states[current]?.lock && pack.states[current]?.center !== cell
          : pack.cells.state[cell] === pack.provinces[id].state && pack.provinces[current]?.center !== cell),
      onApply: changes => {
        if (!changes.size) return;
        const cells = [...changes.keys()];
        if (isState) States.setCells(id, cells);
        else Provinces.setCells(id, cells);
        Layers.draw("states", "provinces", "borders", "labels", "emblems");
        refreshEditors();
      }
    });
  }
}
