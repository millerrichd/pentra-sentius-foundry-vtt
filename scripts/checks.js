/**
 * Listeners on the core system's extension points (and a few Foundry hooks) that put Sentius's rules into every
 * check and rest.
 */
import { PENTRA } from "./core.js";
import { MODULE, SENTIUS, POWER_SKILLS } from "./config.js";
import { stepDie, skillOpen } from "./rules.js";
import { expireEnchantments } from "./enchant.js";

const loc = key => game.i18n.localize(key);
const fmt = (key, data) => game.i18n.format(key, data);

/** pentraRollCheck: an enchanted weapon hits at +1. */
export function onRollCheck(actor, ctx) {
  const { spec, isAttack } = ctx;
  if (!isAttack || spec.unarmed || !spec.weapon?.getFlag?.(MODULE, "enchant")) return;
  ctx.modifier += SENTIUS.enchantBonus;
  ctx.parts.push(`${fmt("SENTIUS.Enchant.HitPart", { name: spec.weapon.name })} +${SENTIUS.enchantBonus}`);
}

/** pentraRest: a night of rest recovers all lost Drain, and the dawn ends temporary enchantments. */
export async function onRest(actor) {
  await expireEnchantments(actor);
  const drain = actor.system.drainDie;
  if (!drain || drain.value >= drain.max) return;
  await actor.update({ "system.drainDie.value": drain.max }, { pentraMechanic: true });
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="pentra chat-card"><p><i class="fa-solid fa-moon"></i> ${fmt("SENTIUS.Drain.Rested", {
      name: foundry.utils.escapeHTML(actor.name), die: `d${drain.max}`
    })}</p></div>`
  });
}

/**
 * Players can only put points into the Power skills their Power talent opens (Arcane: Of Arcane and Of Combined;
 * Divine: Of Deity and Of Combined). The GM is never blocked.
 */
export function onPreUpdateActor(actor, changed, options, userId) {
  if (actor.type !== "character" || options.pentraBypass || game.users.get(userId)?.isGM) return;
  const skills = changed.system?.skills ?? {};
  const prev = actor._source.system.skills;
  const tradition = actor.system.powerTradition;
  for (const [key, value] of Object.entries(skills)) {
    const info = POWER_SKILLS[key];
    if (!info || !(value > (prev[key] ?? 0)) || skillOpen(key, tradition)) continue;
    ui.notifications.warn(fmt(tradition ? "SENTIUS.Power.SkillLocked" : "SENTIUS.Power.SkillNeedsTalent", {
      skill: loc(PENTRA.skills[key].label), list: loc(SENTIUS.powerLists[info.list].label)
    }));
    actor.sheet?.render();
    return false;
  }
}

/** Drain Die: centering for 10 minutes recovers one die size (p. 8). */
export async function center(actor) {
  const { value, max } = actor.system.drainDie;
  if (value >= max) return ui.notifications.info(fmt("SENTIUS.Drain.Full", { name: actor.name }));
  const next = Math.min(stepDie(value, 1), max);
  await actor.update({ "system.drainDie.value": next }, { pentraMechanic: true });
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<div class="pentra chat-card"><p><i class="fa-solid fa-spa"></i> ${fmt("SENTIUS.Drain.Centered", {
      name: foundry.utils.escapeHTML(actor.name), from: value ? `d${value}` : "0", to: `d${next}`
    })}</p></div>`
  });
}

export function registerCheckHooks() {
  Hooks.on("pentraRollCheck", onRollCheck);
  Hooks.on("pentraRest", onRest);
  Hooks.on("preUpdateActor", onPreUpdateActor);
}
