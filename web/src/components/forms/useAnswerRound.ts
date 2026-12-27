import { useState } from "react";

/**
 * Goes up with every answer of a form's action. React resets the form then,
 * and a radio, tick box or dropdown that is held in state (`checked`, `value`)
 * goes back to its first choice without a word to that state: the form would
 * show and send something else than it says. Give such a control
 * `key={round}`, so it is made anew from the state (P5, finding F-1).
 * src/components/forms/kept-choices.test.tsx fails on one without a key.
 */
export function useAnswerRound(state: object): number {
  const [answered, setAnswered] = useState({ state, round: 0 });
  if (answered.state === state) return answered.round;
  setAnswered({ state, round: answered.round + 1 });
  return answered.round + 1;
}
