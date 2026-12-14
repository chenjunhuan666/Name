import profile from './language-profile.json';
import { readDialogue } from './dialogueContext';
import { indexProfile } from './profileIndex';

const slots = indexProfile(profile.slots, 1);
const adjacent = indexProfile(profile.adjacent, 2);
const gap = indexProfile(profile.gap, 2);
const senses = indexProfile(profile.senses.groups, 2);
const unknown = { link: 0, usage: 0, left: false, right: false, concentratedInText: false };

// Compare two possible boundaries: surname | given name, or a continuous
// expression. For a compound surname, never detach its final character.
export function readLanguage(surname: string, given: string) {
  const [first, last] = [...given];
  const body = adjacent.get(given) ?? unknown;
  const head = adjacent.get(surname + first) ?? unknown;
  const { link, usage } = body;
  const dialogue = readDialogue(surname, first, last, link);
  const prefix = head.link;
  const outer = gap.get(surname + last)?.link ?? 0;
  const slotCost = (slots.get(first)?.first ?? 0) + (slots.get(last)?.last ?? 0);
  // Each step in link or usage is roughly a doubling of support. Demand
  // independent corroboration before treating any reading as a hard conflict.
  const continuous = prefix >= 2 && outer >= 2 && link >= 2 && prefix + outer + link >= 10;
  // A productive prefix such as 于 can precede a lot of unrelated names.
  // Require the following pair to be bound on its left as well.
  const fullPhrase = continuous && body.left && (head.right || !usage) && link > usage;
  const independent = !body.left && !body.right;
  const weakName = usage <= 2 || (usage === 3 && (slotCost >= 2 || link - usage >= 4));
  const dominant = link >= 3 && link - usage >= 2 && weakName;
  const unusualSlots = !usage && slotCost >= 3;
  const concentrated = body.concentratedInText && usage <= 5;
  // To strengthen a prose reading we also need atypical slots or peers
  // and no matching name observation. One recorded name keeps this soft.
  const sense = senses.get(given);
  const illustrated = sense !== undefined && independent && link >= 2;
  const corroborated = illustrated && !usage && (slotCost >= 2 || sense.unusual);
  const writtenPhrase = corroborated || (independent && link >= 2 && (dominant || unusualSlots || concentrated));
  const alternative = Boolean(sense?.alternative || (illustrated && usage <= 1)
    || (sense?.unusual && (illustrated || dialogue.expression >= 2.5)));
  const givenPhrase = writtenPhrase || dialogue.phrase;
  return {
    prefix, outer, link, usage, slotCost, continuous, independent, fullPhrase,
    givenPhrase, writtenPhrase, dialogue, alternative, unusualSense: Boolean(sense?.unusual),
  };
}

export type LanguageReading = ReturnType<typeof readLanguage>;

export function languageCosts(
  { prefix, outer, link, usage, slotCost, continuous, independent, dialogue, alternative, unusualSense }: LanguageReading,
  recorded: boolean,
  connection: number,
) {
  // The position prior still works for a combination absent from BOTH
  // corpora. Real use as a given name attenuates this prior.
  // Common conversational characters can form a perfectly ordinary name.
  // Only use the spoken slot prior for novel combinations. Prose and
  // conversation are correlated, so do not add both penalties together.
  const position = Math.min(6, recorded ? slotCost * 0.3 : Math.max(slotCost * 0.9, dialogue.position * 0.7));
  const written = independent ? Math.min(7, Math.max(0, link - usage / 2 - 0.5) * 1.6) : 0;
  // Stronger competing readings already have a single usage penalty.
  const expression = Math.max(written, dialogue.expression, unusualSense && !alternative ? 2 : 0);
  // A common prefix alone (e.g. 夏天 in 夏天佑) is not evidence against a
  // complete name. Look for continuation, or independent surname avoidance.
  const continuation = continuous ? 4 : outer >= 2 && link >= 2 ? 2 : 0;
  const boundary = prefix < 2 ? 0
    : Math.min(6, continuation + Math.max(0, -connection * 2)
      + (!recorded && connection <= 0 ? Math.min(3, prefix / 2) : 0));
  return { position, expression, boundary: Math.max(boundary, dialogue.boundary) };
}
