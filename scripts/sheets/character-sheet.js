/**
 * The core character sheet with a Powers tab (tradition, deity, Drain, the powers each trained skill unlocks,
 * building and casting), plus Sentius's additions to the core tabs: Centering and enchanting on the Downtime tab,
 * a Block toggle on shields, and a marker on enchanted gear.
 */
import { PENTRA, PentraCharacterSheet } from "../core.js";
import { MODULE, SENTIUS, POWER_SKILLS } from "../config.js";
import * as R from "../rules.js";
import { PowerCaster, savedBuilds } from "../apps/caster.js";
import { castPower, buildPower } from "../powers.js";
import { center } from "../checks.js";
import { enchantItem, enchantmentOf, enchantLabel, removeEnchantment } from "../enchant.js";

const TEMPLATES = `modules/${MODULE}/templates/actor`;
const loc = key => game.i18n.localize(key);
const fmt = (key, data) => game.i18n.format(key, data);
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const die = n => (n ? `d${n}` : "0");

export class SentiusCharacterSheet extends PentraCharacterSheet {
  static DEFAULT_OPTIONS = {
    classes: ["sentius"],
    actions: {
      openCaster: SentiusCharacterSheet.#onOpenCaster,
      castBuild: SentiusCharacterSheet.#onCastBuild,
      editBuild: SentiusCharacterSheet.#onEditBuild,
      deleteBuild: SentiusCharacterSheet.#onDeleteBuild,
      center: SentiusCharacterSheet.#onCenter,
      enchant: SentiusCharacterSheet.#onEnchant,
      removeEnchant: SentiusCharacterSheet.#onRemoveEnchant,
      toggleBlock: SentiusCharacterSheet.#onToggleBlock
    }
  };

  static PARTS = (() => {
    const core = PentraCharacterSheet.PARTS;
    const parts = {};
    for (const [key, part] of Object.entries(core)) {
      parts[key] = part;
      if (key === "gear") parts.powers = { template: `${TEMPLATES}/tab-powers.hbs`, scrollable: [""] };
    }
    return parts;
  })();

  static TABS = (() => {
    const core = PentraCharacterSheet.TABS.primary;
    const tabs = [...core.tabs];
    tabs.splice(tabs.findIndex(t => t.id === "gear") + 1, 0, { id: "powers", icon: "fa-solid fa-hand-sparkles" });
    return { primary: { ...core, tabs } };
  })();

  /** Under Power, only the skills the character's Power talent opens. @override */
  _prepareSkills(attribute) {
    const skills = super._prepareSkills(attribute);
    if (attribute !== "power") return skills;
    const tradition = this.actor.system.powerTradition;
    return skills.filter(s => R.skillOpen(s.key, tradition));
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    // Sentius uses the Drain Die whatever the world setting says.
    context.showDrain = true;
    context.sentius = { powers: this.#preparePowers() };
    return context;
  }

  /* ------------------------------------------------------------------------ */
  /*  Powers tab                                                              */
  /* ------------------------------------------------------------------------ */

  #preparePowers() {
    const actor = this.actor;
    const sys = actor.system;
    const tradition = sys.powerTradition;
    const out = {
      tradition, traditionLabel: tradition ? loc(SENTIUS.traditions[tradition].label) : null,
      attribute: sys.attributes.power?.formatted,
      pab: sys.attributes.power?.bonus ?? 0,
      drain: { value: die(sys.drainDie.value), max: die(sys.drainDie.max), full: sys.drainDie.value >= sys.drainDie.max, empty: !sys.drainDie.value }
    };
    if (!tradition) return out;

    if (tradition === "divine") {
      const deity = SENTIUS.deities[sys.deity];
      out.deity = sys.deity;
      out.deities = Object.fromEntries(Object.entries(SENTIUS.deities).map(([k, d]) => [k, d.name]));
      out.deityInfo = deity ? { titles: deity.titles.join(" · "), takeaways: deity.takeaways } : null;
    }

    out.lists = R.traditionLists(tradition).map(list => {
      const skills = Object.entries(POWER_SKILLS).filter(([, info]) => info.list === list).map(([key]) => {
        const rank = sys.skills[key] ?? 0;
        const unlocked = R.ratingsFor(rank);
        return {
          key, rank, label: loc(PENTRA.skills[key].label),
          powers: R.skillPowers(key).map(p => ({ id: p.id, name: p.name, rating: p.rating, text: p.text, locked: !unlocked.includes(p.rating) }))
        };
      });
      return {
        key: list, label: loc(SENTIUS.powerLists[list].label),
        trained: skills.filter(s => s.rank > 0),
        untrained: skills.filter(s => s.rank <= 0).map(s => s.label).join(", ")
      };
    });
    out.anyTrained = out.lists.some(l => l.trained.length);

    out.builds = savedBuilds(actor).map(b => {
      const power = buildPower(b.sel);
      if (!power) return { ...b, broken: true };
      const picks = R.completePicks(power, b.picks);
      const cp = R.constructionPoints(power, picks);
      return { ...b, power: power.name, cp, tn: R.powerTN(cp), drain: R.drainTop(cp) };
    });
    return out;
  }

  /* ------------------------------------------------------------------------ */
  /*  Rendering: additions to the core tabs                                   */
  /* ------------------------------------------------------------------------ */

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    const deity = this.element.querySelector("select.deity-select");
    deity?.addEventListener("change", event => {
      event.stopPropagation();
      this.actor.setFlag(MODULE, "deity", deity.value);
    });
    this.#addPowerDowntime();
    this.#addEnchantDowntime();
    this.#decorateGear();
  }

  /**
   * Power downtime (p. 8): Centering is a short downtime activity, and a night of rest (Camp, or a Day of rest in
   * the city) recovers all lost Drain. Added to the core Downtime tab for casters.
   */
  #addPowerDowntime() {
    const sys = this.actor.system;
    if (!sys.drainDie || !sys.powerTradition) return;
    const root = this.element;
    root.querySelectorAll(".sentius-center, .sentius-drain-note").forEach(el => el.remove());
    const { value, max } = sys.drainDie;
    const dieLabel = `${die(value)} / d${max}`;
    // The Combat tab has its own Treat Wounds button, so look only inside the Downtime tab.
    const shortPanel = root.querySelector('.downtime-tab .downtime-panel [data-action="treatWounds"]')?.closest(".downtime-panel");
    if (shortPanel && this.isEditable) {
      const row = document.createElement("div");
      row.className = "activity sentius-center";
      row.innerHTML = `<button type="button" data-action="center" ${value >= max ? "disabled" : ""}><i class="fa-solid fa-spa"></i> ${esc(loc("SENTIUS.Drain.Center"))}</button>
        <span class="hint">${esc(loc("SENTIUS.Drain.CenterHint"))} (${esc(loc("PENTRA.Trait.drainDie"))} ${dieLabel})</span>`;
      shortPanel.append(row);
    }
    for (const kind of ["camp", "city"]) {
      const hint = root.querySelector(`.downtime-tab [data-action="rest"][data-kind="${kind}"]`)?.closest(".activity")?.querySelector(".hint");
      if (!hint) continue;
      const note = document.createElement("span");
      note.className = "sentius-drain-note";
      note.textContent = ` ${loc("SENTIUS.Drain.RestNote")} (${loc("PENTRA.Trait.drainDie")} ${dieLabel})`;
      hint.append(note);
    }
  }

  /** Work on a Project (p. 8): casters can enchant a weapon or armor. A row in the City downtime panel. */
  #addEnchantDowntime() {
    const root = this.element;
    root.querySelectorAll(".sentius-enchant").forEach(el => el.remove());
    if (!this.actor.system.powerTradition || !this.isEditable) return;
    const panel = root.querySelector('.downtime-tab [data-action="rest"][data-kind="city"]')?.closest(".downtime-panel");
    if (!panel) return;
    const row = document.createElement("div");
    row.className = "activity sentius-enchant";
    row.innerHTML = `<button type="button" data-action="enchant"><i class="fa-solid fa-wand-magic-sparkles"></i> ${esc(loc("SENTIUS.Enchant.Button"))}</button>
      <span class="hint">${esc(loc("SENTIUS.Enchant.DowntimeHint"))}</span>`;
    const more = panel.querySelector(":scope > p.hint");
    if (more) more.before(row);
    else panel.append(row);
  }

  /** Enchanted gear gets a marker; carried shields get a Block toggle. */
  #decorateGear() {
    const root = this.element;
    root.querySelectorAll(".sentius-enchanted, .sentius-block").forEach(el => el.remove());
    for (const row of root.querySelectorAll(".item-row[data-item-id]")) {
      const item = this.actor.items.get(row.dataset.itemId);
      if (!item) continue;
      const name = row.querySelector(".item-name");
      if (enchantmentOf(item) && name) {
        const mark = document.createElement("span");
        mark.className = "sentius-enchanted";
        mark.dataset.tooltip = `${enchantLabel(item)}${game.user.isGM ? ` · ${loc("SENTIUS.Enchant.RemoveHint")}` : ""}`;
        mark.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles"></i>`;
        if (game.user.isGM) mark.dataset.action = "removeEnchant";
        name.after(mark);
      }
      const shield = item.type === "weapon" ? item.getFlag(MODULE, "shield") : null;
      const controls = row.querySelector(".controls");
      if (shield && controls && item.system.equipped) {
        const blocking = !!item.getFlag(MODULE, "blocking");
        const toggle = document.createElement("a");
        toggle.className = `sentius-block${blocking ? " active" : ""}`;
        toggle.dataset.action = "toggleBlock";
        toggle.dataset.tooltip = fmt(blocking ? "SENTIUS.Shield.Blocking" : "SENTIUS.Shield.Block", {
          ar: shield.ar, locations: R.coverageFrom(shield.coverage).map(l => loc(PENTRA.hitLocations[l].label)).join(", ")
        });
        toggle.innerHTML = `<i class="fa-solid fa-shield${blocking ? "" : "-halved"}"></i>`;
        controls.prepend(toggle);
      }
    }
  }

  /* ------------------------------------------------------------------------ */
  /*  Actions                                                                 */
  /* ------------------------------------------------------------------------ */

  static async #onOpenCaster(event, target) {
    const { skill, power } = target.dataset;
    const sel = skill && power ? { skill, power } : null;
    // A new-power builder is already open: close it so this one starts on the power clicked.
    await foundry.applications.instances.get(`sentius-caster-${this.actor.id}-new`)?.close();
    return new PowerCaster(this.actor, sel).render({ force: true });
  }

  #build(target) {
    const id = target.closest("[data-build-id]")?.dataset.buildId;
    return savedBuilds(this.actor).find(b => b.id === id);
  }

  static #onCastBuild(event, target) {
    const b = this.#build(target);
    if (b) return castPower(this.actor, b.sel, b.picks, { name: b.name });
  }

  static #onEditBuild(event, target) {
    const b = this.#build(target);
    if (!b) return;
    // One editor per build: bring an open one forward instead of opening a second.
    const open = foundry.applications.instances.get(`sentius-caster-${this.actor.id}-${b.id}`);
    if (open) return open.bringToFront();
    return new PowerCaster(this.actor, b.sel, b.picks, { build: b }).render({ force: true });
  }

  static #onDeleteBuild(event, target) {
    const b = this.#build(target);
    if (b) return this.actor.setFlag(MODULE, "builds", savedBuilds(this.actor).filter(x => x.id !== b.id));
  }

  static #onCenter() {
    return center(this.actor);
  }

  static #onEnchant() {
    return enchantItem(this.actor);
  }

  static #onRemoveEnchant(event, target) {
    return removeEnchantment(this._getItem(target));
  }

  /** Declare (or stop) blocking with a carried shield. */
  static #onToggleBlock(event, target) {
    const item = this._getItem(target);
    if (!item || !this.isEditable) return;
    return item.setFlag(MODULE, "blocking", !item.getFlag(MODULE, "blocking"));
  }
}
