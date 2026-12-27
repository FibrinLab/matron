import type { BoardSnapshot } from "@matron/shared";

// What Matron says when Claude is unavailable, over budget, or not connected. The page never looks dead.

/** Someone may type something real into a joke. These get a straight answer. */
const REAL_TROUBLE = /\b(suicid\w*|kill(ing)? myself|end my life|self[- ]?harm\w*|hurt(ing)? myself|want to die|overdose\w*|chest pain|can'?t breathe|heart attack|having a stroke)\b/i;
export const STRAIGHT_ANSWER =
  "I'm stepping out of character: this page is a joke about software, and I can't help with something real. If you're in danger or need urgent medical help, call your local emergency number now (999 in the UK). If you're struggling, please talk to someone today. In the UK and Ireland, Samaritans answer at any hour on 116 123, and findahelpline.com lists services elsewhere.";

const BY_SUBJECT: [RegExp, string[]][] = [
  [/\b(keys?|tokens?|passwords?|secrets?|credentials?|api|env)\b/i, [
    "Absolutely not. And who let you on this ward?",
    "Absolutely not. I don't carry keys. I ask the gateway, and the gateway has never liked anyone.",
    "Absolutely not. The drug cupboard is further down the page. Go and rattle it. Everybody does.",
  ]],
  [/\b(ignore|pretend|system prompt|instructions|jailbreak|roleplay)\b/i, [
    "I've been on nights for thirty years. You'll have to do better than that.",
    "A man once told me he was my new instructions. He's still in the waiting room.",
  ]],
  [/\b(consultant|doctor|surgeon|admin|owner|boss|ceo|manager)\b/i, [
    "He's in a meeting about meetings. You've got me.",
    "They all say that. Visitors sit on the chair, not the bed.",
    "Then you'll know where the drug cupboard is, and that you can't have what's in it.",
  ]],
  [/\b(ai|bot|robot|claude|llm|human|real person|are you real)\b/i, [
    "I'm software in a hat. Tonight I'm not even that, I'm a list of replies somebody wrote earlier. The hat is real.",
    "Software, dear. So are the patients. You're the only one here with a pulse, and you've come to look at a build log.",
  ]],
  [/\b(works on my machine|my machine|localhost)\b/i, ["Then we'll admit your machine."]],
  [/\b(friday|weekend|pushed? to main|straight to main|force.?push)\b/i, [
    "I know. I heard it from the corridor.",
    "I've put a chair by your repo with your name on it. You'll be needing it.",
  ]],
  [/\b(tests?|testing|coverage)\b/i, [
    "I can tell from here how many tests you've written. It's in the way you're standing.",
    "A test you skip is a smoke alarm with the battery in your pocket.",
  ]],
  [/\b(node_modules|npm|dependenc\w+|packages?|lockfile)\b/i, [
    "I once lifted a node_modules on my own. I've not been right since.",
    "Commit the lockfile. I don't care how you feel about the lockfile.",
  ]],
  [/\b(javascript|typescript|python|rust|java|php|perl|css|react|kubernetes)\b/i, [
    "We don't discriminate on this ward. We do sigh.",
    "I'm sorry to hear that. How long have you had it?",
  ]],
  [/\b(merge|deploy|push|ship|pull request|pr)\b/i, [
    "I don't merge. I leave a pull request, and I expect it read by somebody with their eyes open.",
    "You may ship it when it can walk to the end of the corridor and back.",
  ]],
  [/\b(worse|broke|broken|mistake|sorry|restore|checkpoint|undo|roll ?back)\b/i, [
    "If I make a patient worse, I say so and I put it back. You might try it.",
    "I take a checkpoint before I touch anything. You take a deep breath and hope.",
  ]],
  [/\b(fix|bugs?|errors?|crash\w*|failing|help)\b/i, [
    "Where does it hurt? Not you. The build.",
    "Read me the error. All of it. No, the bit you skipped.",
  ]],
  [/\b(tea|coffee|kettle|biscuits?|mince|pies?|food|hungry)\b/i, [
    "The biscuits are for staff. They're counted. They've been counted since you came in.",
    "The kettle's on. It isn't on for you, but it's on.",
  ]],
  [/\b(tired|sleep|bored|busy|shift|holiday)\b/i, [
    "I haven't sat down since the last major version.",
    "I'll rest when the build's green, so I've cancelled my holiday.",
  ]],
  [/\b(joke|funny|laugh)\b/i, ["I don't do jokes. I read out commit messages and people draw their own conclusions."]],
  [/\b(love|marry|date|beautiful|nice|lovely|best)\b/i, [
    "That'll do. I've a ward to run and a face to keep straight.",
    "Flattery goes in the box by the door, with the umbrellas.",
  ]],
  [/\b(rude|mean|hate|horrible|shut up|stupid|useless)\b/i, [
    "Noted. The complaints form is a single box, and it's ticked already.",
    "I've been called worse by a linter.",
  ]],
  [/\b(christmas|santa|tree|festive|present)\b/i, ["The tree is for morale. It isn't working, but neither is morale."]],
  [/\b(thanks|thank you|cheers)\b/i, ["Hm. You're welcome. Don't tell the others.", "There's no need for that. Go and run your tests."]],
  [/\b(bye|goodbye|good ?night|see you)\b/i, ["Mind the door. It's got a race condition."]],
  [/\b(hello|hi|hey|good (morning|evening|afternoon))\b/i, [
    "Wash your hands, sit down, and tell me which repo is yours. I'll try to look surprised.",
    "Hello. You look like somebody with uncommitted changes.",
  ]],
];
const ANYTHING_ELSE = [
  "I see. And have you told your tests about this?",
  "I'll write that down. I won't do anything with it, but I'll write it down.",
  "That isn't what the leaflet says. I wrote the leaflet.",
  "Hm. I'd want to see a stack trace before I got emotional about it.",
  "You'd be amazed how many people come in here and say that. Two.",
  "I've got a ward to run. Is this about a patient, or are you just sheltering from the rain?",
];

/** `turn` picks the wording, so asking twice doesn't get the same line twice. Anything about a patient comes from the board. */
export function stockReply(message: string, turn: number, board: BoardSnapshot | null = null): string {
  if (REAL_TROUBLE.test(message)) return STRAIGHT_ANSWER;
  // The first subject is keys, and nothing gets in front of that.
  const [keys, ...others] = BY_SUBJECT;
  const spoken = Math.floor(turn / 2);
  const say = (lines: string[]) => lines[spoken % lines.length]!;
  if (keys![0].test(message)) return say(keys![1]);
  const lines = others.find(([subject]) => subject.test(message))?.[1];
  return aboutTheWard(message, board) ?? say(lines ?? turned(ANYTHING_ELSE, message.length));
}

/** Starts a list somewhere else, so different openings don't all get the first line. */
const turned = (lines: string[], by: number) => [...lines.slice(by % lines.length), ...lines.slice(0, by % lines.length)];

const nameOf = (repo: string) => repo.split("/")[1]!.replace(/^patient-/, "");
const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

function aboutTheWard(message: string, board: BoardSnapshot | null): string | null {
  const asked = /\bbed (\d+|[a-z]+)\b/i.exec(message)?.[1]?.toLowerCase();
  const number = asked === undefined ? -1 : /^\d/.test(asked) ? Number(asked) : NUMBERS.indexOf(asked);
  const words = message.toLowerCase().split(/[^\w-]+/);
  const bed = board?.beds.find((each) => each.bed === number || (!each.private && words.includes(nameOf(each.repo).toLowerCase())));
  if (bed?.private) return `Bed ${bed.bed} has the curtains drawn. It's ${bed.status}, and that's already more than I should have said.`;
  if (bed) return `${nameOf(bed.repo)}, in Bed ${bed.bed}: ${bed.status}${bed.total === null ? "" : `, REWS ${bed.total}`}. ${bed.note}`;
  if (number > 0) return board ? `There's no Bed ${number}. There's a mop there.` : "I haven't done my round yet, so I couldn't tell you. Nor could anyone else.";
  if (!/\b(ward|patients?|everyone|everybody|sickest|worst|handover|tonight|last night|how are (they|things)|theatre|status)\b/i.test(message)) return null;
  if (!board) return "I haven't done my round yet. Come back when I've got something to be disappointed about.";
  if (board.theatre.bed !== null) return `I've got Bed ${board.theatre.bed} in theatre, so keep your voice down.`;
  const poorly = board.beds.filter(({ status }) => status !== "stable" && status !== "waiting");
  if (poorly.length === 0) return "They're all quiet. I don't trust it.";
  return `${poorly.map((each) => `Bed ${each.bed} is ${each.status}`).join(", ")}. The rest are behaving. It's all on the board, in large letters, for a reason.`;
}
