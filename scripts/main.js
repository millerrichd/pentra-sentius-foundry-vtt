/**
 * Pentra: Sentius — fantasy setting module for the Pentra: Five-Dice Engine core system.
 *
 * Load order: the core system's scripts run first, then this module. The core builds its data schemas lazily from
 * its shared PENTRA config, so changing the attributes and skills here (before any document is prepared) gives
 * every character and NPC real fields for them.
 */
import { PENTRA } from "./core.js";
import { MODULE, SYSTEM, SENTIUS, NEW_SKILLS, REMOVED_SKILLS } from "./config.js";
import * as rules from "./rules.js";
import * as models from "./models.js";
import { SentiusItem } from "./documents.js";
import { registerCheckHooks, center } from "./checks.js";
import * as Powers from "./powers.js";
import * as Enchant from "./enchant.js";
import { SentiusCharacterSheet } from "./sheets/character-sheet.js";
import { PowerCaster } from "./apps/caster.js";

/* -------------------------------------------------------------------------- */
/*  Rules additions to the core config                                        */
/* -------------------------------------------------------------------------- */

/** The Power attribute governs the arcane and divine powers (p. 4). */
PENTRA.attributes.power = "SENTIUS.Attribute.power";
/** Occult (Knowledge) and one Power skill per arcane, combined and deity skill (pp. 4–5). */
Object.assign(PENTRA.skills, NEW_SKILLS);
/** Driving, Piloting, Electronics and Hacking aren't used in Sentius (p. 5). */
for (const key of REMOVED_SKILLS) delete PENTRA.skills[key];
/** With Driving and Piloting gone, carts and wagons are driven with Riding. */
Object.assign(PENTRA.vehicleSkills, SENTIUS.vehicleSkills);

/* -------------------------------------------------------------------------- */
/*  Init                                                                      */
/* -------------------------------------------------------------------------- */

Hooks.once("init", () => {
  console.log("Pentra | Sentius | Initializing");
  if (game.system.id !== SYSTEM) return;

  CONFIG.SENTIUS = SENTIUS;
  game.sentius = {
    config: SENTIUS, rules, powers: Powers, enchant: Enchant,
    caster: actor => new PowerCaster(actor).render({ force: true }),
    center
  };

  // Documents and data models (the core registered its own during its init, which ran first).
  CONFIG.Item.documentClass = SentiusItem;
  Object.assign(CONFIG.Actor.dataModels, {
    character: models.SentiusCharacterModel,
    npc: models.SentiusNPCModel
  });
  CONFIG.Actor.trackableAttributes.character.value.push("drainDie.value");

  const { DocumentSheetConfig } = foundry.applications.apps;
  DocumentSheetConfig.registerSheet(Actor, MODULE, SentiusCharacterSheet, {
    types: ["character"], makeDefault: true, label: "SENTIUS.Sheet.Character"
  });

  registerCheckHooks();
});

Hooks.once("ready", async () => {
  if (game.system.id !== SYSTEM) return;
  // Two setting modules would fight over the Power skills and the character sheet.
  if (game.user.isGM && game.modules.get("pentra-edgeliner-foundry-vtt")?.active) {
    ui.notifications.warn(game.i18n.localize("SENTIUS.OtherSetting"), { permanent: true });
  }
  // Sentius uses the Drain Die, so diseases and talents should offer it.
  if (game.user.isActiveGM && !game.settings.get(SYSTEM, "showDrainDie")) await game.settings.set(SYSTEM, "showDrainDie", true);
});

/* -------------------------------------------------------------------------- */
/*  Ancestry sheets                                                           */
/* -------------------------------------------------------------------------- */

// An ancestry with a choice of boost (Calari) keeps its boost blank until it's added to a character, so the core
// sheet would read "None". Show the choice instead (the blank option still means "ask when added").
Hooks.on("renderItemSheetV2", (sheet, element) => {
  const item = sheet.document;
  if (item?.type !== "ancestry" || item.system.attributeBoost) return;
  const choices = item.getFlag(MODULE, "boostChoice") ?? [];
  if (!choices.length) return;
  const label = game.i18n.format("SENTIUS.Ancestry.ChoiceLabel", {
    choices: choices.map(k => game.i18n.localize(PENTRA.attributes[k])).join(game.i18n.localize("SENTIUS.Ancestry.Or"))
  });
  const option = element.querySelector('select[name="system.attributeBoost"] option[value=""]');
  if (option) option.textContent = label;
  const hint = option?.closest(".form-group")?.querySelector(".hint");
  if (hint) hint.textContent = game.i18n.localize("SENTIUS.Ancestry.ChoiceHint");
});

/* -------------------------------------------------------------------------- */
/*  Chat cards                                                                */
/* -------------------------------------------------------------------------- */

Hooks.on("renderChatMessageHTML", (message, html) => {
  for (const button of html.querySelectorAll("[data-sentius-action]")) {
    button.addEventListener("click", event => {
      event.preventDefault();
      switch (button.dataset.sentiusAction) {
        case "resist": return Powers.resistPower(message, button.dataset.resistance);
        case "apply-direct": return Powers.applyDirect(message);
        case "apply-heal": return Powers.applyHealing(message);
      }
    });
  }
});
