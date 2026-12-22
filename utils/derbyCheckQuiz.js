// Pure logic for the /derbycheck quiz (no Discord calls, so it can be tested on its own).
export const RULES_CHANNEL_ID = "1544218002000580648";

// `correct` is the index of the right option in `options`; {taskLog} is replaced by the task log channel mention.
export const QUESTIONS = [
  {
    text: "The derby just started in the game. What do you do?",
    options: [
      "Start taking 320 point tasks only",
      "Wait 14 hours, no matter what staff say",
      "Check Discord first for a CreamBunnies ping from staff, and wait the 14 hours unless staff ping earlier",
    ],
    correct: 2,
    rule: "Wait for staff to ping CreamBunnies (or 14 hours) before taking any task.",
  },
  {
    text: "You finished your last task. What do you do?",
    options: [
      "Nothing, staff will see it in the game",
      "Post a screenshot of your task log in the task log channel ({taskLog})",
      "Send a screenshot of your finished tasks to staff in a DM",
    ],
    correct: 1,
    rule: "Post your task log screenshot in the task log channel.",
  },
  {
    text: "You accidentally took a task that is too hard or below 320 points. What do you do?",
    options: [
      "Trash it straight away and take another one",
      "Keep it and hope nobody notices",
      "Contact staff before trashing it, they will help find a solution",
    ],
    correct: 2,
    rule: "Contact staff before trashing the task.",
  },
];

export const LETTERS = ["A", "B", "C"];

// Random order of the original option indices, e.g. [2, 0, 1].
export function shuffledOrder(n = 3, rng = Math.random) {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const encodeOrder = (order) => order.join("");
export const decodeOrder = (s) => [...s].map(Number);

// Which original option was picked (pos = button position), and was it right?
export function judge(q, orderStr, pos) {
  const order = decodeOrder(orderStr);
  const picked = order[pos];
  if (!QUESTIONS[q] || picked === undefined || Number.isNaN(picked)) return null;
  return { picked, correct: picked === QUESTIONS[q].correct };
}

export const nextStep = (q) => (q + 1 >= QUESTIONS.length ? "done" : q + 1);
