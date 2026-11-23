/**
 * The core Item document with Sentius's rules layered on: one Power talent per character, the Calari's choice of
 * attribute boost, and ancestral languages.
 */
import { PENTRA, PentraItem } from "./core.js";
import { MODULE, SENTIUS } from "./config.js";
import { languagesForAncestry } from "./rules.js";

const loc = key => game.i18n.localize(key);
const fmt = (key, data) => game.i18n.format(key, data);

export class SentiusItem extends PentraItem {
  /** @override */
  async _preCreate(data, options, user) {
    const actor = this.parent;
    // Hard rule first, so a talent that's refused never charges Karma (core asks for it in super._preCreate).
    if (actor instanceof Actor && !options.pentraBypass && this.#powerRuleProblem(actor)) return false;
    // An ancestry with a choice of boost (Calari: Charm or Finesse) asks which, and becomes that boost.
    if (actor instanceof Actor && actor.type === "character" && this.type === "ancestry" && !this.system.attributeBoost) {
      const choices = this.getFlag(MODULE, "boostChoice") ?? [];
      if (choices.length) {
        const boost = await chooseBoost(this.name, choices);
        if (!boost) return false;
        this.updateSource({ "system.attributeBoost": boost });
      }
    }
    return super._preCreate(data, options, user);
  }

  /**
   * The Power talents: only one per character (p. 4: "No other Powers talent"). A hard rule, the GM included.
   * @returns {boolean} true if blocked
   */
  #powerRuleProblem(actor) {
    if (this.type !== "talent" || !this.getFlag(MODULE, "power")) return false;
    const other = actor.items.find(i => i.type === "talent" && i.getFlag(MODULE, "power"));
    if (!other) return false;
    ui.notifications.warn(fmt("SENTIUS.Power.OnlyOne", { name: this.name, other: other.name }));
    return true;
  }

  /** An ancestry names the native language and grants Eltarus at 3. @override */
  _onCreate(data, options, userId) {
    super._onCreate(data, options, userId);
    const actor = this.parent;
    if (userId !== game.user.id || this.type !== "ancestry" || actor?.type !== "character") return;
    const language = this.getFlag(MODULE, "language");
    if (!language) return;
    const names = Object.fromEntries(Object.keys(SENTIUS.languages).map(k => [k, loc(`SENTIUS.Language.${k}`)]));
    const next = languagesForAncestry(actor._source.system.languages ?? [], language, {
      names, nativeRank: PENTRA.nativeLanguageRank
    });
    actor.update({ "system.languages": next }, { pentraBypass: true });
  }
}

/** Ask which attribute an ancestry's choice boost goes to. */
async function chooseBoost(name, choices) {
  const { DialogV2 } = foundry.applications.api;
  return DialogV2.wait({
    window: { title: fmt("SENTIUS.Ancestry.ChooseTitle", { name }) },
    content: `<p>${foundry.utils.escapeHTML(fmt("SENTIUS.Ancestry.ChooseBoost", { name }))}</p>`,
    buttons: choices.map((key, i) => ({
      action: key, label: loc(PENTRA.attributes[key]), default: i === 0, callback: () => key
    })),
    rejectClose: false
  });
}
