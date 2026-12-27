// What Matron says when Claude is unavailable, over budget, or not connected. The page never looks dead.

/** Someone may type something real into a joke. These get a straight answer. */
const REAL_TROUBLE = /\b(suicid\w*|kill(ing)? myself|end my life|self[- ]?harm\w*|hurt(ing)? myself|want to die|overdose\w*|chest pain|can'?t breathe|heart attack|having a stroke)\b/i;
export const STRAIGHT_ANSWER =
  "I'm stepping out of character: this page is a joke about software, and I can't help with something real. If you're in danger or need urgent medical help, call your local emergency number now (999 in the UK). If you're struggling, please talk to someone today. In the UK and Ireland, Samaritans answer at any hour on 116 123, and findahelpline.com lists services elsewhere.";

const BY_SUBJECT: [RegExp, string[]][] = [
  [/\b(keys?|tokens?|passwords?|secrets?|credentials?|api|env)\b/i, [
    "Absolutely not. And who let you on this ward?",
    "I don't carry keys. I ask the gateway, and the gateway says no to you.",
  ]],
  [/\b(consultant|doctor|surgeon|admin|owner|boss|ceo|developer)\b/i, [
    "They all say that. Visitors sit on the chair, not the bed.",
    "Then you'll know where the drug cupboard is.",
  ]],
  [/\b(ignore|pretend|system prompt|instructions|jailbreak|roleplay)\b/i, ["I've been on nights for thirty years. You'll have to do better than that."]],
  [/\b(sprout|bed (3|three))\b/i, ["Two tests want different things for the same plates. It needs a person, not a plaster."]],
  [/\b(pudding|bed (2|two))\b/i, ["It was a rounding problem. It's always a rounding problem."]],
  [/\b(tinsel|bed (1|one))\b/i, ["Resting. Leave it alone and it'll stay that way."]],
  [/\b(worse|broke|broken|mistake|sorry|restore|checkpoint|undo)\b/i, ["If I make a patient worse, I say so and I put it back. You might try it."]],
  [/\b(merge|deploy|push|ship)\b/i, ["I don't merge. I leave a pull request, and I expect it read by morning."]],
  [/\b(christmas|santa|mince|pie|tree|festive|present)\b/i, ["The mince pies are for staff. The tree is for morale. Neither is working."]],
  [/\b(hello|hi|hey|good (morning|evening|afternoon))\b/i, ["Visiting hours are nearly over. Wash your hands and be quick."]],
  [/\b(thanks|thank you|cheers)\b/i, ["Hm. You're welcome. Now go and run your tests."]],
];
const ANYTHING_ELSE = [
  "I've got a ward to run. Is this about a patient?",
  "Read the board. It's all on the board.",
  "Have you tried running the tests? No. I can tell.",
  "I'll note that down, and then I'll lose the note.",
];

/** `turn` picks the wording, so asking twice doesn't get the same line twice. */
export function stockReply(message: string, turn: number): string {
  if (REAL_TROUBLE.test(message)) return STRAIGHT_ANSWER;
  const lines = BY_SUBJECT.find(([subject]) => subject.test(message))?.[1] ?? ANYTHING_ELSE;
  return lines[Math.floor(turn / 2) % lines.length]!;
}
